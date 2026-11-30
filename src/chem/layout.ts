import { getAtomBonds, uid } from './chemistry';
import { Atom, Bond, FunctionalGroupId, Molecule } from './types';

export const BOND_LENGTH = 44;

/**
 * Find the most chemically natural angle (in radians) to sprout a new bond from `atom`.
 */
export function getBestSproutAngle(atom: Atom, atoms: Atom[], bonds: Bond[]): number {
  const atomMap = new Map(atoms.map((a) => [a.id, a]));
  const attached = getAtomBonds(atom.id, bonds);
  if (attached.length === 0) {
    // Default -30 deg (up-right zigzag)
    return -Math.PI / 6;
  }

  const angles: number[] = [];
  for (const b of attached) {
    const oid = b.from === atom.id ? b.to : b.from;
    const other = atomMap.get(oid);
    if (other) {
      angles.push(Math.atan2(other.y - atom.y, other.x - atom.x));
    }
  }

  if (angles.length === 1) {
    const a0 = angles[0];
    // Sprout at 120 deg; prefer upward/zigzag direction
    const opt1 = a0 + (2 * Math.PI) / 3;
    const opt2 = a0 - (2 * Math.PI) / 3;
    // Slight preference for alternating horizontal/zigzag
    const y1 = Math.sin(opt1);
    const y2 = Math.sin(opt2);
    // If bond goes roughly horizontal, alternate up-right / down-right nicely
    if (Math.abs(Math.cos(a0)) > 0.5) {
      return Math.abs(y1) <= Math.abs(y2) ? opt1 : opt2;
    }
    return opt1;
  }

  // For >= 2 neighbors, find the largest angular gap and bisect it
  const sorted = [...angles].sort((a, b) => a - b);
  let maxGap = -1;
  let bestMid = 0;

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    const next = i === sorted.length - 1 ? sorted[0] + 2 * Math.PI : sorted[i + 1];
    const gap = next - curr;
    if (gap > maxGap) {
      maxGap = gap;
      bestMid = curr + gap / 2;
    }
  }
  return bestMid;
}

export interface RingGeometrySpec {
  size: number;
  aromatic: boolean;
  naphthalene?: boolean;
}

export function getRingSpec(tool: string): RingGeometrySpec | null {
  switch (tool) {
    case 'ring-3':
      return { size: 3, aromatic: false };
    case 'ring-4':
      return { size: 4, aromatic: false };
    case 'ring-5':
      return { size: 5, aromatic: false };
    case 'ring-6':
      return { size: 6, aromatic: false };
    case 'ring-benzene':
      return { size: 6, aromatic: true };
    case 'ring-7':
      return { size: 7, aromatic: false };
    case 'ring-naphthalene':
      return { size: 6, aromatic: true, naphthalene: true };
    default:
      return null;
  }
}

/**
 * Generate a standalone ring centered at (cx, cy).
 */
