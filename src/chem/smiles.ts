import { uid } from './chemistry';
import { BOND_LENGTH, clean2DStructure } from './layout';
import { Atom, Bond, BondOrder, Molecule } from './types';

const ORGANIC_SUBSET = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I']);

function formatAtomSmiles(atom: Atom): string {
  const needsBrackets =
    !ORGANIC_SUBSET.has(atom.element) ||
    atom.charge !== 0 ||
    atom.isotope !== undefined ||
    (atom.explicitH !== undefined && atom.explicitH !== null);

  if (!needsBrackets) {
    return atom.element;
  }

  let s = '[';
  if (atom.isotope) s += String(atom.isotope);
  s += atom.element;
  if (atom.explicitH !== undefined && atom.explicitH !== null && atom.explicitH > 0) {
    s += atom.explicitH === 1 ? 'H' : `H${atom.explicitH}`;
  }
  if (atom.charge > 0) {
    s += atom.charge === 1 ? '+' : `+${atom.charge}`;
  } else if (atom.charge < 0) {
    s += atom.charge === -1 ? '-' : `${atom.charge}`;
  }
  s += ']';
  return s;
}

function bondSymbol(order: BondOrder): string {
  if (order === 2) return '=';
  if (order === 3) return '#';
  if (order === 4) return ':';
  return '';
}

/**
 * Convert a Molecule graph into a valid SMILES string.
 */
export function moleculeToSmiles(mol: Molecule): string {
  if (mol.atoms.length === 0) return '';

  const atomMap = new Map(mol.atoms.map((a) => [a.id, a]));
  const adj = new Map<string, Array<{ to: string; bond: Bond }>>();
  for (const a of mol.atoms) adj.set(a.id, []);
  for (const b of mol.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }

  // Sort neighbors deterministically (degree ascending to start from terminals, then coordinates)
  const visited = new Set<string>();
  const ringClosures = new Map<string, Array<{ label: number; bond: Bond; isStart: boolean }>>();
  const edgeUsedInTree = new Set<string>();
  let nextRingLabel = 1;

  // First pass: identify back-edges (ring closures) per component
  const components: string[] = [];

  // Prefer starting DFS from terminal atoms (degree <= 1) or leftmost atom
  const orderedAtoms = [...mol.atoms].sort((a, b) => {
    const degA = (adj.get(a.id) || []).length;
    const degB = (adj.get(b.id) || []).length;
    if (degA <= 1 && degB > 1) return -1;
    if (degB <= 1 && degA > 1) return 1;
    return a.x - b.x || a.y - b.y;
  });

  const dfsFindRings = (u: string, parent: string | null) => {
    visited.add(u);
    for (const { to, bond } of adj.get(u) || []) {
      if (to === parent) continue;
      if (!visited.has(to)) {
        edgeUsedInTree.add(bond.id);
        dfsFindRings(to, u);
      } else if (!edgeUsedInTree.has(bond.id)) {
        // Back edge found! Assign ring closure label once
        const alreadyAssigned = (ringClosures.get(u) || []).some((rc) => rc.bond.id === bond.id);
        if (!alreadyAssigned) {
          const label = nextRingLabel++;
          if (!ringClosures.has(u)) ringClosures.set(u, []);
          if (!ringClosures.has(to)) ringClosures.set(to, []);
          ringClosures.get(to)!.push({ label, bond, isStart: true });
          ringClosures.get(u)!.push({ label, bond, isStart: false });
        }
      }
    }
  };

  const emitted = new Set<string>();
  const dfsBuild = (u: string, parentBond: Bond | null): string => {
    emitted.add(u);
    const atom = atomMap.get(u)!;
    let out = '';
    if (parentBond) {
      out += bondSymbol(parentBond.order);
    }
    out += formatAtomSmiles(atom);

    // Emit ring closure digits at this atom
    const closures = ringClosures.get(u) || [];
    for (const rc of closures) {
      if (rc.isStart && rc.bond.order !== 1) {
        out += bondSymbol(rc.bond.order);
      }
      out += rc.label < 10 ? String(rc.label) : `%${rc.label}`;
    }

    // Recurse on tree children
    const children = (adj.get(u) || []).filter(
      ({ to, bond }) => edgeUsedInTree.has(bond.id) && !emitted.has(to)
    );

    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const sub = dfsBuild(child.to, child.bond);
      if (i < children.length - 1) {
        out += `(${sub})`;
      } else {
        out += sub;
      }
    }
    return out;
  };

  for (const startAtom of orderedAtoms) {
    if (visited.has(startAtom.id)) continue;
    dfsFindRings(startAtom.id, null);
    components.push(dfsBuild(startAtom.id, null));
  }

  return components.join('.');
}

