import React, {useRef, useState} from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  FileArchive,
  FilePlus,
  FileText,
  FileUp,
  Folder,
  FolderPlus,
  Laptop,
  Monitor,
  Moon,
  Palette,
  PenTool,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Star,
  Sun,
  Tablet,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FolderItem,
  NotebookDocument,
  NotebookMode,
  PaperOrientation,
  PaperSizeId,
  PaperTemplateId,
  StylusSettings,
  ThemeMode,
} from '../types/notebook';
import {
  PAPER_SIZES,
  PAPER_TEMPLATES,
} from '../utils/paperTemplates';
import {
  exportLibraryBackupJson,
  exportNotebookNativeJson,
  importPdfAsPages,
} from '../utils/exportEngine';
import {THEME_DEFINITIONS} from '../utils/themes';
import {formatUnitValue} from '../utils/units';
import {usePWAInstall} from '../utils/pwa';
import {ThemePicker} from './ThemePicker';
import {StylusCalibrationContent} from './CalibrationModal';
import {HardwareAndOcrGuideContent} from './DocumentationModal';

type DashboardTab = 'notebooks' | 'file-save' | 'settings-guide';

interface DashboardProps {
  notebooks: NotebookDocument[];
  folders: FolderItem[];
  theme: ThemeMode;
  systemDark: boolean;
  stylusSettings: StylusSettings;
  recoverySnapshots: Array<{notebookId: string; savedAt: number; snapshot: NotebookDocument}>;
  onThemeChange: (t: ThemeMode) => void;
  onStylusChange: (next: StylusSettings) => void;
  onOpenNotebook: (id: string) => void;
  onCreateNotebook: (opts: {
    title: string;
    folderId: string | null;
    mode: NotebookMode;
    sizeId: PaperSizeId;
    orientation: PaperOrientation;
    templateId: PaperTemplateId;
    tags: string[];
  }) => void;
  onImportNotebook: (nb: NotebookDocument) => void;
  onImportLibrary: (nbs: NotebookDocument[]) => void;
  onDeleteNotebook: (id: string) => void;
  onDuplicateNotebook: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onRenameNotebook: (id: string, nextTitle: string) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (id: string) => void;
  onRestoreRecovery: (snapshot: NotebookDocument) => void;
  onDismissRecovery: (notebookId: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  notebooks,
  folders,
  theme,
  systemDark,
  stylusSettings,
  recoverySnapshots,
  onThemeChange,
  onStylusChange,
  onOpenNotebook,
  onCreateNotebook,
  onImportNotebook,
  onImportLibrary,
  onDeleteNotebook,
  onDuplicateNotebook,
  onToggleFavorite,
  onRenameNotebook,
  onCreateFolder,
  onDeleteFolder,
  onRestoreRecovery,
  onDismissRecovery,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('notebooks');
  const [selectedFolder, setSelectedFolder] = useState<'all' | 'favorites' | string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [showFolderForm, setShowFolderForm] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [pdfImporting, setPdfImporting] = useState(false);
  const [fileStatusMsg, setFileStatusMsg] = useState<string | null>(null);

  // New notebook modal state
  const [nbTitle, setNbTitle] = useState('');
  const [nbMode, setNbMode] = useState<NotebookMode>('paged');
  const [nbSize, setNbSize] = useState<PaperSizeId>('A4');
  const [nbOrient, setNbOrient] = useState<PaperOrientation>('portrait');
  const [nbTemplate, setNbTemplate] = useState<PaperTemplateId>('grid');
  const [nbFolderId, setNbFolderId] = useState<string>('');
  const [nbTags, setNbTags] = useState('');

  const pdfInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const allTags = Array.from(
    new Set(notebooks.flatMap((nb) => nb.tags))
  ).sort();

  const filteredNotebooks = notebooks.filter((nb) => {
    if (selectedFolder === 'favorites' && !nb.favorite) return false;
    if (
      selectedFolder !== 'all' &&
      selectedFolder !== 'favorites' &&
      nb.folderId !== selectedFolder
    ) {
      return false;
    }
    if (activeTag && !nb.tags.includes(activeTag)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = nb.title.toLowerCase().includes(q);
      const matchTag = nb.tags.some((t) => t.toLowerCase().includes(q));
      if (!matchTitle && !matchTag) return false;
    }
    return true;
  });

  const handleDeviceModeSwitch = (deviceMode: 'pc' | 'tablet') => {
    if (deviceMode === 'tablet') {
      onStylusChange({
        ...stylusSettings,
        deviceMode: 'tablet',
        toolbarPosition: 'left',
        penOnlyMode: true,
        palmRejection: true,
        touchNavigation: true,
      });
    } else {
      onStylusChange({
        ...stylusSettings,
        deviceMode: 'pc',
        toolbarPosition: 'top',
        penOnlyMode: false,
      });
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = nbTitle.trim() || 'Untitled Scientific Notebook';
    const tags = nbTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    onCreateNotebook({
      title,
      folderId: nbFolderId || null,
      mode: nbMode,
      sizeId: nbSize,
      orientation: nbOrient,
      templateId: nbTemplate,
      tags,
    });
    setNbTitle('');
    setNbTags('');
    setShowCreateModal(false);
  };

  const handlePdfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfImporting(true);
    setFileStatusMsg(null);
    try {
      const pages = await importPdfAsPages(file);
      if (pages.length > 0) {
        const now = Date.now();
        const nb: NotebookDocument = {
          id: `nb_pdf_${now}`,
          folderId:
            selectedFolder !== 'all' && selectedFolder !== 'favorites'
              ? selectedFolder
              : null,
          title: file.name.replace(/\.pdf$/i, ''),
          tags: ['PDF'],
          favorite: false,
          mode: 'paged',
          paperConfig: pages[0].paperConfig,
          pages,
          createdAt: now,
          updatedAt: now,
        };
        onImportNotebook(nb);
      } else {
        setFileStatusMsg('The selected PDF did not contain renderable pages.');
      }
    } catch {
      setFileStatusMsg('Unable to read PDF file. Please verify it is a valid, unencrypted PDF.');
    } finally {
      setPdfImporting(false);
      e.target.value = '';
    }
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed?.notebooks)) {
        const now = Date.now();
        const restored: NotebookDocument[] = parsed.notebooks
          .filter((n: NotebookDocument) => n && n.id && Array.isArray(n.pages))
          .map((n: NotebookDocument, idx: number) => ({
            ...n,
            id: `nb_lib_${now}_${idx}`,
            updatedAt: now,
          }));
        if (restored.length > 0) {
          onImportLibrary(restored);
          setFileStatusMsg(`Restored ${restored.length} notebook(s) from library backup.`);
          setActiveTab('notebooks');
        } else {
          setFileStatusMsg('Backup file contained no valid notebooks.');
        }
        return;
      }