export function buildStandaloneRing(
  spec: RingGeometrySpec,
  cx: number,
  cy: number
): { atoms: Atom[]; bonds: Bond[] } {
  if (spec.naphthalene) {
    const r = BOND_LENGTH;
    const dx = r * Math.cos(Math.PI / 6);
    const dy = r * Math.sin(Math.PI / 6);
    // Left ring centered at cx - dx, right ring at cx + dx
    const pts: Array<[number, number]> = [
      [cx - 2 * dx, cy - dy], // 0
      [cx - dx, cy - r], // 1
      [cx, cy - dy], // 2 (bridge top)
      [cx, cy + dy], // 3 (bridge bottom)
      [cx - dx, cy + r], // 4
      [cx - 2 * dx, cy + dy], // 5
      [cx + dx, cy - r], // 6
      [cx + 2 * dx, cy - dy], // 7
      [cx + 2 * dx, cy + dy], // 8
      [cx + dx, cy + r], // 9
    ];
    const atoms: Atom[] = pts.map(([x, y]) => ({
      id: uid('a'),
      element: 'C',
      x,
      y,
      charge: 0,
    }));
    const edges: Array<[number, number, 1 | 2]> = [
      [0, 1, 2],
      [1, 2, 1],
      [2, 3, 2],
      [3, 4, 1],
      [4, 5, 2],
      [5, 0, 1],
      [2, 6, 1],
      [6, 7, 2],
      [7, 8, 1],
      [8, 9, 2],
      [9, 3, 1],
    ];
    const bonds: Bond[] = edges.map(([u, v, order]) => ({
      id: uid('b'),
      from: atoms[u].id,
      to: atoms[v].id,
      order,
      stereo: 'none',
    }));
    return { atoms, bonds };
  }

  const n = spec.size;
  const radius = BOND_LENGTH / (2 * Math.sin(Math.PI / n));
  // Orient benzene/6-ring flat-vertical (pointy top)
  const startAngle = n % 2 === 0 ? -Math.PI / 2 : -Math.PI / 2;
  const atoms: Atom[] = [];
  for (let i = 0; i < n; i++) {
    const theta = startAngle + (i * 2 * Math.PI) / n;
    atoms.push({
      id: uid('a'),
      element: 'C',
      x: cx + radius * Math.cos(theta),
      y: cy + radius * Math.sin(theta),
      charge: 0,
    });
  }
  const bonds: Bond[] = [];
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const order = spec.aromatic && i % 2 === 0 ? 2 : 1;
    bonds.push({
      id: uid('b'),
      from: atoms[i].id,
      to: atoms[next].id,
      order,
      stereo: 'none',
    });
  }
  return { atoms, bonds };
}

/**
 * Compute fused ring vertices along an existing bond (a1 -> a2).
 * `sideHint` (+1 or -1) or cursor coordinates determine which side of the bond to fuse onto.
 */
