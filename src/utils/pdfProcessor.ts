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

export function detectFontStyle(
  rawFontName: string,
  textSample?: string
): {
  family: 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati';
  isBold: boolean;
  isItalic: boolean;
} {
  if (textSample && /[\u0A80-\u0AFF]/.test(textSample)) {
    return {
      family: 'Gujarati',
      isBold: (rawFontName || '').toLowerCase().includes('bold') || false,
      isItalic: (rawFontName || '').toLowerCase().includes('italic') || false,
    };
  }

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

  let family: 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati' = 'Helvetica';

  if (
    lower.includes('gujarati') ||
    lower.includes('shruti') ||
    lower.includes('noto') ||
    lower.includes('indic')
  ) {
    family = 'Gujarati';
  } else if (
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
    return { r: 1, g: 1, b: 1 };
  }
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) => {
    const hex = Math.max(0, Math.min(255, Math.round(c))).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Sample background color around a given text box on the rendered canvas
export function sampleBackgroundColor(
  canvas: HTMLCanvasElement | null,
  domX: number,
  domY: number,
  domWidth: number,
  domHeight: number,
  zoom: number
): string {
  if (!canvas) return '#FFFFFF';

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';

    // Canvas internal pixel scaling factor relative to CSS display pixels
    const styleWidth = parseFloat(canvas.style.width) || canvas.width;
    const ratio = canvas.width / styleWidth;

    const screenX = domX * zoom * ratio;
    const screenY = domY * zoom * ratio;
    const screenWidth = domWidth * zoom * ratio;
    const screenHeight = domHeight * zoom * ratio;

    // Points to sample (just outside the text glyph boundaries)
    const offset = Math.max(2, Math.round(3 * ratio));
    const samplePoints = [
      { x: screenX + screenWidth / 2, y: screenY - offset }, // Above
      { x: screenX + screenWidth / 2, y: screenY + screenHeight + offset }, // Below
      { x: screenX - offset, y: screenY + screenHeight / 2 }, // Left
      { x: screenX + screenWidth + offset, y: screenY + screenHeight / 2 }, // Right
      { x: screenX - offset, y: screenY - offset }, // Top-Left
      { x: screenX + screenWidth + offset, y: screenY - offset }, // Top-Right
    ];

    const samples: { r: number; g: number; b: number }[] = [];

    for (const pt of samplePoints) {
      const px = Math.floor(pt.x);
      const py = Math.floor(pt.y);

      if (px >= 0 && px < canvas.width && py >= 0 && py < canvas.height) {
        const pixelData = ctx.getImageData(px, py, 1, 1).data;
        // Ignore fully transparent or pure dark text pixels
        if (pixelData[3] > 100) {
          const brightness = (pixelData[0] + pixelData[1] + pixelData[2]) / 3;
          // Document backgrounds are typically light (brightness > 60)
          if (brightness > 60) {
            samples.push({
              r: pixelData[0],
              g: pixelData[1],
              b: pixelData[2],
            });
          }
        }
      }
    }

    if (samples.length === 0) {
      return '#FFFFFF';
    }

    // Average the sampled background colors
    const avgR = samples.reduce((sum, s) => sum + s.r, 0) / samples.length;
    const avgG = samples.reduce((sum, s) => sum + s.g, 0) / samples.length;
    const avgB = samples.reduce((sum, s) => sum + s.b, 0) / samples.length;

    return rgbToHex(avgR, avgG, avgB);
  } catch (err) {
    console.warn('Could not sample background color:', err);
    return '#FFFFFF';
  }
}

export function hasUnicodeChars(str: string): boolean {
  return /[^\u0000-\u00FF]/.test(str);
}

