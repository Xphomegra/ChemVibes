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

function normalizeAngle(a: number): number {
  let res = a;
  while (res > Math.PI) res -= 2 * Math.PI;
  while (res <= -Math.PI) res += 2 * Math.PI;
  return res;
}

function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

function getCyclicSubgraphAndBasis(
  compAtomIds: string[],
  compBonds: Bond[]
): {
  cyclicBondIds: Set<string>;
  basisRings: string[][];
} {
  const adj = new Map<string, Array<{ to: string; bondId: string }>>();
  for (const id of compAtomIds) adj.set(id, []);
  for (const b of compBonds) {
    adj.get(b.from)?.push({ to: b.to, bondId: b.id });
    adj.get(b.to)?.push({ to: b.from, bondId: b.id });
  }

  const cyclicBondIds = new Set<string>();
  const candidateMap = new Map<string, { atoms: string[]; bondIds: string[] }>();

  for (const bond of compBonds) {
    // BFS from bond.from to bond.to without using bond.id
    const queue: Array<{ node: string; path: string[]; bondPath: string[] }> = [
      { node: bond.from, path: [bond.from], bondPath: [] },
    ];
    const visited = new Set<string>([bond.from]);
    let found: { path: string[]; bondPath: string[] } | null = null;

    while (queue.length > 0 && !found) {
      const cur = queue.shift()!;
      for (const edge of adj.get(cur.node) || []) {
        if (edge.bondId === bond.id) continue;
        if (edge.to === bond.to) {
          found = {
            path: [...cur.path, bond.to],
            bondPath: [...cur.bondPath, edge.bondId, bond.id],
          };
          break;
        }
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push({
            node: edge.to,
            path: [...cur.path, edge.to],
            bondPath: [...cur.bondPath, edge.bondId],
          });
        }
      }
    }

    if (found) {
      cyclicBondIds.add(bond.id);
      const sig = [...found.path].sort().join('|');
      if (!candidateMap.has(sig)) {
        candidateMap.set(sig, { atoms: found.path, bondIds: found.bondPath });
      }
    }
  }

  // Sort smallest cycles first to extract Minimal Cycle Basis (SSSR)
  const candidates = Array.from(candidateMap.values()).sort(
    (a, b) => a.atoms.length - b.atoms.length
  );

  const coveredBonds = new Set<string>();
  const basisRings: string[][] = [];

  for (const cand of candidates) {
    const addsNewEdge = cand.bondIds.some((bid) => !coveredBonds.has(bid));
    if (addsNewEdge) {
      basisRings.push(cand.atoms);
      for (const bid of cand.bondIds) coveredBonds.add(bid);
    }
  }

  return { cyclicBondIds, basisRings };
}

/**
 * Group basis rings sharing at least 1 atom into connected Ring Systems.
 */
function groupRingSystems(basisRings: string[][]): string[][][] {
  const used = new Array(basisRings.length).fill(false);
  const systems: string[][][] = [];

  for (let i = 0; i < basisRings.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const sys: string[][] = [basisRings[i]];
    const sysAtoms = new Set(basisRings[i]);

    let added = true;
    while (added) {
      added = false;
      for (let j = 0; j < basisRings.length; j++) {
        if (used[j]) continue;
        if (basisRings[j].some((id) => sysAtoms.has(id))) {
          used[j] = true;
          sys.push(basisRings[j]);
          for (const id of basisRings[j]) sysAtoms.add(id);
          added = true;
        }
      }
    }
    systems.push(sys);
  }
  return systems;
}

/**
 * Compute exact regular polygon positions for all atoms in a Ring System,
 * preserving the user's drawn orientation when non-degenerate.
 */
