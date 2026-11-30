import { getElementInfo } from './elements';
import {
  Atom,
  Bond,
  DisplaySettings,
  ElementalPercentage,
  MolecularProperties,
  Molecule,
  ValenceWarning,
} from './types';

let idCounter = 1;
export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

export function getAtomBonds(atomId: string, bonds: Bond[]): Bond[] {
  return bonds.filter((b) => b.from === atomId || b.to === atomId);
}

export function getNeighborIds(atomId: string, bonds: Bond[]): string[] {
  const neighbors: string[] = [];
  for (const b of bonds) {
    if (b.from === atomId) neighbors.push(b.to);
    else if (b.to === atomId) neighbors.push(b.from);
  }
  return neighbors;
}

/**
 * Sum of bond orders attached to an atom.
 * Aromatic bonds (order 4) contribute 1.5 each (two aromatic bonds = 3).
 */
export function getBondOrderSum(atomId: string, bonds: Bond[]): number {
  let sum = 0;
  let aromaticCount = 0;
  for (const b of bonds) {
    if (b.from === atomId || b.to === atomId) {
      if (b.order === 4) {
        aromaticCount += 1;
      } else {
        sum += b.order;
      }
    }
  }
  if (aromaticCount > 0) {
    // 2 aromatic bonds = 3, 3 aromatic bonds (e.g. fused ring junction) = 4
    sum += aromaticCount === 2 ? 3 : aromaticCount === 3 ? 4 : Math.ceil(aromaticCount * 1.5);
  }
  return sum;
}

/**
 * Compute allowed target valence and implicit hydrogen count for an atom.
 */
export function computeAtomValenceInfo(
  atom: Atom,
  bonds: Bond[]
): {
  bondSum: number;
  implicitH: number;
  totalValence: number;
  hasWarning: boolean;
  warningMsg?: string;
} {
  const bondSum = getBondOrderSum(atom.id, bonds);

  if (atom.explicitH !== undefined && atom.explicitH !== null) {
    const total = bondSum + atom.explicitH;
    return {
      bondSum,
      implicitH: Math.max(0, atom.explicitH),
      totalValence: total,
      hasWarning: false,
    };
  }

  const el = atom.element;
  const q = atom.charge || 0;

  // Standard organic & common inorganic valence rules with charge adjustment
  let allowedValences: number[];
  if (el === 'C') {
    if (q === 0) allowedValences = [4];
    else if (Math.abs(q) === 1) allowedValences = [3];
    else allowedValences = [Math.max(0, 4 - Math.abs(q))];
  } else if (el === 'N') {
    if (q === 0) allowedValences = [3];
    else if (q === 1) allowedValences = [4];
    else if (q === -1) allowedValences = [2];
    else allowedValences = [Math.max(0, 3 + q)];
  } else if (el === 'O') {
    if (q === 0) allowedValences = [2];
    else if (q === 1) allowedValences = [3];
    else if (q === -1) allowedValences = [1];
    else allowedValences = [Math.max(0, 2 + q)];
  } else if (el === 'S') {
    if (q === 0) allowedValences = [2, 4, 6];
    else if (q === 1) allowedValences = [3, 5];
    else if (q === -1) allowedValences = [1];
    else allowedValences = [2];
  } else if (el === 'P') {
    if (q === 0) allowedValences = [3, 5];
    else if (q === 1) allowedValences = [4];
    else if (q === -1) allowedValences = [2];
    else allowedValences = [3];
  } else if (el === 'B') {
    if (q === 0) allowedValences = [3];
    else if (q === -1) allowedValences = [4];
    else allowedValences = [2];
  } else if (el === 'Si') {
    if (q === 0) allowedValences = [4];
    else allowedValences = [3];
  } else if (el === 'H') {
    allowedValences = q === 0 ? [1] : [0];
  } else if (el === 'F' || el === 'Cl' || el === 'Br' || el === 'I') {
    if (q === 0) allowedValences = el === 'F' ? [1] : [1, 3, 5, 7];
    else if (q === -1) allowedValences = [0];
    else if (q === 1) allowedValences = [2];
    else allowedValences = [1];
  } else {
    const info = getElementInfo(el);
    allowedValences = info.valences.length > 0 ? info.valences : [0];
  }

  // Pick smallest allowed valence >= bondSum
  const sorted = [...allowedValences].sort((a, b) => a - b);
  const matchingValence = sorted.find((v) => v >= bondSum);

  if (matchingValence !== undefined) {
    // Special case: Cl/Br/I hypervalent only when bonded to O/F or multiple bonds; for simple single bond or 0 bonds default to 1
    const implicitH = Math.max(0, matchingValence - bondSum);
    return {
      bondSum,
      implicitH,
      totalValence: bondSum + implicitH,
      hasWarning: false,
    };
  }

  const maxAllowed = sorted[sorted.length - 1] ?? 0;
  return {
    bondSum,
    implicitH: 0,
    totalValence: bondSum,
    hasWarning: true,
    warningMsg: `${el}${q !== 0 ? (q > 0 ? `+${q}` : q) : ''} has valence ${bondSum} (expected ≤ ${maxAllowed})`,
  };
}

