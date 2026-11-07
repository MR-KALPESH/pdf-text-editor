import React, { useRef, useEffect, useState } from 'react';
import { ExtractedTextItem, PageInfo } from '../types/pdf';
import { renderPageToCanvas, RenderTaskController } from '../utils/pdfProcessor';
import { Edit3, CheckCircle2 } from 'lucide-react';

interface PageViewerProps {
  arrayBuffer: ArrayBuffer | null;
  currentPage: number;
  pageInfo: PageInfo | undefined;
  textItems: ExtractedTextItem[];
  zoom: number;
  password?: string;
  onSelectTextItem: (item: ExtractedTextItem) => void;
}

export const PageViewer: React.FC<PageViewerProps> = ({
  arrayBuffer,
  currentPage,
  pageInfo,
  textItems,
  zoom,
  password,
  onSelectTextItem,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeTaskRef = useRef<RenderTaskController | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  // Render PDF page to canvas whenever page or zoom changes
  useEffect(() => {
    if (!arrayBuffer || !canvasRef.current) return;

    // Cancel any previous in-flight render task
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
        // Ignore deliberate cancellation exceptions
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

  return (
    <div className="relative flex justify-center p-6 md:p-8 overflow-auto min-h-[calc(100vh-60px)]">
      <div
        className="relative bg-white rounded-lg shadow-2xl transition-all select-none border border-slate-700/50"
        style={{
          width: `${pageWidth}px`,
          height: `${pageHeight}px`,
        }}
      >
        {/* Rendered Canvas Layer */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 pointer-events-none rounded-lg"
          style={{ width: `${pageWidth}px`, height: `${pageHeight}px` }}
        />

        {/* Loading Spinner */}
        {isRendering && (
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center rounded-lg z-20">
            <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-xs text-slate-300 shadow-lg">
              <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
              <span>Rendering Page {currentPage}...</span>
            </div>
          </div>
        )}

        {/* Interactive Text Overlay Layer */}
        <div className="absolute inset-0 z-10">
          {pageTextItems.map((item) => {
            const isHovered = hoveredItemId === item.id;
            const isEdited = item.isEdited;
            const isDeleted = item.isDeleted;

            // Map font family to CSS
            const cssFontFamily =
              item.matchedFamily === 'TimesRoman'
                ? '"Times New Roman", Times, Georgia, serif'
                : item.matchedFamily === 'Courier'
                ? '"Courier New", Courier, monospace'
                : '"Helvetica Neue", Helvetica, Arial, sans-serif';

            return (
              <div
                key={item.id}
                onClick={() => onSelectTextItem(item)}
                onMouseEnter={() => setHoveredItemId(item.id)}
                onMouseLeave={() => setHoveredItemId(null)}
                style={{
                  position: 'absolute',
                  left: `${item.domX * zoom}px`,
                  top: `${item.domY * zoom}px`,
                  minWidth: `${Math.max(item.domWidth * zoom, 12)}px`,
                  minHeight: `${item.domHeight * zoom}px`,
                }}
                className={`group cursor-pointer transition-all duration-75 rounded flex items-center ${
                  isEdited
                    ? 'z-15 ring-2 ring-indigo-500/80 shadow-sm'
                    : isHovered
                    ? 'z-10 bg-indigo-500/20 ring-1.5 ring-indigo-500/90 shadow-sm'
                    : 'hover:bg-indigo-500/10'
                }`}
                title={`Click to edit text\nFont: ${item.rawFontName || item.matchedFamily} (${item.fontSize}pt)\nOriginal: "${item.originalText}"`}
              >
                {/* When edited or erased, render whiteout mask + replacement text */}
                {isEdited && (
                  <div
                    className="absolute inset-0 bg-white flex items-center px-0.5 rounded shadow-sm overflow-visible"
                    style={{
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

                {/* Badge Indicator for Edited items */}
                {isEdited && (
                  <span className="absolute -top-3.5 -right-2 bg-indigo-600 text-white text-[9px] font-semibold px-1 py-0.2 rounded-full shadow flex items-center pointer-events-none">
                    <CheckCircle2 className="w-2.5 h-2.5 mr-0.5" /> Edited
                  </span>
                )}

                {/* Quick edit icon indicator on hover */}
                {isHovered && !isEdited && (
                  <span className="absolute -top-5 left-0 bg-slate-900/95 text-slate-100 border border-slate-700 text-[10px] px-2 py-0.5 rounded shadow-lg whitespace-nowrap pointer-events-none flex items-center space-x-1">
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