      const nb: NotebookDocument | undefined = parsed?.notebook ?? parsed;
      if (nb && nb.id && Array.isArray(nb.pages)) {
        const cloned: NotebookDocument = {
          ...nb,
          id: `nb_imp_${Date.now()}`,
          updatedAt: Date.now(),
        };
        onImportNotebook(cloned);
      } else {
        setFileStatusMsg('Unrecognized backup format. Expected an .eulerpad.json file.');
      }
    } catch {
      setFileStatusMsg('Invalid JSON backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const formatTime = (ts: number) => {
    const diffMin = Math.round((Date.now() - ts) / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(ts).toLocaleDateString();
  };

  const dayThemes = THEME_DEFINITIONS.filter((t) => t.category === 'day');
  const nightThemes = THEME_DEFINITIONS.filter((t) => t.category === 'night');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/pwa-192x192.png"
            alt="EulerPad icon"
            className="w-7 h-7 rounded-full border border-slate-300 dark:border-slate-700 object-cover shrink-0"
          />
          <span className="font-computer-modern text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            EulerPad
          </span>
        </div>

        {/* Main Navigation Tabs */}
        <nav className="hidden md:flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/70 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('notebooks')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'notebooks'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Notebooks
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('file-save')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'file-save'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            File and Save
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings-guide')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'settings-guide'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Setting and Guide
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Install App
            </button>
          )}
          {!isInstalled && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Install on iOS
            </button>
          )}

          {/* Separate Laptop (PC) and Tablet Mode Buttons */}
          <div
            className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/50"
            role="group"
            aria-label="Device mode switch"
          >
            <button
              type="button"
              onClick={() => handleDeviceModeSwitch('pc')}
              aria-label="Laptop (PC) mode"
              title="Laptop (PC) Mode"
              className={`p-1.5 rounded-md transition-colors ${
                stylusSettings.deviceMode === 'pc'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleDeviceModeSwitch('tablet')}
              aria-label="Tablet mode"
              title="Tablet Mode (Left Dock + Pen-Only)"
              className={`p-1.5 rounded-md transition-colors ${
                stylusSettings.deviceMode === 'tablet'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
          </div>

          <ThemePicker
            theme={theme}
            systemDark={systemDark}
            onChange={onThemeChange}
          />

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Notebook</span>
            <span className="sm:hidden">New</span>
          </button>
        </div>

        <input
          ref={pdfInputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={handlePdfImport}
        />
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleJsonImport}
        />
      </header>

      {/* Mobile Tab Strip */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('notebooks')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
            activeTab === 'notebooks'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Notebooks
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('file-save')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
            activeTab === 'file-save'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          File and Save
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('settings-guide')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
            activeTab === 'settings-guide'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          Setting and Guide
        </button>
      </div>

      {/* Tab 1: Notebooks */}
      {activeTab === 'notebooks' && (
        <div className="flex-1 flex flex-col md:flex-row max-w-7xl w-full mx-auto">
          {/* Sidebar */}
          <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-4 space-y-5 shrink-0">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setSelectedFolder('all')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  selectedFolder === 'all'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                <span>All Notebooks</span>
                <span className="font-mono tabular-nums text-slate-400">{notebooks.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedFolder('favorites')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  selectedFolder === 'favorites'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Star className="w-3.5 h-3.5" />
                  Favorites
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  {notebooks.filter((n) => n.favorite).length}
                </span>
              </button>
            </div>

            {/* Folders */}
            <div>
              <div className="flex items-center justify-between px-1 mb-2">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Folders
                </span>
                <button
                  type="button"
                  aria-label="Create folder"
                  onClick={() => setShowFolderForm((v) => !v)}
                  className="p-1 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {showFolderForm && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newFolderInput.trim()) {
                      onCreateFolder(newFolderInput.trim());
                      setNewFolderInput('');
                      setShowFolderForm(false);
                    }
                  }}
                  className="flex gap-1 mb-2"
                >
                  <input
                    type="text"
                    value={newFolderInput}
                    onChange={(e) => setNewFolderInput(e.target.value)}
                    placeholder="Folder name..."
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded bg-blue-600 text-white text-xs"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="space-y-1">
                {folders.map((f) => (
                  <div key={f.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedFolder(f.id)}
                      className={`flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-left truncate transition-colors ${
                        selectedFolder === f.id
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete folder ${f.name}`}
                      onClick={() => onDeleteFolder(f.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Tags Filter */}
            {allTags.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1 mb-2">
                  Topics
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveTag(null)}
                    className={`px-2 py-1 rounded text-xs transition-colors ${
                      activeTag === null
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All
                  </button>
                  {allTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                      className={`px-2 py-1 rounded text-xs transition-colors ${
                        activeTag === tag
                          ? 'bg-blue-600 text-white font-medium'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Notebook Grid Area */}
          <main className="flex-1 p-5 sm:p-8 space-y-6">
            {/* Crash recovery prompt */}
            {recoverySnapshots.length > 0 && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Unsaved Local Recovery Snapshots Found ({recoverySnapshots.length})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {recoverySnapshots.map((rec) => (
                    <div
                      key={rec.notebookId}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300"
                    >
                      <span>
                        {rec.snapshot.title} · Saved {formatTime(rec.savedAt)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onRestoreRecovery(rec.snapshot)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white hover:bg-amber-700"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => onDismissRecovery(rec.notebookId)}
                          className="px-2 py-1 rounded border border-amber-400/60 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Header & Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  Scientific Notebooks
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Local-first storage in IndexedDB · Offline KaTeX, Instant HWR &amp; SVG plotting
                </p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search notebooks"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title or topic..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Notebooks List / Empty State */}
            {filteredNotebooks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center space-y-3">
                <FilePlus className="w-8 h-8 text-slate-400 mx-auto" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No matching notebooks
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Create a new paged or infinite scientific notebook, or use the File and Save tab to import a PDF or backup.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Notebook
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredNotebooks.map((nb) => {
                  const tplLabel =
                    PAPER_TEMPLATES.find((t) => t.id === nb.paperConfig.templateId)
                      ?.label ?? nb.paperConfig.templateId;
                  return (
                    <article
                      key={nb.id}
                      className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-4 hover:border-blue-500/70 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          {renamingId === nb.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (renameText.trim()) {
                                  onRenameNotebook(nb.id, renameText.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="flex-1 flex gap-1"
                            >
                              <input
                                autoFocus
                                type="text"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                onBlur={() => setRenamingId(null)}
                                className="flex-1 rounded border border-blue-500 px-2 py-0.5 text-sm bg-white dark:bg-slate-950"
                              />
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenNotebook(nb.id)}
                              className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 line-clamp-2"
                            >
                              {nb.title}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Favorite ${nb.title}`}
                            onClick={() => onToggleFavorite(nb.id)}
                            className={`p-1 rounded shrink-0 ${
                              nb.favorite
                                ? 'text-amber-500'
                                : 'text-slate-400 hover:text-amber-500'
                            }`}
                          >
                            <Star
                              className="w-4 h-4"
                              fill={nb.favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>

                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                          <span>
                            {nb.mode === 'infinite'
                              ? 'Infinite Canvas'
                              : `${nb.paperConfig.sizeId} Paged (${formatUnitValue(nb.paperConfig.width, stylusSettings.unit)} × ${formatUnitValue(nb.paperConfig.height, stylusSettings.unit)})`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{tplLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {nb.pages.length} {nb.pages.length === 1 ? 'page' : 'pages'}
                          </span>
                        </div>

                        {nb.tags.length > 0 && (
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {nb.tags.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatTime(nb.updatedAt)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenNotebook(nb.id)}
                            className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            aria-label={`Rename ${nb.title}`}
                            title="Rename"
                            onClick={() => {
                              setRenamingId(nb.id);
                              setRenameText(nb.title);
                            }}
                            className="px-2 py-1 rounded text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate ${nb.title}`}
                            title="Duplicate"
                            onClick={() => onDuplicateNotebook(nb.id)}
                            className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Export ${nb.title} backup`}
                            title="Export .eulerpad.json"
                            onClick={() => exportNotebookNativeJson(nb)}
                            className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${nb.title}`}
                            title="Delete"
                            onClick={() => onDeleteNotebook(nb.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </main>
        </div>
      )}

      {/* Tab 2: File and Save */}
      {activeTab === 'file-save' && (
        <main className="flex-1 max-w-5xl w-full mx-auto p-5 sm:p-8 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              File and Save
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Import PDFs for annotation, restore backups, or save your complete local notebook library.
            </p>
          </div>

          {fileStatusMsg && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between">
              <span>{fileStatusMsg}</span>
              <button
                type="button"
                onClick={() => setFileStatusMsg(null)}
                className="p-1 rounded hover:bg-blue-100 dark:hover:bg-blue-900"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Import PDF */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <FileUp className="w-5 h-5" />
                </div>
                <h2 className="text-sm font-semibold">Import PDF</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Convert any multi-page PDF paper, lecture slide deck, or problem set into an annotatable notebook locally.
                </p>
              </div>
              <button
                type="button"
                disabled={pdfImporting}
                onClick={() => pdfInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60"
              >
                <FileText className="w-4 h-4" />
                {pdfImporting ? 'Importing PDF Pages...' : 'Choose PDF File'}
              </button>
            </div>

            {/* Restore Backup */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <h2 className="text-sm font-semibold">Restore Backup</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Import a single notebook or full library archive (<code>.eulerpad.json</code> / <code>.json</code>) with all strokes, math, and plots intact.
                </p>
              </div>
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-4 h-4" />
                Restore .eulerpad.json
              </button>
            </div>

            {/* Save Full Library Backup */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <FileArchive className="w-5 h-5" />
                </div>
                <h2 className="text-sm font-semibold">Save Full Library Backup</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Download all {notebooks.length} local notebook{notebooks.length === 1 ? '' : 's'} into one portable archive for safekeeping or migration.
                </p>
              </div>
              <button
                type="button"
                disabled={notebooks.length === 0}
                onClick={() => exportLibraryBackupJson(notebooks)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
                Save Library Archive
              </button>
            </div>
          </div>

          {/* Recovery Snapshots */}
          {recoverySnapshots.length > 0 && (
            <section className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-5 space-y-3">
              <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Local Recovery Snapshots ({recoverySnapshots.length})
              </h2>
              <div className="space-y-2">
                {recoverySnapshots.map((rec) => (
                  <div
                    key={rec.notebookId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-slate-900/60 px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{rec.snapshot.title}</strong> · Saved {formatTime(rec.savedAt)}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onRestoreRecovery(rec.snapshot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white hover:bg-amber-700"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDismissRecovery(rec.notebookId)}
                        className="px-2 py-1 rounded border border-amber-400/60"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Individual Notebook Save List */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Individual Notebook Backups</h2>
              <span className="text-xs text-slate-500">{notebooks.length} stored locally</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notebooks.map((nb) => (
                <div
                  key={nb.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {nb.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {nb.pages.length} {nb.pages.length === 1 ? 'page' : 'pages'} · Updated {formatTime(nb.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenNotebook(nb.id)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => exportNotebookNativeJson(nb)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:opacity-90"
                    >
                      <Download className="w-3 h-3" />
                      Save .json
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>
      )}

      {/* Tab 3: Setting and Guide */}
      {activeTab === 'settings-guide' && (
        <main className="flex-1 max-w-5xl w-full mx-auto p-5 sm:p-8 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Setting and Guide
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Customize Day &amp; Night themes, Laptop/Tablet input profiles, measurement units, stylus calibration, and offline OCR documentation.
            </p>
          </div>

          {/* Themes Card */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-semibold">Day &amp; Night Themes</h2>
              </div>
              <button
                type="button"
                onClick={() => onThemeChange('system')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
                  theme === 'system'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                System Auto
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5" />
                  Day Themes
                </p>
                <div className="space-y-2">
                  {dayThemes.map((t) => {
                    const active =
                      theme === t.id || (theme === 'light' && t.id === 'day-paper');
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onThemeChange(t.id)}
                        className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-md border border-slate-300 shrink-0 flex items-center justify-center"
                            style={{backgroundColor: t.swatchBg}}
                          >
                            <span
                              className="w-3 h-3 rounded-full"
                              style={{backgroundColor: t.swatchAccent}}
                            />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold truncate">{t.label}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {t.description}
                            </span>
                          </span>
                        </span>
                        {active && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5" />
                  Night Themes
                </p>
                <div className="space-y-2">
                  {nightThemes.map((t) => {
                    const active =
                      theme === t.id || (theme === 'dark' && t.id === 'night-midnight');
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onThemeChange(t.id)}
                        className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-md border border-slate-600 shrink-0 flex items-center justify-center"
                            style={{backgroundColor: t.swatchBg}}
                          >
                            <span
                              className="w-3 h-3 rounded-full"
                              style={{backgroundColor: t.swatchAccent}}
                            />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold truncate">{t.label}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {t.description}
                            </span>
                          </span>
                        </span>
                        {active && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Stylus Calibration & Units Card */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <PenTool className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-semibold">
                Stylus Calibration, Input Profile &amp; Measurement Units
              </h2>
            </div>
            <StylusCalibrationContent settings={stylusSettings} onChange={onStylusChange} />
          </section>

          {/* Hardware & OCR Guide Card */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-semibold">Hardware &amp; OCR Guide</h2>
            </div>
            <HardwareAndOcrGuideContent />
          </section>
        </main>
      )}

      {/* New Notebook Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-nb-title"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 id="new-nb-title" className="text-base font-semibold">
                Create Scientific Notebook
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close new notebook dialog"
                className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label htmlFor="nb-title-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notebook Title
                </label>
                <input
                  id="nb-title-input"
                  autoFocus
                  type="text"
                  value={nbTitle}
                  onChange={(e) => setNbTitle(e.target.value)}
                  placeholder="e.g., Classical Mechanics — Lagrangian Dynamics"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Workspace Mode */}
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Canvas Environment
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNbMode('paged')}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                      nbMode === 'paged'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Page-Based Notebook
                    <span className="block text-[11px] font-normal opacity-75">
                      Standard A4/Letter sheets, multi-page PDF export
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNbMode('infinite')}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                      nbMode === 'infinite'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Infinite Canvas
                    <span className="block text-[11px] font-normal opacity-75">
                      Unbounded pan &amp; zoom workspace
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nb-tpl-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Paper Template
                  </label>
                  <select
                    id="nb-tpl-select"
                    value={nbTemplate}
                    onChange={(e) => setNbTemplate(e.target.value as PaperTemplateId)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs"
                  >
                    {PAPER_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="nb-folder-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Folder
                  </label>
                  <select
                    id="nb-folder-select"
                    value={nbFolderId}
                    onChange={(e) => setNbFolderId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs"
                  >
                    <option value="">No Folder</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {nbMode === 'paged' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="nb-size-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Paper Size
                    </label>
                    <select
                      id="nb-size-select"
                      value={nbSize}
                      onChange={(e) => setNbSize(e.target.value as PaperSizeId)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs"
                    >
                      {Object.values(PAPER_SIZES).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label} ({s.mmLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="nb-orient-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Orientation
                    </label>
                    <select
                      id="nb-orient-select"
                      value={nbOrient}
                      onChange={(e) => setNbOrient(e.target.value as PaperOrientation)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="nb-tags-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  id="nb-tags-input"
                  type="text"
                  value={nbTags}
                  onChange={(e) => setNbTags(e.target.value)}
                  placeholder="Physics, Calculus, Lab 3"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                Create Notebook
              </button>
            </div>
          </form>
        </div>
      )}

      {/* iOS Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 shadow-xl space-y-3">
            <h3 className="text-sm font-semibold">Install EulerPad on iPhone / iPad</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