/**
 * Determine if an atom label should be drawn visibly on the 2D canvas.
 */
export function shouldShowAtomSymbol(
  atom: Atom,
  bonds: Bond[],
  settings: DisplaySettings
): boolean {
  if (atom.element !== 'C') return true;
  if (atom.charge !== 0 || atom.isotope || atom.radical) return true;
  if (settings.showExplicitCarbons) return true;
  const degree = getAtomBonds(atom.id, bonds).length;
  if (degree === 0) return true; // Isolated CH4 carbon is always shown
  if (degree === 1 && settings.showTerminalMethyls) return true;
  return false;
}

/**
 * Determine whether implicit hydrogens should be rendered to the left ("HO", "H2N")
 * or right ("OH", "NH2") of the atom symbol so bonds connect cleanly.
 */
export function getHydrogenSide(atom: Atom, atoms: Atom[], bonds: Bond[]): 'left' | 'right' {
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  const attached = getAtomBonds(atom.id, bonds);
  if (attached.length === 0) return 'right';

  let sumDx = 0;
  for (const b of attached) {
    const otherId = b.from === atom.id ? b.to : b.from;
    const other = atomMap.get(otherId);
    if (other) {
      sumDx += other.x - atom.x;
    }
  }
  // If neighbors are predominantly to the right (sumDx > 5), put H on the left ("HO—C")
  return sumDx > 5 ? 'left' : 'right';
}

export type HydrogenPlacement = 'left' | 'right' | 'top' | 'bottom';

/**
 * Determine optimal 4-way placement for implicit hydrogens around an atom label
 * so that the heavy atom sits on the vertex and hydrogens avoid colliding with bonds.
 */
export function getHydrogenPlacement(
  atom: Atom,
  atoms: Atom[],
  bonds: Bond[]
): HydrogenPlacement {
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  const attached = getAtomBonds(atom.id, bonds);
  if (attached.length === 0) return 'right';

  let sumUx = 0;
  let sumUy = 0;
  for (const b of attached) {
    const otherId = b.from === atom.id ? b.to : b.from;
    const other = atomMap.get(otherId);
    if (other) {
      const dx = other.x - atom.x;
      const dy = other.y - atom.y;
      const len = Math.hypot(dx, dy) || 1;
      sumUx += dx / len;
      sumUy += dy / len;
    }
  }

  // For internal atoms with >= 2 bonds (e.g., C-NH-C apex or valley), stack H vertically away from bonds
  if (attached.length >= 2 && Math.abs(sumUy) > Math.abs(sumUx) * 1.15 && Math.abs(sumUy) > 0.35) {
    return sumUy > 0 ? 'top' : 'bottom';
  }

  return sumUx > 0.15 ? 'left' : 'right';
}

export interface AtomLabelBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  elHalfW: number;
  placement: HydrogenPlacement;
}

/**
 * Compute tight world-space bounding box for a rendered atom label (including H, charge, isotope).
 */
