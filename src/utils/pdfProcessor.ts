import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { EraseBounds, ExtractedTextItem, PageInfo, PreservedBorderLine } from '../types/pdf';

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

export function cleanSubsetFontName(name: string): string {
  if (!name) return '';
  // Strip PDF 6-letter subset tag e.g. "AAAAAA+Arial-BoldMT" -> "Arial-BoldMT"
  return name.replace(/^[A-Z]{6}\+/, '');
}

export function detectFontStyle(
  rawFontName: string,
  textSample?: string,
  styleFamilyHint?: string
): {
  family: 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati';
  isBold: boolean;
  isItalic: boolean;
} {
  if (textSample && /[\u0A80-\u0AFF]/.test(textSample)) {
    const lower = (rawFontName || '').toLowerCase();
    return {
      family: 'Gujarati',
      isBold:
        lower.includes('bold') ||
        lower.includes('heavy') ||
        lower.includes('black') ||
        lower.includes('semibold') ||
        lower.includes('w7') ||
        lower.includes('700'),
      isItalic: lower.includes('italic') || lower.includes('oblique'),
    };
  }

  const lower = (rawFontName || '').toLowerCase();
  const hint = (styleFamilyHint || '').toLowerCase();

  const isBold =
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('w6') ||
    lower.includes('w7') ||
    lower.includes('w8') ||
    lower.includes('w9') ||
    lower.includes('700') ||
    lower.includes('800') ||
    lower.includes('900') ||
    lower.includes('semibold') ||
    lower.includes('demi') ||
    lower.includes('medium') ||
    /,b$/.test(lower) ||
    /-b$/.test(lower);

  const isItalic =
    lower.includes('italic') ||
    lower.includes('oblique') ||
    lower.includes('slanted') ||
    /-i$/.test(lower);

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
    lower.includes('palatino') ||
    lower.includes('roman') ||
    hint === 'serif'
  ) {
    family = 'TimesRoman';
  } else if (
    lower.includes('courier') ||
    lower.includes('mono') ||
    lower.includes('consolas') ||
    lower.includes('menlo') ||
    lower.includes('jetbrains') ||
    lower.includes('code') ||
    hint === 'monospace'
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

export function hexToRgbBytes(hex: string): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex);
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) => {
    const hex = Math.max(0, Math.min(255, Math.round(c))).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getDescenderRatio(text: string): number {
  if (!text) return 0.14;
  // Latin & Gujarati descenders
  const hasDescenders = /[gjpqyQ,;()[\]{}_|/\u0AC1-\u0AC4\u0ACD]/.test(text);
  return hasDescenders ? 0.2 : 0.06;
}

// Sample background color safely around/inside a given text cell on the rendered canvas
export function sampleBackgroundColor(
  canvas: HTMLCanvasElement | null,
  domX: number,
  domY: number,
  domWidth: number,
  domHeight: number,
  _zoom?: number
): string {
  if (!canvas) return '#FFFFFF';

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';

    const styleWidth = parseFloat(canvas.style.width) || canvas.width;
    const styleHeight = parseFloat(canvas.style.height) || canvas.height;
    // Note: domX/domY are unscaled PDF points, whereas canvas.style.width is pageWidth * zoom
    const scaleX = canvas.width / (styleWidth / (_zoom || 1));
    const scaleY = canvas.height / (styleHeight / (_zoom || 1));

    const cx = domX * scaleX;
    const cy = domY * scaleY;
    const cw = domWidth * scaleX;
    const ch = domHeight * scaleY;

    const inset = Math.max(1, Math.round(1.5 * scaleX));
    const out = Math.max(2, Math.round(2 * scaleX));

    // Prefer interior/adjacent cell points away from border lines
    const samplePoints = [
      { x: cx + cw * 0.25, y: cy + inset }, // Top-left interior
      { x: cx + cw * 0.75, y: cy + inset }, // Top-right interior
      { x: cx + cw * 0.5, y: cy + ch * 0.25 }, // Upper-middle interior
      { x: cx - out, y: cy + ch * 0.45 }, // Just left
      { x: cx + cw + out, y: cy + ch * 0.45 }, // Just right
      { x: cx + cw * 0.5, y: cy - out }, // Just above
    ];

    const samples: { r: number; g: number; b: number; lum: number }[] = [];

    for (const pt of samplePoints) {
      const px = Math.floor(pt.x);
      const py = Math.floor(pt.y);

      if (px >= 0 && px < canvas.width && py >= 0 && py < canvas.height) {
        const pixelData = ctx.getImageData(px, py, 1, 1).data;
        if (pixelData[3] > 100) {
          const lum = (pixelData[0] + pixelData[1] + pixelData[2]) / 3;
          // Ignore dark text/border pixels
          if (lum > 150) {
            samples.push({
              r: pixelData[0],
              g: pixelData[1],
              b: pixelData[2],
              lum,
            });
          }
        }
      }
    }

    if (samples.length === 0) {
      return '#FFFFFF';
    }

    // Use brightest consistent cluster so stray glyph edges don't darken the cell background
    samples.sort((a, b) => b.lum - a.lum);
    const topHalf = samples.slice(0, Math.max(1, Math.ceil(samples.length / 2)));

    const avgR = topHalf.reduce((sum, s) => sum + s.r, 0) / topHalf.length;
    const avgG = topHalf.reduce((sum, s) => sum + s.g, 0) / topHalf.length;
    const avgB = topHalf.reduce((sum, s) => sum + s.b, 0) / topHalf.length;

    // Snap near-pure white to clean #FFFFFF
    if (avgR > 250 && avgG > 250 && avgB > 250) {
      return '#FFFFFF';
    }

    return rgbToHex(avgR, avgG, avgB);
  } catch (err) {
    console.warn('Could not sample background color:', err);
    return '#FFFFFF';
  }
}

