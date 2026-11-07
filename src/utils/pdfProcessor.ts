import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { ExtractedTextItem, PageInfo } from '../types/pdf';

// Configure pdfjs worker
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.js',
  import.meta.url
).toString();

export class PdfPasswordRequiredError extends Error {
  isIncorrect: boolean;
  constructor(isIncorrect = false) {
    super(
      isIncorrect
        ? 'Incorrect password. Please try again.'
        : 'This PDF is protected with a password. Please enter the password to unlock it.'
    );
    this.name = 'PdfPasswordRequiredError';
    this.isIncorrect = isIncorrect;
  }
}

// Cached PDF.js document to avoid re-parsing on every zoom/page render
let cachedPdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
let cachedBuffer: ArrayBuffer | null = null;

export function detectFontStyle(rawFontName: string): {
  family: 'Helvetica' | 'TimesRoman' | 'Courier';
  isBold: boolean;
  isItalic: boolean;
} {
  const lower = (rawFontName || '').toLowerCase();

  const isBold =
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('w7') ||
    lower.includes('w8') ||
    lower.includes('w9') ||
    lower.includes('semibold') ||
    lower.includes('medium');

  const isItalic =
    lower.includes('italic') ||
    lower.includes('oblique') ||
    lower.includes('slanted');

  let family: 'Helvetica' | 'TimesRoman' | 'Courier' = 'Helvetica';

  if (
    lower.includes('times') ||
    lower.includes('serif') ||
    lower.includes('georgia') ||
    lower.includes('garamond') ||
    lower.includes('baskerville') ||
    lower.includes('cambria') ||
    lower.includes('minion') ||
    lower.includes('roman')
  ) {
    family = 'TimesRoman';
  } else if (
    lower.includes('courier') ||
    lower.includes('mono') ||
    lower.includes('consolas') ||
    lower.includes('menlo') ||
    lower.includes('code')
  ) {
    family = 'Courier';
  } else {
    family = 'Helvetica';
  }

  return { family, isBold, isItalic };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let cleanHex = hex.replace('#', '');
  if (cleanHex.length === 3) {
    cleanHex = cleanHex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const num = parseInt(cleanHex, 16);
  if (isNaN(num)) {
    return { r: 0, g: 0, b: 0 };
  }
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

// Check if string contains non-Latin Unicode characters (e.g. Gujarati, Devanagari, etc.)
export function hasUnicodeChars(str: string): boolean {
  return /[^\u0000-\u00FF]/.test(str);
}

export async function parsePdf(
  arrayBuffer: ArrayBuffer,
  password?: string
): Promise<{ pagesInfo: PageInfo[]; textItems: ExtractedTextItem[] }> {
  // CRITICAL: Always slice buffer so Web Worker doesn't detach the caller's ArrayBuffer!
  const bufferCopy = arrayBuffer.slice(0);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(bufferCopy),
    password: password || undefined,
  });

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    pdfDoc = await loadingTask.promise;
    cachedPdfDoc = pdfDoc;
    cachedBuffer = arrayBuffer;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      const isIncorrect =
        err.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
      throw new PdfPasswordRequiredError(isIncorrect);
    }
    throw err;
  }

  const numPages = pdfDoc.numPages;
  const pagesInfo: PageInfo[] = [];
  const textItems: ExtractedTextItem[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });

    pagesInfo.push({
      pageNumber: pageNum,
      width: viewport.width,
      height: viewport.height,
      scale: 1.0,
      rotation: viewport.rotation,
    });

    const textContent = await page.getTextContent();
    let itemCounter = 0;

    for (const item of textContent.items as any[]) {
      if (!('str' in item) || !item.str.trim()) {
        continue;
      }

      itemCounter++;
      const str = item.str;
      const transform = item.transform; // [scaleX, skewY, skewX, scaleY, transX, transY]
      const pdfX = transform[4];
      const pdfY = transform[5];

      // Calculate apparent font size from transform matrix
      const fontSize = Math.sqrt(
        transform[0] * transform[0] + transform[1] * transform[1]
      );
      const pdfWidth = item.width || fontSize * 0.6 * str.length;
      const pdfHeight = item.height || fontSize;

      const style = detectFontStyle(item.fontName);

      // Convert to viewport coordinates (DOM coordinates relative to unscaled viewport)
      const [domX, domBaselineY] = viewport.convertToViewportPoint(pdfX, pdfY);
      const domY = domBaselineY - fontSize;
      const domWidth = pdfWidth;
      const domHeight = fontSize * 1.2;

      textItems.push({
        id: `p${pageNum}-item-${itemCounter}`,
        pageNumber: pageNum,
        originalText: str,
        currentText: str,
        pdfX,
        pdfY,
        pdfWidth,
        pdfHeight,
        domX,
        domY,
        domWidth,
        domHeight,
        rawFontName: item.fontName,
        matchedFamily: style.family,
        fontSize: Math.round(fontSize * 10) / 10,
        isBold: style.isBold,
        isItalic: style.isItalic,
        color: '#000000',
        isEdited: false,
      });
    }
  }

  return { pagesInfo, textItems };
}