export function getAtomLabelBox(
  atom: Atom,
  atoms: Atom[],
  bonds: Bond[],
  hCount: number
): AtomLabelBox {
  const el = atom.element;
  const elHalfW = el.length === 1 ? 5.2 : el.length === 2 ? 8.6 : 11.5;
  const elHalfH = 6.2;
  const placement = getHydrogenPlacement(atom, atoms, bonds);

  let minX = atom.x - elHalfW;
  let maxX = atom.x + elHalfW;
  let minY = atom.y - elHalfH;
  let maxY = atom.y + elHalfH;

  if (hCount > 0) {
    const hWidth = hCount > 1 ? 14.5 : 9.5;
    if (placement === 'right') {
      maxX += hWidth;
    } else if (placement === 'left') {
      minX -= hWidth;
    } else if (placement === 'top') {
      minY -= 12.2;
      if (hCount > 1) maxX = Math.max(maxX, atom.x + 8.5);
    } else if (placement === 'bottom') {
      maxY += 12.2;
      if (hCount > 1) maxX = Math.max(maxX, atom.x + 8.5);
    }
  }

  if (atom.charge !== 0) {
    maxX += 5.5;
    minY -= 2.0;
  }
  if (atom.isotope) {
    minX -= 6.5;
    minY -= 2.0;
  }

  const pad = 2.8;
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
    elHalfW,
    placement,
  };
}

/**
 * Compute exact ray exit distance from (atom.x, atom.y) along unit direction (ux, uy)
 * to the edge of the atom's padded label bounding box.
 */
export function getBondTrimDistance(
  atom: Atom,
  box: AtomLabelBox | null,
  ux: number,
  uy: number,
  bondLen: number
): number {
  if (!box) return 0;
  const tx =
    ux > 1e-6 ? (box.maxX - atom.x) / ux : ux < -1e-6 ? (box.minX - atom.x) / ux : Infinity;
  const ty =
    uy > 1e-6 ? (box.maxY - atom.y) / uy : uy < -1e-6 ? (box.minY - atom.y) / uy : Infinity;
  const dist = Math.min(tx, ty);
  if (!Number.isFinite(dist) || dist < 0) return 0;
  return Math.min(dist, bondLen * 0.45);
}

/**
 * Find small cycles (size 3..8) for rendering double bonds neatly inside rings.
 * Returns arrays of atom IDs forming each small ring.
 */
export function findSmallRings(atoms: Atom[], bonds: Bond[]): string[][] {
  if (atoms.length < 3 || bonds.length < 3) return [];
  const adj = new Map<string, string[]>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  const rings: string[][] = [];
  const seenSignatures = new Set<string>();

  // BFS shortest cycle containing each bond (edge)
  for (const bond of bonds) {
    const start = bond.from;
    const target = bond.to;

    // BFS from start to target without using this direct edge
    const queue: string[][] = [[start]];
    const visited = new Map<string, number>();
    visited.set(start, 0);
    let foundPath: string[] | null = null;

    while (queue.length > 0 && !foundPath) {
      const path = queue.shift()!;
      if (path.length >= 8) continue;
      const last = path[path.length - 1];
      const neighbors = adj.get(last) || [];
      for (const nxt of neighbors) {
        if (last === start && nxt === target) continue;
        if (nxt === target) {
          foundPath = [...path, nxt];
          break;
        }
        if (!path.includes(nxt)) {
          const prevDist = visited.get(nxt);
          if (prevDist === undefined || prevDist >= path.length) {
            visited.set(nxt, path.length);
            queue.push([...path, nxt]);
          }
        }
      }
    }

    if (foundPath && foundPath.length >= 3 && foundPath.length <= 8) {
      const sig = [...foundPath].sort().join('|');
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        rings.push(foundPath);
      }
    }
  }

  return rings;
}

/**
 * For a double bond between `a1` and `a2`, find the preferred normal direction (+1 or -1)
 * so the offset line sits inside any containing ring (or toward the side of greater neighbor density).
 */