// Cluster raw fragmented glyphs and tokens into clean, readable lines
function clusterPageTextItems(
  rawItems: any[],
  viewport: pdfjsLib.PageViewport,
  pageNum: number
): ExtractedTextItem[] {
  if (!rawItems.length) return [];

  interface ParsedRawItem {
    str: string;
    pdfX: number;
    pdfY: number;
    pdfWidth: number;
    pdfHeight: number;
    fontSize: number;
    fontName: string;
  }

  const parsedItems: ParsedRawItem[] = [];

  for (const item of rawItems) {
    if (!('str' in item) || !item.str || item.str.trim() === '') continue;
    const transform = item.transform; // [scaleX, skewY, skewX, scaleY, transX, transY]
    const pdfX = transform[4];
    const pdfY = transform[5];
    const fontSize = Math.sqrt(
      transform[0] * transform[0] + transform[1] * transform[1]
    );
    const pdfWidth = item.width || fontSize * 0.6 * item.str.length;
    const pdfHeight = item.height || fontSize;

    parsedItems.push({
      str: item.str,
      pdfX,
      pdfY,
      pdfWidth,
      pdfHeight,
      fontSize,
      fontName: item.fontName || '',
    });
  }

  // Sort items from top of page to bottom (pdfY descending), then left to right (pdfX ascending)
  parsedItems.sort((a, b) => {
    if (Math.abs(a.pdfY - b.pdfY) > 3) {
      return b.pdfY - a.pdfY;
    }
    return a.pdfX - b.pdfX;
  });

  // Group items sharing similar baseline Y coordinates
  const lineGroups: ParsedRawItem[][] = [];
  for (const item of parsedItems) {
    let matchedGroup: ParsedRawItem[] | null = null;

    for (const group of lineGroups) {
      const avgY = group.reduce((acc, curr) => acc + curr.pdfY, 0) / group.length;
      const avgFontSize =
        group.reduce((acc, curr) => acc + curr.fontSize, 0) / group.length;
      const verticalTolerance = Math.max(item.fontSize, avgFontSize) * 0.4;

      if (Math.abs(item.pdfY - avgY) <= verticalTolerance) {
        matchedGroup = group;
        break;
      }
    }

    if (matchedGroup) {
      matchedGroup.push(item);
    } else {
      lineGroups.push([item]);
    }
  }

  const resultItems: ExtractedTextItem[] = [];
  let clusterCounter = 0;

  for (const group of lineGroups) {
    group.sort((a, b) => a.pdfX - b.pdfX);

    let currentCluster: ParsedRawItem[] = [];

    const flushCluster = () => {
      if (!currentCluster.length) return;
      clusterCounter++;

      const first = currentCluster[0];
      const last = currentCluster[currentCluster.length - 1];

      let mergedText = '';
      for (let i = 0; i < currentCluster.length; i++) {
        const curr = currentCluster[i];
        if (i > 0) {
          const prev = currentCluster[i - 1];
          const gap = curr.pdfX - (prev.pdfX + prev.pdfWidth);
          if (
            gap > prev.fontSize * 0.18 &&
            !mergedText.endsWith(' ') &&
            !curr.str.startsWith(' ')
          ) {
            mergedText += ' ';
          }
        }
        mergedText += curr.str;
      }

      const clusterPdfX = first.pdfX;
      const clusterPdfY = first.pdfY;
      const clusterPdfWidth = Math.max(
        last.pdfX + last.pdfWidth - clusterPdfX,
        15
      );
      const dominantFontSize = Math.max(
        ...currentCluster.map((c) => c.fontSize)
      );
      const dominantFontName = currentCluster[0].fontName;

      const style = detectFontStyle(dominantFontName, mergedText);

      const [domX, domBaselineY] = viewport.convertToViewportPoint(
        clusterPdfX,
        clusterPdfY
      );
      const domY = domBaselineY - dominantFontSize;
      const domWidth = clusterPdfWidth;
      const domHeight = dominantFontSize * 1.25;

      resultItems.push({
        id: `p${pageNum}-line-${clusterCounter}`,
        pageNumber: pageNum,
        originalText: mergedText.trim(),
        currentText: mergedText.trim(),
        pdfX: clusterPdfX,
        pdfY: clusterPdfY,
        pdfWidth: clusterPdfWidth,
        pdfHeight: dominantFontSize,
        domX,
        domY,
        domWidth,
        domHeight,
        rawFontName: dominantFontName,
        matchedFamily: style.family,
        fontSize: Math.round(dominantFontSize * 10) / 10,
        isBold: style.isBold,
        isItalic: style.isItalic,
        color: '#000000',
        bgColor: '#FFFFFF',
        isEdited: false,
      });

      currentCluster = [];
    };

    for (let i = 0; i < group.length; i++) {
      const item = group[i];
      if (currentCluster.length === 0) {
        currentCluster.push(item);
      } else {
        const prev = currentCluster[currentCluster.length - 1];
        const gap = item.pdfX - (prev.pdfX + prev.pdfWidth);
        const maxGapAllowed = Math.max(prev.fontSize, item.fontSize) * 2.8;

        if (gap <= maxGapAllowed) {
          currentCluster.push(item);
        } else {
          flushCluster();
          currentCluster.push(item);
        }
      }
    }
    flushCluster();
  }

  return resultItems;
}