function layoutRingSystem(
  rings: string[][],
  origMap: Map<string, Atom>,
  compBonds: Bond[],
  preserveOrientation: boolean
): Map<string, { x: number; y: number }> {
  const placed = new Map<string, { x: number; y: number }>();
  if (rings.length === 0) return placed;

  // Prefer starting with the largest ring (up to 8) so fused cores like indole anchor cleanly
  const ordered = [...rings].sort((a, b) => b.length - a.length);
  const r0 = ordered[0];
  const n0 = r0.length;
  const radius0 = BOND_LENGTH / (2 * Math.sin(Math.PI / n0));

  // Fit centroid and rotation of r0 from original coordinates
  let cx = 0;
  let cy = 0;
  for (const id of r0) {
    const a = origMap.get(id)!;
    cx += a.x;
    cy += a.y;
  }
  cx /= n0;
  cy /= n0;

  let avgSpan = 0;
  for (const id of r0) {
    const a = origMap.get(id)!;
    avgSpan += Math.hypot(a.x - cx, a.y - cy);
  }
  avgSpan /= n0;

  let bestTheta = -Math.PI / 2;
  let bestSign = 1;

  if (preserveOrientation && avgSpan > 6) {
    let bestErr = Infinity;
    for (const sign of [1, -1]) {
      let sinSum = 0;
      let cosSum = 0;
      for (let i = 0; i < n0; i++) {
        const a = origMap.get(r0[i])!;
        const phi = Math.atan2(a.y - cy, a.x - cx);
        const targetOffset = sign * ((2 * Math.PI * i) / n0);
        const delta = phi - targetOffset;
        sinSum += Math.sin(delta);
        cosSum += Math.cos(delta);
      }
      const meanTheta = Math.atan2(sinSum, cosSum);
      // Snap to nearest 15 deg if close for razor-sharp alignment
      const snapped15 = Math.round(meanTheta / (Math.PI / 12)) * (Math.PI / 12);
      const thetaCandidate =
        angleDiff(meanTheta, snapped15) < (12 * Math.PI) / 180 ? snapped15 : meanTheta;

      let err = 0;
      for (let i = 0; i < n0; i++) {
        const a = origMap.get(r0[i])!;
        const ang = thetaCandidate + sign * ((2 * Math.PI * i) / n0);
        const px = cx + radius0 * Math.cos(ang);
        const py = cy + radius0 * Math.sin(ang);
        err += (px - a.x) ** 2 + (py - a.y) ** 2;
      }
      if (err < bestErr) {
        bestErr = err;
        bestTheta = thetaCandidate;
        bestSign = sign;
      }
    }
  }

  for (let i = 0; i < n0; i++) {
    const ang = bestTheta + bestSign * ((2 * Math.PI * i) / n0);
    placed.set(r0[i], {
      x: cx + radius0 * Math.cos(ang),
      y: cy + radius0 * Math.sin(ang),
    });
  }

  const remaining = ordered.slice(1);
  let guard = remaining.length * 4 + 4;

  while (remaining.length > 0 && guard-- > 0) {
    // Pick ring sharing the most already-placed atoms (prefer >= 2 for fused edge)
    let bestIdx = 0;
    let bestShared = -1;
    for (let i = 0; i < remaining.length; i++) {
      const sharedCount = remaining[i].filter((id) => placed.has(id)).length;
      if (sharedCount > bestShared) {
        bestShared = sharedCount;
        bestIdx = i;
      }
    }

    const ring = remaining.splice(bestIdx, 1)[0];
    const m = ring.length;

    // Handle rings sharing >= 3 vertices (bay-fused corners like LSD or bridged bicyclics like norbornane)
    const placedIndices: number[] = [];
    const unplacedIndices: number[] = [];
    for (let i = 0; i < m; i++) {
      if (placed.has(ring[i])) placedIndices.push(i);
      else unplacedIndices.push(i);
    }

    if (unplacedIndices.length > 0 && placedIndices.length >= 3) {
      // Find first contiguous block of unplaced vertices wrapped cleanly
      let startUnplacedPos = -1;
      for (let i = 0; i < m; i++) {
        if (!placed.has(ring[i]) && placed.has(ring[(i - 1 + m) % m])) {
          startUnplacedPos = i;
          break;
        }
      }
      if (startUnplacedPos !== -1) {
        const unplacedRun: string[] = [];
        let cursor = startUnplacedPos;
        while (unplacedRun.length < m && !placed.has(ring[cursor])) {
          unplacedRun.push(ring[cursor]);
          cursor = (cursor + 1) % m;
        }
        const anchorA = placed.get(ring[(startUnplacedPos - 1 + m) % m])!;
        const anchorB = placed.get(ring[cursor])!;
        const q = unplacedRun.length;
        const dx = anchorB.x - anchorA.x;
        const dy = anchorB.y - anchorA.y;
        const span = Math.hypot(dx, dy) || 1;
        const ux = dx / span;
        const uy = dy / span;
        const nx = -uy;
        const ny = ux;
        const midX = (anchorA.x + anchorB.x) / 2;
        const midY = (anchorA.y + anchorB.y) / 2;

        // Placed ring centroid to bias outward/inward bulge
        let pCx = 0;
        let pCy = 0;
        for (const pi of placedIndices) {
          const pp = placed.get(ring[pi])!;
          pCx += pp.x;
          pCy += pp.y;
        }
        pCx /= placedIndices.length;
        pCy /= placedIndices.length;

        const kSegs = q + 1;
        const buildArcSide = (sign: 1 | -1): Array<{ x: number; y: number }> => {
          if (q === 1) {
            const halfSpan = span / 2;
            const h =
              halfSpan < BOND_LENGTH * 0.96
                ? Math.sqrt(
                    Math.max(BOND_LENGTH * BOND_LENGTH - halfSpan * halfSpan, (0.3 * BOND_LENGTH) ** 2)
                  )
                : BOND_LENGTH * 0.35;
            return [{ x: midX + sign * h * nx, y: midY + sign * h * ny }];
          } else if (span < kSegs * BOND_LENGTH * 0.995) {
            let lo = 1e-4;
            let hi = Math.PI / kSegs - 1e-4;
            const targetRatio = span / BOND_LENGTH;
            for (let it = 0; it < 24; it++) {
              const midA = (lo + hi) / 2;
              const ratio = Math.sin(kSegs * midA) / Math.sin(midA);
              if (ratio > targetRatio) lo = midA;
              else hi = midA;
            }
            const alpha = (lo + hi) / 2;
            const phi = kSegs * alpha;
            const radius = BOND_LENGTH / (2 * Math.sin(alpha));
            const cosPhi = Math.cos(phi);
            const res: Array<{ x: number; y: number }> = [];
            for (let s = 1; s <= q; s++) {
              const tAngle = -phi + s * (2 * alpha);
              const xLocal = radius * Math.sin(tAngle);
              const yLocal = radius * (Math.cos(tAngle) - cosPhi);
              res.push({
                x: midX + xLocal * ux + sign * yLocal * nx,
                y: midY + xLocal * uy + sign * yLocal * ny,
              });
            }
            return res;
          } else {
            const res: Array<{ x: number; y: number }> = [];
            for (let s = 1; s <= q; s++) {
              const t = s / kSegs;
              const bulge = Math.sin(t * Math.PI) * BOND_LENGTH * 0.35;
              res.push({
                x: anchorA.x + t * dx + sign * bulge * nx,
                y: anchorA.y + t * dy + sign * bulge * ny,
              });
            }
            return res;
          }
        };

        const ptsPlus = buildArcSide(1);
        const ptsMinus = buildArcSide(-1);

        const scoreArcClearance = (pts: Array<{ x: number; y: number }>) => {
          let minD = Infinity;
          for (const pt of pts) {
            for (const [, pPos] of placed) {
              const d = Math.hypot(pt.x - pPos.x, pt.y - pPos.y);
              if (d < minD) minD = d;
            }
          }
          return minD;
        };

        const clrPlus = scoreArcClearance(ptsPlus);
        const clrMinus = scoreArcClearance(ptsMinus);

        let chosenPts: Array<{ x: number; y: number }> | null = null;
        if (preserveOrientation) {
          let origSide = 0;
          for (const uidAtom of unplacedRun) {
            const oa = origMap.get(uidAtom)!;
            origSide += (oa.x - midX) * nx + (oa.y - midY) * ny;
          }
          if (Math.abs(origSide) > 6) {
            const wantPlus = origSide >= 0;
            if ((wantPlus ? clrPlus : clrMinus) > BOND_LENGTH * 0.4) {
              chosenPts = wantPlus ? ptsPlus : ptsMinus;
            }
          }
        }
        if (!chosenPts) {
          if (Math.abs(clrPlus - clrMinus) > 1e-2) {
            chosenPts = clrPlus >= clrMinus ? ptsPlus : ptsMinus;
          } else {
            chosenPts = (pCx - midX) * nx + (pCy - midY) * ny > 0 ? ptsMinus : ptsPlus;
          }
        }

        for (let s = 0; s < q; s++) {
          placed.set(unplacedRun[s], chosenPts[s]);
        }
        continue;
      }
    }

    // Find a fused edge (consecutive vertices in `ring` that are both already placed)
    let fusedIdx = -1;
    for (let i = 0; i < m; i++) {
      const u = ring[i];
      const v = ring[(i + 1) % m];
      const nextUnplaced = !placed.has(ring[(i + 2) % m]);
      if (placed.has(u) && placed.has(v) && nextUnplaced) {
        fusedIdx = i;
        break;
      }
    }

    if (fusedIdx !== -1) {
      // Rotate ring array so ring[0] = u, ring[1] = v
      const rotated = [...ring.slice(fusedIdx), ...ring.slice(0, fusedIdx)];
      const p1 = placed.get(rotated[0])!;
      const p2 = placed.get(rotated[1])!;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const edgeLen = Math.hypot(dx, dy) || BOND_LENGTH;
      const nx = -dy / edgeLen;
      const ny = dx / edgeLen;
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;

      const apothem = (edgeLen / 2) / Math.tan(Math.PI / m);
      const radius = (edgeLen / 2) / Math.sin(Math.PI / m);

      const evaluateSide = (side: 1 | -1) => {
        const rcx = midX + side * apothem * nx;
        const rcy = midY + side * apothem * ny;
        const a1 = Math.atan2(p1.y - rcy, p1.x - rcx);
        const a2 = Math.atan2(p2.y - rcy, p2.x - rcx);
        const diff = normalizeAngle(a2 - a1);
        const stepToA2 = diff >= 0 ? (2 * Math.PI) / m : -(2 * Math.PI) / m;

        const pts = new Map<string, { x: number; y: number }>();
        for (let k = 2; k < m; k++) {
          const theta = a1 + k * stepToA2;
          pts.set(rotated[k], {
            x: rcx + radius * Math.cos(theta),
            y: rcy + radius * Math.sin(theta),
          });
        }
        return { rcx, rcy, pts };
      };

      const optPlus = evaluateSide(1);
      const optMinus = evaluateSide(-1);

      // Score by closeness to existing unplaced coords if preserving user drawing, else max distance from already-placed atoms
      let origDeviation = 0;
      const o1 = origMap.get(rotated[0])!;
      const o2 = origMap.get(rotated[1])!;
      const odx = o2.x - o1.x;
      const ody = o2.y - o1.y;
      const olen = Math.hypot(odx, ody);
      let chosenSide: 1 | -1 | null = null;

      if (preserveOrientation && olen > 6) {
        const onx = -ody / olen;
        const ony = odx / olen;
        const omx = (o1.x + o2.x) / 2;
        const omy = (o1.y + o2.y) / 2;
        for (let k = 2; k < m; k++) {
          const oa = origMap.get(rotated[k])!;
          origDeviation += (oa.x - omx) * onx + (oa.y - omy) * ony;
        }
        if (Math.abs(origDeviation) > 6) {
          // Verify side doesn't fold right onto existing placed atoms
          const candidateSide: 1 | -1 = origDeviation > 0 ? 1 : -1;
          const candCenter = candidateSide === 1 ? optPlus : optMinus;
          let minClearance = Infinity;
          for (const [, pPos] of placed) {
            const d = Math.hypot(pPos.x - candCenter.rcx, pPos.y - candCenter.rcy);
            if (d < minClearance) minClearance = d;
          }
          if (minClearance > BOND_LENGTH * 0.45) {
            chosenSide = candidateSide;
          }
        }
      }

      if (chosenSide === null) {
        const minDistToPlaced = (rcx: number, rcy: number) => {
          let sum = 0;
          for (const [, pPos] of placed) {
            sum += Math.hypot(pPos.x - rcx, pPos.y - rcy);
          }
          return sum;
        };
        chosenSide =
          minDistToPlaced(optPlus.rcx, optPlus.rcy) >= minDistToPlaced(optMinus.rcx, optMinus.rcy)
            ? 1
            : -1;
      }

      const chosen = chosenSide === 1 ? optPlus : optMinus;
      for (const [id, pt] of chosen.pts) {
        if (!placed.has(id)) placed.set(id, pt);
      }
      continue;
    }

    // Spiro junction (1 shared atom)
    const spiroAtomId = ring.find((id) => placed.has(id));
    if (spiroAtomId) {
      const spIdx = ring.indexOf(spiroAtomId);
      const rotated = [...ring.slice(spIdx), ...ring.slice(0, spIdx)];
      const anchor = placed.get(spiroAtomId)!;

      // Compute outward bisector away from existing neighbors of spiroAtomId
      let sumUx = 0;
      let sumUy = 0;
      for (const b of compBonds) {
        const oid = b.from === spiroAtomId ? b.to : b.to === spiroAtomId ? b.from : null;
        if (oid && placed.has(oid)) {
          const p = placed.get(oid)!;
          const d = Math.hypot(p.x - anchor.x, p.y - anchor.y) || 1;
          sumUx += (p.x - anchor.x) / d;
          sumUy += (p.y - anchor.y) / d;
        }
      }
      const outAngle = Math.hypot(sumUx, sumUy) > 0.05 ? Math.atan2(-sumUy, -sumUx) : 0;
      const radius = BOND_LENGTH / (2 * Math.sin(Math.PI / m));
      const rcx = anchor.x + radius * Math.cos(outAngle);
      const rcy = anchor.y + radius * Math.sin(outAngle);
      const startTheta = Math.atan2(anchor.y - rcy, anchor.x - rcx);

      for (let k = 1; k < m; k++) {
        if (!placed.has(rotated[k])) {
          const theta = startTheta + (k * 2 * Math.PI) / m;
          placed.set(rotated[k], {
            x: rcx + radius * Math.cos(theta),
            y: rcy + radius * Math.sin(theta),
          });
        }
      }
    }
  }

  return placed;
}

