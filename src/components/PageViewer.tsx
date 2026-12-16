import React, { useRef, useEffect, useState } from 'react';
import { ExtractedTextItem, PageInfo } from '../types/pdf';
import {
  renderPageToCanvas,
  RenderTaskController,
  sampleBackgroundColor,
  computeBorderSafeEraseBounds,
  detectPreservedBorders,
  detectInkBlockAtPoint,
} from '../utils/pdfProcessor';
import { Edit3, CheckCircle2 } from 'lucide-react';

interface PageViewerProps {
  arrayBuffer: ArrayBuffer | null;
  currentPage: number;
  pageInfo: PageInfo | undefined;
  textItems: ExtractedTextItem[];
  zoom: number;
  password?: string;
  activeMode: 'select' | 'draw';
  onSelectTextItem: (item: ExtractedTextItem) => void;
  onAddCustomArea: (item: ExtractedTextItem) => void;
  onNonTextClick?: () => void;
}

export const PageViewer: React.FC<PageViewerProps> = ({
  arrayBuffer,
  currentPage,
  pageInfo,
  textItems,
  zoom,
  password,
  activeMode,
  onSelectTextItem,
  onAddCustomArea,
  onNonTextClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeTaskRef = useRef<RenderTaskController | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  // Drag-to-Draw Custom Box Area state + refs (refs prevent listener re-registration mid-drag)
  const [isDrawing, setIsDrawing] = useState(false);
  const drawStartRef = useRef<{ x: number; y: number } | null>(null);
  const latestBoxRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [currentBox, setCurrentBox] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // Render PDF page to canvas whenever page, zoom, or password changes
  useEffect(() => {
    if (!arrayBuffer || !canvasRef.current) return;

    if (activeTaskRef.current) {
      activeTaskRef.current.cancel();
      activeTaskRef.current = null;
    }

    setIsRendering(true);

    const task = renderPageToCanvas(
      arrayBuffer,
      currentPage,
      canvasRef.current,
      zoom,
      password
    );
    activeTaskRef.current = task;

    task.promise
      .catch((err) => {
        if (err?.name !== 'RenderingCancelledException') {
          console.error('Canvas render error:', err);
        }
      })
      .finally(() => {
        if (activeTaskRef.current === task) {
          setIsRendering(false);
        }
      });

    return () => {
      task.cancel();
    };
  }, [arrayBuffer, currentPage, zoom, password]);

  if (!arrayBuffer || !pageInfo) {
    return null;
  }

  const pageTextItems = textItems.filter((i) => i.pageNumber === currentPage);
  const pageWidth = pageInfo.width * zoom;
  const pageHeight = pageInfo.height * zoom;

  // Helper to build and open a custom box edit item
  const createCustomAreaItem = (
    domX: number,
    domY: number,
    domWidth: number,
    domHeight: number,
    defaultFontSize?: number
  ) => {
    if (!pageInfo) return;

    const pdfX = domX;
    const pdfY = pageInfo.height - domY - domHeight;

    // Inherit styling only when overlapping a horizontal text line that covers meaningful area
    const overlappingItem = pageTextItems.find((it) => {
      if (it.isCustomArea) return false;
      const overlapX =
        Math.min(domX + domWidth, it.domX + it.domWidth) - Math.max(domX, it.domX);
      const overlapY =
        Math.min(domY + domHeight, it.domY + it.domHeight) - Math.max(domY, it.domY);
      const boxArea = domWidth * domHeight;
      const overlapArea = Math.max(0, overlapX) * Math.max(0, overlapY);
      return overlapX > 8 && overlapY > 4 && overlapArea >= boxArea * 0.25;
    });

    const calculatedFontSize = overlappingItem
      ? overlappingItem.fontSize
      : defaultFontSize ?? Math.max(8, Math.round(domHeight * 0.72 * 10) / 10);
    const textDomX = overlappingItem ? overlappingItem.domX : domX;
    const textPdfX = overlappingItem ? overlappingItem.pdfX : pdfX;
    const textPdfY = overlappingItem
      ? overlappingItem.pdfY
      : pageInfo.height - (domY + calculatedFontSize * 0.85);
    const domBaselineY = overlappingItem
      ? overlappingItem.domBaselineY
      : domY + calculatedFontSize * 0.85;

    const sampledBg = sampleBackgroundColor(
      canvasRef.current,
      domX,
      domY,
      domWidth,
      domHeight,
      zoom
    );

    const boxBounds = {
      pdfX,
      pdfY,
      pdfWidth: domWidth,
      pdfHeight: domHeight,
      domX,
      domY,
      domWidth,
      domHeight,
    };

    const preservedBorders = detectPreservedBorders(
      canvasRef.current,
      pageInfo.width,
      pageInfo.height,
      boxBounds,
      sampledBg || '#FFFFFF'
    );

    const newItem: ExtractedTextItem = {
      id: `p${currentPage}-custom-${Date.now()}`,
      pageNumber: currentPage,
      originalText: overlappingItem ? overlappingItem.originalText : '',
      currentText: overlappingItem ? overlappingItem.currentText : '',
      pdfX: textPdfX,
      pdfY: textPdfY,
      pdfWidth: domWidth,
      pdfHeight: domHeight,
      domX: textDomX,
      domY,
      domBaselineY,
      domWidth,
      domHeight,
      rawFontName: overlappingItem ? overlappingItem.rawFontName : 'Helvetica',
      matchedFamily: overlappingItem ? overlappingItem.matchedFamily : 'Helvetica',
      fontSize: calculatedFontSize,
      isBold: overlappingItem ? overlappingItem.isBold : false,
      isItalic: overlappingItem ? overlappingItem.isItalic : false,
      color: overlappingItem ? overlappingItem.color : '#000000',
      bgColor: sampledBg || '#FFFFFF',
      ascentRatio: overlappingItem?.ascentRatio ?? 0.85,
      descentRatio: overlappingItem?.descentRatio ?? 0.15,
      offsetX: 0,
      offsetY: 0,
      eraseBounds: boxBounds,
      preservedBorders,
      isEdited: true,
      isCustomArea: true,
    };

    onAddCustomArea(newItem);
  };

  // Handle Drag-to-Draw Custom Box Area AND smart single-click on image/graphic text
  const finalizeDrawBox = (box: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null) => {
    setIsDrawing(false);
    drawStartRef.current = null;
    latestBoxRef.current = null;
    setCurrentBox(null);

    if (!box || !pageInfo) return;

    if (box.width <= 12 || box.height <= 10) {
      // Single click on non-text area: auto-detect contiguous ink block (e.g. Aadhaar footer image text)
      const clickDomX = box.x / zoom;
      const clickDomY = box.y / zoom;
      const inkBlock = detectInkBlockAtPoint(
        canvasRef.current,
        pageInfo.width,
        pageInfo.height,
        clickDomX,
        clickDomY
      );
      if (inkBlock) {
        createCustomAreaItem(
          inkBlock.domX,
          inkBlock.domY,
          inkBlock.domWidth,
          inkBlock.domHeight,
          inkBlock.fontSize
        );
        return;
      }
      if (activeMode === 'select') {
        onNonTextClick?.();
      }
      return;
    }

    createCustomAreaItem(
      box.x / zoom,
      box.y / zoom,
      box.width / zoom,
      box.height / zoom
    );
  };

  useEffect(() => {
    if (!isDrawing || !pageInfo) return;

    const pWidth = pageInfo.width * zoom;
    const pHeight = pageInfo.height * zoom;

    const handleWindowMove = (e: MouseEvent) => {
      const start = drawStartRef.current;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || !start) return;
      const currentX = Math.max(0, Math.min(e.clientX - rect.left, pWidth));
      const currentY = Math.max(0, Math.min(e.clientY - rect.top, pHeight));
      const x = Math.min(start.x, currentX);
      const y = Math.min(start.y, currentY);
      const width = Math.abs(currentX - start.x);
      const height = Math.abs(currentY - start.y);
      const box = { x, y, width, height };
      latestBoxRef.current = box;
      setCurrentBox(box);
    };

    const handleWindowUp = () => {
      finalizeDrawBox(latestBoxRef.current);
    };

    window.addEventListener('mousemove', handleWindowMove);
    window.addEventListener('mouseup', handleWindowUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMove);
      window.removeEventListener('mouseup', handleWindowUp);
    };
  }, [isDrawing, zoom, pageInfo]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const startX = e.clientX - rect.left;
    const startY = e.clientY - rect.top;
    const startPt = { x: startX, y: startY };
    const initBox = { x: startX, y: startY, width: 0, height: 0 };
    drawStartRef.current = startPt;
    latestBoxRef.current = initBox;
    setIsDrawing(true);
    setCurrentBox(initBox);
  };

  const handleItemClick = (item: ExtractedTextItem) => {
    let enriched = item;

    if (!item.isEdited || !item.bgColor || item.bgColor === '#FFFFFF') {
      const sampled = sampleBackgroundColor(
        canvasRef.current,
        item.domX,
        item.domY,
        item.domWidth,
        item.domHeight,
        zoom
      );
      if (sampled) {
        enriched = { ...enriched, bgColor: sampled };
      }
    }

    if (!enriched.eraseBounds) {
      const safeBounds = computeBorderSafeEraseBounds(
        canvasRef.current,
        pageInfo.width,
        pageInfo.height,
        enriched,
        enriched.bgColor
      );
      enriched = { ...enriched, eraseBounds: safeBounds };
    }

    if (!enriched.preservedBorders && enriched.eraseBounds) {
      const preservedBorders = detectPreservedBorders(
        canvasRef.current,
        pageInfo.width,
        pageInfo.height,
        enriched.eraseBounds,
        enriched.bgColor
      );
      enriched = { ...enriched, preservedBorders };
    }

    onSelectTextItem(enriched);
  };

  return (
    <div className="relative flex justify-center p-4 md:p-8 overflow-auto min-h-[calc(100vh-65px)]">
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        className={`relative bg-white rounded-lg shadow-2xl transition-all select-none border border-slate-700/60 ${
          activeMode === 'draw' ? 'cursor-crosshair' : 'cursor-default'
        }`}
        style={{
          width: `${pageWidth}px`,
          height: `${pageHeight}px`,
        }}
      >
        {/* Crisp Retina Canvas Layer */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 pointer-events-none rounded-lg"
          style={{ width: `${pageWidth}px`, height: `${pageHeight}px` }}
        />

        {/* Loading Spinner */}
        {isRendering && (
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center rounded-lg z-30">
            <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-xs text-slate-200 shadow-xl">
              <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
              <span>Rendering HD Page {currentPage}...</span>
            </div>
          </div>
        )}

        {/* Drawing Box Indicator (when in Drag-to-Draw mode) */}
        {currentBox && (
          <div
            className="absolute border-2 border-dashed border-indigo-500 bg-indigo-500/20 rounded pointer-events-none z-30"
            style={{
              left: `${currentBox.x}px`,
              top: `${currentBox.y}px`,
              width: `${currentBox.width}px`,
              height: `${currentBox.height}px`,
            }}
          >
            <span className="absolute -top-5 left-0 bg-indigo-600 text-white text-[9px] font-semibold px-1 rounded shadow">
              Release to Replace Area
            </span>
          </div>
        )}

        {/* Clustered Line Text Overlays */}
        <div className="absolute inset-0 z-10">
          {pageTextItems.map((item) => {
            const isHovered = hoveredItemId === item.id;
            const isEdited = item.isEdited;
            const isDeleted = item.isDeleted;

            const cssFontFamily =
              item.matchedFamily === 'Gujarati'
                ? '"Noto Sans Gujarati", "Gujarati Sangam MN", Shruti, "Mukta Vaani", sans-serif'
                : item.matchedFamily === 'TimesRoman'
                ? '"Times New Roman", Times, Georgia, serif'
                : item.matchedFamily === 'Courier'
                ? '"Courier New", Courier, monospace'
                : '"Helvetica Neue", Helvetica, Arial, sans-serif';

            const maskBounds = item.eraseBounds || {
              domX: item.domX,
              domY: item.domY,
              domWidth: Math.max(item.domWidth, 12),
              domHeight: item.domHeight,
            };

            const baselineY = item.domBaselineY ?? item.domY + item.fontSize;
            const ascent = item.ascentRatio ?? 0.85;
            const textTopDomY = baselineY - item.fontSize * ascent + (item.offsetY || 0);
            const textLeftDomX = item.domX + (item.offsetX || 0);

            return (
              <React.Fragment key={item.id}>
                {/* Border-Safe Mask Layer + Baseline-Aligned Replacement Text */}
                {isEdited && (
                  <>
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeMode === 'select') {
                          handleItemClick(item);
                        }
                      }}
                      style={{
                        position: 'absolute',
                        left: `${maskBounds.domX * zoom}px`,
                        top: `${maskBounds.domY * zoom}px`,
                        width: `${maskBounds.domWidth * zoom}px`,
                        height: `${maskBounds.domHeight * zoom}px`,
                        backgroundColor: item.bgColor || '#FFFFFF',
                      }}
                      className={`z-[15] ${
                        activeMode === 'draw' ? 'pointer-events-none' : 'cursor-pointer'
                      }`}
                    />
                    {item.preservedBorders?.map((border, bIdx) => (
                      <div
                        key={`${item.id}-border-${bIdx}`}
                        style={{
                          position: 'absolute',
                          left: `${border.domX * zoom}px`,
                          top: `${border.domY * zoom}px`,
                          width: `${border.domWidth * zoom}px`,
                          height: `${border.domHeight * zoom}px`,
                          backgroundColor: border.color,
                        }}
                        className="z-[16] pointer-events-none"
                      />
                    ))}
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeMode === 'select') {
                          handleItemClick(item);
                        }
                      }}
                      style={{
                        position: 'absolute',
                        left: `${textLeftDomX * zoom}px`,
                        top: `${textTopDomY * zoom}px`,
                        fontFamily: cssFontFamily,
                        fontSize: `${item.fontSize * zoom}px`,
                        lineHeight: 1,
                        fontWeight: item.isBold ? 700 : 400,
                        fontStyle: item.isItalic ? 'italic' : 'normal',
                        color: isDeleted ? '#ef4444' : item.color,
                        whiteSpace: 'nowrap',
                      }}
                      className={`z-20 overflow-visible ${
                        activeMode === 'draw' ? 'pointer-events-none' : 'cursor-pointer'
                      }`}
                    >
                      {isDeleted ? (
                        <span className="line-through text-red-500 text-[10px] italic">
                          [Erased]
                        </span>
                      ) : (
                        item.currentText
                      )}
                    </div>
                  </>
                )}

                {/* Interactive Selection & Hover Hit-Box */}
                <div
                  onMouseDown={(e) => {
                    if (activeMode === 'select') {
                      e.stopPropagation();
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeMode === 'select') {
                      handleItemClick(item);
                    }
                  }}
                  onMouseEnter={() => setHoveredItemId(item.id)}
                  onMouseLeave={() => setHoveredItemId(null)}
                  style={{
                    position: 'absolute',
                    left: `${(isEdited ? maskBounds.domX : item.domX) * zoom}px`,
                    top: `${(isEdited ? maskBounds.domY : item.domY) * zoom}px`,
                    minWidth: `${Math.max((isEdited ? maskBounds.domWidth : item.domWidth) * zoom, 16)}px`,
                    minHeight: `${(isEdited ? maskBounds.domHeight : item.domHeight) * zoom}px`,
                  }}
                  className={`group transition-all duration-75 rounded flex items-center ${
                    activeMode === 'draw'
                      ? 'pointer-events-none'
                      : 'cursor-pointer'
                  } ${
                    isEdited
                      ? 'z-[25] ring-1 ring-indigo-500/80'
                      : isHovered
                      ? 'z-[15] bg-indigo-500/20 ring-2 ring-indigo-500 shadow-sm'
                      : 'hover:bg-indigo-500/10'
                  }`}
                  title={`Click to edit:\n"${item.currentText || item.originalText}"\nFont: ${item.rawFontName || item.matchedFamily} (${item.fontSize}pt${item.isBold ? ', Bold' : ''})`}
                >
                  {/* Edited Badge */}
                  {isEdited && (
                    <span className="absolute -top-3.5 -right-2 bg-indigo-600 text-white text-[9px] font-semibold px-1 py-0.2 rounded-full shadow flex items-center pointer-events-none">
                      <CheckCircle2 className="w-2.5 h-2.5 mr-0.5" /> Edited
                    </span>
                  )}

                  {/* Hover line styling badge */}
                  {isHovered && !isEdited && (
                    <span className="absolute -top-5 left-0 bg-slate-900/95 text-slate-100 border border-slate-700 text-[10px] px-2 py-0.5 rounded shadow-lg whitespace-nowrap pointer-events-none flex items-center space-x-1.5 z-30">
                      <Edit3 className="w-2.5 h-2.5 text-indigo-400" />
                      <span>
                        {item.matchedFamily} • {item.fontSize}pt
                        {item.isBold ? ' (Bold)' : ''}
                        {item.isItalic ? ' (Italic)' : ''}
                      </span>
                    </span>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
