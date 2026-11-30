import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtomLabelBox,
  computeAtomValenceInfo,
  findSmallRings,
  getAtomLabelBox,
  getBondTrimDistance,
  getDoubleBondOffsetDirection,
  isSymmetricDoubleBond,
  shouldShowAtomSymbol,
  uid,
} from '../chem/chemistry';
import { getElementInfo } from '../chem/elements';
import {
  attachFunctionalGroup,
  BOND_LENGTH,
  buildFusedRingOnBond,
  buildSproutedRingOnAtom,
  buildStandaloneRing,
  getBestSproutAngle,
  getRingSpec,
} from '../chem/layout';
import {
  Atom,
  Bond,
  BondOrder,
  BondStereo,
  DisplaySettings,
  FunctionalGroupId,
  Molecule,
  ToolCategory,
  ValenceWarning,
} from '../chem/types';

interface ChemCanvasStageProps {
  molecule: Molecule;
  onChangeMolecule: (next: Molecule, recordHistory?: boolean) => void;
  activeTool: ToolCategory;
  activeElement: string;
  activeGroup: FunctionalGroupId;
  displaySettings: DisplaySettings;
  selectedAtomIds: Set<string>;
  onChangeSelection: (ids: Set<string>) => void;
  zoom: number;
  onChangeZoom: (z: number) => void;
  viewOffset: { x: number; y: number };
  onChangeViewOffset: (offset: { x: number; y: number }) => void;
  warnings: ValenceWarning[];
  externalHighlightAtomId: string | null;
  onCursorCoordsChange: (coords: { x: number; y: number } | null) => void;
}

type DragState =
  | { kind: 'none' }
  | { kind: 'pan'; startScreenX: number; startScreenY: number; startOffsetX: number; startOffsetY: number }
  | { kind: 'move-atoms'; startWorldX: number; startWorldY: number; initialPositions: Map<string, { x: number; y: number }>; moved: boolean }
  | { kind: 'marquee'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'bond-drag'; fromAtomId: string | null; startX: number; startY: number; curX: number; curY: number; snapAtomId: string | null; moved: boolean }
  | { kind: 'chain-drag'; fromAtomId: string | null; startX: number; startY: number; curX: number; curY: number };

interface EditingAtomState {
  atomId: string;
  element: string;
  charge: number;
  isotope: string;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function snapBondEndpoint(
  sx: number,
  sy: number,
  cx: number,
  cy: number
): { x: number; y: number } {
  const dx = cx - sx;
  const dy = cy - sy;
  const rawDist = Math.hypot(dx, dy);
  if (rawDist < 8) {
    return { x: sx + BOND_LENGTH * Math.cos(-Math.PI / 6), y: sy + BOND_LENGTH * Math.sin(-Math.PI / 6) };
  }
  const rawAngle = Math.atan2(dy, dx);
  const snapStep = Math.PI / 12; // 15 deg increments
  const snappedAngle = Math.round(rawAngle / snapStep) * snapStep;
  // Snap length to standard BOND_LENGTH if within 16px, otherwise allow custom length
  const snappedDist = Math.abs(rawDist - BOND_LENGTH) < 16 ? BOND_LENGTH : rawDist;
  return {
    x: sx + snappedDist * Math.cos(snappedAngle),
    y: sy + snappedDist * Math.sin(snappedAngle),
  };
}

function buildChainPoints(
  sx: number,
  sy: number,
  tx: number,
  ty: number
): Array<{ x: number; y: number }> {
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.hypot(dx, dy);
  if (dist < 14) return [];
  const stepX = BOND_LENGTH * Math.cos(Math.PI / 6); // ~38.1px horizontal step per C
  const count = Math.max(1, Math.min(24, Math.round(dist / stepX)));
  const baseAngle = Math.atan2(dy, dx);
  // Snap main axis to 15 deg
  const snappedAxis = Math.round(baseAngle / (Math.PI / 12)) * (Math.PI / 12);
  const ux = Math.cos(snappedAxis);
  const uy = Math.sin(snappedAxis);
  const nx = -uy;
  const ny = ux;
  const zigHeight = BOND_LENGTH * Math.sin(Math.PI / 6); // 22px

  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 1; i <= count; i++) {
    const along = i * stepX;
    const perp = i % 2 === 1 ? -zigHeight * 0.65 : zigHeight * 0.35;
    pts.push({
      x: sx + ux * along + nx * perp,
      y: sy + uy * along + ny * perp,
    });
  }
  return pts;
}

