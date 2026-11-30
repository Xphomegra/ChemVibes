import { uid } from './chemistry';
import { BOND_LENGTH } from './layout';
import { smilesToMolecule } from './smiles';
import { Atom, Bond, BondOrder, BondStereo, Molecule } from './types';

export interface TemplatePreset {
  id: string;
  name: string;
  category: 'Pharmaceuticals' | 'Heterocycles' | 'Biomolecules' | 'Aromatics';
  formulaHint: string;
  smiles: string;
  build: (cx: number, cy: number) => Molecule;
}

const L = BOND_LENGTH;

function buildFromPolygonAndBranches(
  cx: number,
  cy: number,
  nodes: Array<{ el: string; dx: number; dy: number; charge?: number }>,
  edges: Array<[number, number, BondOrder?, BondStereo?]>
): Molecule {
  const atoms: Atom[] = nodes.map((n) => ({
    id: uid('a'),
    element: n.el,
    x: cx + n.dx * L,
    y: cy + n.dy * L,
    charge: n.charge ?? 0,
  }));
  const bonds: Bond[] = edges.map(([u, v, order = 1, stereo = 'none']) => ({
    id: uid('b'),
    from: atoms[u].id,
    to: atoms[v].id,
    order,
    stereo,
  }));
  return { atoms, bonds };
}

const S30 = Math.sin(Math.PI / 6); // 0.5
const C30 = Math.cos(Math.PI / 6); // 0.8660254

/**
 * Hand-tuned textbook 2D coordinates for Aspirin (Acetylsalicylic acid)
 */
