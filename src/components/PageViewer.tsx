import React, { useRef, useEffect, useState } from 'react';
import { ExtractedTextItem, PageInfo } from '../types/pdf';
import {
  renderPageToCanvas,
  RenderTaskController,
  sampleBackgroundColor,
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeTaskRef = useRef<RenderTaskController | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  // Drag-to-Draw Custom Box Area state
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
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

  // Handle Drag-to-Draw Custom Box Area
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeMode !== 'draw') return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const startX = e.clientX - rect.left;
    const startY = e.clientY - rect.top;
    setIsDrawing(true);
    setDrawStart({ x: startX, y: startY });
    setCurrentBox({ x: startX, y: startY, width: 0, height: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawing || !drawStart || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const currentX = Math.max(0, Math.min(e.clientX - rect.left, pageWidth));
    const currentY = Math.max(0, Math.min(e.clientY - rect.top, pageHeight));

    const x = Math.min(drawStart.x, currentX);
    const y = Math.min(drawStart.y, currentY);
    const width = Math.abs(currentX - drawStart.x);
    const height = Math.abs(currentY - drawStart.y);

    setCurrentBox({ x, y, width, height });
  };

  const handleMouseUp = () => {
    if (!isDrawing || !currentBox) {
      setIsDrawing(false);
      setDrawStart(null);
      setCurrentBox(null);
      return;
    }

    setIsDrawing(false);
    setDrawStart(null);

    if (currentBox.width > 12 && currentBox.height > 10) {
      const domX = currentBox.x / zoom;
      const domY = currentBox.y / zoom;
      const domWidth = currentBox.width / zoom;
      const domHeight = currentBox.height / zoom;

      const pdfX = domX;
      const pdfY = pageInfo.height - domY - domHeight;
      const calculatedFontSize = Math.max(8, Math.round(domHeight * 0.75 * 10) / 10);

      // Auto-sample the card background under/around this drawn box
      const sampledBg = sampleBackgroundColor(
        canvasRef.current,
        domX,
        domY,
        domWidth,
        domHeight,
        zoom
      );

      const newItem: ExtractedTextItem = {
        id: `p${currentPage}-custom-${Date.now()}`,
        pageNumber: currentPage,
        originalText: '',
        currentText: '',
        pdfX,
        pdfY,
        pdfWidth: domWidth,
        pdfHeight: domHeight,
        domX,
        domY,
        domWidth,
        domHeight,
        rawFontName: 'Helvetica',
        matchedFamily: 'Helvetica',
        fontSize: calculatedFontSize,
        isBold: false,
        isItalic: false,
        color: '#000000',
        bgColor: sampledBg || '#FFFFFF',
        isEdited: true,
        isCustomArea: true,
      };

      onAddCustomArea(newItem);
    }
    setCurrentBox(null);
  };

  const handleItemClick = (item: ExtractedTextItem) => {
    // If background color hasn't been explicitly customized yet, auto-sample from canvas
    if (!item.bgColor || item.bgColor === '#FFFFFF') {
      const sampled = sampleBackgroundColor(
        canvasRef.current,
        item.domX,
        item.domY,
        item.domWidth,
        item.domHeight,
        zoom
      );
      if (sampled && sampled !== '#FFFFFF') {
        item = { ...item, bgColor: sampled };
      }
    }
    onSelectTextItem(item);
  };

  return (
    <div className="relative flex justify-center p-4 md:p-8 overflow-auto min-h-[calc(100vh-65px)]">
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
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

            return (
              <div
                key={item.id}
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
                  left: `${item.domX * zoom}px`,
                  top: `${item.domY * zoom}px`,
                  minWidth: `${Math.max(item.domWidth * zoom, 16)}px`,
                  minHeight: `${item.domHeight * zoom}px`,
                }}
                className={`group transition-all duration-75 rounded flex items-center ${
                  activeMode === 'draw'
                    ? 'pointer-events-none'
                    : 'cursor-pointer'
                } ${
                  isEdited
                    ? 'z-20 ring-2 ring-indigo-500 shadow-md'
                    : isHovered
                    ? 'z-15 bg-indigo-500/25 ring-2 ring-indigo-500 shadow-md'
                    : 'hover:bg-indigo-500/15'
                }`}
                title={`Click to edit:\n"${item.currentText || item.originalText}"\nFont: ${item.matchedFamily} ${item.fontSize}pt`}
              >
                {/* Visual Background Mask & Replacement Display */}
                {isEdited && (
                  <div
                    className="absolute inset-0 flex items-center px-1 rounded shadow-sm overflow-visible"
                    style={{
                      backgroundColor: isDeleted ? '#FFFFFF' : item.bgColor || '#FFFFFF',
                      fontFamily: cssFontFamily,
                      fontSize: `${item.fontSize * zoom}px`,
                      fontWeight: item.isBold ? 700 : 400,
                      fontStyle: item.isItalic ? 'italic' : 'normal',
                      color: isDeleted ? '#ef4444' : item.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isDeleted ? (
                      <span className="line-through text-red-500 text-[10px] italic">
                        [Erased]
                      </span>
                    ) : (
                      item.currentText
                    )}
                  </div>
                )}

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
                    </span>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
