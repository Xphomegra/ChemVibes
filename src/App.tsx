import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Clipboard,
  Copy,
  Crosshair,
  Download,
  Eraser,
  FilePlus2,
  Hand,
  Minus,
  MousePointer,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  RefreshCw,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { computeMolecularProperties, uid } from './chem/chemistry';
import { getElementInfo, QUICK_ELEMENTS } from './chem/elements';
import { clean2DStructure } from './chem/layout';
import { molfileToMolecule } from './chem/molfile';
import { moleculeToSmiles, smilesToMolecule } from './chem/smiles';
import { TEMPLATE_PRESETS } from './chem/templates';
import { DisplaySettings, FunctionalGroupId, Molecule, ToolCategory } from './chem/types';
import { ChemCanvasStage } from './components/ChemCanvasStage';
import { ImportExportModal } from './components/ImportExportModal';
import { PeriodicTableModal } from './components/PeriodicTableModal';
import { PropertiesPanel } from './components/PropertiesPanel';
import { TemplatesModal } from './components/TemplatesModal';
import {
  AromaticBondIcon,
  BenzeneIcon,
  ChainIcon,
  DashDownIcon,
  DoubleBondIcon,
  NaphthaleneIcon,
  Ring3Icon,
  Ring4Icon,
  Ring5Icon,
  Ring6Icon,
  Ring7Icon,
  SingleBondIcon,
  TripleBondIcon,
  WavyBondIcon,
  WedgeUpIcon,
} from './components/ToolbarIcons';

const STORAGE_KEY = 'chemcanvas_workspace_v1';

const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  cpkColors: true,
  showExplicitCarbons: false,
  showTerminalMethyls: false,
  showImplicitHydrogens: true,
  showAtomNumbers: false,
  showValenceWarnings: true,
  showGrid: true,
  bondThickness: 1.85,
};

const QUICK_GROUPS: Array<{ id: FunctionalGroupId; label: string; title: string }> = [
  { id: 'OH', label: 'OH', title: 'Hydroxyl (–OH)' },
  { id: 'NH2', label: 'NH₂', title: 'Amino (–NH₂)' },
  { id: 'COOH', label: 'CO₂H', title: 'Carboxylic Acid (–COOH)' },
  { id: 'NO2', label: 'NO₂', title: 'Nitro (–NO₂)' },
  { id: 'OMe', label: 'OMe', title: 'Methoxy (–OCH₃)' },
  { id: 'CF3', label: 'CF₃', title: 'Trifluoromethyl (–CF₃)' },
  { id: 'Ph', label: 'Ph', title: 'Phenyl (–C₆H₅)' },
];

const TOOL_HINTS: Record<ToolCategory, string> = {
  select: 'Click atom/bond to select · Drag to move · Drag canvas for marquee · Double-click atom to edit',
  lasso: 'Drag around atoms to select a region · Shift+click to toggle selection',
  pan: 'Drag canvas to pan · Scroll wheel to zoom',
  erase: 'Click any atom or bond to delete it immediately',
  'bond-single': 'Click atom to sprout bond · Drag to draw/connect · Click bond to cycle order (1→2→3)',
  'bond-double': 'Click or drag to draw double bond · Click existing bond to toggle double',
  'bond-triple': 'Click or drag to draw triple bond · Click existing bond to toggle triple',
  'bond-up': 'Draw solid stereo wedge · Click existing wedge to flip direction',
  'bond-down': 'Draw hashed stereo wedge · Click existing wedge to flip direction',
  'bond-either': 'Draw wavy unspecified stereobond',
  'bond-aromatic': 'Draw dashed aromatic bond',
  chain: 'Drag from an atom or empty canvas to draw a zig-zag carbon chain',
  'charge-plus': 'Click an atom to increment formal charge (+1)',
  'charge-minus': 'Click an atom to decrement formal charge (−1)',
  'ring-3': 'Click canvas to place cyclopropane · Hover atom to sprout · Hover bond to fuse',
  'ring-4': 'Click canvas to place cyclobutane · Hover atom to sprout · Hover bond to fuse',
  'ring-5': 'Click canvas to place cyclopentane · Hover atom to sprout · Hover bond to fuse',
  'ring-6': 'Click canvas to place cyclohexane · Hover atom to sprout · Hover bond to fuse',
  'ring-benzene': 'Click canvas to place benzene · Hover atom to sprout · Hover bond to fuse',
  'ring-7': 'Click canvas to place cycloheptane · Hover atom to sprout · Hover bond to fuse',
  'ring-naphthalene': 'Click canvas to place naphthalene · Hover bond to fuse',
  atom: 'Click an existing atom to replace its element, or click canvas to place standalone atom',
  group: 'Click an atom to attach functional group, or click canvas to place',
};