/**
 * Computes tight, table-border-safe erase bounds so whiteout/background masks
 * never cut through horizontal or vertical table lines near text.
 */
export function computeBorderSafeEraseBounds(
  canvas: HTMLCanvasElement | null,
  pageWidth: number,
  pageHeight: number,
  item: ExtractedTextItem,
  bgColorHex?: string
): EraseBounds {
  // Custom drawn areas preserve user-selected rectangle directly
  if (item.isCustomArea) {
    return {
      pdfX: item.pdfX,
      pdfY: item.pdfY,
      pdfWidth: item.pdfWidth,
      pdfHeight: item.pdfHeight,
      domX: item.domX,
      domY: item.domY,
      domWidth: item.domWidth,
      domHeight: item.domHeight,
    };
  }

  const ascent = item.ascentRatio ?? 0.85;
  const descent =
    item.descentRatio ??
    getDescenderRatio(item.originalText || item.currentText);
  const baselineY = item.domBaselineY ?? item.domY + item.fontSize;

  const padX = 0.5;
  const padTop = 0.5;
  const padBottom = 0.3;

  let domLeft = item.domX - padX;
  let domRight = item.domX + Math.max(item.pdfWidth, 8) + padX;
  let domTop = baselineY - item.fontSize * ascent - padTop;
  let domBottom = baselineY + item.fontSize * descent + padBottom;

  if (canvas && canvas.width > 0 && canvas.height > 0 && pageWidth > 0 && pageHeight > 0) {
    try {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const pxPerPt = canvas.width / pageWidth;
        const pyPerPt = canvas.height / pageHeight;
        const bg = hexToRgbBytes(bgColorHex || item.bgColor || '#FFFFFF');
        const bgLum = (bg.r + bg.g + bg.b) / 3;

        const isBorderPixel = (px: number, py: number): boolean => {
          const data = ctx.getImageData(px, py, 1, 1).data;
          const diff =
            Math.abs(data[0] - bg.r) +
            Math.abs(data[1] - bg.g) +
            Math.abs(data[2] - bg.b);
          const lum = (data[0] + data[1] + data[2]) / 3;
          return diff > 24 && lum < bgLum - 10;
        };

        // 1. Scan for horizontal table border BELOW baseline
        const spanLeftPx = Math.max(0, Math.floor((item.domX - 16) * pxPerPt));
        const spanRightPx = Math.min(
          canvas.width - 1,
          Math.ceil((item.domX + item.pdfWidth + 16) * pxPerPt)
        );
        const textLeftPx = Math.max(spanLeftPx, Math.floor((item.domX - 1.5) * pxPerPt));
        const textRightPx = Math.min(
          spanRightPx,
          Math.ceil((item.domX + item.pdfWidth + 1.5) * pxPerPt)
        );

        const checkHorizontalRowBorder = (py: number): boolean => {
          if (py < 0 || py >= canvas.height || spanRightPx <= spanLeftPx) return false;
          const step = Math.max(1, Math.floor((spanRightPx - spanLeftPx) / 60));
          let total = 0;
          let hits = 0;
          let leftTotal = 0;
          let leftHits = 0;
          let rightTotal = 0;
          let rightHits = 0;

          for (let px = spanLeftPx; px <= spanRightPx; px += step) {
            const hit = isBorderPixel(px, py);
            total++;
            if (hit) hits++;
            if (px < textLeftPx) {
              leftTotal++;
              if (hit) leftHits++;
            } else if (px > textRightPx) {
              rightTotal++;
              if (hit) rightHits++;
            }
          }

          const fullRatio = total > 0 ? hits / total : 0;
          const leftWing = leftTotal > 0 ? leftHits / leftTotal : 0;
          const rightWing = rightTotal > 0 ? rightHits / rightTotal : 0;
          return fullRatio >= 0.78 && (leftWing >= 0.68 || rightWing >= 0.68);
        };

        const bottomStartPy = Math.ceil((baselineY + item.fontSize * 0.02) * pyPerPt);
        const bottomEndPy = Math.floor((baselineY + item.fontSize * 0.45 + 4) * pyPerPt);

        for (let py = bottomStartPy; py <= bottomEndPy; py++) {
          if (checkHorizontalRowBorder(py)) {
            const borderDomY = py / pyPerPt;
            domBottom = Math.min(domBottom, borderDomY - 0.5);
            break;
          }
        }

        // 2. Scan for horizontal table border ABOVE cap-height
        const topStartPy = Math.floor((baselineY - item.fontSize * 0.72) * pyPerPt);
        const topEndPy = Math.ceil((baselineY - item.fontSize * 1.15 - 4) * pyPerPt);

        for (let py = topStartPy; py >= topEndPy; py--) {
          if (checkHorizontalRowBorder(py)) {
            const borderDomBottomY = (py + 1) / pyPerPt;
            domTop = Math.max(domTop, borderDomBottomY + 0.5);
            break;
          }
        }

        // 3. Scan for vertical table borders LEFT and RIGHT of text
        const vSpanTopPy = Math.max(0, Math.floor((domTop - 6) * pyPerPt));
        const vSpanBottomPy = Math.min(
          canvas.height - 1,
          Math.ceil((domBottom + 6) * pyPerPt)
        );
        const textTopPy = Math.max(vSpanTopPy, Math.floor((domTop - 1) * pyPerPt));
        const textBottomPy = Math.min(
          vSpanBottomPy,
          Math.ceil((domBottom + 1) * pyPerPt)
        );

        const checkVerticalColBorder = (px: number): boolean => {
          if (px < 0 || px >= canvas.width || vSpanBottomPy <= vSpanTopPy) return false;
          const step = Math.max(1, Math.floor((vSpanBottomPy - vSpanTopPy) / 40));
          let total = 0;
          let hits = 0;
          let topTotal = 0;
          let topHits = 0;
          let botTotal = 0;
          let botHits = 0;

          for (let py = vSpanTopPy; py <= vSpanBottomPy; py += step) {
            const hit = isBorderPixel(px, py);
            total++;
            if (hit) hits++;
            if (py < textTopPy) {
              topTotal++;
              if (hit) topHits++;
            } else if (py > textBottomPy) {
              botTotal++;
              if (hit) botHits++;
            }
          }

          const fullRatio = total > 0 ? hits / total : 0;
          const topWing = topTotal > 0 ? topHits / topTotal : 0;
          const botWing = botTotal > 0 ? botHits / botTotal : 0;
          return fullRatio >= 0.75 && (topWing >= 0.68 || botWing >= 0.68);
        };

        // Scan leftward from item.domX + 1pt out to item.domX - 6pt
        const leftScanStartPx = Math.floor((item.domX + 0.5) * pxPerPt);
        const leftScanEndPx = Math.max(0, Math.floor((item.domX - 6) * pxPerPt));
        for (let px = leftScanStartPx; px >= leftScanEndPx; px--) {
          if (checkVerticalColBorder(px)) {
            const borderRightDomX = (px + 1) / pxPerPt;
            domLeft = Math.max(domLeft, borderRightDomX + 0.5);
            break;
          }
        }

        // Scan rightward from item.domX + pdfWidth - 0.5pt out to + 6pt
        const rightScanStartPx = Math.ceil((item.domX + item.pdfWidth - 0.5) * pxPerPt);
        const rightScanEndPx = Math.min(
          canvas.width - 1,
          Math.ceil((item.domX + item.pdfWidth + 6) * pxPerPt)
        );
        for (let px = rightScanStartPx; px <= rightScanEndPx; px++) {
          if (checkVerticalColBorder(px)) {
            const borderLeftDomX = px / pxPerPt;
            domRight = Math.min(domRight, borderLeftDomX - 0.5);
            break;
          }
        }
      }
    } catch (err) {
      console.warn('Border-safe bounds scan failed, falling back to tight font bounds:', err);
    }
  }

  domLeft = Math.max(0, domLeft);
  domTop = Math.max(0, domTop);
  const domWidth = Math.max(2, Math.min(pageWidth - domLeft, domRight - domLeft));
  const domHeight = Math.max(2, Math.min(pageHeight - domTop, domBottom - domTop));

  return {
    domX: domLeft,
    domY: domTop,
    domWidth,
    domHeight,
    pdfX: domLeft,
    pdfY: Math.max(0, pageHeight - (domTop + domHeight)),
    pdfWidth: domWidth,
    pdfHeight: domHeight,
  };
}