export async function parsePdf(
  arrayBuffer: ArrayBuffer,
  password?: string
): Promise<{ pagesInfo: PageInfo[]; textItems: ExtractedTextItem[] }> {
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
    const clusteredItems = clusterPageTextItems(
      textContent.items as any[],
      viewport,
      pageNum
    );
    textItems.push(...clusteredItems);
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

    // HIGH-DPI RETINA SCALING
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2.0), 3.0);
    const renderScale = scale * dpr;
    const viewport = page.getViewport({ scale: renderScale });

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
    canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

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
          // ignore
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

  const containsUnicode = editedItems.some(
    (item) =>
      item.isEdited &&
      !item.isDeleted &&
      hasUnicodeChars(item.currentText)
  );

  // If standard ASCII/Latin and not Gujarati, try native vector edit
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

        const paddingX = 2;
        const paddingY = 2;
        const eraseX = Math.max(0, item.pdfX - paddingX);
        const eraseY = Math.max(0, item.pdfY - item.fontSize * 0.28 - paddingY);
        const eraseWidth = Math.min(pageWidth - eraseX, Math.max(item.pdfWidth, 10) + paddingX * 2);
        const eraseHeight = Math.min(pageHeight - eraseY, item.fontSize * 1.25 + paddingY * 2);

        // USE THE SAMPLED / CONFIGURED BACKGROUND COLOR!
        const { r: bgR, g: bgG, b: bgB } = hexToRgb(item.bgColor || '#FFFFFF');
        page.drawRectangle({
          x: eraseX,
          y: eraseY,
          width: eraseWidth,
          height: eraseHeight,
          color: rgb(bgR, bgG, bgB),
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
        'Direct PDF load fallback for encrypted or non-standard structure:',
        directLoadError
      );
    }
  }

  // Universal Fallback: High-res Canvas Reconstitution (supports Unicode, Gujarati & Custom Background Colors)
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
    const renderScale = 2.5; // High 2.5x print resolution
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

    // Apply text edits on canvas with matching background color
    const pageEdits = editedItems.filter(
      (i) => i.pageNumber === pageNum && (i.isEdited || i.isDeleted)
    );

    for (const item of pageEdits) {
      const domX = item.domX * renderScale;
      const domY = item.domY * renderScale;
      const domWidth = Math.max(item.domWidth * renderScale, 15);
      const domHeight = item.domHeight * renderScale;

      // 1. Fill mask with the EXACT MATCHING BACKGROUND COLOR!
      ctx.fillStyle = item.bgColor || '#FFFFFF';
      ctx.fillRect(domX - 2, domY - 2, domWidth + 4, domHeight + 4);

      // 2. Draw replacement text if not erased
      if (!item.isDeleted && item.currentText.trim().length > 0) {
        ctx.fillStyle = item.color || '#000000';
        const fontStyle = item.isItalic ? 'italic ' : '';
        const fontWeight = item.isBold ? 'bold ' : 'normal ';
        const fontSizePx = item.fontSize * renderScale;

        const fontFamily =
          item.matchedFamily === 'Gujarati'
            ? '"Noto Sans Gujarati", "Gujarati Sangam MN", Shruti, "Mukta Vaani", sans-serif'
            : item.matchedFamily === 'TimesRoman'
            ? 'serif'
            : item.matchedFamily === 'Courier'
            ? 'monospace'
            : 'sans-serif, Arial';

        ctx.font = `${fontStyle}${fontWeight}${fontSizePx}px ${fontFamily}`;
        ctx.textBaseline = 'alphabetic';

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
