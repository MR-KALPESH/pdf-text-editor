import React, { useState, useEffect } from 'react';
import {
  X,
  Type,
  Bold,
  Italic,
  Trash2,
  RotateCcw,
  Check,
  Palette,
  Sparkles,
} from 'lucide-react';
import { ExtractedTextItem } from '../types/pdf';

interface TextEditModalProps {
  item: ExtractedTextItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedItem: ExtractedTextItem) => void;
}

export const TextEditModal: React.FC<TextEditModalProps> = ({
  item,
  isOpen,
  onClose,
  onSave,
}) => {
  if (!isOpen || !item) return null;

  const [currentText, setCurrentText] = useState(item.currentText);
  const [matchedFamily, setMatchedFamily] = useState(item.matchedFamily);
  const [fontSize, setFontSize] = useState(item.fontSize);
  const [isBold, setIsBold] = useState(item.isBold);
  const [isItalic, setIsItalic] = useState(item.isItalic);
  const [color, setColor] = useState(item.color || '#000000');
  const [isDeleted, setIsDeleted] = useState(!!item.isDeleted);

  useEffect(() => {
    setCurrentText(item.currentText);
    setMatchedFamily(item.matchedFamily);
    setFontSize(item.fontSize);
    setIsBold(item.isBold);
    setIsItalic(item.isItalic);
    setColor(item.color || '#000000');
    setIsDeleted(!!item.isDeleted);
  }, [item]);

  const handleApply = () => {
    const isTextChanged = currentText !== item.originalText;
    const isStyleChanged =
      matchedFamily !== item.matchedFamily ||
      fontSize !== item.fontSize ||
      isBold !== item.isBold ||
      isItalic !== item.isItalic ||
      color !== (item.color || '#000000');
    const isDeletionChanged = isDeleted !== !!item.isDeleted;

    const isEdited = isTextChanged || isStyleChanged || isDeleted || isDeletionChanged;

    onSave({
      ...item,
      currentText,
      matchedFamily,
      fontSize,
      isBold,
      isItalic,
      color,
      isDeleted,
      isEdited,
    });
    onClose();
  };

  const handleReset = () => {
    setCurrentText(item.originalText);
    setMatchedFamily(item.matchedFamily);
    setFontSize(item.fontSize);
    setIsBold(item.isBold);
    setIsItalic(item.isItalic);
    setColor('#000000');
    setIsDeleted(false);
  };

  const colorPresets = [
    { label: 'Black', hex: '#000000' },
    { label: 'Dark Gray', hex: '#374151' },
    { label: 'Navy', hex: '#1e3a8a' },
    { label: 'Blue', hex: '#2563eb' },
    { label: 'Red', hex: '#dc2626' },
    { label: 'Green', hex: '#16a34a' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Sparkles className="w-4 h-4" />
            </span>
            <h2 className="font-semibold text-slate-100 text-sm md:text-base">
              Edit PDF Text (Same Font Style)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Original Text Reference */}
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 text-xs">
            <span className="text-slate-400 font-medium block mb-1">
              Original Document Text:
            </span>
            <p className="font-mono text-slate-300 break-words line-clamp-3 select-all">
              {item.originalText}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-400">
              <span className="bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700">
                Font: {item.rawFontName || 'Standard'}
              </span>
              <span className="bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700">
                Size: {item.fontSize}pt
              </span>
            </div>
          </div>

          {/* New Text Editor */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              New Replacement Text:
            </label>
            <textarea
              value={currentText}
              onChange={(e) => setCurrentText(e.target.value)}
              disabled={isDeleted}
              rows={3}
              placeholder="Enter replacement text here..."
              className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-100 text-sm placeholder-slate-500 transition-colors ${
                isDeleted ? 'opacity-40 line-through' : ''
              }`}
              style={{
                fontFamily:
                  matchedFamily === 'TimesRoman'
                    ? 'serif'
                    : matchedFamily === 'Courier'
                    ? 'monospace'
                    : 'sans-serif',
                fontWeight: isBold ? 'bold' : 'normal',
                fontStyle: isItalic ? 'italic' : 'normal',
                color: isDeleted ? '#64748b' : color,
              }}
              autoFocus
            />
          </div>

          {/* Auto-detected Font Controls */}
          <div className="p-4 bg-slate-800/50 rounded-xl border border-slate-700/60 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center">
                <Type className="w-3.5 h-3.5 mr-1.5 text-indigo-400" /> Matched Style
              </span>
              <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 font-medium">
                Auto-Matched
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Font Family */}
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Font Family
                </label>
                <select
                  value={matchedFamily}
                  onChange={(e) =>
                    setMatchedFamily(
                      e.target.value as 'Helvetica' | 'TimesRoman' | 'Courier'
                    )
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200 focus:border-indigo-500"
                >
                  <option value="Helvetica">Helvetica (Sans-Serif / Arial)</option>
                  <option value="TimesRoman">Times New Roman (Serif)</option>
                  <option value="Courier">Courier (Monospace)</option>
                </select>
              </div>

              {/* Font Size */}
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Font Size (pt)
                </label>
                <div className="flex items-center space-x-1">
                  <button
                    type="button"
                    onClick={() => setFontSize((s) => Math.max(4, Math.round((s - 1) * 10) / 10))}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    step="0.5"
                    min="4"
                    max="120"
                    value={fontSize}
                    onChange={(e) => setFontSize(parseFloat(e.target.value) || 12)}
                    className="w-full px-2 py-1 text-center bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => setFontSize((s) => Math.round((s + 1) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Styling Toggles & Color */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {/* Bold / Italic */}
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => setIsBold(!isBold)}
                  className={`p-2 rounded-lg border text-xs font-semibold flex items-center space-x-1 transition-all ${
                    isBold
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle Bold"
                >
                  <Bold className="w-3.5 h-3.5" />
                  <span>Bold</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsItalic(!isItalic)}
                  className={`p-2 rounded-lg border text-xs font-semibold flex items-center space-x-1 transition-all ${
                    isItalic
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle Italic"
                >
                  <Italic className="w-3.5 h-3.5" />
                  <span>Italic</span>
                </button>
              </div>

              {/* Color Picker & Presets */}
              <div className="flex items-center space-x-2">
                <div className="flex items-center space-x-1">
                  <Palette className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-7 h-7 rounded border-0 bg-transparent cursor-pointer"
                    title="Choose color"
                  />
                </div>
                <div className="flex space-x-1">
                  {colorPresets.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setColor(preset.hex)}
                      className="w-4 h-4 rounded-full border border-slate-600 transition-transform hover:scale-125"
                      style={{ backgroundColor: preset.hex }}
                      title={preset.label}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Delete Option */}
          <div className="flex items-center justify-between p-3 bg-red-950/20 border border-red-900/30 rounded-xl">
            <div className="flex items-center space-x-2">
              <Trash2 className="w-4 h-4 text-red-400" />
              <div>
                <p className="text-xs font-medium text-red-200">
                  Erase Original Text
                </p>
                <p className="text-[10px] text-red-400/80">
                  Whiteouts the original text completely from the PDF
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsDeleted(!isDeleted)}
              className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                isDeleted
                  ? 'bg-red-600 text-white border-red-500'
                  : 'bg-red-950/50 text-red-300 border-red-800/50 hover:bg-red-900/50'
              }`}
            >
              {isDeleted ? 'Erased (Undo)' : 'Erase Text'}
            </button>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Revert</span>
          </button>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="flex items-center space-x-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shadow-md shadow-indigo-600/20 transition-all"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save & Match Style</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