export const ChemCanvasStage: React.FC<ChemCanvasStageProps> = ({
  molecule,
  onChangeMolecule,
  activeTool,
  activeElement,
  activeGroup,
  displaySettings,
  selectedAtomIds,
  onChangeSelection,
  zoom,
  onChangeZoom,
  viewOffset,
  onChangeViewOffset,
  warnings,
  externalHighlightAtomId,
  onCursorCoordsChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState>({ kind: 'none' });
  const [hoverAtomId, setHoverAtomId] = useState<string | null>(null);
  const [hoverBondId, setHoverBondId] = useState<string | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [editingAtom, setEditingAtom] = useState<EditingAtomState | null>(null);

  // Track Spacebar for quick canvas panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewOffset.x) / zoom,
        y: (clientY - rect.top - viewOffset.y) / zoom,
      };
    },
    [viewOffset, zoom]
  );

  const findHitAtom = useCallback(
    (wx: number, wy: number, excludeId?: string | null): Atom | null => {
      let best: Atom | null = null;
      let bestDist = 14;
      for (const a of molecule.atoms) {
        if (excludeId && a.id === excludeId) continue;
        const d = Math.hypot(a.x - wx, a.y - wy);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
      return best;
    },
    [molecule.atoms]
  );

  const findHitBond = useCallback(
    (wx: number, wy: number): Bond | null => {
      const atomMap = new Map(molecule.atoms.map((a) => [a.id, a]));
      let best: Bond | null = null;
      let bestDist = 9;
      for (const b of molecule.bonds) {
        const a1 = atomMap.get(b.from);
        const a2 = atomMap.get(b.to);
        if (!a1 || !a2) continue;
        const d = pointToSegmentDist(wx, wy, a1.x, a1.y, a2.x, a2.y);
        if (d < bestDist) {
          bestDist = d;
          best = b;
        }
      }
      return best;
    },
    [molecule.atoms, molecule.bonds]
  );

  const rings = useMemo(() => findSmallRings(molecule.atoms, molecule.bonds), [molecule.atoms, molecule.bonds]);
  const atomMap = useMemo(() => new Map(molecule.atoms.map((a) => [a.id, a])), [molecule.atoms]);
  const warningAtomIds = useMemo(() => new Set(warnings.map((w) => w.atomId)), [warnings]);

  // Compute live ghost ring preview when hovering with a ring tool
  const ringGhostPoints = useMemo(() => {
    const spec = getRingSpec(activeTool);
    if (!spec || !cursorWorld || drag.kind !== 'none') return null;

    if (hoverAtomId) {
      const anchor = atomMap.get(hoverAtomId);
      if (anchor) {
        return buildSproutedRingOnAtom(spec, anchor, molecule.atoms, molecule.bonds).previewPoints;
      }
    }
    if (hoverBondId) {
      const bond = molecule.bonds.find((b) => b.id === hoverBondId);
      if (bond) {
        const a1 = atomMap.get(bond.from);
        const a2 = atomMap.get(bond.to);
        if (a1 && a2) {
          return buildFusedRingOnBond(
            spec,
            a1,
            a2,
            molecule.atoms,
            molecule.bonds,
            cursorWorld.x,
            cursorWorld.y
          ).previewPoints;
        }
      }
    }
    // Standalone preview at cursor
    const standalone = buildStandaloneRing(spec, cursorWorld.x, cursorWorld.y);
    return standalone.atoms.map((a) => ({ x: a.x, y: a.y }));
  }, [activeTool, atomMap, cursorWorld, drag.kind, hoverAtomId, hoverBondId, molecule.atoms, molecule.bonds]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.max(0.35, Math.min(3.0, zoom * factor));
    const scale = nextZoom / zoom;

    onChangeViewOffset({
      x: mouseX - (mouseX - viewOffset.x) * scale,
      y: mouseY - (mouseY - viewOffset.y) * scale,
    });
    onChangeZoom(nextZoom);
  };

  const applyBondToolToExistingBond = (bond: Bond) => {
    const nextBonds = molecule.bonds.map((b) => {
      if (b.id !== bond.id) return b;
      if (activeTool === 'bond-single') {
        if (b.stereo !== 'none') return { ...b, order: 1 as BondOrder, stereo: 'none' as BondStereo };
        const nextOrder: BondOrder = b.order === 1 ? 2 : b.order === 2 ? 3 : 1;
        return { ...b, order: nextOrder, stereo: 'none' as BondStereo };
      }
      if (activeTool === 'bond-double') {
        return { ...b, order: (b.order === 2 ? 1 : 2) as BondOrder, stereo: 'none' as BondStereo };
      }
      if (activeTool === 'bond-triple') {
        return { ...b, order: (b.order === 3 ? 1 : 3) as BondOrder, stereo: 'none' as BondStereo };
      }
      if (activeTool === 'bond-aromatic') {
        return { ...b, order: (b.order === 4 ? 1 : 4) as BondOrder, stereo: 'none' as BondStereo };
      }
      if (activeTool === 'bond-up' || activeTool === 'bond-down' || activeTool === 'bond-either') {
        const targetStereo: BondStereo =
          activeTool === 'bond-up' ? 'up' : activeTool === 'bond-down' ? 'down' : 'either';
        if (b.stereo === targetStereo) {
          // Flip wedge direction
          return { ...b, from: b.to, to: b.from, order: 1 as BondOrder };
        }
        return { ...b, order: 1 as BondOrder, stereo: targetStereo };
      }
      return b;
    });
    onChangeMolecule({ ...molecule, bonds: nextBonds }, true);
  };

  const getActiveBondProps = (): { order: BondOrder; stereo: BondStereo } => {
    switch (activeTool) {
      case 'bond-double':
        return { order: 2, stereo: 'none' };
      case 'bond-triple':
        return { order: 3, stereo: 'none' };
      case 'bond-aromatic':
        return { order: 4, stereo: 'none' };
      case 'bond-up':
        return { order: 1, stereo: 'up' };
      case 'bond-down':
        return { order: 1, stereo: 'down' };
      case 'bond-either':
        return { order: 1, stereo: 'either' };
      default:
        return { order: 1, stereo: 'none' };
    }
  };

  const isBondTool = activeTool.startsWith('bond-');

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editingAtom) {
      setEditingAtom(null);
    }

    // Middle mouse button, Space+click, or Pan tool
    if (e.button === 1 || spacePressed || activeTool === 'pan') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDrag({
        kind: 'pan',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startOffsetX: viewOffset.x,
        startOffsetY: viewOffset.y,
      });
      return;
    }

    if (e.button !== 0) return;

    const w = screenToWorld(e.clientX, e.clientY);
    const hitAtom = findHitAtom(w.x, w.y);
    const hitBond = hitAtom ? null : findHitBond(w.x, w.y);

    // Erase Tool
    if (activeTool === 'erase') {
      if (hitAtom) {
        const nextAtoms = molecule.atoms.filter((a) => a.id !== hitAtom.id);
        const nextBonds = molecule.bonds.filter((b) => b.from !== hitAtom.id && b.to !== hitAtom.id);
        onChangeMolecule({ atoms: nextAtoms, bonds: nextBonds }, true);
        const nextSel = new Set(selectedAtomIds);
        nextSel.delete(hitAtom.id);
        onChangeSelection(nextSel);
      } else if (hitBond) {
        const nextBonds = molecule.bonds.filter((b) => b.id !== hitBond.id);
        onChangeMolecule({ ...molecule, bonds: nextBonds }, true);
      }
      return;
    }

    // Select / Lasso Tool
    if (activeTool === 'select' || activeTool === 'lasso') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      if (hitAtom) {
        let nextSel = new Set(selectedAtomIds);
        if (e.shiftKey) {
          if (nextSel.has(hitAtom.id)) nextSel.delete(hitAtom.id);
          else nextSel.add(hitAtom.id);
        } else if (!nextSel.has(hitAtom.id)) {
          nextSel = new Set([hitAtom.id]);
        }
        onChangeSelection(nextSel);

        const initialPositions = new Map<string, { x: number; y: number }>();
        for (const id of nextSel) {
          const a = atomMap.get(id);
          if (a) initialPositions.set(id, { x: a.x, y: a.y });
        }
        setDrag({
          kind: 'move-atoms',
          startWorldX: w.x,
          startWorldY: w.y,
          initialPositions,
          moved: false,
        });
      } else if (hitBond) {
        let nextSel = new Set(selectedAtomIds);
        if (!e.shiftKey) nextSel = new Set();
        nextSel.add(hitBond.from);
        nextSel.add(hitBond.to);
        onChangeSelection(nextSel);

        const initialPositions = new Map<string, { x: number; y: number }>();
        for (const id of nextSel) {
          const a = atomMap.get(id);
          if (a) initialPositions.set(id, { x: a.x, y: a.y });
        }
        setDrag({
          kind: 'move-atoms',
          startWorldX: w.x,
          startWorldY: w.y,
          initialPositions,
          moved: false,
        });
      } else {
        if (!e.shiftKey) onChangeSelection(new Set());
        setDrag({ kind: 'marquee', startX: w.x, startY: w.y, curX: w.x, curY: w.y });
      }
      return;
    }

    // Atom Tool
    if (activeTool === 'atom') {
      if (hitAtom) {
        const nextAtoms = molecule.atoms.map((a) =>
          a.id === hitAtom.id ? { ...a, element: activeElement, explicitH: null } : a
        );
        onChangeMolecule({ ...molecule, atoms: nextAtoms }, true);
      } else {
        const newAtom: Atom = {
          id: uid('a'),
          element: activeElement,
          x: w.x,
          y: w.y,
          charge: 0,
        };
        onChangeMolecule({ ...molecule, atoms: [...molecule.atoms, newAtom] }, true);
      }
      return;
    }

    // Functional Group Tool
    if (activeTool === 'group') {
      const { newAtoms, newBonds } = attachFunctionalGroup(
        activeGroup,
        hitAtom,
        w.x,
        w.y,
        molecule.atoms,
        molecule.bonds
      );
      onChangeMolecule(
        {
          atoms: [...molecule.atoms, ...newAtoms],
          bonds: [...molecule.bonds, ...newBonds],
        },
        true
      );
      return;
    }

    // Charge Tools
    if (activeTool === 'charge-plus' || activeTool === 'charge-minus') {
      if (hitAtom) {
        const delta = activeTool === 'charge-plus' ? 1 : -1;
        const nextCharge = Math.max(-4, Math.min(4, (hitAtom.charge || 0) + delta));
        const nextAtoms = molecule.atoms.map((a) =>
          a.id === hitAtom.id ? { ...a, charge: nextCharge } : a
        );
        onChangeMolecule({ ...molecule, atoms: nextAtoms }, true);
      }
      return;
    }

    // Ring Tools
    const ringSpec = getRingSpec(activeTool);
    if (ringSpec) {
      if (hitAtom) {
        const { newAtoms, newBonds } = buildSproutedRingOnAtom(
          ringSpec,
          hitAtom,
          molecule.atoms,
          molecule.bonds
        );
        onChangeMolecule(
          {
            atoms: [...molecule.atoms, ...newAtoms],
            bonds: [...molecule.bonds, ...newBonds],
          },
          true
        );
      } else if (hitBond) {
        const a1 = atomMap.get(hitBond.from);
        const a2 = atomMap.get(hitBond.to);
        if (a1 && a2) {
          const { newAtoms, newBonds } = buildFusedRingOnBond(
            ringSpec,
            a1,
            a2,
            molecule.atoms,
            molecule.bonds,
            w.x,
            w.y
          );
          onChangeMolecule(
            {
              atoms: [...molecule.atoms, ...newAtoms],
              bonds: [...molecule.bonds, ...newBonds],
            },
            true
          );
        }
      } else {
        const { atoms: ringAtoms, bonds: ringBonds } = buildStandaloneRing(ringSpec, w.x, w.y);
        onChangeMolecule(
          {
            atoms: [...molecule.atoms, ...ringAtoms],
            bonds: [...molecule.bonds, ...ringBonds],
          },
          true
        );
      }
      return;
    }

    // Bond Tools
    if (isBondTool) {
      if (hitBond && !hitAtom) {
        applyBondToolToExistingBond(hitBond);
        return;
      }
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      if (hitAtom) {
        setDrag({
          kind: 'bond-drag',
          fromAtomId: hitAtom.id,
          startX: hitAtom.x,
          startY: hitAtom.y,
          curX: hitAtom.x,
          curY: hitAtom.y,
          snapAtomId: null,
          moved: false,
        });
      } else {
        setDrag({
          kind: 'bond-drag',
          fromAtomId: null,
          startX: w.x,
          startY: w.y,
          curX: w.x,
          curY: w.y,
          snapAtomId: null,
          moved: false,
        });
      }
      return;
    }

    // Chain Tool
    if (activeTool === 'chain') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDrag({
        kind: 'chain-drag',
        fromAtomId: hitAtom ? hitAtom.id : null,
        startX: hitAtom ? hitAtom.x : w.x,
        startY: hitAtom ? hitAtom.y : w.y,
        curX: hitAtom ? hitAtom.x : w.x,
        curY: hitAtom ? hitAtom.y : w.y,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const w = screenToWorld(e.clientX, e.clientY);
    setCursorWorld(w);
    onCursorCoordsChange({ x: Math.round(w.x), y: Math.round(w.y) });

    if (drag.kind === 'pan') {
      onChangeViewOffset({
        x: drag.startOffsetX + (e.clientX - drag.startScreenX),
        y: drag.startOffsetY + (e.clientY - drag.startScreenY),
      });
      return;
    }

    if (drag.kind === 'move-atoms') {
      const dx = w.x - drag.startWorldX;
      const dy = w.y - drag.startWorldY;
      const moved = drag.moved || Math.hypot(dx, dy) > 2;
      if (moved) {
        const nextAtoms = molecule.atoms.map((a) => {
          const init = drag.initialPositions.get(a.id);
          if (!init) return a;
          return { ...a, x: init.x + dx, y: init.y + dy };
        });
        onChangeMolecule({ ...molecule, atoms: nextAtoms }, false);
        setDrag({ ...drag, moved: true });
      }
      return;
    }

    if (drag.kind === 'marquee') {
      setDrag({ ...drag, curX: w.x, curY: w.y });
      return;
    }

    if (drag.kind === 'bond-drag') {
      const dist = Math.hypot(w.x - drag.startX, w.y - drag.startY);
      const moved = drag.moved || dist > 6;
      const snapTarget = findHitAtom(w.x, w.y, drag.fromAtomId);
      setDrag({
        ...drag,
        curX: w.x,
        curY: w.y,
        snapAtomId: snapTarget ? snapTarget.id : null,
        moved,
      });
      return;
    }

    if (drag.kind === 'chain-drag') {
      setDrag({ ...drag, curX: w.x, curY: w.y });
      return;
    }

    // Hover detection
    const hitA = findHitAtom(w.x, w.y);
    setHoverAtomId(hitA ? hitA.id : null);
    if (hitA) {
      setHoverBondId(null);
    } else {
      const hitB = findHitBond(w.x, w.y);
      setHoverBondId(hitB ? hitB.id : null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (drag.kind === 'none') return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }

    if (drag.kind === 'move-atoms') {
      if (drag.moved) {
        // Commit final move to history
        onChangeMolecule(molecule, true);
      }
      setDrag({ kind: 'none' });
      return;
    }

    if (drag.kind === 'marquee') {
      const minX = Math.min(drag.startX, drag.curX);
      const maxX = Math.max(drag.startX, drag.curX);
      const minY = Math.min(drag.startY, drag.curY);
      const maxY = Math.max(drag.startY, drag.curY);
      if (maxX - minX > 4 || maxY - minY > 4) {
        const nextSel = new Set(e.shiftKey ? selectedAtomIds : []);
        for (const a of molecule.atoms) {
          if (a.x >= minX && a.x <= maxX && a.y >= minY && a.y <= maxY) {
            nextSel.add(a.id);
          }
        }
        onChangeSelection(nextSel);
      }
      setDrag({ kind: 'none' });
      return;
    }

    if (drag.kind === 'bond-drag') {
      const { order, stereo } = getActiveBondProps();

      if (!drag.moved) {
        // Click action: sprout optimal bond from existing atom, or place 2-atom bond on empty canvas
        if (drag.fromAtomId) {
          const sourceAtom = atomMap.get(drag.fromAtomId);
          if (sourceAtom) {
            const angle = getBestSproutAngle(sourceAtom, molecule.atoms, molecule.bonds);
            const tx = sourceAtom.x + BOND_LENGTH * Math.cos(angle);
            const ty = sourceAtom.y + BOND_LENGTH * Math.sin(angle);
            const nearby = findHitAtom(tx, ty, sourceAtom.id);
            if (nearby) {
              const exists = molecule.bonds.some(
                (b) =>
                  (b.from === sourceAtom.id && b.to === nearby.id) ||
                  (b.from === nearby.id && b.to === sourceAtom.id)
              );
              if (!exists) {
                const nb: Bond = { id: uid('b'), from: sourceAtom.id, to: nearby.id, order, stereo };
                onChangeMolecule({ ...molecule, bonds: [...molecule.bonds, nb] }, true);
              }
            } else {
              const na: Atom = { id: uid('a'), element: 'C', x: tx, y: ty, charge: 0 };
              const nb: Bond = { id: uid('b'), from: sourceAtom.id, to: na.id, order, stereo };
              onChangeMolecule(
                { atoms: [...molecule.atoms, na], bonds: [...molecule.bonds, nb] },
                true
              );
            }
          }
        } else {
          // Empty canvas click: place new 2-atom bond
          const a1: Atom = { id: uid('a'), element: 'C', x: drag.startX, y: drag.startY, charge: 0 };
          const angle = -Math.PI / 6;
          const a2: Atom = {
            id: uid('a'),
            element: 'C',
            x: drag.startX + BOND_LENGTH * Math.cos(angle),
            y: drag.startY + BOND_LENGTH * Math.sin(angle),
            charge: 0,
          };
          const nb: Bond = { id: uid('b'), from: a1.id, to: a2.id, order, stereo };
          onChangeMolecule(
            { atoms: [...molecule.atoms, a1, a2], bonds: [...molecule.bonds, nb] },
            true
          );
        }
      } else {
        // Dragged bond
        let startAtom: Atom;
        const addedAtoms: Atom[] = [];
        if (drag.fromAtomId) {
          startAtom = atomMap.get(drag.fromAtomId)!;
        } else {
          startAtom = { id: uid('a'), element: 'C', x: drag.startX, y: drag.startY, charge: 0 };
          addedAtoms.push(startAtom);
        }

        let endAtom: Atom | null = drag.snapAtomId ? atomMap.get(drag.snapAtomId) || null : null;
        if (!endAtom) {
          const snapped = snapBondEndpoint(drag.startX, drag.startY, drag.curX, drag.curY);
          endAtom = { id: uid('a'), element: 'C', x: snapped.x, y: snapped.y, charge: 0 };
          addedAtoms.push(endAtom);
        }

        if (startAtom && endAtom && startAtom.id !== endAtom.id) {
          const existingBond = molecule.bonds.find(
            (b) =>
              (b.from === startAtom.id && b.to === endAtom!.id) ||
              (b.from === endAtom!.id && b.to === startAtom.id)
          );
          if (existingBond) {
            applyBondToolToExistingBond(existingBond);
          } else {
            const nb: Bond = { id: uid('b'), from: startAtom.id, to: endAtom.id, order, stereo };
            onChangeMolecule(
              {
                atoms: [...molecule.atoms, ...addedAtoms],
                bonds: [...molecule.bonds, nb],
              },
              true
            );
          }
        }
      }

      setDrag({ kind: 'none' });
      return;
    }

    if (drag.kind === 'chain-drag') {
      const pts = buildChainPoints(drag.startX, drag.startY, drag.curX, drag.curY);
      if (pts.length > 0) {
        const addedAtoms: Atom[] = [];
        const addedBonds: Bond[] = [];
        let prevAtom: Atom;
        if (drag.fromAtomId && atomMap.has(drag.fromAtomId)) {
          prevAtom = atomMap.get(drag.fromAtomId)!;
        } else {
          prevAtom = { id: uid('a'), element: 'C', x: drag.startX, y: drag.startY, charge: 0 };
          addedAtoms.push(prevAtom);
        }

        for (const p of pts) {
          const na: Atom = { id: uid('a'), element: 'C', x: p.x, y: p.y, charge: 0 };
          addedAtoms.push(na);
          addedBonds.push({ id: uid('b'), from: prevAtom.id, to: na.id, order: 1, stereo: 'none' });
          prevAtom = na;
        }

        onChangeMolecule(
          {
            atoms: [...molecule.atoms, ...addedAtoms],
            bonds: [...molecule.bonds, ...addedBonds],
          },
          true
        );
      }
      setDrag({ kind: 'none' });
      return;
    }

    setDrag({ kind: 'none' });
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const w = screenToWorld(e.clientX, e.clientY);
    const hitAtom = findHitAtom(w.x, w.y);
    if (hitAtom) {
      setEditingAtom({
        atomId: hitAtom.id,
        element: hitAtom.element,
        charge: hitAtom.charge || 0,
        isotope: hitAtom.isotope ? String(hitAtom.isotope) : '',
      });
    }
  };

  const handleSaveAtomEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAtom) return;
    const sym = editingAtom.element.trim();
    if (!sym) {
      setEditingAtom(null);
      return;
    }
    const cleanSym = sym.charAt(0).toUpperCase() + sym.slice(1).toLowerCase();
    const isoNum = editingAtom.isotope.trim() ? parseInt(editingAtom.isotope.trim(), 10) : undefined;
    const nextAtoms = molecule.atoms.map((a) =>
      a.id === editingAtom.atomId
        ? {
            ...a,
            element: cleanSym,
            charge: editingAtom.charge,
            isotope: isoNum && !Number.isNaN(isoNum) ? isoNum : undefined,
            explicitH: null,
          }
        : a
    );
    onChangeMolecule({ ...molecule, atoms: nextAtoms }, true);
    setEditingAtom(null);
  };

  const strokeW = displaySettings.bondThickness || 1.8;

  const cursorStyle =
    spacePressed || activeTool === 'pan' || drag.kind === 'pan'
      ? drag.kind === 'pan'
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : activeTool === 'select' || activeTool === 'lasso'
        ? 'cursor-default'
        : 'cursor-crosshair';

  // Chain drag preview points
  const chainPreviewPts =
    drag.kind === 'chain-drag'
      ? buildChainPoints(drag.startX, drag.startY, drag.curX, drag.curY)
      : null;

  // Bond drag preview endpoint
  const bondPreviewEnd =
    drag.kind === 'bond-drag' && drag.moved
      ? drag.snapAtomId && atomMap.get(drag.snapAtomId)
        ? { x: atomMap.get(drag.snapAtomId)!.x, y: atomMap.get(drag.snapAtomId)!.y }
        : snapBondEndpoint(drag.startX, drag.startY, drag.curX, drag.curY)
      : null;

  const editingAtomObj = editingAtom ? atomMap.get(editingAtom.atomId) : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        setHoverAtomId(null);
        setHoverBondId(null);
        setCursorWorld(null);
        onCursorCoordsChange(null);
      }}
      onDoubleClick={handleDoubleClick}
      className={`relative flex-1 h-full overflow-hidden bg-white select-none touch-none ${cursorStyle}`}
    >
      {/* Precision SVG Drawing Stage */}
      <svg className="w-full h-full block">
        <defs>
          {displaySettings.showGrid && (
            <pattern
              id="chem-dot-grid"
              width={22 * zoom}
              height={22 * zoom}
              patternUnits="userSpaceOnUse"
              x={viewOffset.x % (22 * zoom)}
              y={viewOffset.y % (22 * zoom)}
            >
              <circle cx={1} cy={1} r={0.9} fill="#CBD5E1" />
            </pattern>
          )}
        </defs>

        {displaySettings.showGrid && (
          <rect width="100%" height="100%" fill="url(#chem-dot-grid)" />
        )}

        <g transform={`translate(${viewOffset.x}, ${viewOffset.y}) scale(${zoom})`}>
          {/* 1. Selection & Hover Underlays for Bonds */}
          {molecule.bonds.map((bond) => {
            const a1 = atomMap.get(bond.from);
            const a2 = atomMap.get(bond.to);
            if (!a1 || !a2) return null;
            const isHovered = hoverBondId === bond.id;
            const isSelected = selectedAtomIds.has(bond.from) && selectedAtomIds.has(bond.to);
            if (!isHovered && !isSelected) return null;

            const highlightColor =
              activeTool === 'erase' && isHovered
                ? 'rgba(225, 29, 72, 0.25)'
                : isSelected
                  ? 'rgba(37, 99, 235, 0.22)'
                  : 'rgba(37, 99, 235, 0.14)';

            return (
              <line
                key={`hl_${bond.id}`}
                x1={a1.x}
                y1={a1.y}
                x2={a2.x}
                y2={a2.y}
                stroke={highlightColor}
                strokeWidth={11}
                strokeLinecap="round"
              />
            );
          })}

          {/* 2. Bonds Layer */}
          {(() => {
            const labelBoxes = new Map<string, AtomLabelBox>();
            for (const atom of molecule.atoms) {
              if (shouldShowAtomSymbol(atom, molecule.bonds, displaySettings)) {
                const valInfo = computeAtomValenceInfo(atom, molecule.bonds);
                const hCount = displaySettings.showImplicitHydrogens ? valInfo.implicitH : 0;
                labelBoxes.set(atom.id, getAtomLabelBox(atom, molecule.atoms, molecule.bonds, hCount));
              }
            }
            return molecule.bonds.map((bond) => {
            const a1 = atomMap.get(bond.from);
            const a2 = atomMap.get(bond.to);
            if (!a1 || !a2) return null;

            const dx = a2.x - a1.x;
            const dy = a2.y - a1.y;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const nx = -uy;
            const ny = ux;

            const trim1 = getBondTrimDistance(a1, labelBoxes.get(a1.id) ?? null, ux, uy, len);
            const trim2 = getBondTrimDistance(a2, labelBoxes.get(a2.id) ?? null, -ux, -uy, len);
            const x1 = a1.x + ux * trim1;
            const y1 = a1.y + uy * trim1;
            const x2 = a2.x - ux * trim2;
            const y2 = a2.y - uy * trim2;

            const bondColor =
              activeTool === 'erase' && hoverBondId === bond.id ? '#E11D48' : '#0F172A';

            if (bond.stereo === 'up') {
              const w = 4.4;
              const pts = `${x1},${y1} ${x2 + nx * w},${y2 + ny * w} ${x2 - nx * w},${y2 - ny * w}`;
              return <polygon key={bond.id} points={pts} fill={bondColor} />;
            }

            if (bond.stereo === 'down') {
              const steps = 6;
              return (
                <g key={bond.id}>
                  {Array.from({ length: steps }, (_, idx) => {
                    const t = (idx + 1) / steps;
                    const px = x1 + (x2 - x1) * t;
                    const py = y1 + (y2 - y1) * t;
                    const w = 4.4 * t;
                    return (
                      <line
                        key={idx}
                        x1={px - nx * w}
                        y1={py - ny * w}
                        x2={px + nx * w}
                        y2={py + ny * w}
                        stroke={bondColor}
                        strokeWidth={strokeW * 0.85}
                        strokeLinecap="round"
                      />
                    );
                  })}
                </g>
              );
            }

            if (bond.stereo === 'either') {
              const waves = 8;
              let d = `M ${x1} ${y1}`;
              for (let s = 1; s <= waves; s++) {
                const t = s / waves;
                const amp = s === waves ? 0 : s % 2 === 1 ? 3 : -3;
                const px = x1 + (x2 - x1) * t + nx * amp;
                const py = y1 + (y2 - y1) * t + ny * amp;
                d += ` L ${px} ${py}`;
              }
              return (
                <path
                  key={bond.id}
                  d={d}
                  fill="none"
                  stroke={bondColor}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            }

            if (bond.order === 1) {
              return (
                <line
                  key={bond.id}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={bondColor}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                />
              );
            }

            if (bond.order === 2) {
              const sym = isSymmetricDoubleBond(bond, molecule.bonds, rings);
              if (sym) {
                const off = 2.4;
                return (
                  <g key={bond.id}>
                    <line
                      x1={x1 + nx * off}
                      y1={y1 + ny * off}
                      x2={x2 + nx * off}
                      y2={y2 + ny * off}
                      stroke={bondColor}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                    />
                    <line
                      x1={x1 - nx * off}
                      y1={y1 - ny * off}
                      x2={x2 - nx * off}
                      y2={y2 - ny * off}
                      stroke={bondColor}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                    />
                  </g>
                );
              }
              const dir = getDoubleBondOffsetDirection(bond, molecule.atoms, molecule.bonds, rings);
              const off = 4.6 * dir;
              const inset = 4.2;
              return (
                <g key={bond.id}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={bondColor}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                  />
                  <line
                    x1={x1 + ux * inset + nx * off}
                    y1={y1 + uy * inset + ny * off}
                    x2={x2 - ux * inset + nx * off}
                    y2={y2 - uy * inset + ny * off}
                    stroke={bondColor}
                    strokeWidth={strokeW * 0.9}
                    strokeLinecap="round"
                  />
                </g>
              );
            }

            if (bond.order === 3) {
              const off = 4.0;
              return (
                <g key={bond.id}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={bondColor}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                  />
                  <line
                    x1={x1 + nx * off}
                    y1={y1 + ny * off}
                    x2={x2 + nx * off}
                    y2={y2 + ny * off}
                    stroke={bondColor}
                    strokeWidth={strokeW * 0.85}
                    strokeLinecap="round"
                  />
                  <line
                    x1={x1 - nx * off}
                    y1={y1 - ny * off}
                    x2={x2 - nx * off}
                    y2={y2 - ny * off}
                    stroke={bondColor}
                    strokeWidth={strokeW * 0.85}
                    strokeLinecap="round"
                  />
                </g>
              );
            }

            // Aromatic dashed bond (order 4)
            const dir = getDoubleBondOffsetDirection(bond, molecule.atoms, molecule.bonds, rings);
            const off = 4.6 * dir;
            return (
              <g key={bond.id}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={bondColor}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                />
                <line
                  x1={x1 + nx * off}
                  y1={y1 + ny * off}
                  x2={x2 + nx * off}
                  y2={y2 + ny * off}
                  stroke={bondColor}
                  strokeWidth={strokeW * 0.85}
                  strokeDasharray="3 3"
                  strokeLinecap="round"
                />
              </g>
            );
          });
          })()}

          {/* 3. Atoms Layer (Halos, Labels, Charges, Warnings) */}
          {molecule.atoms.map((atom, idx) => {
            const showSym = shouldShowAtomSymbol(atom, molecule.bonds, displaySettings);
            const isSelected = selectedAtomIds.has(atom.id);
            const isHovered = hoverAtomId === atom.id;
            const isExtHighlight = externalHighlightAtomId === atom.id;
            const hasWarning = displaySettings.showValenceWarnings && warningAtomIds.has(atom.id);

            const info = getElementInfo(atom.element);
            const color = displaySettings.cpkColors ? info.color : '#0F172A';
            const valInfo = computeAtomValenceInfo(atom, molecule.bonds);
            const hCount = displaySettings.showImplicitHydrogens ? valInfo.implicitH : 0;
            const labelBox = showSym
              ? getAtomLabelBox(atom, molecule.atoms, molecule.bonds, hCount)
              : null;

            const chargeStr =
              atom.charge > 0
                ? atom.charge === 1
                  ? '+'
                  : `${atom.charge}+`
                : atom.charge < 0
                  ? atom.charge === -1
                    ? '−'
                    : `${Math.abs(atom.charge)}−`
                  : '';

            const placement = labelBox?.placement ?? 'right';
            const elHalfW = labelBox?.elHalfW ?? 5.2;
            const isVerticalH = hCount > 0 && (placement === 'top' || placement === 'bottom');
            const isLeftH = hCount > 0 && placement === 'left';
            const isRightH = hCount > 0 && placement === 'right';

            const mainAnchor: 'start' | 'middle' | 'end' = isLeftH
              ? 'end'
              : isRightH
                ? 'start'
                : 'middle';
            const mainX = isLeftH
              ? atom.x + elHalfW
              : isRightH
                ? atom.x - elHalfW
                : atom.x;

            return (
              <g key={atom.id}>
                {/* Valence Warning Dashed Box */}
                {(hasWarning || isExtHighlight) && (
                  <rect
                    x={atom.x - 13}
                    y={atom.y - 13}
                    width={26}
                    height={26}
                    rx={4}
                    fill="rgba(225, 29, 72, 0.08)"
                    stroke="#E11D48"
                    strokeWidth={1.3}
                    strokeDasharray="3 2"
                  />
                )}

                {/* Selection / Hover Ring */}
                {(isSelected || isHovered) && (
                  <circle
                    cx={atom.x}
                    cy={atom.y}
                    r={11.5}
                    fill={
                      activeTool === 'erase' && isHovered
                        ? 'rgba(225, 29, 72, 0.16)'
                        : isSelected
                          ? 'rgba(37, 99, 235, 0.18)'
                          : 'rgba(37, 99, 235, 0.10)'
                    }
                    stroke={
                      activeTool === 'erase' && isHovered
                        ? '#E11D48'
                        : isSelected
                          ? '#2563EB'
                          : 'rgba(37, 99, 235, 0.5)'
                    }
                    strokeWidth={1.2}
                  />
                )}

                {/* Atom Symbol + Hydrogens + Isotope + Charge */}
                {showSym && labelBox && (
                  <>
                    <rect
                      x={labelBox.minX + 1.5}
                      y={labelBox.minY + 1.5}
                      width={Math.max(4, labelBox.maxX - labelBox.minX - 3)}
                      height={Math.max(4, labelBox.maxY - labelBox.minY - 3)}
                      rx={4}
                      fill="#FFFFFF"
                      fillOpacity={0.94}
                    />
                    <text
                      x={mainX}
                      y={atom.y + 4.8}
                      textAnchor={mainAnchor}
                      fontFamily="IBM Plex Sans, sans-serif"
                      fontSize="13.5"
                      fontWeight="600"
                      fill={color}
                    >
                      {atom.isotope && (
                        <tspan dy="-4.5" fontSize="9" fontWeight="500">
                          {atom.isotope}
                        </tspan>
                      )}
                      {atom.isotope && <tspan dy="4.5" />}

                      {isLeftH && (
                        <>
                          <tspan>H</tspan>
                          {hCount > 1 && (
                            <tspan dy="3" fontSize="9.5" fontWeight="600">
                              {hCount}
                            </tspan>
                          )}
                          {hCount > 1 && <tspan dy="-3" />}
                        </>
                      )}

                      <tspan>{atom.element}</tspan>

                      {isRightH && (
                        <>
                          <tspan>H</tspan>
                          {hCount > 1 && (
                            <tspan dy="3" fontSize="9.5" fontWeight="600">
                              {hCount}
                            </tspan>
                          )}
                          {hCount > 1 && <tspan dy="-3" />}
                        </>
                      )}

                      {chargeStr && (
                        <tspan dy="-5" fontSize="9.5" fontWeight="600">
                          {chargeStr}
                        </tspan>
                      )}
                    </text>

                    {isVerticalH && (
                      <text
                        x={atom.x}
                        y={atom.y + 4.8 + (placement === 'top' ? -12.2 : 12.2)}
                        textAnchor="middle"
                        fontFamily="IBM Plex Sans, sans-serif"
                        fontSize="13.5"
                        fontWeight="600"
                        fill={color}
                      >
                        <tspan>H</tspan>
                        {hCount > 1 && (
                          <tspan dy="3" fontSize="9.5" fontWeight="600">
                            {hCount}
                          </tspan>
                        )}
                      </text>
                    )}
                  </>
                )}

                {/* Optional Atom Index Numbers */}
                {displaySettings.showAtomNumbers && (
                  <text
                    x={atom.x + 10}
                    y={atom.y - 8}
                    fontFamily="IBM Plex Mono, monospace"
                    fontSize="9"
                    fontWeight="600"
                    fill="#64748B"
                  >
                    {idx + 1}
                  </text>
                )}
              </g>
            );
          })}

          {/* 4. Ghost Ring Preview */}
          {ringGhostPoints && ringGhostPoints.length >= 3 && (
            <polygon
              points={ringGhostPoints.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="rgba(37, 99, 235, 0.06)"
              stroke="#2563EB"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          )}

          {/* 5. Bond Drag Preview */}
          {drag.kind === 'bond-drag' && bondPreviewEnd && (
            <g>
              <line
                x1={drag.startX}
                y1={drag.startY}
                x2={bondPreviewEnd.x}
                y2={bondPreviewEnd.y}
                stroke="#2563EB"
                strokeWidth={strokeW}
                strokeDasharray="4 3"
              />
              {drag.snapAtomId && (
                <circle
                  cx={bondPreviewEnd.x}
                  cy={bondPreviewEnd.y}
                  r={12}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth={1.8}
                />
              )}
            </g>
          )}

          {/* 6. Chain Drag Preview */}
          {drag.kind === 'chain-drag' && chainPreviewPts && chainPreviewPts.length > 0 && (
            <g>
              <polyline
                points={[
                  `${drag.startX},${drag.startY}`,
                  ...chainPreviewPts.map((p) => `${p.x},${p.y}`),
                ].join(' ')}
                fill="none"
                stroke="#2563EB"
                strokeWidth={strokeW}
                strokeDasharray="4 3"
                strokeLinejoin="round"
              />
              {chainPreviewPts.map((p, idx) => (
                <circle key={idx} cx={p.x} cy={p.y} r={2.5} fill="#2563EB" />
              ))}
              <g
                transform={`translate(${chainPreviewPts[chainPreviewPts.length - 1].x + 12}, ${
                  chainPreviewPts[chainPreviewPts.length - 1].y - 12
                })`}
              >
                <rect x={0} y={-12} width={34} height={18} rx={4} fill="#0F172A" />
                <text
                  x={17}
                  y={0}
                  textAnchor="middle"
                  fontFamily="IBM Plex Mono, monospace"
                  fontSize="10"
                  fontWeight="600"
                  fill="#FFFFFF"
                >
                  C{chainPreviewPts.length + (drag.fromAtomId ? 0 : 1)}
                </text>
              </g>
            </g>
          )}

          {/* 7. Marquee Selection Box */}
          {drag.kind === 'marquee' && (
            <rect
              x={Math.min(drag.startX, drag.curX)}
              y={Math.min(drag.startY, drag.curY)}
              width={Math.abs(drag.curX - drag.startX)}
              height={Math.abs(drag.curY - drag.startY)}
              fill="rgba(37, 99, 235, 0.08)"
              stroke="#2563EB"
              strokeWidth={1 / zoom}
              strokeDasharray={`${4 / zoom} ${3 / zoom}`}
            />
          )}
        </g>
      </svg>

      {/* Empty Canvas Prompt */}
      {molecule.atoms.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="text-center max-w-sm px-6">
            <div className="text-sm font-medium text-slate-500">
              Click anywhere to start drawing bonds or place rings
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Use the left toolbar for bonds & rings, right rail for elements, or open Templates / Import SMILES above.
            </div>
          </div>
        </div>
      )}

      {/* Inline Double-Click Atom Editor Popover */}
      {editingAtom && editingAtomObj && (
        <div
          style={{
            left: Math.min(
              (containerRef.current?.clientWidth || 800) - 240,
              Math.max(12, editingAtomObj.x * zoom + viewOffset.x + 16)
            ),
            top: Math.min(
              (containerRef.current?.clientHeight || 600) - 180,
              Math.max(12, editingAtomObj.y * zoom + viewOffset.y - 20)
            ),
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute z-30 w-56 rounded-md border border-slate-300 bg-white p-3 shadow-lg"
        >
          <form onSubmit={handleSaveAtomEdit} className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">Edit Atom Properties</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-500 uppercase">Element</span>
                <input
                  type="text"
                  value={editingAtom.element}
                  onChange={(e) => setEditingAtom({ ...editingAtom, element: e.target.value })}
                  autoFocus
                  maxLength={3}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500 uppercase">Isotope</span>
                <input
                  type="text"
                  value={editingAtom.isotope}
                  onChange={(e) => setEditingAtom({ ...editingAtom, isotope: e.target.value })}
                  placeholder="e.g. 13"
                  maxLength={3}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 uppercase block mb-1">Formal Charge</span>
              <div className="flex items-center gap-1">
                {[-2, -1, 0, 1, 2].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setEditingAtom({ ...editingAtom, charge: q })}
                    className={`flex-1 rounded border py-1 text-xs font-mono transition-colors ${
                      editingAtom.charge === q
                        ? 'border-blue-600 bg-blue-50 text-blue-700 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {q > 0 ? `+${q}` : q}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-end gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setEditingAtom(null)}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
              >
                Apply
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