export function buildFusedRingOnBond(
  spec: RingGeometrySpec,
  a1: Atom,
  a2: Atom,
  existingAtoms: Atom[],
  existingBonds: Bond[],
  cursorX?: number,
  cursorY?: number
): { newAtoms: Atom[]; newBonds: Bond[]; previewPoints: Array<{ x: number; y: number }> } {
  const n = spec.naphthalene ? 6 : spec.size;
  const dx = a2.x - a1.x;
  const dy = a2.y - a1.y;
  const edgeLen = Math.hypot(dx, dy) || BOND_LENGTH;
  const ux = dx / edgeLen;
  const uy = dy / edgeLen;
  // Unit normal
  const nx = -uy;
  const ny = ux;
  const midX = (a1.x + a2.x) / 2;
  const midY = (a1.y + a2.y) / 2;

  // Choose side: if cursor is far enough from the bond line, follow cursor; otherwise choose away from neighbors
  let side = 1;
  if (cursorX !== undefined && cursorY !== undefined) {
    const cursorDot = (cursorX - midX) * nx + (cursorY - midY) * ny;
    if (Math.abs(cursorDot) > 4) {
      side = cursorDot >= 0 ? 1 : -1;
    }
  } else {
    const atomMap = new Map(existingAtoms.map((a) => [a.id, a]));
    let neighborBias = 0;
    for (const b of existingBonds) {
      if ((b.from === a1.id && b.to === a2.id) || (b.from === a2.id && b.to === a1.id)) continue;
      let other: Atom | undefined;
      if (b.from === a1.id || b.from === a2.id) other = atomMap.get(b.to);
      else if (b.to === a1.id || b.to === a2.id) other = atomMap.get(b.from);
      if (other) neighborBias += (other.x - midX) * nx + (other.y - midY) * ny;
    }
    side = neighborBias > 0 ? -1 : 1;
  }

  // Polygon center distance from edge midpoint: apothem = (edgeLen / 2) / tan(pi / n)
  const apothem = (edgeLen / 2) / Math.tan(Math.PI / n);
  const cx = midX + side * apothem * nx;
  const cy = midY + side * apothem * ny;
  const radius = (edgeLen / 2) / Math.sin(Math.PI / n);

  const angle1 = Math.atan2(a1.y - cy, a1.x - cx);
  const angle2 = Math.atan2(a2.y - cy, a2.x - cx);
  let diff = angle2 - angle1;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  // Step around polygon in the direction opposite the short arc from angle1 to angle2
  const step = diff > 0 ? -(2 * Math.PI) / n : (2 * Math.PI) / n;

  const newPoints: Array<{ x: number; y: number }> = [];
  for (let i = 1; i <= n - 2; i++) {
    const theta = angle1 + i * step;
    newPoints.push({
      x: cx + radius * Math.cos(theta),
      y: cy + radius * Math.sin(theta),
    });
  }

  // Merge with close existing atoms if within snap threshold
  const SNAP = 14;
  const ringNodes: Array<{ atom: Atom; isNew: boolean }> = [{ atom: a1, isNew: false }];
  const newAtoms: Atom[] = [];

  for (const pt of newPoints) {
    const nearby = existingAtoms.find(
      (ea) => ea.id !== a1.id && ea.id !== a2.id && Math.hypot(ea.x - pt.x, ea.y - pt.y) < SNAP
    );
    if (nearby) {
      ringNodes.push({ atom: nearby, isNew: false });
    } else {
      const created: Atom = { id: uid('a'), element: 'C', x: pt.x, y: pt.y, charge: 0 };
      newAtoms.push(created);
      ringNodes.push({ atom: created, isNew: true });
    }
  }
  ringNodes.push({ atom: a2, isNew: false });

  const sharedBond = existingBonds.find(
    (b) => (b.from === a1.id && b.to === a2.id) || (b.from === a2.id && b.to === a1.id)
  );
  const sharedIsDouble = sharedBond?.order === 2;

  const newBonds: Bond[] = [];
  for (let i = 0; i < ringNodes.length - 1; i++) {
    const u = ringNodes[i].atom;
    const v = ringNodes[i + 1].atom;
    const alreadyExists = existingBonds.some(
      (b) => (b.from === u.id && b.to === v.id) || (b.from === v.id && b.to === u.id)
    );
    if (!alreadyExists) {
      let order: 1 | 2 = 1;
      if (spec.aromatic) {
        // Alternate double bonds respecting shared bond order
        order = sharedIsDouble ? (i % 2 === 1 ? 2 : 1) : (i % 2 === 0 ? 2 : 1);
      }
      newBonds.push({
        id: uid('b'),
        from: u.id,
        to: v.id,
        order,
        stereo: 'none',
      });
    }
  }

  const previewPoints = [{ x: a1.x, y: a1.y }, ...newPoints, { x: a2.x, y: a2.y }];
  return { newAtoms, newBonds, previewPoints };
}

/**
 * Sprout a ring attached to a single existing atom (spiro/exocyclic vertex sharing).
 */
export function buildSproutedRingOnAtom(
  spec: RingGeometrySpec,
  anchor: Atom,
  existingAtoms: Atom[],
  existingBonds: Bond[]
): { newAtoms: Atom[]; newBonds: Bond[]; previewPoints: Array<{ x: number; y: number }> } {
  const n = spec.naphthalene ? 6 : spec.size;
  const radius = BOND_LENGTH / (2 * Math.sin(Math.PI / n));
  const bestAngle = getBestSproutAngle(anchor, existingAtoms, existingBonds);
  const cx = anchor.x + radius * Math.cos(bestAngle);
  const cy = anchor.y + radius * Math.sin(bestAngle);

  const anchorTheta = Math.atan2(anchor.y - cy, anchor.x - cx);
  const SNAP = 14;
  const newAtoms: Atom[] = [];
  const ringNodes: Atom[] = [anchor];
  const previewPoints: Array<{ x: number; y: number }> = [{ x: anchor.x, y: anchor.y }];

  for (let i = 1; i < n; i++) {
    const theta = anchorTheta + (i * 2 * Math.PI) / n;
    const px = cx + radius * Math.cos(theta);
    const py = cy + radius * Math.sin(theta);
    previewPoints.push({ x: px, y: py });

    const nearby = existingAtoms.find(
      (ea) => ea.id !== anchor.id && Math.hypot(ea.x - px, ea.y - py) < SNAP
    );
    if (nearby) {
      ringNodes.push(nearby);
    } else {
      const created: Atom = { id: uid('a'), element: 'C', x: px, y: py, charge: 0 };
      newAtoms.push(created);
      ringNodes.push(created);
    }
  }

  const newBonds: Bond[] = [];
  for (let i = 0; i < n; i++) {
    const u = ringNodes[i];
    const v = ringNodes[(i + 1) % n];
    const exists = existingBonds.some(
      (b) => (b.from === u.id && b.to === v.id) || (b.from === v.id && b.to === u.id)
    );
    if (!exists) {
      const order: 1 | 2 = spec.aromatic && i % 2 === 1 ? 2 : 1;
      newBonds.push({
        id: uid('b'),
        from: u.id,
        to: v.id,
        order,
        stereo: 'none',
      });
    }
  }

  return { newAtoms, newBonds, previewPoints };
}