/**
 * Clean up 2D coordinates with exact regular ring polygons, standardized bond lengths (44px),
 * and chemically authentic 120°/90°/180° valence angles while preserving user-drawn orientation.
 */
export function clean2DStructure(mol: Molecule, preserveOrientation = true): Molecule {
  if (mol.atoms.length <= 1) return mol;

  const origMap = new Map(mol.atoms.map((a) => [a.id, a]));
  const adj = new Map<string, Array<{ to: string; bond: Bond }>>();
  for (const a of mol.atoms) adj.set(a.id, []);
  for (const b of mol.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }

  // Split into connected components
  const visitedComp = new Set<string>();
  const components: string[][] = [];
  for (const a of mol.atoms) {
    if (visitedComp.has(a.id)) continue;
    const comp: string[] = [];
    const stack = [a.id];
    visitedComp.add(a.id);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const edge of adj.get(cur) || []) {
        if (!visitedComp.has(edge.to)) {
          visitedComp.add(edge.to);
          stack.push(edge.to);
        }
      }
    }
    components.push(comp);
  }

  const finalPositions = new Map<string, { x: number; y: number }>();

  for (const compAtomIds of components) {
    if (compAtomIds.length === 1) {
      const orig = origMap.get(compAtomIds[0])!;
      finalPositions.set(orig.id, { x: orig.x, y: orig.y });
      continue;
    }

    const compSet = new Set(compAtomIds);
    const compBonds = mol.bonds.filter((b) => compSet.has(b.from) && compSet.has(b.to));

    // Original component centroid
    let oldCx = 0;
    let oldCy = 0;
    for (const id of compAtomIds) {
      const a = origMap.get(id)!;
      oldCx += a.x;
      oldCy += a.y;
    }
    oldCx /= compAtomIds.length;
    oldCy /= compAtomIds.length;

    const { cyclicBondIds, basisRings } = getCyclicSubgraphAndBasis(compAtomIds, compBonds);
    const ringSystems = groupRingSystems(basisRings);

    // Precompute local coordinates for each Ring System
    const ringSysLayouts = ringSystems.map((sys) =>
      layoutRingSystem(sys, origMap, compBonds, preserveOrientation)
    );
    const atomToSysIdx = new Map<string, number>();
    ringSysLayouts.forEach((layout, sysIdx) => {
      for (const id of layout.keys()) {
        atomToSysIdx.set(id, sysIdx);
      }
    });

    const placed = new Map<string, { x: number; y: number }>();
    const placedSys = new Set<number>();
    const bfsQueue: string[] = [];

    if (ringSysLayouts.length > 0) {
      // Anchor largest ring system first
      let primaryIdx = 0;
      for (let i = 1; i < ringSysLayouts.length; i++) {
        if (ringSysLayouts[i].size > ringSysLayouts[primaryIdx].size) {
          primaryIdx = i;
        }
      }
      placedSys.add(primaryIdx);
      for (const [id, pt] of ringSysLayouts[primaryIdx]) {
        placed.set(id, { ...pt });
        bfsQueue.push(id);
      }
    } else {
      // Purely acyclic component: start at a hub or terminal atom
      const sorted = [...compAtomIds].sort((idA, idB) => {
        const degA = (adj.get(idA) || []).length;
        const degB = (adj.get(idB) || []).length;
        if (degB !== degA) return degB - degA;
        const aA = origMap.get(idA)!;
        const aB = origMap.get(idB)!;
        return aA.x - aB.x || aA.y - aB.y;
      });
      const rootId = sorted[0];
      const rootOrig = origMap.get(rootId)!;
      placed.set(rootId, { x: rootOrig.x, y: rootOrig.y });
      bfsQueue.push(rootId);
    }

    const minClearanceAt = (x: number, y: number, excludeId: string): number => {
      let best = Infinity;
      for (const [pid, ppos] of placed) {
        if (pid === excludeId) continue;
        const d = Math.hypot(ppos.x - x, ppos.y - y);
        if (d < best) best = d;
      }
      return best;
    };

    // Propagate outward via BFS
    const depthMap = new Map<string, number>();
    for (const id of bfsQueue) depthMap.set(id, 0);

    while (bfsQueue.length > 0) {
      const u = bfsQueue.shift()!;
      const uPos = placed.get(u)!;
      const uOrig = origMap.get(u)!;
      const neighbors = adj.get(u) || [];

      const placedNeighbors = neighbors.filter((e) => placed.has(e.to));
      const unplacedNeighbors = neighbors.filter((e) => !placed.has(e.to));
      if (unplacedNeighbors.length === 0) continue;

      const k = unplacedNeighbors.length;
      let targetAngles: number[] = [];

      if (placedNeighbors.length === 0) {
        // Root of acyclic molecule
        const firstChildOrig = origMap.get(unplacedNeighbors[0].to)!;
        const rawAng =
          preserveOrientation && Math.hypot(firstChildOrig.x - uOrig.x, firstChildOrig.y - uOrig.y) > 4
            ? Math.atan2(firstChildOrig.y - uOrig.y, firstChildOrig.x - uOrig.x)
            : -Math.PI / 6;
        const snapped30 = Math.round(rawAng / (Math.PI / 6)) * (Math.PI / 6);
        const base = angleDiff(rawAng, snapped30) < (16 * Math.PI) / 180 ? snapped30 : rawAng;

        if (k === 1) targetAngles = [base];
        else if (k === 2) targetAngles = [base, base + (2 * Math.PI) / 3];
        else if (k === 3) targetAngles = [base, base + (2 * Math.PI) / 3, base - (2 * Math.PI) / 3];
        else if (k === 4) targetAngles = [base, base + Math.PI / 2, base + Math.PI, base - Math.PI / 2];
        else {
          targetAngles = Array.from({ length: k }, (_, idx) => base + (idx * 2 * Math.PI) / k);
        }
      } else if (placedNeighbors.length === 1) {
        const pEdge = placedNeighbors[0];
        const pPos = placed.get(pEdge.to)!;
        const alpha = Math.atan2(pPos.y - uPos.y, pPos.x - uPos.x);

        if (k === 1) {
          const isLinear =
            pEdge.bond.order === 3 || unplacedNeighbors[0].bond.order === 3;
          if (isLinear) {
            targetAngles = [alpha + Math.PI];
          } else {
            const opt1 = alpha + (2 * Math.PI) / 3;
            const opt2 = alpha - (2 * Math.PI) / 3;
            const cOrig = origMap.get(unplacedNeighbors[0].to)!;
            const cdx = cOrig.x - uOrig.x;
            const cdy = cOrig.y - uOrig.y;
            if (preserveOrientation && Math.hypot(cdx, cdy) > 4) {
              const origAng = Math.atan2(cdy, cdx);
              targetAngles = [angleDiff(origAng, opt1) <= angleDiff(origAng, opt2) ? opt1 : opt2];
            } else {
              // Score both zig-zag directions by steric clearance + true trans continuation from grandparent
              const gpNeighbors = (adj.get(pEdge.to) || []).filter(
                (e) => e.to !== u && placed.has(e.to)
              );
              const scoreOpt = (ang: number): number => {
                const cx = uPos.x + BOND_LENGTH * Math.cos(ang);
                const cy = uPos.y + BOND_LENGTH * Math.sin(ang);
                const clr = minClearanceAt(cx, cy, u);
                // Strongly avoid bumping into existing atoms (e.g. ortho substituents)
                let score = clr < BOND_LENGTH * 1.4 ? clr * 10 : BOND_LENGTH * 14 + clr * 0.2;
                // Prefer trans-zigzag relative to grandparent bond when one exists
                for (const gp of gpNeighbors) {
                  const gpPos = placed.get(gp.to)!;
                  const gpAng = Math.atan2(pPos.y - gpPos.y, pPos.x - gpPos.x);
                  score += Math.cos(ang - gpAng) * 18;
                }
                return score;
              };
              const s1 = scoreOpt(opt1);
              const s2 = scoreOpt(opt2);
              if (Math.abs(s1 - s2) > 1e-3) {
                targetAngles = [s1 >= s2 ? opt1 : opt2];
              } else {
                const d = depthMap.get(u) ?? 0;
                targetAngles = [d % 2 === 0 ? opt1 : opt2];
              }
            }
          }
        } else if (k === 2) {
          targetAngles = [alpha + (2 * Math.PI) / 3, alpha - (2 * Math.PI) / 3];
        } else if (k === 3) {
          targetAngles = [alpha + Math.PI / 2, alpha + Math.PI, alpha - Math.PI / 2];
        } else {
          targetAngles = Array.from(
            { length: k },
            (_, idx) => alpha + ((idx + 1) * 2 * Math.PI) / (k + 1)
          );
        }
      } else {
        // 2+ placed neighbors (e.g. ring atom sprouting exocyclic groups): find largest angular gap
        const pAngles = placedNeighbors
          .map((e) => {
            const pPos = placed.get(e.to)!;
            return Math.atan2(pPos.y - uPos.y, pPos.x - uPos.x);
          })
          .sort((a, b) => a - b);

        let maxGap = -1;
        let gapStart = 0;
        for (let i = 0; i < pAngles.length; i++) {
          const cur = pAngles[i];
          const nxt = i === pAngles.length - 1 ? pAngles[0] + 2 * Math.PI : pAngles[i + 1];
          const gap = nxt - cur;
          if (gap > maxGap) {
            maxGap = gap;
            gapStart = cur;
          }
        }
        const mid = gapStart + maxGap / 2;
        if (k === 1) {
          targetAngles = [mid];
        } else {
          const spread = Math.min(Math.PI / 3, (maxGap * 0.55) / k);
          targetAngles = Array.from(
            { length: k },
            (_, idx) => mid + (idx - (k - 1) / 2) * spread
          );
        }
      }

      // Assign unplacedNeighbors to targetAngles minimizing angular deviation (or steric overlap)
      const childOrigAngles = unplacedNeighbors.map((e) => {
        const cOrig = origMap.get(e.to)!;
        const dx = cOrig.x - uOrig.x;
        const dy = cOrig.y - uOrig.y;
        return Math.hypot(dx, dy) > 4 ? Math.atan2(dy, dx) : null;
      });

      let bestPerm = unplacedNeighbors.map((_, idx) => idx);
      if (k > 1 && k <= 4) {
        const perms: number[][] = [];
        const genPerms = (arr: number[], l: number) => {
          if (l === arr.length) {
            perms.push([...arr]);
            return;
          }
          for (let i = l; i < arr.length; i++) {
            [arr[l], arr[i]] = [arr[i], arr[l]];
            genPerms(arr, l + 1);
            [arr[l], arr[i]] = [arr[i], arr[l]];
          }
        };
        genPerms(bestPerm, 0);

        if (preserveOrientation && childOrigAngles.every((a) => a !== null)) {
          let minCost = Infinity;
          for (const perm of perms) {
            let cost = 0;
            for (let slot = 0; slot < k; slot++) {
              const childIdx = perm[slot];
              const origA = childOrigAngles[childIdx]!;
              cost += angleDiff(origA, targetAngles[slot]) ** 2;
            }
            if (cost < minCost) {
              minCost = cost;
              bestPerm = perm;
            }
          }
        } else if (!preserveOrientation) {
          // Place bulkier subtrees / ring systems in less crowded angular slots
          let bestScore = -Infinity;
          for (const perm of perms) {
            let score = 0;
            for (let slot = 0; slot < k; slot++) {
              const childId = unplacedNeighbors[perm[slot]].to;
              const childDeg = (adj.get(childId) || []).length;
              const cx = uPos.x + BOND_LENGTH * Math.cos(targetAngles[slot]);
              const cy = uPos.y + BOND_LENGTH * Math.sin(targetAngles[slot]);
              const clr = Math.min(minClearanceAt(cx, cy, u), BOND_LENGTH * 2.2);
              score += clr * (1 + (childDeg - 1) * 0.45);
            }
            if (score > bestScore) {
              bestScore = score;
              bestPerm = perm;
            }
          }
        }
      }

      // Place each assigned child (or entire linked Ring System)
      for (let slot = 0; slot < k; slot++) {
        const edge = unplacedNeighbors[bestPerm[slot]];
        const childId = edge.to;
        if (placed.has(childId)) continue;

        const theta = targetAngles[slot];
        const cxPos = uPos.x + BOND_LENGTH * Math.cos(theta);
        const cyPos = uPos.y + BOND_LENGTH * Math.sin(theta);

        const sysIdx = atomToSysIdx.get(childId);
        if (sysIdx !== undefined && !placedSys.has(sysIdx)) {
          // Rigidly translate and align linked Ring System so its attachment vertex sits at (cxPos, cyPos)
          placedSys.add(sysIdx);
          const sysLayout = ringSysLayouts[sysIdx];
          const localAnchor = sysLayout.get(childId)!;

          // Compute local outward bisector at childId inside the Ring System
          let sx = 0;
          let sy = 0;
          for (const [nid, npt] of sysLayout) {
            if (nid === childId) continue;
            const isRingNeighbor = (adj.get(childId) || []).some((e) => e.to === nid);
            if (isRingNeighbor) {
              const d = Math.hypot(npt.x - localAnchor.x, npt.y - localAnchor.y) || 1;
              sx += (npt.x - localAnchor.x) / d;
              sy += (npt.y - localAnchor.y) / d;
            }
          }
          const localInwardAngle = Math.hypot(sx, sy) > 0.05 ? Math.atan2(sy, sx) : 0;
          const rotAngle = theta - localInwardAngle;
          const cosR = Math.cos(rotAngle);
          const sinR = Math.sin(rotAngle);

          for (const [sid, spt] of sysLayout) {
            const rx = spt.x - localAnchor.x;
            const ry = spt.y - localAnchor.y;
            placed.set(sid, {
              x: cxPos + rx * cosR - ry * sinR,
              y: cyPos + rx * sinR + ry * cosR,
            });
            depthMap.set(sid, (depthMap.get(u) ?? 0) + 1);
            bfsQueue.push(sid);
          }
        } else {
          placed.set(childId, { x: cxPos, y: cyPos });
          depthMap.set(childId, (depthMap.get(u) ?? 0) + 1);
          bfsQueue.push(childId);
        }
      }
    }

    // Length- and angle-preserving clash relief via reflection across rotatable acyclic single bonds
    const acyclicBonds = compBonds.filter(
      (b) => !cyclicBondIds.has(b.id) && b.order === 1
    );
    if (acyclicBonds.length > 0 && compAtomIds.length > 3) {
      const bondPairSet = new Set(compBonds.map((b) => [b.from, b.to].sort().join('|')));
      const clashThreshold = preserveOrientation ? BOND_LENGTH * 0.58 : BOND_LENGTH * 0.85;

      const countClashesAndMinDist = (posMap: Map<string, { x: number; y: number }>) => {
        let minD = Infinity;
        let penalty = 0;
        for (let i = 0; i < compAtomIds.length; i++) {
          const idA = compAtomIds[i];
          const pA = posMap.get(idA)!;
          for (let j = i + 1; j < compAtomIds.length; j++) {
            const idB = compAtomIds[j];
            const key = idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
            if (bondPairSet.has(key)) continue;
            const pB = posMap.get(idB)!;
            const d = Math.hypot(pA.x - pB.x, pA.y - pB.y);
            if (d < minD) minD = d;
            if (d < BOND_LENGTH * 0.88) {
              const overlap = BOND_LENGTH * 0.88 - d;
              penalty += overlap * overlap;
            }
          }
        }
        return { minD, penalty };
      };

      const collectSubtree = (start: string, blocked: string): string[] => {
        const visited = new Set<string>([blocked, start]);
        const res = [start];
        const q = [start];
        while (q.length > 0) {
          const c = q.shift()!;
          for (const e of adj.get(c) || []) {
            if (!visited.has(e.to)) {
              visited.add(e.to);
              res.push(e.to);
              q.push(e.to);
            }
          }
        }
        return res;
      };

      let curMetrics = countClashesAndMinDist(placed);
      for (let pass = 0; pass < 3 && curMetrics.minD < clashThreshold; pass++) {
        let improved = false;
        for (const bond of acyclicBonds) {
          const subA = collectSubtree(bond.from, bond.to);
          const subB = collectSubtree(bond.to, bond.from);
          const mobileSub = subA.length <= subB.length ? subA : subB;
          if (mobileSub.length >= compAtomIds.length) continue;

          const p1 = placed.get(bond.from)!;
          const p2 = placed.get(bond.to)!;
          const bdx = p2.x - p1.x;
          const bdy = p2.y - p1.y;
          const blenSq = bdx * bdx + bdy * bdy;
          if (blenSq < 1e-6) continue;

          const trial = new Map(placed);
          for (const midId of mobileSub) {
            const mp = placed.get(midId)!;
            const proj = ((mp.x - p1.x) * bdx + (mp.y - p1.y) * bdy) / blenSq;
            const footX = p1.x + proj * bdx;
            const footY = p1.y + proj * bdy;
            trial.set(midId, { x: 2 * footX - mp.x, y: 2 * footY - mp.y });
          }

          const trialMetrics = countClashesAndMinDist(trial);
          if (
            trialMetrics.penalty + 1e-3 < curMetrics.penalty ||
            (Math.abs(trialMetrics.penalty - curMetrics.penalty) < 1e-3 &&
              trialMetrics.minD > curMetrics.minD + 1)
          ) {
            for (const midId of mobileSub) {
              placed.set(midId, trial.get(midId)!);
            }
            curMetrics = trialMetrics;
            improved = true;
          }
        }
        if (!improved) break;
      }
    }

    // Re-center cleaned component at original component centroid
    let newCx = 0;
    let newCy = 0;
    for (const id of compAtomIds) {
      const p = placed.get(id) || origMap.get(id)!;
      newCx += p.x;
      newCy += p.y;
    }
    newCx /= compAtomIds.length;
    newCy /= compAtomIds.length;
    const shiftX = oldCx - newCx;
    const shiftY = oldCy - newCy;

    for (const id of compAtomIds) {
      const p = placed.get(id) || origMap.get(id)!;
      finalPositions.set(id, { x: p.x + shiftX, y: p.y + shiftY });
    }
  }

  const atoms = mol.atoms.map((a) => {
    const p = finalPositions.get(a.id);
    return p ? { ...a, x: p.x, y: p.y } : { ...a };
  });

  return { atoms, bonds: mol.bonds.map((b) => ({ ...b })) };
}