function loadInitialMolecule(): Molecule {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.atoms) && Array.isArray(parsed?.bonds)) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return TEMPLATE_PRESETS[0].build(0, 0); // Aspirin centered at origin
}

export default function App() {
  const stageWrapperRef = useRef<HTMLDivElement>(null);

  const [molecule, setMolecule] = useState<Molecule>(() => loadInitialMolecule());
  const [history, setHistory] = useState<Molecule[]>([]);
  const [redoStack, setRedoStack] = useState<Molecule[]>([]);

  const [activeTool, setActiveTool] = useState<ToolCategory>('bond-single');
  const [activeElement, setActiveElement] = useState<string>('N');
  const [activeGroup, setActiveGroup] = useState<FunctionalGroupId>('OH');
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(DEFAULT_DISPLAY_SETTINGS);
  const [selectedAtomIds, setSelectedAtomIds] = useState<Set<string>>(new Set());

  const [zoom, setZoom] = useState<number>(1.25);
  const [viewOffset, setViewOffset] = useState<{ x: number; y: number }>({ x: 460, y: 310 });
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [externalHighlightAtomId, setExternalHighlightAtomId] = useState<string | null>(null);

  const [ptOpen, setPtOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [ioModal, setIoModal] = useState<{ open: boolean; tab: 'import' | 'export' }>({
    open: false,
    tab: 'import',
  });
  const [clipboardFragment, setClipboardFragment] = useState<Molecule | null>(null);
  const pasteCountRef = useRef<number>(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setStatusNotice(null), 2600);
  }, []);

  // Center the initial molecule in the actual stage container on first mount
  const centerViewOnMolecule = useCallback(
    (mol: Molecule, targetZoom?: number) => {
      const el = stageWrapperRef.current;
      const w = el?.clientWidth || 900;
      const h = el?.clientHeight || 600;
      const z = targetZoom ?? zoom;

      if (mol.atoms.length === 0) {
        setViewOffset({ x: w / 2, y: h / 2 });
        return;
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const a of mol.atoms) {
        if (a.x < minX) minX = a.x;
        if (a.y < minY) minY = a.y;
        if (a.x > maxX) maxX = a.x;
        if (a.y > maxY) maxY = a.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setViewOffset({
        x: w / 2 - cx * z,
        y: h / 2 - cy * z,
      });
    },
    [zoom]
  );

  useEffect(() => {
    centerViewOnMolecule(molecule, 1.25);
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist molecule to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(molecule));
    } catch {
      // Ignore quota errors
    }
  }, [molecule]);

  const commitMoleculeChange = useCallback(
    (next: Molecule, recordHistory = true) => {
      if (recordHistory) {
        setHistory((prev) => [...prev.slice(-60), molecule]);
        setRedoStack([]);
      }
      setMolecule(next);
    },
    [molecule]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r, molecule]);
      setMolecule(previous);
      setSelectedAtomIds(new Set());
      return prev.slice(0, -1);
    });
  }, [molecule]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setHistory((h) => [...h, molecule]);
      setMolecule(restored);
      setSelectedAtomIds(new Set());
      return prev.slice(0, -1);
    });
  }, [molecule]);

  const handleDeleteSelection = useCallback(() => {
    if (selectedAtomIds.size === 0) return;
    const nextAtoms = molecule.atoms.filter((a) => !selectedAtomIds.has(a.id));
    const nextBonds = molecule.bonds.filter(
      (b) => !selectedAtomIds.has(b.from) && !selectedAtomIds.has(b.to)
    );
    commitMoleculeChange({ atoms: nextAtoms, bonds: nextBonds }, true);
    setSelectedAtomIds(new Set());
  }, [commitMoleculeChange, molecule, selectedAtomIds]);

  const handleClearCanvas = () => {
    if (molecule.atoms.length === 0) return;
    commitMoleculeChange({ atoms: [], bonds: [] }, true);
    setSelectedAtomIds(new Set());
  };

  const handleClean2D = () => {
    if (molecule.atoms.length <= 1) return;
    const cleaned = clean2DStructure(molecule);
    commitMoleculeChange(cleaned, true);
    centerViewOnMolecule(cleaned);
  };

  const handleLoadOrImportMolecule = (incoming: Molecule, mode: 'replace' | 'append') => {
    if (mode === 'replace' || molecule.atoms.length === 0) {
      commitMoleculeChange(incoming, true);
      setSelectedAtomIds(new Set());
      centerViewOnMolecule(incoming, 1.25);
      setZoom(1.25);
    } else {
      // Shift incoming to the right of existing bounding box
      let maxX = -Infinity;
      let avgY = 0;
      for (const a of molecule.atoms) {
        if (a.x > maxX) maxX = a.x;
        avgY += a.y;
      }
      avgY /= molecule.atoms.length;

      let inMinX = Infinity;
      let inAvgY = 0;
      for (const a of incoming.atoms) {
        if (a.x < inMinX) inMinX = a.x;
        inAvgY += a.y;
      }
      inAvgY /= Math.max(1, incoming.atoms.length);

      const dx = maxX - inMinX + 75;
      const dy = avgY - inAvgY;
      const idRemap = new Map<string, string>();
      const shiftedAtoms = incoming.atoms.map((a) => {
        const nid = uid('a');
        idRemap.set(a.id, nid);
        return { ...a, id: nid, x: a.x + dx, y: a.y + dy };
      });
      const shiftedBonds = incoming.bonds.map((b) => ({
        ...b,
        id: uid('b'),
        from: idRemap.get(b.from) || b.from,
        to: idRemap.get(b.to) || b.to,
      }));
      const merged = {
        atoms: [...molecule.atoms, ...shiftedAtoms],
        bonds: [...molecule.bonds, ...shiftedBonds],
      };
      commitMoleculeChange(merged, true);
      setSelectedAtomIds(new Set(shiftedAtoms.map((a) => a.id)));
      centerViewOnMolecule(merged);
    }
  };

  const handleCopySelection = useCallback(() => {
    if (molecule.atoms.length === 0) return;
    const useSelection = selectedAtomIds.size > 0;
    const targetIds = useSelection
      ? selectedAtomIds
      : new Set(molecule.atoms.map((a) => a.id));

    const copiedAtoms = molecule.atoms
      .filter((a) => targetIds.has(a.id))
      .map((a) => ({ ...a }));
    const copiedBonds = molecule.bonds
      .filter((b) => targetIds.has(b.from) && targetIds.has(b.to))
      .map((b) => ({ ...b }));

    if (copiedAtoms.length === 0) return;
    const fragment: Molecule = { atoms: copiedAtoms, bonds: copiedBonds };
    setClipboardFragment(fragment);
    pasteCountRef.current = 0;

    try {
      const fragSmiles = moleculeToSmiles(fragment);
      if (fragSmiles && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(fragSmiles);
      }
    } catch {
      // Ignore clipboard permission restrictions
    }

    showNotice(
      useSelection
        ? `Copied ${copiedAtoms.length} atom${copiedAtoms.length > 1 ? 's' : ''} — press Ctrl+V to paste`
        : `Copied structure (${copiedAtoms.length} atoms) — press Ctrl+V to paste`
    );
  }, [molecule, selectedAtomIds, showNotice]);

  const handleCutSelection = useCallback(() => {
    if (selectedAtomIds.size === 0) return;
    handleCopySelection();
    handleDeleteSelection();
    showNotice(`Cut ${selectedAtomIds.size} atom${selectedAtomIds.size > 1 ? 's' : ''}`);
  }, [handleCopySelection, handleDeleteSelection, selectedAtomIds.size, showNotice]);

  const handlePasteClipboard = useCallback(async () => {
    let sourceFragment = clipboardFragment;

    if (!sourceFragment || sourceFragment.atoms.length === 0) {
      try {
        const clipText = (await navigator.clipboard?.readText())?.trim();
        if (clipText) {
          if (clipText.includes('V2000')) {
            sourceFragment = molfileToMolecule(clipText, 0, 0);
          } else {
            sourceFragment = smilesToMolecule(clipText, 0, 0);
          }
        }
      } catch {
        // Ignore clipboard read errors
      }
    }

    if (!sourceFragment || sourceFragment.atoms.length === 0) {
      showNotice('Nothing to paste — select atoms and press Ctrl+C first');
      return;
    }

    pasteCountRef.current += 1;
    const offset = 28 * pasteCountRef.current;

    const idRemap = new Map<string, string>();
    const newAtoms = sourceFragment.atoms.map((a) => {
      const newId = uid('a');
      idRemap.set(a.id, newId);
      return {
        ...a,
        id: newId,
        x: a.x + offset,
        y: a.y + offset,
      };
    });

    const newBonds = sourceFragment.bonds.map((b) => ({
      ...b,
      id: uid('b'),
      from: idRemap.get(b.from) || b.from,
      to: idRemap.get(b.to) || b.to,
    }));

    commitMoleculeChange(
      {
        atoms: [...molecule.atoms, ...newAtoms],
        bonds: [...molecule.bonds, ...newBonds],
      },
      true
    );
    setSelectedAtomIds(new Set(newAtoms.map((a) => a.id)));
    setActiveTool('select');
    showNotice(`Pasted ${newAtoms.length} atom${newAtoms.length > 1 ? 's' : ''}`);
  }, [clipboardFragment, commitMoleculeChange, molecule.atoms, molecule.bonds, showNotice]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'c') {
        const textSel = window.getSelection()?.toString();
        if (textSel) return;
        e.preventDefault();
        handleCopySelection();
        return;
      }
      if (mod && e.key.toLowerCase() === 'x') {
        const textSel = window.getSelection()?.toString();
        if (textSel) return;
        e.preventDefault();
        handleCutSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void handlePasteClipboard();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedAtomIds(new Set(molecule.atoms.map((a) => a.id)));
        setActiveTool('select');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedAtomIds.size > 0) {
          e.preventDefault();
          handleDeleteSelection();
        }
        return;
      }
      if (e.key === 'Escape') {
        setSelectedAtomIds(new Set());
        setActiveTool('select');
        return;
      }

      if (mod || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'v') setActiveTool('select');
      else if (k === 'h') setActiveTool('pan');
      else if (k === 'e') setActiveTool('erase');
      else if (k === '1') setActiveTool('bond-single');
      else if (k === '2') setActiveTool('bond-double');
      else if (k === '3') setActiveTool('bond-triple');
      else if (k === '4') setActiveTool('bond-up');
      else if (k === '5') setActiveTool('bond-down');
      else if (k === '6') setActiveTool('bond-either');
      else if (k === '7') setActiveTool('bond-aromatic');
      else if (k === 'k') setActiveTool('chain');
      else if (k === '+' || k === '=') setActiveTool('charge-plus');
      else if (k === '-') setActiveTool('charge-minus');
      else if (k === 'c') {
        setActiveElement('C');
        setActiveTool('atom');
      } else if (k === 'n') {
        setActiveElement('N');
        setActiveTool('atom');
      } else if (k === 'o') {
        setActiveElement('O');
        setActiveTool('atom');
      } else if (k === 's') {
        setActiveElement('S');
        setActiveTool('atom');
      } else if (k === 'p') {
        setActiveElement('P');
        setActiveTool('atom');
      } else if (k === 'f') {
        setActiveElement('F');
        setActiveTool('atom');
      } else if (k === 'b') {
        setActiveElement('B');
        setActiveTool('atom');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCopySelection,
    handleCutSelection,
    handleDeleteSelection,
    handlePasteClipboard,
    handleRedo,
    handleUndo,
    molecule.atoms,
    selectedAtomIds.size,
  ]);

  const properties = useMemo(() => computeMolecularProperties(molecule), [molecule]);
  const smiles = useMemo(() => moleculeToSmiles(molecule), [molecule]);

  const leftTools: Array<{
    id: ToolCategory;
    label: string;
    shortcut?: string;
    icon: React.ReactNode;
    group: 'select' | 'bond' | 'charge' | 'ring';
  }> = [
    { id: 'select', label: 'Select / Move', shortcut: 'V', icon: <MousePointer className="w-4 h-4" />, group: 'select' },
    { id: 'pan', label: 'Pan Canvas', shortcut: 'H / Space', icon: <Hand className="w-4 h-4" />, group: 'select' },
    { id: 'erase', label: 'Erase Atom/Bond', shortcut: 'E', icon: <Eraser className="w-4 h-4" />, group: 'select' },

    { id: 'bond-single', label: 'Single Bond', shortcut: '1', icon: <SingleBondIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-double', label: 'Double Bond', shortcut: '2', icon: <DoubleBondIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-triple', label: 'Triple Bond', shortcut: '3', icon: <TripleBondIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-up', label: 'Wedge Up (Stereo)', shortcut: '4', icon: <WedgeUpIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-down', label: 'Hashed Down (Stereo)', shortcut: '5', icon: <DashDownIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-either', label: 'Wavy Bond (Unspecified)', shortcut: '6', icon: <WavyBondIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'bond-aromatic', label: 'Aromatic Bond', shortcut: '7', icon: <AromaticBondIcon className="w-4 h-4" />, group: 'bond' },
    { id: 'chain', label: 'Carbon Chain', shortcut: 'K', icon: <ChainIcon className="w-4 h-4" />, group: 'bond' },

    { id: 'charge-plus', label: 'Increment Charge (+1)', shortcut: '+', icon: <Plus className="w-4 h-4" />, group: 'charge' },
    { id: 'charge-minus', label: 'Decrement Charge (−1)', shortcut: '−', icon: <Minus className="w-4 h-4" />, group: 'charge' },

    { id: 'ring-benzene', label: 'Benzene Ring', icon: <BenzeneIcon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-6', label: 'Cyclohexane', icon: <Ring6Icon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-5', label: 'Cyclopentane', icon: <Ring5Icon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-4', label: 'Cyclobutane', icon: <Ring4Icon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-3', label: 'Cyclopropane', icon: <Ring3Icon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-7', label: 'Cycloheptane', icon: <Ring7Icon className="w-4 h-4" />, group: 'ring' },
    { id: 'ring-naphthalene', label: 'Naphthalene', icon: <NaphthaleneIcon className="w-4 h-4" />, group: 'ring' },
  ];

  const isCustomElementActive =
    activeTool === 'atom' && !QUICK_ELEMENTS.includes(activeElement);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-100 text-slate-900 overflow-hidden">
      {/* Top Studio Bar */}
      <header className="h-12 shrink-0 border-b border-slate-200 bg-white px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ChemVibes
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleClearCanvas}
              title="Clear canvas"
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-slate-500" />
              <span>Templates</span>
            </button>
            <button
              type="button"
              onClick={() => setIoModal({ open: true, tab: 'import' })}
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              <span>Import</span>
            </button>

            <div className="h-4 w-px bg-slate-200 mx-1" />

            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Undo (Ctrl+Z)"
              className="rounded p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className="rounded p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCopySelection}
              disabled={molecule.atoms.length === 0}
              title={
                selectedAtomIds.size > 0
                  ? `Copy ${selectedAtomIds.size} selected atoms (Ctrl+C)`
                  : 'Copy structure (Ctrl+C)'
              }
              className="rounded p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              disabled={!clipboardFragment}
              title="Paste copied structure (Ctrl+V)"
              className="rounded p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Clipboard className="w-4 h-4" />
            </button>

            {selectedAtomIds.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelection}
                title="Delete selection (Del)"
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 transition-colors ml-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete ({selectedAtomIds.size})</span>
              </button>
            )}

            <div className="h-4 w-px bg-slate-200 mx-1" />

            <button
              type="button"
              onClick={handleClean2D}
              disabled={molecule.atoms.length <= 1}
              title="Clean 2D bond lengths and layout"
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
              <span>Clean 2D</span>
            </button>
            <button
              type="button"
              onClick={() => centerViewOnMolecule(molecule, 1.25)}
              title="Center structure in viewport"
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-slate-500" />
              <span>Center</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Zoom Controls */}
          <div className="hidden sm:flex items-center rounded border border-slate-200 bg-slate-50 px-1 py-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.35, +(z * 0.85).toFixed(2)))}
              title="Zoom Out"
              className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1.25);
                centerViewOnMolecule(molecule, 1.25);
              }}
              title="Reset Zoom"
              className="px-2 text-[11px] font-mono tabular-nums font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.0, +(z * 1.15).toFixed(2)))}
              title="Zoom In"
              className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            title={inspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
            className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">Properties</span>
          </button>

          <button
            type="button"
            onClick={() => setIoModal({ open: true, tab: 'export' })}
            className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Workspace Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Vertical Drawing Palette (MarvinSketch style) */}
        <nav
          aria-label="Drawing Tools"
          className="w-12 shrink-0 border-r border-slate-200 bg-slate-50 flex flex-col items-center py-2 gap-1 overflow-y-auto"
        >
          {leftTools.map((tool, index) => {
            const prevGroup = index > 0 ? leftTools[index - 1].group : tool.group;
            const showDivider = index > 0 && prevGroup !== tool.group;
            const isActive = activeTool === tool.id;

            return (
              <React.Fragment key={tool.id}>
                {showDivider && <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />}
                <button
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
                  className={`w-9 h-9 rounded flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-200/80 hover:text-slate-900'
                  }`}
                >
                  {tool.icon}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Center Interactive SVG Stage */}
        <div ref={stageWrapperRef} className="flex-1 flex min-w-0 relative">
          <ChemCanvasStage
            molecule={molecule}
            onChangeMolecule={commitMoleculeChange}
            activeTool={activeTool}
            activeElement={activeElement}
            activeGroup={activeGroup}
            displaySettings={displaySettings}
            selectedAtomIds={selectedAtomIds}
            onChangeSelection={setSelectedAtomIds}
            zoom={zoom}
            onChangeZoom={setZoom}
            viewOffset={viewOffset}
            onChangeViewOffset={setViewOffset}
            warnings={properties.warnings}
            externalHighlightAtomId={externalHighlightAtomId}
            onCursorCoordsChange={setCursorCoords}
          />
        </div>

        {/* Right Vertical Atom & Functional Group Palette (MarvinSketch style) */}
        <nav
          aria-label="Elements and Functional Groups"
          className="w-12 shrink-0 border-l border-slate-200 bg-slate-50 flex flex-col items-center py-2 gap-1 overflow-y-auto"
        >
          {QUICK_ELEMENTS.map((sym) => {
            const info = getElementInfo(sym);
            const isActive = activeTool === 'atom' && activeElement === sym;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setActiveElement(sym);
                  setActiveTool('atom');
                }}
                title={`${info.name} (${sym})`}
                className={`w-9 h-8 rounded flex items-center justify-center text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'hover:bg-slate-200/80 bg-white border border-slate-200/80'
                }`}
                style={
                  isActive
                    ? undefined
                    : { color: displaySettings.cpkColors ? info.color : '#0F172A' }
                }
              >
                {sym}
              </button>
            );
          })}

          {isCustomElementActive && (
            <button
              type="button"
              onClick={() => setPtOpen(true)}
              title={`Selected element: ${activeElement}`}
              className="w-9 h-8 rounded flex items-center justify-center text-xs font-semibold bg-blue-600 text-white shrink-0 cursor-pointer"
            >
              {activeElement}
            </button>
          )}

          <button
            type="button"
            onClick={() => setPtOpen(true)}
            title="Open Full Periodic Table"
            className="w-9 h-8 rounded flex items-center justify-center text-[11px] font-mono font-semibold border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 transition-colors shrink-0 mt-0.5 cursor-pointer"
          >
            PT
          </button>

          <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />

          {QUICK_GROUPS.map((grp) => {
            const isActive = activeTool === 'group' && activeGroup === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => {
                  setActiveGroup(grp.id);
                  setActiveTool('group');
                }}
                title={grp.title}
                className={`w-9 h-7 rounded flex items-center justify-center text-[10px] font-mono font-semibold transition-colors shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                {grp.label}
              </button>
            );
          })}
        </nav>

        {/* Collapsible Properties & Descriptors Inspector */}
        {inspectorOpen && (
          <PropertiesPanel
            molecule={molecule}
            properties={properties}
            smiles={smiles}
            displaySettings={displaySettings}
            onUpdateDisplaySettings={(patch) =>
              setDisplaySettings((prev) => ({ ...prev, ...patch }))
            }
            onHighlightAtom={setExternalHighlightAtomId}
          />
        )}
      </div>

      {/* Bottom Precision Status Ribbon */}
      <footer className="h-7 shrink-0 border-t border-slate-200 bg-slate-50 px-4 flex items-center justify-between text-[11px] text-slate-600">
        <div className="truncate pr-4">
          {statusNotice ? (
            <span className="font-medium text-blue-700">{statusNotice}</span>
          ) : activeTool === 'atom' ? (
            `Atom Tool (${activeElement}): ${TOOL_HINTS.atom}`
          ) : activeTool === 'group' ? (
            `Group Tool (–${activeGroup}): ${TOOL_HINTS.group}`
          ) : (
            TOOL_HINTS[activeTool]
          )}
        </div>
        <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums text-[11px] text-slate-500">
          <span>
            {cursorCoords ? `X: ${cursorCoords.x}  Y: ${cursorCoords.y}` : 'X: —  Y: —'}
          </span>
          <span>·</span>
          <span>
            {molecule.atoms.length} Atoms · {molecule.bonds.length} Bonds
          </span>
          <span>·</span>
          <span>{Math.round(zoom * 100)}%</span>
        </div>
      </footer>

      {/* Modals */}
      <PeriodicTableModal
        isOpen={ptOpen}
        activeElement={activeElement}
        onSelectElement={(sym) => {
          setActiveElement(sym);
          setActiveTool('atom');
        }}
        onClose={() => setPtOpen(false)}
      />

      <TemplatesModal
        isOpen={templatesOpen}
        displaySettings={displaySettings}
        onLoadTemplate={handleLoadOrImportMolecule}
        onSelectGroupTool={(grp) => {
          setActiveGroup(grp);
          setActiveTool('group');
        }}
        onClose={() => setTemplatesOpen(false)}
      />

      <ImportExportModal
        isOpen={ioModal.open}
        initialTab={ioModal.tab}
        molecule={molecule}
        displaySettings={displaySettings}
        onImportMolecule={handleLoadOrImportMolecule}
        onClose={() => setIoModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
