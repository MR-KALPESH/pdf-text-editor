import React, { useState, useEffect } from 'react';
import { Toolbar } from './components/Toolbar';
import { PageViewer } from './components/PageViewer';
import { TextEditModal } from './components/TextEditModal';
import { PasswordPromptModal } from './components/PasswordPromptModal';
import { ExtractedTextItem, PDFDocumentState } from './types/pdf';
import {
  parsePdf,
  generateEditedPdf,
  PdfPasswordRequiredError,
} from './utils/pdfProcessor';
import {
  Upload,
  FileText,
  Search,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Layers,
  ArrowRight,
  Lock,
  Crop,
  MousePointer,
} from 'lucide-react';

export const App: React.FC = () => {
  const [pdfState, setPdfState] = useState<PDFDocumentState>({
    fileName: '',
    fileSize: 0,
    arrayBuffer: null,
    password: '',
    numPages: 0,
    currentPage: 1,
    pagesInfo: [],
    textItems: [],
    zoom: 1.25,
    isProcessing: false,
  });

  const [activeMode, setActiveMode] = useState<'select' | 'draw'>('select');
  const [selectedItem, setSelectedItem] = useState<ExtractedTextItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Password Handling State
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    arrayBuffer: ArrayBuffer;
  } | null>(null);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isPasswordIncorrect, setIsPasswordIncorrect] = useState(false);

  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Auto-dismiss notification after 4s
  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => setNotification(null), 4000);
    return () => clearTimeout(timer);
  }, [notification]);

  const showNotification = (
    type: 'success' | 'error' | 'info',
    message: string
  ) => {
    setNotification({ type, message });
  };

  const handleFileUpload = async (file: File, password?: string) => {
    try {
      setPdfState((s) => ({ ...s, isProcessing: true }));
      let arrayBuffer: ArrayBuffer;

      if (pendingFile && pendingFile.file === file) {
        arrayBuffer = pendingFile.arrayBuffer;
      } else {
        arrayBuffer = await file.arrayBuffer();
      }

      const { pagesInfo, textItems } = await parsePdf(arrayBuffer, password);

      setPdfState({
        fileName: file.name,
        fileSize: file.size,
        arrayBuffer,
        password: password || '',
        numPages: pagesInfo.length,
        currentPage: 1,
        pagesInfo,
        textItems,
        zoom: 1.3,
        isProcessing: false,
      });

      setIsPasswordModalOpen(false);
      setIsPasswordIncorrect(false);
      setPendingFile(null);

      showNotification(
        'success',
        `Unlocked "${file.name}" with ${pagesInfo.length} pages and ${textItems.length} unified lines.`
      );
    } catch (err: any) {
      setPdfState((s) => ({ ...s, isProcessing: false }));

      if (err instanceof PdfPasswordRequiredError) {
        setPendingFile({ file, arrayBuffer: await file.arrayBuffer() });
        setIsPasswordIncorrect(err.isIncorrect);
        setIsPasswordModalOpen(true);
        return;
      }

      console.error('Failed to parse PDF:', err);
      showNotification(
        'error',
        'Could not load PDF: ' + (err.message || 'Unknown error')
      );
    }
  };

  const handlePasswordSubmit = (password: string) => {
    if (!pendingFile) return;
    handleFileUpload(pendingFile.file, password);
  };

  const handlePasswordCancel = () => {
    setIsPasswordModalOpen(false);
    setIsPasswordIncorrect(false);
    setPendingFile(null);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileUpload(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type === 'application/pdf') {
      handleFileUpload(file);
    } else {
      showNotification('error', 'Please drop a valid PDF file.');
    }
  };

  const handleSelectTextItem = (item: ExtractedTextItem) => {
    setSelectedItem(item);
    setIsModalOpen(true);
  };

  const handleAddCustomArea = (newItem: ExtractedTextItem) => {
    setPdfState((s) => ({
      ...s,
      textItems: [newItem, ...s.textItems],
    }));
    setSelectedItem(newItem);
    setIsModalOpen(true);
    showNotification('info', 'Box area selected! Enter replacement text.');
  };

  const handleSaveTextItem = (updatedItem: ExtractedTextItem) => {
    setPdfState((prevState) => {
      const exists = prevState.textItems.some((i) => i.id === updatedItem.id);
      const textItems = exists
        ? prevState.textItems.map((item) =>
            item.id === updatedItem.id ? updatedItem : item
          )
        : [updatedItem, ...prevState.textItems];
      return { ...prevState, textItems };
    });

    showNotification(
      'success',
      `Applied text update with matching ${updatedItem.matchedFamily} ${updatedItem.fontSize}pt.`
    );
  };

  const handleFitWidth = () => {
    const pageInfo = pdfState.pagesInfo.find(
      (p) => p.pageNumber === pdfState.currentPage
    );
    if (!pageInfo) return;
    // Available viewport width approximate
    const availableWidth = window.innerWidth - (window.innerWidth >= 1024 ? 360 : 40);
    const targetZoom = Math.min(2.5, Math.max(0.6, (availableWidth - 60) / pageInfo.width));
    setPdfState((s) => ({ ...s, zoom: Math.round(targetZoom * 100) / 100 }));
  };

  const handleResetAll = () => {
    if (!window.confirm('Are you sure you want to revert all text modifications?')) {
      return;
    }
    setPdfState((prevState) => ({
      ...prevState,
      textItems: prevState.textItems
        .filter((i) => !i.isCustomArea)
        .map((item) => ({
          ...item,
          currentText: item.originalText,
          bgColor: '#FFFFFF',
          offsetX: 0,
          offsetY: 0,
          eraseBounds: undefined,
          preservedBorders: undefined,
          isEdited: false,
          isDeleted: false,
        })),
    }));
    showNotification('info', 'All modifications have been reverted.');
  };

  const handleDownload = async () => {
    if (!pdfState.arrayBuffer) return;

    try {
      setPdfState((s) => ({ ...s, isProcessing: true }));
      const editedItems = pdfState.textItems.filter(
        (i) => i.isEdited || i.isDeleted
      );

      const modifiedPdfBytes = await generateEditedPdf(
        pdfState.arrayBuffer,
        editedItems,
        pdfState.password
      );

      const blob = new Blob([modifiedPdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const baseName = pdfState.fileName.replace(/\.pdf$/i, '') || 'document';
      link.href = url;
      link.download = `${baseName}_same_font_edited.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setPdfState((s) => ({ ...s, isProcessing: false }));
      showNotification(
        'success',
        `Edited PDF downloaded successfully with ${editedItems.length} changes applied!`
      );
    } catch (err: any) {
      console.error('Export PDF error:', err);
      setPdfState((s) => ({ ...s, isProcessing: false }));
      showNotification(
        'error',
        'Failed to generate PDF: ' + (err.message || 'Unknown error')
      );
    }
  };

  const editedItems = pdfState.textItems.filter(
    (i) => i.isEdited || i.isDeleted
  );

  const currentPageInfo = pdfState.pagesInfo.find(
    (p) => p.pageNumber === pdfState.currentPage
  );

  const filteredPageItems = pdfState.textItems.filter((i) => {
    const matchesPage = i.pageNumber === pdfState.currentPage;
    if (!searchQuery.trim()) return matchesPage;
    const query = searchQuery.toLowerCase();
    return (
      matchesPage &&
      (i.currentText.toLowerCase().includes(query) ||
        i.originalText.toLowerCase().includes(query))
    );
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Toast Notification */}
      {notification && (
        <div className="fixed bottom-6 right-6 z-50 animate-in slide-in-from-bottom duration-200">
          <div
            className={`flex items-center space-x-2.5 px-4 py-3 rounded-xl shadow-2xl border text-xs md:text-sm backdrop-blur-md ${
              notification.type === 'success'
                ? 'bg-emerald-950/90 text-emerald-200 border-emerald-700/60'
                : notification.type === 'error'
                ? 'bg-red-950/90 text-red-200 border-red-700/60'
                : 'bg-indigo-950/90 text-indigo-200 border-indigo-700/60'
            }`}
          >
            {notification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : notification.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-400" />
            ) : (
              <Sparkles className="w-4 h-4 text-indigo-400" />
            )}
            <span>{notification.message}</span>
          </div>
        </div>
      )}

      {/* Top Navigation Toolbar */}
      <Toolbar
        fileName={pdfState.fileName || null}
        numPages={pdfState.numPages}
        currentPage={pdfState.currentPage}
        zoom={pdfState.zoom}
        editedCount={editedItems.length}
        isProcessing={pdfState.isProcessing}
        activeMode={activeMode}
        onModeChange={setActiveMode}
        onUpload={handleFileInputChange}
        onPageChange={(page) =>
          setPdfState((s) => ({ ...s, currentPage: page }))
        }
        onZoomChange={(zoom) => setPdfState((s) => ({ ...s, zoom }))}
        onFitWidth={handleFitWidth}
        onResetAll={handleResetAll}
        onDownload={handleDownload}
      />

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {!pdfState.arrayBuffer ? (
          <div
            className="flex-1 flex flex-col items-center justify-center p-6 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <div className="max-w-lg w-full p-8 md:p-10 rounded-3xl bg-slate-900/80 border-2 border-dashed border-slate-700 hover:border-indigo-500/70 transition-all shadow-2xl flex flex-col items-center space-y-6">
              <div className="w-20 h-20 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex items-center justify-center shadow-inner">
                <Upload className="w-10 h-10" />
              </div>

              <div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-100">
                  Upload PDF to Edit Text
                </h2>
                <p className="text-sm text-slate-400 mt-2 leading-relaxed">
                  Razor-sharp HD rendering. Edit complete lines or drag a box
                  over any text. The editor automatically applies the{' '}
                  <span className="text-indigo-400 font-semibold">
                    exact font family, size, weight, and style
                  </span>.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 w-full justify-center">
                <label className="w-full sm:w-auto px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm shadow-lg shadow-indigo-600/30 cursor-pointer transition-all flex items-center justify-center space-x-2">
                  <FileText className="w-4 h-4" />
                  <span>Choose PDF File</span>
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={handleFileInputChange}
                  />
                </label>
              </div>

              <div className="pt-4 border-t border-slate-800/80 w-full text-xs text-slate-400 flex flex-wrap items-center justify-center gap-3">
                <span className="flex items-center">
                  <Sparkles className="w-3.5 h-3.5 mr-1 text-emerald-400" /> HD
                  Retina Crisp
                </span>
                <span>•</span>
                <span className="flex items-center text-slate-300">
                  <Lock className="w-3.5 h-3.5 mr-1 text-amber-400" /> Password
                  Protected Supported
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">
            {/* Sidebar Inspector Panel */}
            <aside className="w-80 border-r border-slate-800 bg-slate-900/60 backdrop-blur-sm hidden lg:flex flex-col">
              {/* Tool Selector Info Banner */}
              <div className="p-3 border-b border-slate-800/80 bg-slate-950/40 flex items-center justify-between text-xs">
                <div className="flex items-center space-x-1.5 text-slate-300">
                  {activeMode === 'select' ? (
                    <MousePointer className="w-3.5 h-3.5 text-indigo-400" />
                  ) : (
                    <Crop className="w-3.5 h-3.5 text-indigo-400" />
                  )}
                  <span className="font-medium">
                    {activeMode === 'select'
                      ? 'Line Click Mode'
                      : 'Draw Area Replace Mode'}
                  </span>
                </div>
                <span className="text-[10px] bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded border border-slate-700">
                  Page {pdfState.currentPage}
                </span>
              </div>

              {/* Search text within current page */}
              <div className="p-3 border-b border-slate-800">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search line text..."
                    className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-700/80 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Text Lines List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400 px-1 pb-1">
                  <span className="font-semibold flex items-center">
                    <Layers className="w-3.5 h-3.5 mr-1 text-indigo-400" />
                    Unified Lines ({filteredPageItems.length})
                  </span>
                </div>

                {filteredPageItems.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    No matching text lines.
                  </div>
                ) : (
                  filteredPageItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => handleSelectTextItem(item)}
                      className={`p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                        item.isEdited
                          ? 'bg-indigo-950/30 border-indigo-700/60 hover:bg-indigo-900/40'
                          : 'bg-slate-800/40 border-slate-700/50 hover:bg-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-mono text-[10px] text-indigo-300 bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-800/50">
                          {item.matchedFamily} • {item.fontSize}pt
                          {item.isBold ? ' (Bold)' : ''}
                        </span>
                        {item.isEdited && (
                          <span className="text-[9px] text-emerald-400 font-semibold bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800/40">
                            Edited
                          </span>
                        )}
                        {item.isDeleted && (
                          <span className="text-[9px] text-red-400 font-semibold bg-red-950/60 px-1.5 py-0.5 rounded border border-red-800/40">
                            Erased
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-slate-200 line-clamp-2 ${
                          item.isDeleted ? 'line-through opacity-40' : ''
                        }`}
                      >
                        {item.currentText || item.originalText || '[Custom Area Box]'}
                      </p>

                      {item.isEdited &&
                        item.currentText !== item.originalText &&
                        item.originalText && (
                          <p className="text-[10px] text-slate-400 line-clamp-1 mt-1 font-mono">
                            Was: {item.originalText}
                          </p>
                        )}
                    </div>
                  ))
                )}
              </div>

              {/* Sidebar Footer Summary */}
              {editedItems.length > 0 && (
                <div className="p-3 border-t border-slate-800 bg-slate-950/60">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Total changes:</span>
                    <span className="font-semibold text-indigo-400">
                      {editedItems.length} edited
                    </span>
                  </div>
                  <button
                    onClick={handleDownload}
                    className="w-full mt-2.5 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 shadow-md shadow-indigo-600/20"
                  >
                    <span>Download Ready PDF</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </aside>

            {/* Canvas Page Viewer */}
            <main className="flex-1 bg-slate-950 overflow-auto flex flex-col">
              <PageViewer
                arrayBuffer={pdfState.arrayBuffer}
                currentPage={pdfState.currentPage}
                pageInfo={currentPageInfo}
                textItems={pdfState.textItems}
                zoom={pdfState.zoom}
                password={pdfState.password}
                activeMode={activeMode}
                onSelectTextItem={handleSelectTextItem}
                onAddCustomArea={handleAddCustomArea}
                onNonTextClick={() =>
                  showNotification(
                    'info',
                    'This area is embedded as an image/graphic. Click and drag a box directly over it to edit or replace it!'
                  )
                }
              />
            </main>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <TextEditModal
        item={selectedItem}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveTextItem}
      />

      {/* Password Prompt Modal for Encrypted PDFs */}
      <PasswordPromptModal
        isOpen={isPasswordModalOpen}
        fileName={pendingFile?.file.name || 'document.pdf'}
        isIncorrect={isPasswordIncorrect}
        onSubmit={handlePasswordSubmit}
        onCancel={handlePasswordCancel}
      />
    </div>
  );
};

export default App;