/**
 * Scans the unmodified PDF canvas for structural horizontal and vertical border lines
 * passing through or touching the erase rectangle so they can be preserved cleanly.
 */
export function detectPreservedBorders(
  canvas: HTMLCanvasElement | null,
  pageWidth: number,
  pageHeight: number,
  bounds: EraseBounds,
  bgColorHex?: string
): PreservedBorderLine[] {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0 || pageWidth <= 0 || pageHeight <= 0) {
    return [];
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const borders: PreservedBorderLine[] = [];
  const pxPerPt = canvas.width / pageWidth;
  const pyPerPt = canvas.height / pageHeight;
  const bg = hexToRgbBytes(bgColorHex || '#FFFFFF');
  const bgLum = (bg.r + bg.g + bg.b) / 3;

  const isLinePixel = (px: number, py: number): { hit: boolean; r: number; g: number; b: number } => {
    const data = ctx.getImageData(px, py, 1, 1).data;
    const diff =
      Math.abs(data[0] - bg.r) +
      Math.abs(data[1] - bg.g) +
      Math.abs(data[2] - bg.b);
    const lum = (data[0] + data[1] + data[2]) / 3;
    return {
      hit: diff > 24 && lum < bgLum - 10,
      r: data[0],
      g: data[1],
      b: data[2],
    };
  };

  try {
    // 1. Horizontal borders passing through [bounds.domY - 0.5, bounds.domY + bounds.domHeight + 0.5]
    const boxLeftPx = Math.max(0, Math.floor(bounds.domX * pxPerPt));
    const boxRightPx = Math.min(canvas.width - 1, Math.ceil((bounds.domX + bounds.domWidth) * pxPerPt));
    const wingLeftPx = Math.max(0, Math.floor((bounds.domX - 16) * pxPerPt));
    const wingRightPx = Math.min(canvas.width - 1, Math.ceil((bounds.domX + bounds.domWidth + 16) * pxPerPt));

    const yStart = Math.max(0, Math.floor((bounds.domY - 0.5) * pyPerPt));
    const yEnd = Math.min(canvas.height - 1, Math.ceil((bounds.domY + bounds.domHeight + 0.5) * pyPerPt));

    interface RowHit {
      py: number;
      color: string;
      lum: number;
    }
    const hRows: RowHit[] = [];

    for (let py = yStart; py <= yEnd; py++) {
      let leftTotal = 0, leftHits = 0;
      let rightTotal = 0, rightHits = 0;
      let midTotal = 0, midHits = 0;
      const hitColors: { r: number; g: number; b: number; lum: number }[] = [];

      const wingStep = Math.max(1, Math.floor(16 * pxPerPt / 12));
      for (let px = wingLeftPx; px < boxLeftPx - 1; px += wingStep) {
        const res = isLinePixel(px, py);
        leftTotal++;
        if (res.hit) {
          leftHits++;
          hitColors.push({ r: res.r, g: res.g, b: res.b, lum: (res.r + res.g + res.b) / 3 });
        }
      }
      for (let px = boxRightPx + 2; px <= wingRightPx; px += wingStep) {
        const res = isLinePixel(px, py);
        rightTotal++;
        if (res.hit) {
          rightHits++;
          hitColors.push({ r: res.r, g: res.g, b: res.b, lum: (res.r + res.g + res.b) / 3 });
        }
      }
      const midStep = Math.max(1, Math.floor((boxRightPx - boxLeftPx) / 32));
      for (let px = boxLeftPx; px <= boxRightPx; px += midStep) {
        const res = isLinePixel(px, py);
        midTotal++;
        if (res.hit) midHits++;
      }

      const leftCov = leftTotal > 0 ? leftHits / leftTotal : 0;
      const rightCov = rightTotal > 0 ? rightHits / rightTotal : 0;
      const midCov = midTotal > 0 ? midHits / midTotal : 0;

      // Border must exist on original canvas inside box AND continue on at least one wing (or both wings)
      const isBorderRow =
        (midCov >= 0.7 && (leftCov >= 0.65 || rightCov >= 0.65)) ||
        (leftCov >= 0.75 && rightCov >= 0.75);

      if (isBorderRow && hitColors.length > 0) {
        // Pick darkest representative border pixel color (avoids anti-aliased edge washout)
        hitColors.sort((a, b) => a.lum - b.lum);
        const core = hitColors[Math.floor(hitColors.length * 0.25)];
        hRows.push({
          py,
          color: rgbToHex(core.r, core.g, core.b),
          lum: core.lum,
        });
      }
    }

    // Group contiguous horizontal border rows into crisp horizontal line segments
    let hIdx = 0;
    while (hIdx < hRows.length) {
      let endIdx = hIdx;
      while (endIdx + 1 < hRows.length && hRows[endIdx + 1].py === hRows[endIdx].py + 1) {
        endIdx++;
      }
      const band = hRows.slice(hIdx, endIdx + 1);
      // Trim faint anti-aliased top/bottom halo pixels if band > 2px
      const darkestLum = Math.min(...band.map((r) => r.lum));
      const coreBand =
        band.length > 2
          ? band.filter((r) => r.lum <= darkestLum + 30)
          : band;
      const firstPy = coreBand[0].py;
      const lastPy = coreBand[coreBand.length - 1].py;
      const darkestRow = coreBand.reduce((a, b) => (a.lum <= b.lum ? a : b));

      const domY = firstPy / pyPerPt;
      const domHeight = Math.max(0.5, (lastPy - firstPy + 1) / pyPerPt);
      borders.push({
        orientation: 'horizontal',
        domX: bounds.domX,
        domY,
        domWidth: bounds.domWidth,
        domHeight,
        pdfX: bounds.pdfX,
        pdfY: Math.max(0, pageHeight - (domY + domHeight)),
        pdfWidth: bounds.pdfWidth,
        pdfHeight: domHeight,
        color: darkestRow.color,
      });

      hIdx = endIdx + 1;
    }

    // 2. Vertical borders passing through [bounds.domX - 0.5, bounds.domX + bounds.domWidth + 0.5]
    const boxTopPy = Math.max(0, Math.floor(bounds.domY * pyPerPt));
    const boxBotPy = Math.min(canvas.height - 1, Math.ceil((bounds.domY + bounds.domHeight) * pyPerPt));
    const wingTopPy = Math.max(0, Math.floor((bounds.domY - 16) * pyPerPt));
    const wingBotPy = Math.min(canvas.height - 1, Math.ceil((bounds.domY + bounds.domHeight + 16) * pyPerPt));

    const xStart = Math.max(0, Math.floor((bounds.domX - 0.5) * pxPerPt));
    const xEnd = Math.min(canvas.width - 1, Math.ceil((bounds.domX + bounds.domWidth + 0.5) * pxPerPt));

    interface ColHit {
      px: number;
      color: string;
      lum: number;
    }
    const vCols: ColHit[] = [];

    for (let px = xStart; px <= xEnd; px++) {
      let topTotal = 0, topHits = 0;
      let botTotal = 0, botHits = 0;
      let midTotal = 0, midHits = 0;
      const hitColors: { r: number; g: number; b: number; lum: number }[] = [];

      const wingStep = Math.max(1, Math.floor(16 * pyPerPt / 12));
      for (let py = wingTopPy; py < boxTopPy - 1; py += wingStep) {
        const res = isLinePixel(px, py);
        topTotal++;
        if (res.hit) {
          topHits++;
          hitColors.push({ r: res.r, g: res.g, b: res.b, lum: (res.r + res.g + res.b) / 3 });
        }
      }
      for (let py = boxBotPy + 2; py <= wingBotPy; py += wingStep) {
        const res = isLinePixel(px, py);
        botTotal++;
        if (res.hit) {
          botHits++;
          hitColors.push({ r: res.r, g: res.g, b: res.b, lum: (res.r + res.g + res.b) / 3 });
        }
      }
      const midStep = Math.max(1, Math.floor((boxBotPy - boxTopPy) / 24));
      for (let py = boxTopPy; py <= boxBotPy; py += midStep) {
        const res = isLinePixel(px, py);
        midTotal++;
        if (res.hit) midHits++;
      }

      const topCov = topTotal > 0 ? topHits / topTotal : 0;
      const botCov = botTotal > 0 ? botHits / botTotal : 0;
      const midCov = midTotal > 0 ? midHits / midTotal : 0;

      const isBorderCol =
        (midCov >= 0.7 && (topCov >= 0.65 || botCov >= 0.65)) ||
        (topCov >= 0.75 && botCov >= 0.75);

      if (isBorderCol && hitColors.length > 0) {
        hitColors.sort((a, b) => a.lum - b.lum);
        const core = hitColors[Math.floor(hitColors.length * 0.25)];
        vCols.push({
          px,
          color: rgbToHex(core.r, core.g, core.b),
          lum: core.lum,
        });
      }
    }

    let vIdx = 0;
    while (vIdx < vCols.length) {
      let endIdx = vIdx;
      while (endIdx + 1 < vCols.length && vCols[endIdx + 1].px === vCols[endIdx].px + 1) {
        endIdx++;
      }
      const band = vCols.slice(vIdx, endIdx + 1);
      const darkestLum = Math.min(...band.map((c) => c.lum));
      const coreBand =
        band.length > 2
          ? band.filter((c) => c.lum <= darkestLum + 30)
          : band;
      const firstPx = coreBand[0].px;
      const lastPx = coreBand[coreBand.length - 1].px;
      const darkestCol = coreBand.reduce((a, b) => (a.lum <= b.lum ? a : b));

      const domX = firstPx / pxPerPt;
      const domWidth = Math.max(0.5, (lastPx - firstPx + 1) / pxPerPt);
      borders.push({
        orientation: 'vertical',
        domX,
        domY: bounds.domY,
        domWidth,
        domHeight: bounds.domHeight,
        pdfX: domX,
        pdfY: bounds.pdfY,
        pdfWidth: domWidth,
        pdfHeight: bounds.pdfHeight,
        color: darkestCol.color,
      });

      vIdx = endIdx + 1;
    }
  } catch (err) {
    console.warn('detectPreservedBorders failed:', err);
  }

  return borders;
}