interface ParsedAtom {
  id: string;
  element: string;
  aromatic: boolean;
  charge: number;
  isotope?: number;
  explicitH?: number | null;
}

interface ParsedBond {
  id: string;
  from: string;
  to: string;
  order: BondOrder;
}

/**
 * Parse a SMILES string and generate clean 2D coordinates.
 */
export function smilesToMolecule(smilesInput: string, centerX = 400, centerY = 300): Molecule {
  const input = smilesInput.trim();
  if (!input) {
    throw new Error('SMILES string is empty.');
  }

  const parsedAtoms: ParsedAtom[] = [];
  const parsedBonds: ParsedBond[] = [];
  const stack: Array<string | null> = [];
  const ringOpens = new Map<number, { atomId: string; order: BondOrder | null }>();

  let currentAtomId: string | null = null;
  let pendingOrder: BondOrder | null = null;
  let i = 0;

  const addAtom = (a: Omit<ParsedAtom, 'id'>): string => {
    const id = uid('a');
    parsedAtoms.push({ id, ...a });
    if (currentAtomId !== null) {
      const prev = parsedAtoms.find((x) => x.id === currentAtomId);
      let order: BondOrder = pendingOrder ?? (prev?.aromatic && a.aromatic ? 4 : 1);
      parsedBonds.push({ id: uid('b'), from: currentAtomId, to: id, order });
    }
    pendingOrder = null;
    currentAtomId = id;
    return id;
  };

  while (i < input.length) {
    const ch = input[i];

    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i++;
      continue;
    }

    if (ch === '.') {
      currentAtomId = null;
      pendingOrder = null;
      i++;
      continue;
    }

    if (ch === '(') {
      stack.push(currentAtomId);
      i++;
      continue;
    }

    if (ch === ')') {
      if (stack.length === 0) {
        throw new Error(`Unmatched ')' at position ${i + 1}`);
      }
      currentAtomId = stack.pop() ?? null;
      pendingOrder = null;
      i++;
      continue;
    }

    if (ch === '-') {
      pendingOrder = 1;
      i++;
      continue;
    }
    if (ch === '=') {
      pendingOrder = 2;
      i++;
      continue;
    }
    if (ch === '#') {
      pendingOrder = 3;
      i++;
      continue;
    }
    if (ch === ':') {
      pendingOrder = 4;
      i++;
      continue;
    }
    if (ch === '/' || ch === '\\') {
      pendingOrder = pendingOrder ?? 1;
      i++;
      continue;
    }

    // Ring closure digit(s)
    if ((ch >= '0' && ch <= '9') || ch === '%') {
      if (currentAtomId === null) {
        throw new Error(`Ring closure without preceding atom at position ${i + 1}`);
      }
      let ringNum = 0;
      if (ch === '%') {
        const two = input.slice(i + 1, i + 3);
        if (!/^\d\d$/.test(two)) {
          throw new Error(`Invalid % ring closure at position ${i + 1}`);
        }
        ringNum = parseInt(two, 10);
        i += 3;
      } else {
        ringNum = parseInt(ch, 10);
        i++;
      }

      const existing = ringOpens.get(ringNum);
      if (existing) {
        const a1 = parsedAtoms.find((x) => x.id === existing.atomId);
        const a2 = parsedAtoms.find((x) => x.id === currentAtomId);
        const order: BondOrder =
          pendingOrder ?? existing.order ?? (a1?.aromatic && a2?.aromatic ? 4 : 1);
        parsedBonds.push({
          id: uid('b'),
          from: existing.atomId,
          to: currentAtomId,
          order,
        });
        ringOpens.delete(ringNum);
      } else {
        ringOpens.set(ringNum, { atomId: currentAtomId, order: pendingOrder });
      }
      pendingOrder = null;
      continue;
    }

    // Bracketed atom [13CH3+], [O-], [NH4+], [nH], etc.
    if (ch === '[') {
      const closeIdx = input.indexOf(']', i + 1);
      if (closeIdx === -1) {
        throw new Error(`Unclosed '[' at position ${i + 1}`);
      }
      const inside = input.slice(i + 1, closeIdx);
      const match = inside.match(/^(\d+)?([A-Za-z][a-z]?)(?:@+)?(?:H(\d*))?([+-]\d*|[+-]+)?$/);
      if (!match) {
        throw new Error(`Invalid bracketed atom '[${inside}]'`);
      }
      const [, isoStr, symRaw, hStr, chgStr] = match;
      const aromatic = symRaw === symRaw.toLowerCase();
      const element = symRaw.charAt(0).toUpperCase() + symRaw.slice(1).toLowerCase();
      const isotope = isoStr ? parseInt(isoStr, 10) : undefined;
      let explicitH: number | null = null;
      if (inside.includes('H') && element !== 'H') {
        explicitH = hStr ? parseInt(hStr, 10) : 1;
      }
      let charge = 0;
      if (chgStr) {
        if (/^\++$/.test(chgStr)) charge = chgStr.length;
        else if (/^-+$/.test(chgStr)) charge = -chgStr.length;
        else charge = parseInt(chgStr, 10);
      }
      addAtom({ element, aromatic, charge, isotope, explicitH });
      i = closeIdx + 1;
      continue;
    }

    // Organic subset unbracketed atom
    if (ch >= 'A' && ch <= 'Z') {
      let element = ch;
      if (
        (ch === 'C' && input[i + 1] === 'l') ||
        (ch === 'B' && input[i + 1] === 'r')
      ) {
        element = ch + input[i + 1];
        i += 2;
      } else {
        i += 1;
      }
      addAtom({ element, aromatic: false, charge: 0 });
      continue;
    }

    if (ch >= 'a' && ch <= 'z') {
      const aromaticMap: Record<string, string> = {
        c: 'C',
        n: 'N',
        o: 'O',
        s: 'S',
        p: 'P',
        b: 'B',
      };
      const el = aromaticMap[ch];
      if (!el) {
        throw new Error(`Unsupported atom symbol '${ch}' at position ${i + 1}`);
      }
      addAtom({ element: el, aromatic: true, charge: 0 });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i + 1}`);
  }

  if (ringOpens.size > 0) {
    throw new Error('Unclosed ring number in SMILES string.');
  }

  // Kekulize simple aromatic bonds (4 -> alternating 2 and 1) so standard skeletal drawings render cleanly
  kekulizeAromaticBonds(parsedAtoms, parsedBonds);

  // Build initial 2D coordinates via BFS tree + ring-aware placement + clean2D
  const atomsWithCoords = generateInitial2DCoords(parsedAtoms, parsedBonds, centerX, centerY);

  const rawMol: Molecule = {
    atoms: atomsWithCoords,
    bonds: parsedBonds.map((b) => ({ ...b, stereo: 'none' })),
  };

  return clean2DStructure(rawMol, false);
}

/**
 * Simple Kekulizer: converts aromatic bonds (order 4) to alternating double (2) and single (1) bonds.
 */
function kekulizeAromaticBonds(atoms: ParsedAtom[], bonds: ParsedBond[]): void {
  const aromaticBonds = bonds.filter((b) => b.order === 4);
  if (aromaticBonds.length === 0) return;

  const adj = new Map<string, ParsedBond[]>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of aromaticBonds) {
    adj.get(b.from)?.push(b);
    adj.get(b.to)?.push(b);
  }

  // Greedy alternating matching over aromatic subgraph
  const hasDouble = new Set<string>();
  // First mark atoms that cannot accept another double bond (e.g., [nH], o, s, or already double-bonded exocyclically)
  for (const a of atoms) {
    if (!a.aromatic) continue;
    if (a.element === 'O' || a.element === 'S') hasDouble.add(a.id);
    if (a.element === 'N' && a.explicitH && a.explicitH > 0) hasDouble.add(a.id);
    const nonAromaticDouble = bonds.some(
      (b) => b.order === 2 && (b.from === a.id || b.to === a.id)
    );
    if (nonAromaticDouble) hasDouble.add(a.id);
  }

  for (const b of aromaticBonds) {
    if (!hasDouble.has(b.from) && !hasDouble.has(b.to)) {
      b.order = 2;
      hasDouble.add(b.from);
      hasDouble.add(b.to);
    } else {
      b.order = 1;
    }
  }
}

/**
 * Generate ring-aware initial 2D coordinates before spring cleanup.
 */
function generateInitial2DCoords(
  parsedAtoms: ParsedAtom[],
  parsedBonds: ParsedBond[],
  centerX: number,
  centerY: number
): Atom[] {
  const n = parsedAtoms.length;
  if (n === 0) return [];
  const coords = new Map<string, { x: number; y: number }>();
  const adj = new Map<string, string[]>();
  for (const a of parsedAtoms) adj.set(a.id, []);
  for (const b of parsedBonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  // BFS placement with 60-degree zigzag & ring-closing pull
  const visited = new Set<string>();
  let offsetX = 0;

  for (const start of parsedAtoms) {
    if (visited.has(start.id)) continue;
    coords.set(start.id, { x: offsetX, y: 0 });
    visited.add(start.id);

    const queue: Array<{ id: string; incomingAngle: number }> = [
      { id: start.id, incomingAngle: -Math.PI / 6 },
    ];

    while (queue.length > 0) {
      const { id, incomingAngle } = queue.shift()!;
      const curPos = coords.get(id)!;
      const neighbors = (adj.get(id) || []).filter((nb) => !visited.has(nb));

      for (let k = 0; k < neighbors.length; k++) {
        const nbId = neighbors[k];
        // Fan out children at 120 deg intervals
        const delta =
          neighbors.length === 1
            ? (k % 2 === 0 ? Math.PI / 3 : -Math.PI / 3) * (coords.size % 2 === 0 ? 1 : -1)
            : (k - (neighbors.length - 1) / 2) * ((2 * Math.PI) / 3);
        const angle = incomingAngle + delta;
        coords.set(nbId, {
          x: curPos.x + BOND_LENGTH * Math.cos(angle),
          y: curPos.y + BOND_LENGTH * Math.sin(angle),
        });
        visited.add(nbId);
        queue.push({ id: nbId, incomingAngle: angle });
      }
    }
    offsetX += BOND_LENGTH * 4;
  }

  // Center around (centerX, centerY)
  let cx = 0;
  let cy = 0;
  for (const p of coords.values()) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;

  return parsedAtoms.map((a) => {
    const p = coords.get(a.id) || { x: 0, y: 0 };
    return {
      id: a.id,
      element: a.element,
      x: centerX + (p.x - cx),
      y: centerY + (p.y - cy),
      charge: a.charge,
      isotope: a.isotope,
      explicitH: a.explicitH ?? null,
    };
  });
}