function buildAspirin(cx: number, cy: number): Molecule {
  // Benzene ring centered slightly left
  const ox = -0.5;
  const oy = 0.2;
  const nodes: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'C', dx: ox + 0, dy: oy - 1 }, // 0 top
    { el: 'C', dx: ox + C30, dy: oy - S30 }, // 1 top-right (COOH)
    { el: 'C', dx: ox + C30, dy: oy + S30 }, // 2 bot-right (OAc)
    { el: 'C', dx: ox + 0, dy: oy + 1 }, // 3 bot
    { el: 'C', dx: ox - C30, dy: oy + S30 }, // 4 bot-left
    { el: 'C', dx: ox - C30, dy: oy - S30 }, // 5 top-left
    // Carboxylic acid at 1 (angle -30 deg)
    { el: 'C', dx: ox + 2 * C30, dy: oy - 1 }, // 6 carbonyl C
    { el: 'O', dx: ox + 2 * C30, dy: oy - 2 }, // 7 =O
    { el: 'O', dx: ox + 3 * C30, dy: oy - S30 }, // 8 -OH
    // Ester at 2 (angle +30 deg)
    { el: 'O', dx: ox + 2 * C30, dy: oy + 1 }, // 9 -O-
    { el: 'C', dx: ox + 3 * C30, dy: oy + S30 }, // 10 C=O
    { el: 'O', dx: ox + 3 * C30, dy: oy - S30 + 0.05 }, // wait, avoid overlap with 8! Let's route ester down-right
  ];
  // Clean non-overlapping ester orientation:
  // Node 1 is top-right (ox + C30, oy - S30) -> COOH goes up-right: C6 at (ox + 2*C30, oy - 1), =O at (ox + 2*C30, oy - 2), -OH at (ox + 3*C30, oy - S30)
  // Node 2 is bot-right (ox + C30, oy + S30) -> Ester goes down-right: O9 at (ox + 2*C30, oy + 1), C10 at (ox + 2*C30, oy + 2), =O at (ox + C30, oy + 2.5), -Me at (ox + 3*C30, oy + 2.5)
  nodes[9] = { el: 'O', dx: ox + 2 * C30, dy: oy + 1 };
  nodes[10] = { el: 'C', dx: ox + 2 * C30, dy: oy + 2 };
  nodes[11] = { el: 'O', dx: ox + C30, dy: oy + 2.5 };
  nodes.push({ el: 'C', dx: ox + 3 * C30, dy: oy + 2.5 }); // 12 methyl

  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 2],
    [3, 4, 1],
    [4, 5, 2],
    [5, 0, 1],
    [1, 6, 1],
    [6, 7, 2],
    [6, 8, 1],
    [2, 9, 1],
    [9, 10, 1],
    [10, 11, 2],
    [10, 12, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * Hand-tuned textbook 2D coordinates for Caffeine (purine xanthine core)
 */
function buildCaffeine(cx: number, cy: number): Molecule {
  // 6-membered pyrimidinedione on left + fused 5-membered imidazole on right
  const r6 = 1;
  const dx = C30;
  const dy = S30;
  // Center of 6-ring at (-0.6, 0)
  const ox = -0.6;
  const nodes: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'N', dx: ox - dx, dy: -dy }, // 0 N1 (top-left)
    { el: 'C', dx: ox, dy: -r6 }, // 1 C2=O
    { el: 'N', dx: ox + dx, dy: -dy }, // 2 N3 (top-right,Wait: bridge is C4-C5)
  ];
  // Standard purine orientation: bridge is C5 (top) and C4 (bottom)
  // Vertices of 6-ring (flat top/bottom? No, pointy top/bottom makes vertical bridge on right!):
  // 0: (ox, -1) C6=O
  // 1: (ox + dx, -0.5) C5 (bridge top)
  // 2: (ox + dx, +0.5) C4 (bridge bottom)
  // 3: (ox, +1) N3
  // 4: (ox - dx, +0.5) C2=O
  // 5: (ox - dx, -0.5) N1
  const v6: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'C', dx: ox, dy: -1 }, // 0: C6 (=O)
    { el: 'C', dx: ox + dx, dy: -0.5 }, // 1: C5 (bridge top)
    { el: 'C', dx: ox + dx, dy: 0.5 }, // 2: C4 (bridge bot)
    { el: 'N', dx: ox, dy: 1 }, // 3: N3
    { el: 'C', dx: ox - dx, dy: 0.5 }, // 4: C2 (=O)
    { el: 'N', dx: ox - dx, dy: -0.5 }, // 5: N1
  ];
  // Fused 5-ring on edge (1 -> 2), bond length = 1
  const a5 = Math.PI / 5; // 36 deg
  const r5 = 0.5 / Math.sin(a5);
  const ap5 = 0.5 / Math.tan(a5);
  const c5x = ox + dx + ap5;
  const angTop = Math.atan2(-0.5, -ap5);
  // 6: N7 (top-right of 5-ring)
  // 7: C8 (far right tip)
  // 8: N9 (bot-right of 5-ring)
  const p6x = c5x + r5 * Math.cos(angTop + (2 * Math.PI) / 5);
  const p6y = r5 * Math.sin(angTop + (2 * Math.PI) / 5);
  const p7x = c5x + r5;
  const p7y = 0;
  const p8x = c5x + r5 * Math.cos(angTop + (6 * Math.PI) / 5);
  const p8y = r5 * Math.sin(angTop + (6 * Math.PI) / 5);

  // Actually compute exact regular pentagon vertices on right of vertical edge (ox+dx, -0.5) to (ox+dx, +0.5):
  // Exterior angle = 72 deg -> N7 goes up-right by 18 deg: (cos 18, -sin 18) from C5? Wait: interior angle of pentagon is 108 deg.
  // Edge C5->C4 goes straight down (90 deg). So C5->N7 goes at -18 deg (108 deg from straight down!).
  const deg18 = (18 * Math.PI) / 180;
  const deg54 = (54 * Math.PI) / 180;
  const n7 = { el: 'N', dx: ox + dx + Math.cos(deg18), dy: -0.5 - Math.sin(deg18) }; // 6
  const n9 = { el: 'N', dx: ox + dx + Math.cos(deg18), dy: 0.5 + Math.sin(deg18) }; // 7
  const c8 = { el: 'C', dx: n7.dx + Math.cos(deg54), dy: 0 }; // 8

  // Substituents:
  // 9: =O on C6 (0) -> straight up (ox, -2)
  // 10: -CH3 on N1 (5) -> up-left (ox - 2*dx, -1)
  // 11: =O on C2 (4) -> down-left (ox - 2*dx, +1)
  // 12: -CH3 on N3 (3) -> straight down (ox, +2)
  // 13: -CH3 on N7 (6) -> up-right from n7
  const o6 = { el: 'O', dx: ox, dy: -2 }; // 9
  const me1 = { el: 'C', dx: ox - 2 * dx, dy: -1 }; // 10
  const o2 = { el: 'O', dx: ox - 2 * dx, dy: 1 }; // 11
  const me3 = { el: 'C', dx: ox, dy: 2 }; // 12
  const me7 = { el: 'C', dx: n7.dx + Math.cos((54 * Math.PI) / 180) * 0.95, dy: n7.dy - Math.sin((54 * Math.PI) / 180) * 0.95 }; // 13

  void p6x; void p6y; void p7x; void p7y; void p8x; void p8y;

  const allNodes = [...v6, n7, n9, c8, o6, me1, o2, me3, me7];
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 1],
    [1, 2, 2],
    [2, 3, 1],
    [3, 4, 1],
    [4, 5, 1],
    [5, 0, 1],
    [1, 6, 1],
    [6, 8, 1],
    [8, 7, 2],
    [7, 2, 1],
    [0, 9, 2],
    [5, 10, 1],
    [4, 11, 2],
    [3, 12, 1],
    [6, 13, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, allNodes, edges);
}

