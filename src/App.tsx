import {useCallback, useEffect, useState} from 'react';
import type {
  FolderItem,
  NotebookDocument,
  PaperConfig,
  SavedPaperTemplate,
  StylusSettings,
  ThemeMode,
} from './types/notebook';
import {
  clearRecoverySnapshot,
  DEFAULT_STYLUS_SETTINGS,
  deleteFolderById,
  deleteNotebookById,
  getAllRecoverySnapshots,
  initializeDatabase,
  saveCustomTemplate,
  saveFolder,
  saveNotebook,
  savePreferences,
  saveRecoverySnapshot,
} from './storage/indexedDb';
import {createDefaultPaperConfig} from './utils/paperTemplates';
import {useOnlineStatus} from './utils/pwa';
import {isNightTheme, normalizeThemeMode} from './utils/themes';
import {ErrorBoundary} from './components/ErrorBoundary';
import {Dashboard} from './components/Dashboard';
import {Workspace} from './components/Workspace';
import {CalibrationModal} from './components/CalibrationModal';

export default function App() {
  const [loading, setLoading] = useState(true);
  const [notebooks, setNotebooks] = useState<NotebookDocument[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<SavedPaperTemplate[]>([]);
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [stylusSettings, setStylusSettings] = useState<StylusSettings>(
    DEFAULT_STYLUS_SETTINGS
  );
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [recoverySnapshots, setRecoverySnapshots] = useState<
    Array<{notebookId: string; savedAt: number; snapshot: NotebookDocument}>
  >([]);
  const [showCalibration, setShowCalibration] = useState(false);

  const isOnline = useOnlineStatus();

  // Resolve effective darkMode boolean & theme id from theme + system preference
  const [systemDark, setSystemDark] = useState(
    typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const darkMode = isNightTheme(theme, systemDark);
  const resolvedThemeId = normalizeThemeMode(theme, systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    root.setAttribute('data-theme', resolvedThemeId);
  }, [darkMode, resolvedThemeId]);

  // Initialize IndexedDB & recovery check
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [data, recs] = await Promise.all([
          initializeDatabase(),
          getAllRecoverySnapshots(),
        ]);
        if (!mounted) return;
        setNotebooks(data.notebooks);
        setFolders(data.folders);
        setSavedTemplates(data.templates);
        setTheme(data.prefs.theme);
        setStylusSettings({
          ...DEFAULT_STYLUS_SETTINGS,
          ...data.prefs.stylus,
        });
        // Only show recovery snapshots that are newer than stored notebook
        const meaningfulRecs = recs.filter((r) => {
          const existing = data.notebooks.find((n) => n.id === r.notebookId);
          return !existing || r.savedAt > existing.updatedAt + 2000;
        });
        setRecoverySnapshots(meaningfulRecs);
      } catch (err) {
        console.error('Local workspace initialization error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const persistPrefs = useCallback(
    (nextTheme: ThemeMode, nextStylus: StylusSettings) => {
      savePreferences({theme: nextTheme, stylus: nextStylus, seeded: true}).catch(
        (err) => console.error('Failed to persist preferences:', err)
      );
    },
    []
  );

  const handleThemeChange = (next: ThemeMode) => {
    setTheme(next);
    persistPrefs(next, stylusSettings);
  };

  const handleStylusChange = (next: StylusSettings) => {
    setStylusSettings(next);
    persistPrefs(theme, next);
  };

  const handleSaveNotebook = useCallback(async (nb: NotebookDocument) => {
    setNotebooks((prev) => {
      const exists = prev.some((n) => n.id === nb.id);
      const next = exists
        ? prev.map((n) => (n.id === nb.id ? nb : n))
        : [nb, ...prev];
      return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
    });
    try {
      await saveNotebook(nb);
    } catch (err) {
      console.error('Failed to save notebook to IndexedDB:', err);
    }
  }, []);

  const handleSaveRecovery = useCallback(async (nb: NotebookDocument) => {
    try {
      await saveRecoverySnapshot(nb);
    } catch (err) {
      console.error('Failed to save recovery snapshot:', err);
    }
  }, []);

  const activeNotebook = notebooks.find((n) => n.id === activeNotebookId) ?? null;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 text-sm">
        Loading local scientific workspace...
      </div>
    );
  }

  return (
    <ErrorBoundary onReset={() => setActiveNotebookId(null)}>
      {activeNotebook ? (
        <Workspace
          key={activeNotebook.id}
          notebook={activeNotebook}
          darkMode={darkMode}
          systemDark={systemDark}
          theme={theme}
          stylusSettings={stylusSettings}
          savedTemplates={savedTemplates}
          onThemeChange={handleThemeChange}
          onStylusChange={handleStylusChange}
          onBack={() => {
            clearRecoverySnapshot(activeNotebook.id);
            setActiveNotebookId(null);
          }}
          onSaveNotebook={handleSaveNotebook}
          onSaveRecovery={handleSaveRecovery}
          onSaveCustomTemplate={async (name, config: PaperConfig) => {
            const tpl: SavedPaperTemplate = {
              id: `tpl_${Date.now()}`,
              name,
              config,
              createdAt: Date.now(),
            };
            await saveCustomTemplate(tpl);
            setSavedTemplates((prev) => [...prev, tpl]);
          }}
          onOpenCalibration={() => setShowCalibration(true)}
        />
      ) : (
        <Dashboard
          notebooks={notebooks}
          folders={folders}
          theme={theme}
          systemDark={systemDark}
          stylusSettings={stylusSettings}
          recoverySnapshots={recoverySnapshots}
          onThemeChange={handleThemeChange}
          onStylusChange={handleStylusChange}
          onOpenNotebook={(id) => setActiveNotebookId(id)}
          onCreateNotebook={async (opts) => {
            const now = Date.now();
            const paperConfig = createDefaultPaperConfig(
              opts.templateId,
              opts.sizeId,
              opts.orientation
            );
            const nb: NotebookDocument = {
              id: `nb_${now}`,
              folderId: opts.folderId,
              title: opts.title,
              tags: opts.tags,
              favorite: false,
              mode: opts.mode,
              paperConfig,
              pages: [
                {
                  id: `page_${now}_1`,
                  index: 0,
                  paperConfig,
                  strokes: [],
                  objects: [],
                },
              ],
              createdAt: now,
              updatedAt: now,
            };
            await handleSaveNotebook(nb);
            setActiveNotebookId(nb.id);
          }}
          onImportNotebook={async (nb) => {
            await handleSaveNotebook(nb);
            setActiveNotebookId(nb.id);
          }}
          onImportLibrary={async (nbs) => {
            for (const nb of nbs) {
              await handleSaveNotebook(nb);
            }
          }}
          onDeleteNotebook={async (id) => {
            await deleteNotebookById(id);
            await clearRecoverySnapshot(id);
            setNotebooks((prev) => prev.filter((n) => n.id !== id));
          }}
          onDuplicateNotebook={async (id) => {
            const orig = notebooks.find((n) => n.id === id);
            if (!orig) return;
            const now = Date.now();
            const copy: NotebookDocument = {
              ...JSON.parse(JSON.stringify(orig)),
              id: `nb_${now}`,
              title: `${orig.title} (Copy)`,
              createdAt: now,
              updatedAt: now,
            };
            await handleSaveNotebook(copy);
          }}
          onToggleFavorite={async (id) => {
            const target = notebooks.find((n) => n.id === id);
            if (!target) return;
            await handleSaveNotebook({...target, favorite: !target.favorite});
          }}
          onRenameNotebook={async (id, nextTitle) => {
            const target = notebooks.find((n) => n.id === id);
            if (!target) return;
            await handleSaveNotebook({
              ...target,
              title: nextTitle,
              updatedAt: Date.now(),
            });
          }}
          onCreateFolder={async (name) => {
            const folder: FolderItem = {
              id: `folder_${Date.now()}`,
              name,
              parentId: null,
              createdAt: Date.now(),
            };
            await saveFolder(folder);
            setFolders((prev) =>
              [...prev, folder].sort((a, b) => a.name.localeCompare(b.name))
            );
          }}
          onDeleteFolder={async (id) => {
            await deleteFolderById(id);
            setFolders((prev) => prev.filter((f) => f.id !== id));
            // Detach notebooks from deleted folder cleanly
            for (const nb of notebooks) {
              if (nb.folderId === id) {
                await handleSaveNotebook({...nb, folderId: null});
              }
            }
          }}
          onRestoreRecovery={async (snapshot) => {
            await handleSaveNotebook({...snapshot, updatedAt: Date.now()});
            await clearRecoverySnapshot(snapshot.id);
            setRecoverySnapshots((prev) =>
              prev.filter((r) => r.notebookId !== snapshot.id)
            );
            setActiveNotebookId(snapshot.id);
          }}
          onDismissRecovery={async (notebookId) => {
            await clearRecoverySnapshot(notebookId);
            setRecoverySnapshots((prev) =>
              prev.filter((r) => r.notebookId !== notebookId)
            );
          }}
        />
      )}

      {showCalibration && (
        <CalibrationModal
          settings={stylusSettings}
          onChange={handleStylusChange}
          onClose={() => setShowCalibration(false)}
        />
      )}

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          Offline Mode — Local IndexedDB &amp; KaTeX Active
        </div>
      )}
    </ErrorBoundary>
  );
}
