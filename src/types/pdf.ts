export type FontCategory = 'sans-serif' | 'serif' | 'monospace' | 'gujarati';

export interface EraseBounds {
  pdfX: number;
  pdfY: number;
  pdfWidth: number;
  pdfHeight: number;
  domX: number;
  domY: number;
  domWidth: number;
  domHeight: number;
}

export interface PreservedBorderLine {
  orientation: 'horizontal' | 'vertical';
  domX: number;
  domY: number;
  domWidth: number;
  domHeight: number;
  pdfX: number;
  pdfY: number;
  pdfWidth: number;
  pdfHeight: number;
  color: string;
}

export interface ExtractedTextItem {
  id: string;
  pageNumber: number; // 1-indexed
  originalText: string;
  currentText: string;
  // Native PDF coordinates (points, origin bottom-left)
  pdfX: number;
  pdfY: number;
  pdfWidth: number;
  pdfHeight: number;
  // Screen/DOM coordinates relative to unscaled page viewport (pixels, origin top-left)
  domX: number;
  domY: number;
  domBaselineY: number;
  domWidth: number;
  domHeight: number;
  // Font & style properties
  rawFontName: string;
  matchedFamily: 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati';
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  color: string; // Hex color code for text (e.g. #000000)
  bgColor?: string; // Hex color code for background mask (e.g. #FFFFFF or sampled)
  ascentRatio?: number;
  descentRatio?: number;
  offsetX?: number;
  offsetY?: number;
  eraseBounds?: EraseBounds;
  preservedBorders?: PreservedBorderLine[];
  isEdited: boolean;
  isDeleted?: boolean;
  isCustomArea?: boolean;
}

export interface PageInfo {
  pageNumber: number;
  width: number; // native PDF points
  height: number;
  scale: number;
  rotation: number;
}

export interface PDFDocumentState {
  fileName: string;
  fileSize: number;
  arrayBuffer: ArrayBuffer | null;
  password?: string;
  numPages: number;
  currentPage: number;
  pagesInfo: PageInfo[];
  textItems: ExtractedTextItem[];
  zoom: number;
  isProcessing: boolean;
}