/**
 * Paracetamol (Acetaminophen)
 */
function buildParacetamol(cx: number, cy: number): Molecule {
  const ox = -0.8;
  const nodes: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'C', dx: ox - C30, dy: -0.5 }, // 0
    { el: 'C', dx: ox, dy: -1 }, // 1
    { el: 'C', dx: ox + C30, dy: -0.5 }, // 2
    { el: 'C', dx: ox + C30, dy: 0.5 }, // 3
    { el: 'C', dx: ox, dy: 1 }, // 4
    { el: 'C', dx: ox - C30, dy: 0.5 }, // 5
    // Actually horizontal ring: left is OH, right is NH-C(=O)CH3
    // Let's orient ring with horizontal points at (-1, 0) and (+1, 0):
  ];
  const hNodes: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'C', dx: ox - 1, dy: 0 }, // 0 left
    { el: 'C', dx: ox - 0.5, dy: -C30 }, // 1
    { el: 'C', dx: ox + 0.5, dy: -C30 }, // 2
    { el: 'C', dx: ox + 1, dy: 0 }, // 3 right
    { el: 'C', dx: ox + 0.5, dy: C30 }, // 4
    { el: 'C', dx: ox - 0.5, dy: C30 }, // 5
    { el: 'O', dx: ox - 2, dy: 0 }, // 6 -OH
    { el: 'N', dx: ox + 2, dy: 0 }, // 7 -NH-
    { el: 'C', dx: ox + 2.5, dy: -C30 }, // 8 C=O
    { el: 'O', dx: ox + 2, dy: -2 * C30 }, // 9 =O
    { el: 'C', dx: ox + 3.5, dy: -C30 }, // 10 -CH3
  ];
  void nodes;
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 2],
    [3, 4, 1],
    [4, 5, 2],
    [5, 0, 1],
    [0, 6, 1],
    [3, 7, 1],
    [7, 8, 1],
    [8, 9, 2],
    [8, 10, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, hNodes, edges);
}

/**
 * Dopamine
 */