export function getDoubleBondOffsetDirection(
  bond: Bond,
  atoms: Atom[],
  bonds: Bond[],
  rings: string[][]
): number {
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  const a1 = atomMap.get(bond.from);
  const a2 = atomMap.get(bond.to);
  if (!a1 || !a2) return 1;

  const dx = a2.x - a1.x;
  const dy = a2.y - a1.y;
  const len = Math.hypot(dx, dy) || 1;
  // Normal vector (-dy, dx)
  const nx = -dy / len;
  const ny = dx / len;
  const midX = (a1.x + a2.x) / 2;
  const midY = (a1.y + a2.y) / 2;

  // Prefer placing double bond inside the smallest ring containing both atoms
  const containingRings = rings
    .filter((r) => r.includes(bond.from) && r.includes(bond.to))
    .sort((r1, r2) => r1.length - r2.length);

  if (containingRings.length > 0) {
    const ring = containingRings[0];
    let cx = 0;
    let cy = 0;
    for (const id of ring) {
      const ra = atomMap.get(id);
      if (ra) {
        cx += ra.x;
        cy += ra.y;
      }
    }
    cx /= ring.length;
    cy /= ring.length;
    const dot = (cx - midX) * nx + (cy - midY) * ny;
    return dot >= 0 ? 1 : -1;
  }

  // Otherwise check immediate neighbors of a1 and a2
  let bias = 0;
  for (const b of bonds) {
    if (b.id === bond.id) continue;
    let other: Atom | undefined;
    if (b.from === bond.from || b.from === bond.to) other = atomMap.get(b.to);
    else if (b.to === bond.from || b.to === bond.to) other = atomMap.get(b.from);
    if (other) {
      bias += (other.x - midX) * nx + (other.y - midY) * ny;
    }
  }
  if (Math.abs(bias) > 1e-3) {
    return bias >= 0 ? 1 : -1;
  }
  return 1;
}

/**
 * Check if a double bond should be drawn asymmetrically (offset) vs symmetrically (e.g. terminal =O or C=C without ring).
 * ChemDraw/MarvinSketch draw symmetric double bonds when an atom has degree 1 (like C=O) or linear sp centers,
 * and asymmetric offset double bonds in chains/rings.
 */
export function isSymmetricDoubleBond(bond: Bond, bonds: Bond[], rings: string[][]): boolean {
  const inRing = rings.some((r) => r.includes(bond.from) && r.includes(bond.to));
  if (inRing) return false;
  const degFrom = getAtomBonds(bond.from, bonds).length;
  const degTo = getAtomBonds(bond.to, bonds).length;
  // Terminal =O, =S, =CH2, or isolated C=C look crisp symmetric when both or either has degree 1 and total neighbors <= 2
  if (degFrom === 1 && degTo === 1) return true;
  if (degFrom === 1 && degTo <= 3) return true;
  if (degTo === 1 && degFrom <= 3) return true;
  return false;
}

/**
 * Connected components count (C) for cyclomatic ring count = E - V + C.
 */
export function countConnectedComponents(atoms: Atom[], bonds: Bond[]): number {
  if (atoms.length === 0) return 0;
  const adj = new Map<string, string[]>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }
  const visited = new Set<string>();
  let count = 0;
  for (const a of atoms) {
    if (visited.has(a.id)) continue;
    count++;
    const stack = [a.id];
    visited.add(a.id);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
  }
  return count;
}

/**
 * Compute comprehensive chemical properties and descriptors for the current molecule.
 */