/**
 * When a user single-clicks on image/vector-outlined text (like Aadhaar footer taglines),
 * scans the rendered canvas pixels around the click to auto-detect the contiguous text/graphic line box.
 */
export function detectInkBlockAtPoint(
  canvas: HTMLCanvasElement | null,
  pageWidth: number,
  pageHeight: number,
  clickDomX: number,
  clickDomY: number
): { domX: number; domY: number; domWidth: number; domHeight: number; fontSize: number } | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0 || pageWidth <= 0 || pageHeight <= 0) {
    return null;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pxPerPt = canvas.width / pageWidth;
  const pyPerPt = canvas.height / pageHeight;
  const clickPx = Math.floor(clickDomX * pxPerPt);
  const clickPy = Math.floor(clickDomY * pyPerPt);

  // Estimate local background brightness from points around the click
  let bgLum = 255;
  try {
    const bgSamples: number[] = [];
    for (const dy of [-14, 14]) {
      for (const dx of [-20, 0, 20]) {
        const sx = Math.max(0, Math.min(canvas.width - 1, Math.floor((clickDomX + dx) * pxPerPt)));
        const sy = Math.max(0, Math.min(canvas.height - 1, Math.floor((clickDomY + dy) * pyPerPt)));
        const d = ctx.getImageData(sx, sy, 1, 1).data;
        bgSamples.push((d[0] + d[1] + d[2]) / 3);
      }
    }
    bgSamples.sort((a, b) => b - a);
    bgLum = bgSamples[0] || 255;
  } catch (_) {
    return null;
  }

  const isInk = (px: number, py: number): boolean => {
    if (px < 0 || px >= canvas.width || py < 0 || py >= canvas.height) return false;
    const d = ctx.getImageData(px, py, 1, 1).data;
    const lum = (d[0] + d[1] + d[2]) / 3;
    return lum < bgLum - 28;
  };

  // Helper to detect a true continuous horizontal border line across +/- 65pt
  const isHorizontalBorderRow = (py: number): boolean => {
    const x1 = Math.max(0, Math.floor((clickDomX - 65) * pxPerPt));
    const x2 = Math.min(canvas.width - 1, Math.ceil((clickDomX + 65) * pxPerPt));
    const step = Math.max(1, Math.floor((x2 - x1) / 48));
    let tot = 0;
    let hits = 0;
    for (let px = x1; px <= x2; px += step) {
      tot++;
      if (isInk(px, py)) hits++;
    }
    return tot > 0 && hits / tot >= 0.92;
  };

  // 1. Check if there is non-border ink within +/- 5pt of the click
  let seedPy = -1;
  const seedRadiusX = Math.max(2, Math.ceil(5 * pxPerPt));
  const seedRadiusY = Math.max(2, Math.ceil(5 * pyPerPt));
  let bestDist = Infinity;

  for (let dy = -seedRadiusY; dy <= seedRadiusY; dy++) {
    const testPy = clickPy + dy;
    if (isHorizontalBorderRow(testPy)) continue;
    for (let dx = -seedRadiusX; dx <= seedRadiusX; dx++) {
      if (isInk(clickPx + dx, testPy)) {
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          seedPy = testPy;
        }
      }
    }
  }

  if (seedPy === -1) {
    return null;
  }

  // 2. Find vertical bounds of the clicked line inside +/- 26pt horizontal window
  const winLeftPx = Math.max(0, Math.floor((clickDomX - 26) * pxPerPt));
  const winRightPx = Math.min(canvas.width - 1, Math.ceil((clickDomX + 26) * pxPerPt));
  const rowHasInk = (py: number): boolean => {
    if (isHorizontalBorderRow(py)) return false;
    const step = Math.max(1, Math.floor(pxPerPt * 0.7));
    for (let px = winLeftPx; px <= winRightPx; px += step) {
      if (isInk(px, py)) return true;
    }
    return false;
  };

  const maxVertScanPx = Math.ceil(28 * pyPerPt);
  const blankRowTol = Math.max(2, Math.ceil(2.2 * pyPerPt));

  let topPy = seedPy;
  let emptyUp = 0;
  for (let py = seedPy - 1; py >= Math.max(0, seedPy - maxVertScanPx); py--) {
    if (isHorizontalBorderRow(py)) break;
    if (rowHasInk(py)) {
      topPy = py;
      emptyUp = 0;
    } else {
      emptyUp++;
      if (emptyUp >= blankRowTol) break;
    }
  }

  let botPy = seedPy;
  let emptyDown = 0;
  for (let py = seedPy + 1; py <= Math.min(canvas.height - 1, seedPy + maxVertScanPx); py++) {
    if (isHorizontalBorderRow(py)) break;
    if (rowHasInk(py)) {
      botPy = py;
      emptyDown = 0;
    } else {
      emptyDown++;
      if (emptyDown >= blankRowTol) break;
    }
  }

  const heightPt = (botPy - topPy + 1) / pyPerPt;
  if (heightPt < 3.5 || heightPt > 34) {
    return null;
  }

  // 3. Scan horizontally within [topPy..botPy] to capture the whole phrase/footer line
  const isVerticalBorderCol = (px: number): boolean => {
    const extTop = Math.max(0, Math.floor(topPy - 8 * pyPerPt));
    const extBot = Math.min(canvas.height - 1, Math.ceil(botPy + 8 * pyPerPt));
    let aboveHits = 0, aboveTot = 0;
    let belowHits = 0, belowTot = 0;
    const step = Math.max(1, Math.floor(pyPerPt));
    for (let py = extTop; py < topPy - 1; py += step) {
      aboveTot++;
      if (isInk(px, py)) aboveHits++;
    }
    for (let py = botPy + 2; py <= extBot; py += step) {
      belowTot++;
      if (isInk(px, py)) belowHits++;
    }
    const aboveCov = aboveTot > 0 ? aboveHits / aboveTot : 0;
    const belowCov = belowTot > 0 ? belowHits / belowTot : 0;
    return aboveCov >= 0.72 || belowCov >= 0.72;
  };

  const colHasInk = (px: number): boolean => {
    for (let py = topPy; py <= botPy; py++) {
      if (isInk(px, py)) return true;
    }
    return false;
  };

  const maxHorizScanPx = Math.ceil(220 * pxPerPt);
  const wordGapTolPx = Math.max(6, Math.ceil(Math.max(9, heightPt * 1.1) * pxPerPt));

  let leftPx = clickPx;
  let emptyLeft = 0;
  for (let px = clickPx; px >= Math.max(0, clickPx - maxHorizScanPx); px--) {
    if (isVerticalBorderCol(px)) break;
    if (colHasInk(px)) {
      leftPx = px;
      emptyLeft = 0;
    } else {
      emptyLeft++;
      if (emptyLeft >= wordGapTolPx) break;
    }
  }

  let rightPx = clickPx;
  let emptyRight = 0;
  for (let px = clickPx; px <= Math.min(canvas.width - 1, clickPx + maxHorizScanPx); px++) {
    if (isVerticalBorderCol(px)) break;
    if (colHasInk(px)) {
      rightPx = px;
      emptyRight = 0;
    } else {
      emptyRight++;
      if (emptyRight >= wordGapTolPx) break;
    }
  }

  const domX = Math.max(0, leftPx / pxPerPt - 1.5);
  const domY = Math.max(0, topPy / pyPerPt - 1);
  const domWidth = Math.min(pageWidth - domX, (rightPx - leftPx + 1) / pxPerPt + 3);
  const domHeight = Math.min(pageHeight - domY, heightPt + 2);

  if (domWidth < 6 || domWidth > 360) {
    return null;
  }

  const fontSize = Math.max(7, Math.round(heightPt * 1.15 * 10) / 10);

  return {
    domX,
    domY,
    domWidth,
    domHeight,
    fontSize,
  };
}