/**
 * Attach a common functional group to an existing atom (or place standalone if anchor is null).
 */
export function attachFunctionalGroup(
  groupId: FunctionalGroupId,
  anchor: Atom | null,
  cx: number,
  cy: number,
  existingAtoms: Atom[],
  existingBonds: Bond[]
): { newAtoms: Atom[]; newBonds: Bond[] } {
  const newAtoms: Atom[] = [];
  const newBonds: Bond[] = [];

  let root = anchor;
  let angle = -Math.PI / 6;

  if (!root) {
    root = { id: uid('a'), element: 'C', x: cx, y: cy, charge: 0 };
    newAtoms.push(root);
  } else {
    angle = getBestSproutAngle(root, existingAtoms, existingBonds);
  }

  const addAtom = (element: string, x: number, y: number, charge = 0): Atom => {
    const a: Atom = { id: uid('a'), element, x, y, charge };
    newAtoms.push(a);
    return a;
  };
  const addBond = (a: Atom, b: Atom, order: 1 | 2 | 3 = 1) => {
    newBonds.push({ id: uid('b'), from: a.id, to: b.id, order, stereo: 'none' });
  };

  const stepFrom = (origin: Atom, ang: number, dist = BOND_LENGTH) => ({
    x: origin.x + dist * Math.cos(ang),
    y: origin.y + dist * Math.sin(ang),
  });

  switch (groupId) {
    case 'Me': {
      const p = stepFrom(root, angle);
      const c = addAtom('C', p.x, p.y);
      addBond(root, c, 1);
      break;
    }
    case 'Et': {
      const p1 = stepFrom(root, angle);
      const c1 = addAtom('C', p1.x, p1.y);
      addBond(root, c1, 1);
      const p2 = stepFrom(c1, angle - Math.PI / 3);
      const c2 = addAtom('C', p2.x, p2.y);
      addBond(c1, c2, 1);
      break;
    }
    case 'iPr': {
      const p1 = stepFrom(root, angle);
      const c1 = addAtom('C', p1.x, p1.y);
      addBond(root, c1, 1);
      const p2 = stepFrom(c1, angle - Math.PI / 3);
      const p3 = stepFrom(c1, angle + Math.PI / 3);
      addBond(c1, addAtom('C', p2.x, p2.y), 1);
      addBond(c1, addAtom('C', p3.x, p3.y), 1);
      break;
    }
    case 'tBu': {
      const p1 = stepFrom(root, angle);
      const c1 = addAtom('C', p1.x, p1.y);
      addBond(root, c1, 1);
      addBond(c1, addAtom('C', stepFrom(c1, angle).x, stepFrom(c1, angle).y), 1);
      addBond(c1, addAtom('C', stepFrom(c1, angle + Math.PI / 2).x, stepFrom(c1, angle + Math.PI / 2).y), 1);
      addBond(c1, addAtom('C', stepFrom(c1, angle - Math.PI / 2).x, stepFrom(c1, angle - Math.PI / 2).y), 1);
      break;
    }
    case 'OH': {
      const p = stepFrom(root, angle);
      addBond(root, addAtom('O', p.x, p.y), 1);
      break;
    }
    case 'OMe': {
      const p1 = stepFrom(root, angle);
      const o = addAtom('O', p1.x, p1.y);
      addBond(root, o, 1);
      const p2 = stepFrom(o, angle - Math.PI / 3);
      addBond(o, addAtom('C', p2.x, p2.y), 1);
      break;
    }
    case 'NH2': {
      const p = stepFrom(root, angle);
      addBond(root, addAtom('N', p.x, p.y), 1);
      break;
    }
    case 'CN': {
      const p1 = stepFrom(root, angle);
      const c = addAtom('C', p1.x, p1.y);
      addBond(root, c, 1);
      const p2 = stepFrom(c, angle);
      addBond(c, addAtom('N', p2.x, p2.y), 3);
      break;
    }
    case 'CHO': {
      const p1 = stepFrom(root, angle);
      const c = addAtom('C', p1.x, p1.y);
      addBond(root, c, 1);
      const p2 = stepFrom(c, angle - Math.PI / 3);
      addBond(c, addAtom('O', p2.x, p2.y), 2);
      break;
    }
    case 'Ac': {
      const p1 = stepFrom(root, angle);
      const c = addAtom('C', p1.x, p1.y);
      addBond(root, c, 1);
      const p2 = stepFrom(c, angle - Math.PI / 3);
      const p3 = stepFrom(c, angle + Math.PI / 3);
      addBond(c, addAtom('O', p2.x, p2.y), 2);
      addBond(c, addAtom('C', p3.x, p3.y), 1);
      break;
    }
    case 'COOH': {
      const p1 = stepFrom(root, angle);
      const c = addAtom('C', p1.x, p1.y);
      addBond(root, c, 1);
      const p2 = stepFrom(c, angle - Math.PI / 3);
      const p3 = stepFrom(c, angle + Math.PI / 3);
      addBond(c, addAtom('O', p2.x, p2.y), 2);
      addBond(c, addAtom('O', p3.x, p3.y), 1);
      break;
    }
    case 'NO2': {
      const p1 = stepFrom(root, angle);
      const n = addAtom('N', p1.x, p1.y, 1);
      addBond(root, n, 1);
      const p2 = stepFrom(n, angle - Math.PI / 3);
      const p3 = stepFrom(n, angle + Math.PI / 3);
      addBond(n, addAtom('O', p2.x, p2.y, 0), 2);
      addBond(n, addAtom('O', p3.x, p3.y, -1), 1);
      break;
    }
    case 'CF3': {
      const p1 = stepFrom(root, angle);
      const c = addAtom('C', p1.x, p1.y);
      addBond(root, c, 1);
      addBond(c, addAtom('F', stepFrom(c, angle).x, stepFrom(c, angle).y), 1);
      addBond(c, addAtom('F', stepFrom(c, angle + Math.PI / 2).x, stepFrom(c, angle + Math.PI / 2).y), 1);
      addBond(c, addAtom('F', stepFrom(c, angle - Math.PI / 2).x, stepFrom(c, angle - Math.PI / 2).y), 1);
      break;
    }
    case 'SO3H': {
      const p1 = stepFrom(root, angle);
      const s = addAtom('S', p1.x, p1.y);
      addBond(root, s, 1);
      addBond(s, addAtom('O', stepFrom(s, angle + Math.PI / 2).x, stepFrom(s, angle + Math.PI / 2).y), 2);
      addBond(s, addAtom('O', stepFrom(s, angle - Math.PI / 2).x, stepFrom(s, angle - Math.PI / 2).y), 2);
      addBond(s, addAtom('O', stepFrom(s, angle).x, stepFrom(s, angle).y), 1);
      break;
    }
    case 'Ph': {
      const p1 = stepFrom(root, angle);
      const ipso = addAtom('C', p1.x, p1.y);
      addBond(root, ipso, 1);
      // Place 6-ring extending along `angle`
      const radius = BOND_LENGTH;
      const center = {
        x: ipso.x + radius * Math.cos(angle),
        y: ipso.y + radius * Math.sin(angle),
      };
      const ringPts: Atom[] = [ipso];
      for (let i = 1; i < 6; i++) {
        const theta = angle + Math.PI + (i * Math.PI) / 3;
        ringPts.push(
          addAtom('C', center.x + radius * Math.cos(theta), center.y + radius * Math.sin(theta))
        );
      }
      for (let i = 0; i < 6; i++) {
        addBond(ringPts[i], ringPts[(i + 1) % 6], i % 2 === 0 ? 2 : 1);
      }
      break;
    }
  }

  return { newAtoms, newBonds };
}