function buildDopamine(cx: number, cy: number): Molecule {
  const ox = -1.1;
  const nodes: Array<{ el: string; dx: number; dy: number }> = [
    { el: 'C', dx: ox - 1, dy: 0 }, // 0
    { el: 'C', dx: ox - 0.5, dy: -C30 }, // 1
    { el: 'C', dx: ox + 0.5, dy: -C30 }, // 2
    { el: 'C', dx: ox + 1, dy: 0 }, // 3
    { el: 'C', dx: ox + 0.5, dy: C30 }, // 4
    { el: 'C', dx: ox - 0.5, dy: C30 }, // 5
    { el: 'O', dx: ox - 2, dy: 0 }, // 6 OH
    { el: 'O', dx: ox - 1, dy: -2 * C30 }, // 7 OH
    { el: 'C', dx: ox + 2, dy: 0 }, // 8 CH2
    { el: 'C', dx: ox + 2.5, dy: -C30 }, // 9 CH2
    { el: 'N', dx: ox + 3.5, dy: -C30 }, // 10 NH2
  ];
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 2],
    [3, 4, 1],
    [4, 5, 2],
    [5, 0, 1],
    [0, 6, 1],
    [1, 7, 1],
    [3, 8, 1],
    [8, 9, 1],
    [9, 10, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * Indole
 */
function buildIndole(cx: number, cy: number): Molecule {
  const ox = -0.5;
  const deg18 = (18 * Math.PI) / 180;
  const deg54 = (54 * Math.PI) / 180;
  const n1 = { el: 'N', dx: ox + C30 + Math.cos(deg18), dy: 0.5 + Math.sin(deg18) };
  const c2 = { el: 'C', dx: ox + C30 + Math.cos(deg18) + Math.cos(deg54), dy: 0 };
  const c3 = { el: 'C', dx: ox + C30 + Math.cos(deg18), dy: -0.5 - Math.sin(deg18) };

  const nodes = [
    { el: 'C', dx: ox, dy: -1 }, // 0
    { el: 'C', dx: ox + C30, dy: -0.5 }, // 1 bridge top
    { el: 'C', dx: ox + C30, dy: 0.5 }, // 2 bridge bot
    { el: 'C', dx: ox, dy: 1 }, // 3
    { el: 'C', dx: ox - C30, dy: 0.5 }, // 4
    { el: 'C', dx: ox - C30, dy: -0.5 }, // 5
    c3, // 6
    c2, // 7
    n1, // 8
  ];
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 1],
    [1, 2, 2],
    [2, 3, 1],
    [3, 4, 2],
    [4, 5, 1],
    [5, 0, 2],
    [1, 6, 1],
    [6, 7, 2],
    [7, 8, 1],
    [8, 2, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * Pyridine
 */
function buildPyridine(cx: number, cy: number): Molecule {
  const nodes = [
    { el: 'N', dx: 0, dy: -1 },
    { el: 'C', dx: C30, dy: -0.5 },
    { el: 'C', dx: C30, dy: 0.5 },
    { el: 'C', dx: 0, dy: 1 },
    { el: 'C', dx: -C30, dy: 0.5 },
    { el: 'C', dx: -C30, dy: -0.5 },
  ];
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 2],
    [3, 4, 1],
    [4, 5, 2],
    [5, 0, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * Imidazole
 */
function buildImidazole(cx: number, cy: number): Molecule {
  const nodes: Array<{ el: string; dx: number; dy: number }> = [];
  const elems = ['N', 'C', 'N', 'C', 'C'];
  const r = 1 / (2 * Math.sin(Math.PI / 5));
  for (let i = 0; i < 5; i++) {
    const theta = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    nodes.push({ el: elems[i], dx: r * Math.cos(theta), dy: r * Math.sin(theta) });
  }
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 1],
    [3, 4, 2],
    [4, 0, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * Thiophene
 */
function buildThiophene(cx: number, cy: number): Molecule {
  const nodes: Array<{ el: string; dx: number; dy: number }> = [];
  const elems = ['S', 'C', 'C', 'C', 'C'];
  const r = 1 / (2 * Math.sin(Math.PI / 5));
  for (let i = 0; i < 5; i++) {
    const theta = Math.PI / 2 + (i * 2 * Math.PI) / 5;
    nodes.push({ el: elems[i], dx: r * Math.cos(theta), dy: r * Math.sin(theta) });
  }
  const edges: Array<[number, number, BondOrder]> = [
    [0, 1, 1],
    [1, 2, 2],
    [2, 3, 1],
    [3, 4, 2],
    [4, 0, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

/**
 * L-Phenylalanine (showing stereochemistry wedge!)
 */
function buildPhenylalanine(cx: number, cy: number): Molecule {
  const ox = -1.2;
  const nodes = [
    { el: 'C', dx: ox - 1, dy: 0 }, // 0
    { el: 'C', dx: ox - 0.5, dy: -C30 }, // 1
    { el: 'C', dx: ox + 0.5, dy: -C30 }, // 2
    { el: 'C', dx: ox + 1, dy: 0 }, // 3
    { el: 'C', dx: ox + 0.5, dy: C30 }, // 4
    { el: 'C', dx: ox - 0.5, dy: C30 }, // 5
    { el: 'C', dx: ox + 2, dy: 0 }, // 6 CH2
    { el: 'C', dx: ox + 2.5, dy: -C30 }, // 7 chiral C
    { el: 'N', dx: ox + 2, dy: -2 * C30 }, // 8 NH2 (up wedge)
    { el: 'C', dx: ox + 3.5, dy: -C30 }, // 9 COOH
    { el: 'O', dx: ox + 4, dy: -2 * C30 }, // 10 =O
    { el: 'O', dx: ox + 4, dy: 0 }, // 11 -OH
  ];
  const edges: Array<[number, number, BondOrder, BondStereo?]> = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 2],
    [3, 4, 1],
    [4, 5, 2],
    [5, 0, 1],
    [3, 6, 1],
    [6, 7, 1],
    [7, 8, 1, 'up'],
    [7, 9, 1],
    [9, 10, 2],
    [9, 11, 1],
  ];
  return buildFromPolygonAndBranches(cx, cy, nodes, edges);
}

export const TEMPLATE_PRESETS: TemplatePreset[] = [
  {
    id: 'aspirin',
    name: 'Aspirin',
    category: 'Pharmaceuticals',
    formulaHint: 'C9H8O4',
    smiles: 'CC(=O)Oc1ccccc1C(=O)O',
    build: buildAspirin,
  },
  {
    id: 'caffeine',
    name: 'Caffeine',
    category: 'Pharmaceuticals',
    formulaHint: 'C8H10N4O2',
    smiles: 'Cn1cnc2c1c(=O)n(c(=O)n2C)C',
    build: buildCaffeine,
  },
  {
    id: 'paracetamol',
    name: 'Paracetamol',
    category: 'Pharmaceuticals',
    formulaHint: 'C8H9NO2',
    smiles: 'CC(=O)Nc1ccc(O)cc1',
    build: buildParacetamol,
  },
  {
    id: 'dopamine',
    name: 'Dopamine',
    category: 'Biomolecules',
    formulaHint: 'C8H11NO2',
    smiles: 'NCCc1ccc(O)c(O)c1',
    build: buildDopamine,
  },
  {
    id: 'phenylalanine',
    name: 'L-Phenylalanine',
    category: 'Biomolecules',
    formulaHint: 'C9H11NO2',
    smiles: 'N[C@@H](Cc1ccccc1)C(=O)O',
    build: buildPhenylalanine,
  },
  {
    id: 'ibuprofen',
    name: 'Ibuprofen',
    category: 'Pharmaceuticals',
    formulaHint: 'C13H18O2',
    smiles: 'CC(C)Cc1ccc(C(C)C(=O)O)cc1',
    build: (cx, cy) => smilesToMolecule('CC(C)Cc1ccc(C(C)C(=O)O)cc1', cx, cy),
  },
  {
    id: 'indole',
    name: 'Indole',
    category: 'Heterocycles',
    formulaHint: 'C8H7N',
    smiles: 'c1ccc2c(c1)cc[nH]2',
    build: buildIndole,
  },
  {
    id: 'pyridine',
    name: 'Pyridine',
    category: 'Heterocycles',
    formulaHint: 'C5H5N',
    smiles: 'c1ccncc1',
    build: buildPyridine,
  },
  {
    id: 'imidazole',
    name: 'Imidazole',
    category: 'Heterocycles',
    formulaHint: 'C3H4N2',
    smiles: 'c1c[nH]cn1',
    build: buildImidazole,
  },
  {
    id: 'thiophene',
    name: 'Thiophene',
    category: 'Heterocycles',
    formulaHint: 'C4H4S',
    smiles: 'c1ccsc1',
    build: buildThiophene,
  },
  {
    id: 'biphenyl',
    name: 'Biphenyl',
    category: 'Aromatics',
    formulaHint: 'C12H10',
    smiles: 'c1ccccc1-c2ccccc2',
    build: (cx, cy) => smilesToMolecule('c1ccccc1-c2ccccc2', cx, cy),
  },
  {
    id: 'anthracene',
    name: 'Anthracene',
    category: 'Aromatics',
    formulaHint: 'C14H10',
    smiles: 'c1ccc2cc3ccccc3cc2c1',
    build: (cx, cy) => smilesToMolecule('c1ccc2cc3ccccc3cc2c1', cx, cy),
  },
];