export function hasUnicodeChars(str: string): boolean {
  return /[^\u0000-\u00FF]/.test(str);
}

// Cluster raw fragmented glyphs and tokens into clean, readable lines/cells
function clusterPageTextItems(
  rawItems: any[],
  stylesMap: Record<string, any>,
  resolvedFontNames: Record<string, string>,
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
    fontId: string;
    resolvedFontName: string;
    styleFamilyHint: string;
    ascent: number;
    family: 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati';
    isBold: boolean;
    isItalic: boolean;
  }

  const parsedItems: ParsedRawItem[] = [];

  for (const item of rawItems) {
    if (!('str' in item) || !item.str || item.str.trim() === '') continue;
    const transform = item.transform; // [scaleX, skewY, skewX, scaleY, transX, transY]
    const pdfX = transform[4];
    const pdfY = transform[5];
    // Vertical scale represents font height accurately even on condensed fonts
    const scaleY = Math.hypot(transform[2], transform[3]);
    const scaleX = Math.hypot(transform[0], transform[1]);
    const fontSize = scaleY > 0 ? scaleY : scaleX;

    const pdfWidth = item.width || fontSize * 0.6 * item.str.length;
    const pdfHeight = item.height || fontSize;

    const fontId = item.fontName || '';
    const styleObj = stylesMap?.[fontId] || {};
    const rawCommonName = resolvedFontNames[fontId] || '';
    const cleanName = cleanSubsetFontName(rawCommonName) || fontId;
    const styleHint = styleObj.fontFamily || '';
    const ascent =
      typeof styleObj.ascent === 'number' && !isNaN(styleObj.ascent)
        ? Math.max(0.72, Math.min(0.92, styleObj.ascent))
        : 0.85;

    const detected = detectFontStyle(cleanName, item.str, styleHint);

    parsedItems.push({
      str: item.str,
      pdfX,
      pdfY,
      pdfWidth,
      pdfHeight,
      fontSize,
      fontId,
      resolvedFontName: cleanName,
      styleFamilyHint: styleHint,
      ascent,
      family: detected.family,
      isBold: detected.isBold,
      isItalic: detected.isItalic,
    });
  }

  // Sort items from top of page to bottom (pdfY descending), then left to right (pdfX ascending)
  parsedItems.sort((a, b) => {
    if (Math.abs(a.pdfY - b.pdfY) > 2.5) {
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
      const verticalTolerance = Math.max(item.fontSize, avgFontSize) * 0.35;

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

      const trimmedText = mergedText.trim();
      const leadSpaces = first.str.length - first.str.trimStart().length;
      const leadOffset =
        first.str.length > 0 && leadSpaces > 0
          ? first.pdfWidth * (leadSpaces / first.str.length)
          : 0;
      const trailTrimmedLen = last.str.trimEnd().length;
      const effectiveLastWidth =
        last.str.length > 0 && trailTrimmedLen > 0
          ? last.pdfWidth * (trailTrimmedLen / last.str.length)
          : last.pdfWidth;

      const clusterPdfX = first.pdfX + leadOffset;
      const clusterPdfY = first.pdfY;
      const clusterPdfWidth = Math.max(
        last.pdfX + effectiveLastWidth - clusterPdfX,
        8
      );
      const dominantFontSize = Math.max(
        ...currentCluster.map((c) => c.fontSize)
      );
      const dominantFontName = first.resolvedFontName;
      const dominantAscent = first.ascent;
      const descentRatio = getDescenderRatio(trimmedText);

      const style = detectFontStyle(
        dominantFontName,
        trimmedText,
        first.styleFamilyHint
      );

      const [domX, domBaselineY] = viewport.convertToViewportPoint(
        clusterPdfX,
        clusterPdfY
      );
      const domY = domBaselineY - dominantFontSize * dominantAscent;
      const domWidth = clusterPdfWidth;
      const domHeight = dominantFontSize * (dominantAscent + descentRatio);

      resultItems.push({
        id: `p${pageNum}-line-${clusterCounter}`,
        pageNumber: pageNum,
        originalText: trimmedText,
        currentText: trimmedText,
        pdfX: clusterPdfX,
        pdfY: clusterPdfY,
        pdfWidth: clusterPdfWidth,
        pdfHeight: dominantFontSize,
        domX,
        domY,
        domBaselineY,
        domWidth,
        domHeight,
        rawFontName: dominantFontName,
        matchedFamily: style.family,
        fontSize: Math.round(dominantFontSize * 10) / 10,
        isBold: style.isBold,
        isItalic: style.isItalic,
        color: '#000000',
        bgColor: '#FFFFFF',
        ascentRatio: dominantAscent,
        descentRatio,
        offsetX: 0,
        offsetY: 0,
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
        // Keep maxGap tight (1.05 * fontSize) so adjacent table columns never merge across vertical borders
        const maxGapAllowed = Math.max(prev.fontSize, item.fontSize) * 1.05;
        const sameStyle =
          prev.family === item.family &&
          prev.isBold === item.isBold &&
          prev.isItalic === item.isItalic &&
          Math.abs(prev.fontSize - item.fontSize) <= 1.5;

        if (gap <= maxGapAllowed && sameStyle) {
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

    // Populate commonObjs font dictionary so we can read real font names (e.g. Arial-BoldMT)
    try {
      await page.getOperatorList();
    } catch (_) {
      // ignore if operator list cannot be fetched
    }

    const textContent = await page.getTextContent();
    const stylesMap = (textContent.styles || {}) as Record<string, any>;
    const resolvedFontNames: Record<string, string> = {};

    for (const fontId of Object.keys(stylesMap)) {
      try {
        if (page.commonObjs.has(fontId)) {
          const fontObj = page.commonObjs.get(fontId) as any;
          if (fontObj?.name) {
            resolvedFontNames[fontId] = fontObj.name;
          }
        }
      } catch (_) {
        // fallback to style family hint
      }
    }

    const clusteredItems = clusterPageTextItems(
      textContent.items as any[],
      stylesMap,
      resolvedFontNames,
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

  // Ensure cached PDF.js doc is available for border-safe boundary analysis
  let pdfDocJs = cachedPdfDoc;
  if (!pdfDocJs || cachedBuffer !== originalArrayBuffer) {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(originalArrayBuffer.slice(0)),
      password: password || undefined,
    });
    pdfDocJs = await loadingTask.promise;
    cachedPdfDoc = pdfDocJs;
    cachedBuffer = originalArrayBuffer;
  }

  // Compute border-safe erase bounds & preserved border lines on any items missing them
  const resolvedItems: ExtractedTextItem[] = [...editedItems];
  const pagesNeedingBounds = new Set<number>();
  for (const item of resolvedItems) {
    if ((item.isEdited || item.isDeleted) && (!item.eraseBounds || !item.preservedBorders)) {
      pagesNeedingBounds.add(item.pageNumber);
    }
  }

  if (pagesNeedingBounds.size > 0) {
    for (const pageNum of pagesNeedingBounds) {
      const page = await pdfDocJs.getPage(pageNum);
      const unscaledViewport = page.getViewport({ scale: 1.0 });
      const scanScale = 2.0;
      const scaledViewport = page.getViewport({ scale: scanScale });

      const scanCanvas = document.createElement('canvas');
      scanCanvas.width = scaledViewport.width;
      scanCanvas.height = scaledViewport.height;
      const ctx = scanCanvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, scanCanvas.width, scanCanvas.height);
        await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;

        for (let i = 0; i < resolvedItems.length; i++) {
          const it = resolvedItems[i];
          if (it.pageNumber === pageNum && (it.isEdited || it.isDeleted)) {
            const bounds =
              it.eraseBounds ||
              computeBorderSafeEraseBounds(
                scanCanvas,
                unscaledViewport.width,
                unscaledViewport.height,
                it,
                it.bgColor
              );
            const preservedBorders =
              it.preservedBorders ||
              detectPreservedBorders(
                scanCanvas,
                unscaledViewport.width,
                unscaledViewport.height,
                bounds,
                it.bgColor
              );
            resolvedItems[i] = { ...it, eraseBounds: bounds, preservedBorders };
          }
        }
      }
    }
  }

  // Check if any edited text contains Unicode/Gujarati characters
  const containsUnicode = resolvedItems.some(
    (item) =>
      item.isEdited &&
      !item.isDeleted &&
      hasUnicodeChars(item.currentText)
  );

  // If standard ASCII/Latin and document is NOT password-protected, try native vector edit
  if (!containsUnicode && !password) {
    try {
      const pdfDoc = await PDFDocument.load(originalArrayBuffer.slice(0), {
        ignoreEncryption: false,
      });
      const fonts = await loadFonts(pdfDoc);

      for (const item of resolvedItems) {
        if (!item.isEdited && !item.isDeleted) continue;

        const page = pdfDoc.getPage(item.pageNumber - 1);
        const { width: pageWidth, height: pageHeight } = page.getSize();

        const bounds =
          item.eraseBounds ||
          computeBorderSafeEraseBounds(null, pageWidth, pageHeight, item, item.bgColor);

        const { r: bgR, g: bgG, b: bgB } = hexToRgb(item.bgColor || '#FFFFFF');
        page.drawRectangle({
          x: Math.max(0, bounds.pdfX),
          y: Math.max(0, bounds.pdfY),
          width: Math.min(pageWidth - Math.max(0, bounds.pdfX), bounds.pdfWidth),
          height: Math.min(pageHeight - Math.max(0, bounds.pdfY), bounds.pdfHeight),
          color: rgb(bgR, bgG, bgB),
        });

        // Restore any table borders that crossed the erase mask
        if (item.preservedBorders && item.preservedBorders.length > 0) {
          for (const border of item.preservedBorders) {
            const { r: bR, g: bG, b: bB } = hexToRgb(border.color);
            page.drawRectangle({
              x: Math.max(0, border.pdfX),
              y: Math.max(0, border.pdfY),
              width: Math.min(pageWidth - Math.max(0, border.pdfX), border.pdfWidth),
              height: Math.min(pageHeight - Math.max(0, border.pdfY), border.pdfHeight),
              color: rgb(bR, bG, bB),
            });
          }
        }

        if (!item.isDeleted && item.currentText.trim().length > 0) {
          const font = resolveFont(
            fonts,
            item.matchedFamily,
            item.isBold,
            item.isItalic
          );
          const { r, g, b } = hexToRgb(item.color || '#000000');

          const textX = item.pdfX + (item.offsetX || 0);
          const textY = item.pdfY - (item.offsetY || 0);

          page.drawText(item.currentText, {
            x: textX,
            y: textY,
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

  // Universal Fallback: High-res Canvas Reconstitution (supports Unicode, Gujarati & encrypted PDFs)
  const numPages = pdfDocJs.numPages;
  const newDoc = await PDFDocument.create();

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDocJs.getPage(pageNum);
    const unscaledViewport = page.getViewport({ scale: 1.0 });
    const renderScale = 2.5; // High 2.5x print resolution
    const scaledViewport = page.getViewport({ scale: renderScale });

    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = scaledViewport.width;
    offscreenCanvas.height = scaledViewport.height;

    const ctx = offscreenCanvas.getContext('2d', { alpha: false });
    if (!ctx) continue;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);

    await page.render({
      canvasContext: ctx,
      viewport: scaledViewport,
    }).promise;

    const pageEdits = resolvedItems.filter(
      (i) => i.pageNumber === pageNum && (i.isEdited || i.isDeleted)
    );

    for (const item of pageEdits) {
      const bounds =
        item.eraseBounds ||
        computeBorderSafeEraseBounds(
          offscreenCanvas,
          unscaledViewport.width,
          unscaledViewport.height,
          item,
          item.bgColor
        );

      const borders =
        item.preservedBorders ||
        detectPreservedBorders(
          offscreenCanvas,
          unscaledViewport.width,
          unscaledViewport.height,
          bounds,
          item.bgColor
        );

      // 1. Fill border-safe mask with exact background color
      ctx.fillStyle = item.bgColor || '#FFFFFF';
      ctx.fillRect(
        bounds.domX * renderScale,
        bounds.domY * renderScale,
        bounds.domWidth * renderScale,
        bounds.domHeight * renderScale
      );

      // 2. Restore any structural table borders that intersected the mask
      for (const border of borders) {
        ctx.fillStyle = border.color;
        ctx.fillRect(
          border.domX * renderScale,
          border.domY * renderScale,
          border.domWidth * renderScale,
          border.domHeight * renderScale
        );
      }

      // 2. Draw replacement text aligned to exact baseline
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
            : '"Helvetica Neue", Helvetica, Arial, sans-serif';

        ctx.font = `${fontStyle}${fontWeight}${fontSizePx}px ${fontFamily}`;
        ctx.textBaseline = 'alphabetic';

        const baselineY =
          (item.domBaselineY ?? item.domY + item.fontSize) + (item.offsetY || 0);
        const textX = item.domX + (item.offsetX || 0);
        ctx.fillText(item.currentText, textX * renderScale, baselineY * renderScale);
      }
    }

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
