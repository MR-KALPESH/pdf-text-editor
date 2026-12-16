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
  Languages,
  Pipette,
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
  const [bgColor, setBgColor] = useState(item.bgColor || '#FFFFFF');
  const [offsetX, setOffsetX] = useState(item.offsetX || 0);
  const [offsetY, setOffsetY] = useState(item.offsetY || 0);
  const [isDeleted, setIsDeleted] = useState(!!item.isDeleted);

  useEffect(() => {
    setCurrentText(item.currentText);

    // Auto-detect Gujarati script if present
    const isGujarati = /[\u0A80-\u0AFF]/.test(item.originalText || item.currentText);
    setMatchedFamily(isGujarati ? 'Gujarati' : item.matchedFamily);

    setFontSize(item.fontSize);
    setIsBold(item.isBold);
    setIsItalic(item.isItalic);
    setColor(item.color || '#000000');
    setBgColor(item.bgColor || '#FFFFFF');
    setOffsetX(item.offsetX || 0);
    setOffsetY(item.offsetY || 0);
    setIsDeleted(!!item.isDeleted);
  }, [item]);

  const handleApply = () => {
    const isTextChanged = currentText !== item.originalText;
    const isStyleChanged =
      matchedFamily !== item.matchedFamily ||
      fontSize !== item.fontSize ||
      isBold !== item.isBold ||
      isItalic !== item.isItalic ||
      color !== (item.color || '#000000') ||
      bgColor !== (item.bgColor || '#FFFFFF') ||
      offsetX !== (item.offsetX || 0) ||
      offsetY !== (item.offsetY || 0);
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
      bgColor,
      offsetX,
      offsetY,
      isDeleted,
      isEdited,
    });
    onClose();
  };

  const handleReset = () => {
    setCurrentText(item.originalText);
    const isGujarati = /[\u0A80-\u0AFF]/.test(item.originalText);
    setMatchedFamily(isGujarati ? 'Gujarati' : item.matchedFamily);
    setFontSize(item.fontSize);
    setIsBold(item.isBold);
    setIsItalic(item.isItalic);
    setColor('#000000');
    setBgColor(item.bgColor || '#FFFFFF');
    setOffsetX(0);
    setOffsetY(0);
    setIsDeleted(false);
  };

  // Browser EyeDropper API (supported in Chromium/Edge/Safari on macOS)
  const handlePickEyeDropper = async () => {
    if ('EyeDropper' in window) {
      try {
        const eyeDropper = new (window as any).EyeDropper();
        const result = await eyeDropper.open();
        if (result?.sRGBHex) {
          setBgColor(result.sRGBHex);
        }
      } catch (_) {
        // User canceled eyedropper
      }
    }
  };

  const textColorPresets = [
    { label: 'Black', hex: '#000000' },
    { label: 'Dark Gray', hex: '#374151' },
    { label: 'Navy Blue', hex: '#1e3a8a' },
    { label: 'Royal Blue', hex: '#2563eb' },
    { label: 'Red', hex: '#dc2626' },
    { label: 'Dark Green', hex: '#15803d' },
  ];

  const bgColorPresets = [
    { label: 'Document White', hex: '#FFFFFF' },
    { label: 'Beige / Cream', hex: '#FAF7EE' },
    { label: 'Off-White', hex: '#F4F4F5' },
    { label: 'Light Gray', hex: '#E5E7EB' },
    { label: 'Pale Yellow', hex: '#FEF9C3' },
    { label: 'Pale Blue', hex: '#E0F2FE' },
  ];

  const getCssFontFamily = () => {
    switch (matchedFamily) {
      case 'Gujarati':
        return '"Noto Sans Gujarati", "Gujarati Sangam MN", Shruti, "Mukta Vaani", sans-serif';
      case 'TimesRoman':
        return '"Times New Roman", Times, Georgia, serif';
      case 'Courier':
        return '"Courier New", Courier, monospace';
      default:
        return '"Helvetica Neue", Helvetica, Arial, sans-serif';
    }
  };

  const isGujaratiDetected = /[\u0A80-\u0AFF]/.test(currentText || item.originalText);
  const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-slate-900 border border-slate-700/90 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-semibold text-slate-100 text-sm md:text-base leading-none">
                Edit Text (Exact Style & Background Match)
              </h2>
              <span className="text-[11px] text-slate-400 mt-1 block">
                {isGujaratiDetected ? 'Gujarati Indic Font Active' : 'Latin Typography Active'}
              </span>
            </div>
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
          {item.originalText && (
            <div className="p-3 bg-slate-950/70 rounded-xl border border-slate-800 text-xs">
              <span className="text-slate-400 font-medium block mb-1">
                Original Document Text:
              </span>
              <p
                className="text-slate-200 select-all font-medium text-sm"
                style={{ fontFamily: getCssFontFamily() }}
              >
                {item.originalText}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-400">
                <span className="bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700">
                  Detected Font: {item.rawFontName || item.matchedFamily}
                </span>
                <span className="bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700">
                  Size: {item.fontSize}pt
                </span>
              </div>
            </div>
          )}

          {/* Replacement Text Editor (Live Background & Font Preview) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-200">
                New Replacement Text (Live Preview):
              </label>
              {isGujaratiDetected && (
                <span className="text-[10px] text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/30 flex items-center">
                  <Languages className="w-3 h-3 mr-1" /> Gujarati Script
                </span>
              )}
            </div>

            {/* Container renders with the EXACT matching background color */}
            <div
              className="p-1 rounded-xl border border-slate-700 transition-colors shadow-inner"
              style={{ backgroundColor: bgColor }}
            >
              <textarea
                value={currentText}
                onChange={(e) => {
                  const val = e.target.value;
                  setCurrentText(val);
                  if (/[\u0A80-\u0AFF]/.test(val) && matchedFamily !== 'Gujarati') {
                    setMatchedFamily('Gujarati');
                  }
                }}
                disabled={isDeleted}
                rows={3}
                placeholder="Type replacement text here..."
                className={`w-full px-3.5 py-2.5 rounded-lg border border-transparent focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/40 text-base transition-all leading-relaxed ${
                  isDeleted ? 'opacity-40 line-through' : ''
                }`}
                style={{
                  backgroundColor: bgColor,
                  fontFamily: getCssFontFamily(),
                  fontWeight: isBold ? 700 : 400,
                  fontStyle: isItalic ? 'italic' : 'normal',
                  color: isDeleted ? '#64748b' : color || '#000000',
                }}
                autoFocus
              />
            </div>
          </div>

          {/* Background Mask Color Section */}
          <div className="p-3.5 bg-slate-800/60 rounded-xl border border-slate-700/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center">
                <Palette className="w-3.5 h-3.5 mr-1.5 text-indigo-400" />
                Background Color (Matches Card / Document)
              </span>
              <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-700">
                {bgColor.toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Native Eyedropper Button */}
              {hasEyeDropper && (
                <button
                  type="button"
                  onClick={handlePickEyeDropper}
                  className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition-colors"
                  title="Pick exact background color from any pixel on your screen"
                >
                  <Pipette className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Pick Color</span>
                </button>
              )}

              {/* Color Picker Input */}
              <div className="flex items-center space-x-1.5 bg-slate-900 px-2 py-1 rounded-lg border border-slate-700">
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                  title="Choose custom background color"
                />
                <span className="text-[11px] text-slate-300">Custom</span>
              </div>

              {/* Quick Background Presets */}
              <div className="flex items-center space-x-1.5 pl-1">
                {bgColorPresets.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => setBgColor(preset.hex)}
                    className={`w-5 h-5 rounded-md border transition-transform hover:scale-125 ${
                      bgColor.toLowerCase() === preset.hex.toLowerCase()
                        ? 'ring-2 ring-indigo-500 border-white'
                        : 'border-slate-600'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                    title={preset.label}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Typography Style Controls */}
          <div className="p-4 bg-slate-800/60 rounded-xl border border-slate-700/60 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center">
                <Type className="w-3.5 h-3.5 mr-1.5 text-indigo-400" /> Typography & Font Style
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
                      e.target.value as 'Helvetica' | 'TimesRoman' | 'Courier' | 'Gujarati'
                    )
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200 focus:border-indigo-500"
                >
                  <option value="Gujarati">Gujarati (Noto Sans Gujarati / Shruti)</option>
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
                    onClick={() => setFontSize((s) => Math.max(4, Math.round((s - 0.5) * 10) / 10))}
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
                    onClick={() => setFontSize((s) => Math.round((s + 0.5) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Bold / Italic & Text Color */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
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

              {/* Text Color Presets */}
              <div className="flex items-center space-x-2">
                <div className="flex items-center space-x-1">
                  <span className="text-[11px] text-slate-400">Text:</span>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                    title="Custom text color"
                  />
                </div>
                <div className="flex space-x-1">
                  {textColorPresets.map((preset) => (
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

            {/* Position Fine-Tuning (pt) for tight table cells */}
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-700/50">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Horizontal Nudge X (pt)
                </label>
                <div className="flex items-center space-x-1">
                  <button
                    type="button"
                    onClick={() => setOffsetX((x: number) => Math.round((x - 0.5) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    ←
                  </button>
                  <input
                    type="number"
                    step="0.5"
                    value={offsetX}
                    onChange={(e) => setOffsetX(parseFloat(e.target.value) || 0)}
                    className="w-full px-2 py-1 text-center bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => setOffsetX((x: number) => Math.round((x + 0.5) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    →
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Vertical Nudge Y (pt)
                </label>
                <div className="flex items-center space-x-1">
                  <button
                    type="button"
                    onClick={() => setOffsetY((y: number) => Math.round((y - 0.5) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    ↑
                  </button>
                  <input
                    type="number"
                    step="0.5"
                    value={offsetY}
                    onChange={(e) => setOffsetY(parseFloat(e.target.value) || 0)}
                    className="w-full px-2 py-1 text-center bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => setOffsetY((y: number) => Math.round((y + 0.5) * 10) / 10)}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded text-xs text-slate-200"
                  >
                    ↓
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Erase / Redact Option */}
          <div className="flex items-center justify-between p-3 bg-red-950/20 border border-red-900/30 rounded-xl">
            <div className="flex items-center space-x-2">
              <Trash2 className="w-4 h-4 text-red-400" />
              <div>
                <p className="text-xs font-medium text-red-200">
                  Erase Original Area
                </p>
                <p className="text-[10px] text-red-400/80">
                  Fills original area with matching background color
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
              {isDeleted ? 'Erased (Undo)' : 'Erase Area'}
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
              <span>Apply & Match Style</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
