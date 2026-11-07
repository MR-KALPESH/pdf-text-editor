import React from 'react';
import {
  Upload,
  Download,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  FileText,
  Sparkles,
} from 'lucide-react';

interface ToolbarProps {
  fileName: string | null;
  numPages: number;
  currentPage: number;
  zoom: number;
  editedCount: number;
  isProcessing: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onPageChange: (newPage: number) => void;
  onZoomChange: (newZoom: number) => void;
  onResetAll: () => void;
  onDownload: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  fileName,
  numPages,
  currentPage,
  zoom,
  editedCount,
  isProcessing,
  onUpload,
  onPageChange,
  onZoomChange,
  onResetAll,
  onDownload,
}) => {
  return (
    <header className="bg-slate-900/90 backdrop-blur-md border-b border-slate-800 sticky top-0 z-30 px-4 py-2.5 shadow-md">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Brand & File Info */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 shadow-inner">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="font-semibold text-slate-100 text-sm md:text-base leading-none">
                PDF Font-Match Editor
              </h1>
              <span className="flex items-center text-[10px] bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 px-1.5 py-0.5 rounded-full font-medium">
                <Sparkles className="w-3 h-3 mr-1" /> Same-Style
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate max-w-[200px] md:max-w-xs mt-1">
              {fileName || 'No PDF loaded yet'}
            </p>
          </div>
        </div>

        {/* Page Navigation & Zoom (visible when file is loaded) */}
        {numPages > 0 && (
          <div className="flex items-center space-x-2 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 shadow-sm">
            {/* Page Nav */}
            <div className="flex items-center space-x-1 pr-2 border-r border-slate-700">
              <button
                onClick={() => onPageChange(currentPage - 1)}
                disabled={currentPage <= 1}
                className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent text-slate-300 transition-colors"
                title="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-medium text-slate-200 px-2 select-none">
                {currentPage} / {numPages}
              </span>
              <button
                onClick={() => onPageChange(currentPage + 1)}
                disabled={currentPage >= numPages}
                className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent text-slate-300 transition-colors"
                title="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center space-x-1 pl-1">
              <button
                onClick={() => onZoomChange(Math.max(0.5, zoom - 0.2))}
                className="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 transition-colors"
                title="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={() => onZoomChange(1.0)}
                className="text-xs font-mono px-1.5 py-0.5 rounded hover:bg-slate-700 text-slate-300"
                title="Reset zoom to 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={() => onZoomChange(Math.min(2.5, zoom + 0.2))}
                className="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 transition-colors"
                title="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Action Controls */}
        <div className="flex items-center space-x-2">
          {/* Upload Button */}
          <label className="flex items-center space-x-2 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs md:text-sm font-medium border border-slate-700/80 cursor-pointer shadow-sm transition-all hover:border-slate-600">
            <Upload className="w-4 h-4 text-slate-400" />
            <span>{fileName ? 'Open New PDF' : 'Upload PDF'}</span>
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={onUpload}
            />
          </label>

          {/* Reset Changes */}
          {editedCount > 0 && (
            <button
              onClick={onResetAll}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/50 text-red-300 text-xs md:text-sm font-medium border border-red-800/40 transition-colors"
              title="Reset all modifications"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span> ({editedCount})
            </button>
          )}

          {/* Download Edited PDF */}
          {fileName && (
            <button
              onClick={onDownload}
              disabled={isProcessing}
              className="flex items-center space-x-2 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-xs md:text-sm font-medium shadow-md shadow-indigo-500/20 transition-all disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{isProcessing ? 'Generating...' : 'Download PDF'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