export interface RenderTaskController {
  cancel: () => void;
  promise: Promise<void>;
}

export function renderPageToCanvas(
  arrayBuffer: ArrayBuffer,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
  password?: string
): RenderTaskController {
  let isCancelled = false;
  let activeRenderTask: any = null;

  const promise = (async () => {
    // Re-use cached document if available and matches buffer
    let pdfDoc = cachedPdfDoc;
    if (!pdfDoc || cachedBuffer !== arrayBuffer) {
      const bufferCopy = arrayBuffer.slice(0);
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(bufferCopy),
        password: password || undefined,
      });
      pdfDoc = await loadingTask.promise;
      cachedPdfDoc = pdfDoc;
      cachedBuffer = arrayBuffer;
    }

    if (isCancelled) return;

    const page = await pdfDoc.getPage(pageNumber);
    if (isCancelled) return;

    const viewport = page.getViewport({ scale });
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear previous canvas content to avoid visual artifacts
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const renderContext = {
      canvasContext: ctx,
      viewport: viewport,
    };

    activeRenderTask = page.render(renderContext);
    await activeRenderTask.promise;
  })();

  return {
    cancel: () => {
      isCancelled = true;
      if (activeRenderTask) {
        try {
          activeRenderTask.cancel();
        } catch (_) {
          // ignore already completed or cancelled
        }
      }
    },
    promise,
  };
}

