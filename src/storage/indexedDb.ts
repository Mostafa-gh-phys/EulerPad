import type {
  FolderItem,
  InkPoint,
  InkStroke,
  NotebookDocument,
  SavedPaperTemplate,
  StylusSettings,
  ThemeMode,
} from '../types/notebook';
import {computeStrokeBBox} from '../engine/inkMath';
import {createDefaultPaperConfig} from '../utils/paperTemplates';

const DB_NAME = 'EulerPadDB';
const DB_VERSION = 1;

const STORE_NOTEBOOKS = 'notebooks';
const STORE_FOLDERS = 'folders';
const STORE_TEMPLATES = 'templates';
const STORE_SETTINGS = 'settings';
const STORE_RECOVERY = 'recovery';

export interface AppPreferences {
  theme: ThemeMode;
  stylus: StylusSettings;
  seeded: boolean;
}

export const DEFAULT_STYLUS_SETTINGS: StylusSettings = {
  penOnlyMode: false,
  palmRejection: true,
  touchNavigation: true,
  pressureCurve: 'linear',
  stabilization: 0.35,
  holdToShape: true,
  barrelButtonAction: 'eraser',
  eraserButtonBehavior: 'stroke',
  toolbarPosition: 'top',
  accentColor: '#2563EB',
  unit: 'px',
  deviceMode: 'pc',
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NOTEBOOKS)) {
          db.createObjectStore(STORE_NOTEBOOKS, {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
          db.createObjectStore(STORE_FOLDERS, {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
          db.createObjectStore(STORE_TEMPLATES, {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, {keyPath: 'key'});
        }
        if (!db.objectStoreNames.contains(STORE_RECOVERY)) {
          db.createObjectStore(STORE_RECOVERY, {keyPath: 'notebookId'});
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB open blocked'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
  return dbPromise;
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      let settled = false;
      req.onsuccess = () => {
        settled = true;
        resolve(req.result);
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          reject(req.error);
        }
      };
      tx.onabort = () => {
        if (!settled) {
          settled = true;
          reject(tx.error ?? new Error('IndexedDB transaction aborted'));
        }
      };
      tx.onerror = () => {
        if (!settled) {
          settled = true;
          reject(tx.error ?? new Error('IndexedDB transaction error'));
        }
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
}

function makeWaveStroke(
  id: string,
  startX: number,
  startY: number,
  color: string
): InkStroke {
  const pts: InkPoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const x = startX + t * 220;
    const y = startY + Math.sin(t * Math.PI * 3) * 14;
    pts.push({
      x,
      y,
      pressure: 0.35 + 0.5 * Math.sin(t * Math.PI),
      tiltX: 12,
      tiltY: 4,
      twist: 0,
      t: i * 8,
    });
  }
  return {
    id,
    tool: 'fountain',
    color,
    baseWidth: 2.6,
    opacity: 1,
    lineStyle: 'solid',
    points: pts,
    bbox: computeStrokeBBox(pts, 4),
    createdAt: Date.now(),
  };
}

function createSeedData(): {
  folders: FolderItem[];
  notebooks: NotebookDocument[];
} {
  const now = Date.now();
  const folderPhysics: FolderItem = {
    id: 'folder_physics',
    name: 'Quantum & Theoretical Physics',
    parentId: null,
    createdAt: now - 86400000 * 3,
  };
  const folderMath: FolderItem = {
    id: 'folder_math',
    name: 'Applied Mathematics',
    parentId: null,
    createdAt: now - 86400000 * 2,
  };

  const nb1Paper = createDefaultPaperConfig('engineering', 'A4', 'portrait');
  const nb1: NotebookDocument = {
    id: 'nb_quantum_oscillator',
    folderId: folderPhysics.id,
    title: 'Quantum Harmonic Oscillator — Derivations',
    tags: ['Physics', 'Quantum', 'PDE'],
    favorite: true,
    mode: 'paged',
    paperConfig: nb1Paper,
    createdAt: now - 86400000 * 2,
    updatedAt: now - 3600000,
    pages: [
      {
        id: 'page_qho_1',
        index: 0,
        paperConfig: nb1Paper,
        bookmarkLabel: 'Ladder Operators',
        strokes: [makeWaveStroke('seed_wave_1', 96, 200, '#2563EB')],
        objects: [
          {
            id: 'obj_qho_title',
            type: 'text',
            x: 92,
            y: 72,
            width: 580,
            height: 44,
            rotation: 0,
            text: '1D Quantum Harmonic Oscillator — Algebraic Factorization',
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 20,
            fontWeight: '700',
            align: 'left',
            lineHeight: 1.35,
            color: '#0F172A',
          },
          {
            id: 'obj_qho_eq1',
            type: 'latex',
            x: 96,
            y: 252,
            width: 560,
            height: 76,
            rotation: 0,
            latex:
              '\\hat{H} = \\frac{\\hat{p}^2}{2m} + \\frac{1}{2}m\\omega^2\\hat{x}^2 = \\hbar\\omega\\left(\\hat{a}^\\dagger\\hat{a} + \\frac{1}{2}\\right)',
            displayMode: true,
            renderStyle: 'typeset',
            fontSize: 20,
            color: '#0F172A',
          },
          {
            id: 'obj_qho_eq2',
            type: 'latex',
            x: 96,
            y: 344,
            width: 520,
            height: 68,
            rotation: 0,
            latex:
              '\\psi_0(x) = \\left(\\frac{m\\omega}{\\pi\\hbar}\\right)^{1/4} \\exp\\left(-\\frac{m\\omega x^2}{2\\hbar}\\right)',
            displayMode: true,
            renderStyle: 'handwritten',
            fontSize: 21,
            color: '#1D4ED8',
          },
          {
            id: 'obj_qho_plot',
            type: 'plot',
            x: 96,
            y: 440,
            width: 580,
            height: 320,
            rotation: 0,
            system: 'cartesian',
            xMin: -4,
            xMax: 4,
            yMin: -0.6,
            yMax: 1.4,
            tMin: 0,
            tMax: 6.283,
            titleLatex: 'Ground State Wavefunction & Potential',
            xLabelLatex: 'x',
            yLabelLatex: '\\psi_0(x)',
            showGrid: true,
            showAxes: true,
            tangentAtX: 0.7,
            functions: [
              {
                id: 'fn_gauss',
                label: 'exp(-x^2)',
                expression: 'exp(-x^2)',
                color: '#2563EB',
                strokeWidth: 2.5,
                visible: true,
              },
              {
                id: 'fn_psi1',
                label: 'x * exp(-x^2)',
                expression: '1.4 * x * exp(-x^2)',
                color: '#0891B2',
                strokeWidth: 2,
                visible: true,
              },
            ],
            markers: [{id: 'mk_peak', x: 0, y: 1, label: '(0, 1)'}],
          },
        ],
      },
    ],
  };

  const nb2Paper = createDefaultPaperConfig('coordinate', 'A4', 'landscape');
  const nb2: NotebookDocument = {
    id: 'nb_maxwell_infinite',
    folderId: folderPhysics.id,
    title: 'Electromagnetism — Maxwell Field Workspace',
    tags: ['Physics', 'EM', 'Infinite'],
    favorite: false,
    mode: 'infinite',
    paperConfig: nb2Paper,
    createdAt: now - 86400000,
    updatedAt: now - 7200000,
    pages: [
      {
        id: 'page_em_inf',
        index: 0,
        paperConfig: nb2Paper,
        strokes: [],
        objects: [
          {
            id: 'obj_em_title',
            type: 'text',
            x: 80,
            y: 60,
            width: 480,
            height: 40,
            rotation: 0,
            text: 'Maxwell Equations in Differential Form',
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 20,
            fontWeight: '700',
            align: 'left',
            lineHeight: 1.35,
            color: '#0F172A',
          },
          {
            id: 'obj_em_eq',
            type: 'latex',
            x: 80,
            y: 120,
            width: 460,
            height: 150,
            rotation: 0,
            latex:
              '\\begin{aligned} \\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\ \\nabla \\times \\mathbf{B} &= \\mu_0\\mathbf{J} + \\mu_0\\varepsilon_0\\frac{\\partial\\mathbf{E}}{\\partial t} \\end{aligned}',
            displayMode: true,
            renderStyle: 'typeset',
            fontSize: 20,
            color: '#0F172A',
          },
          {
            id: 'obj_em_plot',
            type: 'plot',
            x: 80,
            y: 300,
            width: 540,
            height: 290,
            rotation: 0,
            system: 'cartesian',
            xMin: -6.28,
            xMax: 6.28,
            yMin: -1.5,
            yMax: 1.5,
            tMin: 0,
            tMax: 6.283,
            titleLatex: 'Travelling Plane Wave E(x) & B(x)',
            xLabelLatex: 'kx',
            yLabelLatex: 'Amplitude',
            showGrid: true,
            showAxes: true,
            tangentAtX: null,
            functions: [
              {
                id: 'fn_sin',
                label: 'sin(x)',
                expression: 'sin(x)',
                color: '#2563EB',
                strokeWidth: 2.5,
                visible: true,
              },
              {
                id: 'fn_cos',
                label: '0.7*cos(x)',
                expression: '0.7*cos(x)',
                color: '#D97706',
                strokeWidth: 2,
                visible: true,
              },
            ],
            markers: [],
          },
        ],
      },
    ],
  };

  const nb3Paper = createDefaultPaperConfig('dotted', 'A4', 'portrait');
  const nb3: NotebookDocument = {
    id: 'nb_polar_geometry',
    folderId: folderMath.id,
    title: 'Polar & Parametric Curves Reference',
    tags: ['Calculus', 'Geometry'],
    favorite: true,
    mode: 'paged',
    paperConfig: nb3Paper,
    createdAt: now - 43200000,
    updatedAt: now - 1800000,
    pages: [
      {
        id: 'page_polar_1',
        index: 0,
        paperConfig: nb3Paper,
        bookmarkLabel: 'Cardioid Curve',
        strokes: [],
        objects: [
          {
            id: 'obj_pol_eq',
            type: 'latex',
            x: 84,
            y: 80,
            width: 440,
            height: 60,
            rotation: 0,
            latex: 'r(\\theta) = 1 + \\cos(\\theta), \\quad A = \\frac{1}{2}\\int_0^{2\\pi} r^2\\,d\\theta = \\frac{3\\pi}{2}',
            displayMode: true,
            renderStyle: 'typeset',
            fontSize: 18,
            color: '#0F172A',
          },
          {
            id: 'obj_pol_plot',
            type: 'plot',
            x: 84,
            y: 170,
            width: 520,
            height: 360,
            rotation: 0,
            system: 'polar',
            xMin: -1.5,
            xMax: 2.5,
            yMin: -2,
            yMax: 2,
            tMin: 0,
            tMax: 6.28318,
            titleLatex: 'Cardioid Polar Trajectory',
            xLabelLatex: 'x',
            yLabelLatex: 'y',
            showGrid: true,
            showAxes: true,
            tangentAtX: null,
            functions: [
              {
                id: 'fn_cardioid',
                label: '1 + cos(theta)',
                expression: '1 + cos(theta)',
                color: '#0891B2',
                strokeWidth: 2.5,
                visible: true,
              },
            ],
            markers: [],
          },
        ],
      },
    ],
  };

  return {folders: [folderPhysics, folderMath], notebooks: [nb1, nb2, nb3]};
}

export async function loadPreferences(): Promise<AppPreferences> {
  const row = await withStore<{key: string; value: AppPreferences} | undefined>(
    STORE_SETTINGS,
    'readonly',
    (s) => s.get('app_prefs')
  );
  if (row?.value) {
    return {
      theme: row.value.theme ?? 'system',
      stylus: {...DEFAULT_STYLUS_SETTINGS, ...row.value.stylus},
      seeded: row.value.seeded ?? true,
    };
  }
  return {theme: 'system', stylus: DEFAULT_STYLUS_SETTINGS, seeded: false};
}

export async function savePreferences(prefs: AppPreferences): Promise<void> {
  await withStore(STORE_SETTINGS, 'readwrite', (s) =>
    s.put({key: 'app_prefs', value: prefs})
  );
}

export async function initializeDatabase(): Promise<{
  notebooks: NotebookDocument[];
  folders: FolderItem[];
  templates: SavedPaperTemplate[];
  prefs: AppPreferences;
}> {
  let prefs = await loadPreferences();
  let notebooks = await withStore<NotebookDocument[]>(
    STORE_NOTEBOOKS,
    'readonly',
    (s) => s.getAll()
  );
  let folders = await withStore<FolderItem[]>(STORE_FOLDERS, 'readonly', (s) =>
    s.getAll()
  );
  const templates = await withStore<SavedPaperTemplate[]>(
    STORE_TEMPLATES,
    'readonly',
    (s) => s.getAll()
  );

  if (!prefs.seeded && notebooks.length === 0) {
    const seed = createSeedData();
    for (const f of seed.folders) {
      await withStore(STORE_FOLDERS, 'readwrite', (s) => s.put(f));
    }
    for (const nb of seed.notebooks) {
      await withStore(STORE_NOTEBOOKS, 'readwrite', (s) => s.put(nb));
    }
    prefs = {...prefs, seeded: true};
    await savePreferences(prefs);
    notebooks = seed.notebooks;
    folders = seed.folders;
  }

  notebooks.sort((a, b) => b.updatedAt - a.updatedAt);
  folders.sort((a, b) => a.name.localeCompare(b.name));

  return {notebooks, folders, templates, prefs};
}

export async function saveNotebook(nb: NotebookDocument): Promise<void> {
  await withStore(STORE_NOTEBOOKS, 'readwrite', (s) => s.put(nb));
}

export async function deleteNotebookById(id: string): Promise<void> {
  await withStore(STORE_NOTEBOOKS, 'readwrite', (s) => s.delete(id));
}

export async function saveFolder(folder: FolderItem): Promise<void> {
  await withStore(STORE_FOLDERS, 'readwrite', (s) => s.put(folder));
}

export async function deleteFolderById(id: string): Promise<void> {
  await withStore(STORE_FOLDERS, 'readwrite', (s) => s.delete(id));
}

export async function saveCustomTemplate(tpl: SavedPaperTemplate): Promise<void> {
  await withStore(STORE_TEMPLATES, 'readwrite', (s) => s.put(tpl));
}

export async function saveRecoverySnapshot(nb: NotebookDocument): Promise<void> {
  await withStore(STORE_RECOVERY, 'readwrite', (s) =>
    s.put({notebookId: nb.id, savedAt: Date.now(), snapshot: nb})
  );
}

export async function getAllRecoverySnapshots(): Promise<
  Array<{notebookId: string; savedAt: number; snapshot: NotebookDocument}>
> {
  return withStore(STORE_RECOVERY, 'readonly', (s) => s.getAll());
}

export async function clearRecoverySnapshot(notebookId: string): Promise<void> {
  await withStore(STORE_RECOVERY, 'readwrite', (s) => s.delete(notebookId));
}