export function computeMolecularProperties(mol: Molecule): MolecularProperties {
  const { atoms, bonds } = mol;
  if (atoms.length === 0) {
    return {
      formula: '—',
      formulaParts: [],
      molecularWeight: 0,
      exactMass: 0,
      heavyAtomCount: 0,
      totalAtomCount: 0,
      bondCount: 0,
      ringCount: 0,
      rotatableBonds: 0,
      hbd: 0,
      hba: 0,
      tpsa: 0,
      formalCharge: 0,
      composition: [],
      warnings: [],
    };
  }

  const counts = new Map<string, number>();
  const warnings: ValenceWarning[] = [];
  let formalCharge = 0;
  let heavyAtomCount = 0;
  let totalH = 0;
  let hbd = 0;
  let hba = 0;
  let tpsa = 0;

  for (const atom of atoms) {
    formalCharge += atom.charge || 0;
    const valInfo = computeAtomValenceInfo(atom, bonds);
    if (valInfo.hasWarning && valInfo.warningMsg) {
      warnings.push({
        atomId: atom.id,
        element: atom.element,
        valence: valInfo.bondSum,
        message: valInfo.warningMsg,
      });
    }

    if (atom.element === 'H') {
      counts.set('H', (counts.get('H') || 0) + 1);
      totalH += 1;
    } else {
      heavyAtomCount += 1;
      counts.set(atom.element, (counts.get(atom.element) || 0) + 1);
      totalH += valInfo.implicitH;
    }

    // H-bond donors & acceptors + simple Ertl TPSA estimate
    const attachedBonds = getAtomBonds(atom.id, bonds);
    const totalHsOnAtom =
      valInfo.implicitH +
      attachedBonds.filter((b) => {
        const oid = b.from === atom.id ? b.to : b.from;
        return atoms.find((x) => x.id === oid)?.element === 'H';
      }).length;

    if (atom.element === 'N' || atom.element === 'O') {
      if (totalHsOnAtom > 0) hbd += 1;
      if (atom.charge <= 0) hba += 1;

      // Approximate Ertl TPSA contributions
      if (atom.element === 'O') {
        if (totalHsOnAtom > 0) tpsa += 20.23;
        else if (attachedBonds.some((b) => b.order === 2)) tpsa += 17.07;
        else tpsa += 9.23;
      } else if (atom.element === 'N') {
        if (totalHsOnAtom >= 2) tpsa += 26.02;
        else if (totalHsOnAtom === 1) tpsa += 12.03;
        else if (attachedBonds.some((b) => b.order === 3)) tpsa += 23.79;
        else if (attachedBonds.some((b) => b.order === 4)) tpsa += 12.89;
        else tpsa += 3.24;
      }
    }
  }

  if (totalH > 0) {
    // Explicit H atoms were already counted in counts if element === 'H', so add implicit H
    const explicitH = atoms.filter((a) => a.element === 'H').length;
    counts.set('H', explicitH + (totalH - explicitH));
  }

  // Hill system ordering: C first, H second, remaining alphabetical
  const elementsPresent = Array.from(counts.keys()).filter((k) => (counts.get(k) || 0) > 0);
  const hasCarbon = counts.has('C') && (counts.get('C') || 0) > 0;
  elementsPresent.sort((a, b) => {
    if (hasCarbon) {
      if (a === 'C') return -1;
      if (b === 'C') return 1;
      if (a === 'H') return -1;
      if (b === 'H') return 1;
    }
    return a.localeCompare(b);
  });

  const formulaParts = elementsPresent.map((el) => ({
    element: el,
    count: counts.get(el) || 0,
  }));

  const formula = formulaParts
    .map((p) => (p.count > 1 ? `${p.element}${p.count}` : p.element))
    .join('');

  let molecularWeight = 0;
  let exactMass = 0;
  for (const part of formulaParts) {
    const info = getElementInfo(part.element);
    molecularWeight += info.atomicWeight * part.count;
    exactMass += info.exactMass * part.count;
  }

  // Adjust exact mass slightly for electron mass when charged
  exactMass -= formalCharge * 0.00054858;

  const composition: ElementalPercentage[] = formulaParts.map((p) => {
    const info = getElementInfo(p.element);
    const mass = info.atomicWeight * p.count;
    return {
      element: p.element,
      count: p.count,
      percentage: molecularWeight > 0 ? (mass / molecularWeight) * 100 : 0,
    };
  });

  const components = countConnectedComponents(atoms, bonds);
  const ringCount = Math.max(0, bonds.length - atoms.length + components);

  // Rotatable bonds: single non-ring bonds between two non-terminal heavy atoms
  const rings = findSmallRings(atoms, bonds);
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  let rotatableBonds = 0;
  for (const b of bonds) {
    if (b.order !== 1) continue;
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2 || a1.element === 'H' || a2.element === 'H') continue;
    const deg1 = getAtomBonds(a1.id, bonds).filter((x) => {
      const oid = x.from === a1.id ? x.to : x.from;
      return atomMap.get(oid)?.element !== 'H';
    }).length;
    const deg2 = getAtomBonds(a2.id, bonds).filter((x) => {
      const oid = x.from === a2.id ? x.to : x.from;
      return atomMap.get(oid)?.element !== 'H';
    }).length;
    if (deg1 <= 1 || deg2 <= 1) continue;
    const inRing = rings.some((r) => r.includes(b.from) && r.includes(b.to));
    if (!inRing) rotatableBonds += 1;
  }

  const totalAtomCount = atoms.filter((a) => a.element !== 'H').length + totalH;

  return {
    formula,
    formulaParts,
    molecularWeight,
    exactMass,
    heavyAtomCount,
    totalAtomCount,
    bondCount: bonds.length,
    ringCount,
    rotatableBonds,
    hbd,
    hba,
    tpsa,
    formalCharge,
    composition,
    warnings,
  };
}