export async function generateEditedPdf(
  originalArrayBuffer: ArrayBuffer,
  editedItems: ExtractedTextItem[],
  password?: string
): Promise<Uint8Array> {
  const resolveFont = (
    fonts: Record<string, any>,
    family: string,
    isBold: boolean,
    isItalic: boolean
  ) => {
    if (family === 'TimesRoman') {
      if (isBold && isItalic) return fonts.timesBoldItalic;
      if (isBold) return fonts.timesBold;
      if (isItalic) return fonts.timesItalic;
      return fonts.times;
    }
    if (family === 'Courier') {
      if (isBold && isItalic) return fonts.courierBoldOblique;
      if (isBold) return fonts.courierBold;
      if (isItalic) return fonts.courierOblique;
      return fonts.courier;
    }
    if (isBold && isItalic) return fonts.helveticaBoldOblique;
    if (isBold) return fonts.helveticaBold;
    if (isItalic) return fonts.helveticaOblique;
    return fonts.helvetica;
  };

  const loadFonts = async (pdfDoc: PDFDocument) => {
    return {
      helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
      helveticaBold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
      helveticaOblique: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
      helveticaBoldOblique: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
      times: await pdfDoc.embedFont(StandardFonts.TimesRoman),
      timesBold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      timesItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
      timesBoldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
      courier: await pdfDoc.embedFont(StandardFonts.Courier),
      courierBold: await pdfDoc.embedFont(StandardFonts.CourierBold),
      courierOblique: await pdfDoc.embedFont(StandardFonts.CourierOblique),
      courierBoldOblique: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
    };
  };

  // Check if any edited text contains Unicode characters (like Gujarati or Devanagari)
  const containsUnicode = editedItems.some(
    (item) =>
      item.isEdited &&
      !item.isDeleted &&
      hasUnicodeChars(item.currentText)
  );

  // If not Unicode, attempt fast vector edit with pdf-lib
  if (!containsUnicode) {
    try {
      const pdfDoc = await PDFDocument.load(originalArrayBuffer.slice(0), {
        ignoreEncryption: true,
      });
      const fonts = await loadFonts(pdfDoc);

      for (const item of editedItems) {
        if (!item.isEdited && !item.isDeleted) continue;

        const page = pdfDoc.getPage(item.pageNumber - 1);
        const { width: pageWidth, height: pageHeight } = page.getSize();

        const paddingX = 1.5;
        const paddingY = 1.5;
        const eraseX = Math.max(0, item.pdfX - paddingX);
        const eraseY = Math.max(0, item.pdfY - item.fontSize * 0.28 - paddingY);
        const eraseWidth = Math.min(pageWidth - eraseX, Math.max(item.pdfWidth, 10) + paddingX * 2);
        const eraseHeight = Math.min(pageHeight - eraseY, item.fontSize * 1.25 + paddingY * 2);

        page.drawRectangle({
          x: eraseX,
          y: eraseY,
          width: eraseWidth,
          height: eraseHeight,
          color: rgb(1, 1, 1),
        });

        if (!item.isDeleted && item.currentText.trim().length > 0) {
          const font = resolveFont(
            fonts,
            item.matchedFamily,
            item.isBold,
            item.isItalic
          );
          const { r, g, b } = hexToRgb(item.color || '#000000');

          page.drawText(item.currentText, {
            x: item.pdfX,
            y: item.pdfY,
            size: item.fontSize,
            font: font,
            color: rgb(r, g, b),
          });
        }
      }

      return await pdfDoc.save();
    } catch (directLoadError) {
      console.warn(
        'Direct PDF load failed or encountered encryption restrictions, falling back to high-res unlocked reconstitution:',
        directLoadError
      );
    }
  }

  // Universal Fallback: High-res Canvas Reconstitution
  // Natively supports all Unicode (Gujarati, Hindi, Arabic, Chinese, etc.) and all encrypted PDFs!
  let pdfDoc = cachedPdfDoc;
  if (!pdfDoc || cachedBuffer !== originalArrayBuffer) {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(originalArrayBuffer.slice(0)),
      password: password || undefined,
    });
    pdfDoc = await loadingTask.promise;
    cachedPdfDoc = pdfDoc;
    cachedBuffer = originalArrayBuffer;
  }

  const numPages = pdfDoc.numPages;
  const newDoc = await PDFDocument.create();

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const unscaledViewport = page.getViewport({ scale: 1.0 });
    const renderScale = 2.0; // 2x crisp print resolution
    const scaledViewport = page.getViewport({ scale: renderScale });

    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = scaledViewport.width;
    offscreenCanvas.height = scaledViewport.height;

    const ctx = offscreenCanvas.getContext('2d');
    if (!ctx) continue;

    // Render underlying page content
    await page.render({
      canvasContext: ctx,
      viewport: scaledViewport,
    }).promise;

    // Apply text edits on canvas (supports any Unicode / Gujarati font natively)
    const pageEdits = editedItems.filter(
      (i) => i.pageNumber === pageNum && (i.isEdited || i.isDeleted)
    );

    for (const item of pageEdits) {
      const domX = item.domX * renderScale;
      const domY = item.domY * renderScale;
      const domWidth = Math.max(item.domWidth * renderScale, 15);
      const domHeight = item.domHeight * renderScale;

      // 1. Whiteout mask
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(domX - 2, domY - 2, domWidth + 4, domHeight + 4);

      // 2. Draw replacement text if not erased
      if (!item.isDeleted && item.currentText.trim().length > 0) {
        ctx.fillStyle = item.color || '#000000';
        const fontStyle = item.isItalic ? 'italic ' : '';
        const fontWeight = item.isBold ? 'bold ' : 'normal ';
        const fontSizePx = item.fontSize * renderScale;
        const fontFamily =
          item.matchedFamily === 'TimesRoman'
            ? 'serif'
            : item.matchedFamily === 'Courier'
            ? 'monospace'
            : 'sans-serif';

        ctx.font = `${fontStyle}${fontWeight}${fontSizePx}px ${fontFamily}`;
        ctx.textBaseline = 'alphabetic';

        // domBaselineY is at domY + (item.fontSize * renderScale)
        const baselineY = domY + fontSizePx * 0.85;
        ctx.fillText(item.currentText, domX, baselineY);
      }
    }

    // Embed rendered canvas page into output PDF document
    const imgDataUrl = offscreenCanvas.toDataURL('image/png');
    const imgBytes = await fetch(imgDataUrl).then((r) => r.arrayBuffer());
    const embeddedImg = await newDoc.embedPng(imgBytes);

    const newPage = newDoc.addPage([
      unscaledViewport.width,
      unscaledViewport.height,
    ]);

    newPage.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: unscaledViewport.width,
      height: unscaledViewport.height,
    });
  }

  return await newDoc.save();
}