/**
 * Clean up 2D coordinates (normalize bond lengths, resolve steric overlaps, and center at current centroid).
 */
export function clean2DStructure(mol: Molecule): Molecule {
  if (mol.atoms.length <= 1) return mol;

  // Compute current centroid to preserve position
  let oldCx = 0;
  let oldCy = 0;
  for (const a of mol.atoms) {
    oldCx += a.x;
    oldCy += a.y;
  }
  oldCx /= mol.atoms.length;
  oldCy /= mol.atoms.length;

  const atoms = mol.atoms.map((a) => ({ ...a }));
  const idxMap = new Map(atoms.map((a, idx) => [a.id, idx]));

  // Gentle force-directed relaxation targeting BOND_LENGTH with angular separation
  const iterations = 140;
  const targetLen = BOND_LENGTH;

  for (let iter = 0; iter < iterations; iter++) {
    const fx = new Float64Array(atoms.length);
    const fy = new Float64Array(atoms.length);
    const cooling = 1 - iter / iterations;

    // Bond spring attraction/repulsion to BOND_LENGTH
    for (const b of mol.bonds) {
      const i = idxMap.get(b.from);
      const j = idxMap.get(b.to);
      if (i === undefined || j === undefined) continue;
      const dx = atoms[j].x - atoms[i].x;
      const dy = atoms[j].y - atoms[i].y;
      const dist = Math.hypot(dx, dy) || 0.01;
      const force = ((dist - targetLen) / dist) * 0.28;
      fx[i] += dx * force;
      fy[i] += dy * force;
      fx[j] -= dx * force;
      fy[j] -= dy * force;
    }

    // Non-bonded repulsion (prevents atom clashes, separates branches to ~120 deg)
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const distSq = dx * dx + dy * dy;
        if (distSq < 1e-4) {
          fx[i] -= 1;
          fx[j] += 1;
          continue;
        }
        const dist = Math.sqrt(distSq);
        // Stronger short-range repulsion up to ~1.75 * targetLen
        if (dist < targetLen * 1.9) {
          const rep = ((targetLen * 1.9 - dist) / dist) * 0.14;
          fx[i] -= dx * rep;
          fy[i] -= dy * rep;
          fx[j] += dx * rep;
          fy[j] += dy * rep;
        }
      }
    }

    const stepLimit = 8 * cooling + 0.5;
    for (let i = 0; i < atoms.length; i++) {
      const mag = Math.hypot(fx[i], fy[i]);
      if (mag > 0) {
        const scale = Math.min(mag, stepLimit) / mag;
        atoms[i].x += fx[i] * scale;
        atoms[i].y += fy[i] * scale;
      }
    }
  }

  // Re-center at original centroid
  let newCx = 0;
  let newCy = 0;
  for (const a of atoms) {
    newCx += a.x;
    newCy += a.y;
  }
  newCx /= atoms.length;
  newCy /= atoms.length;
  const shiftX = oldCx - newCx;
  const shiftY = oldCy - newCy;
  for (const a of atoms) {
    a.x += shiftX;
    a.y += shiftY;
  }

  return { atoms, bonds: mol.bonds.map((b) => ({ ...b })) };
}
