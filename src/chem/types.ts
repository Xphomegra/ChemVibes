export type BondOrder = 1 | 2 | 3 | 4; // 4 = aromatic

export type BondStereo = 'none' | 'up' | 'down' | 'either';

export interface Atom {
  id: string;
  element: string;
  x: number;
  y: number;
  charge: number;
  isotope?: number;
  radical?: number; // 0 = none, 1 = singlet, 2 = doublet, 3 = triplet
  explicitH?: number | null;
}

export interface Bond {
  id: string;
  from: string;
  to: string;
  order: BondOrder;
  stereo: BondStereo;
}

export interface Molecule {
  atoms: Atom[];
  bonds: Bond[];
}

export type ToolCategory =
  | 'select'
  | 'lasso'
  | 'erase'
  | 'pan'
  | 'bond-single'
  | 'bond-double'
  | 'bond-triple'
  | 'bond-up'
  | 'bond-down'
  | 'bond-either'
  | 'bond-aromatic'
  | 'chain'
  | 'charge-plus'
  | 'charge-minus'
  | 'ring-3'
  | 'ring-4'
  | 'ring-5'
  | 'ring-6'
  | 'ring-benzene'
  | 'ring-7'
  | 'ring-naphthalene'
  | 'atom'
  | 'group';

export type FunctionalGroupId =
  | 'Me'
  | 'Et'
  | 'iPr'
  | 'tBu'
  | 'Ph'
  | 'OH'
  | 'OMe'
  | 'NH2'
  | 'NO2'
  | 'COOH'
  | 'CHO'
  | 'Ac'
  | 'CN'
  | 'CF3'
  | 'SO3H';

export interface DisplaySettings {
  cpkColors: boolean;
  showExplicitCarbons: boolean;
  showTerminalMethyls: boolean;
  showImplicitHydrogens: boolean;
  showAtomNumbers: boolean;
  showValenceWarnings: boolean;
  showGrid: boolean;
  bondThickness: number;
}

export interface ValenceWarning {
  atomId: string;
  element: string;
  valence: number;
  message: string;
}

export interface ElementalPercentage {
  element: string;
  count: number;
  percentage: number;
}

export interface MolecularProperties {
  formula: string;
  formulaParts: Array<{ element: string; count: number }>;
  molecularWeight: number;
  exactMass: number;
  heavyAtomCount: number;
  totalAtomCount: number;
  bondCount: number;
  ringCount: number;
  rotatableBonds: number;
  hbd: number;
  hba: number;
  tpsa: number;
  formalCharge: number;
  composition: ElementalPercentage[];
  warnings: ValenceWarning[];
}

export type ElementCategory =
  | 'nonmetal'
  | 'noble-gas'
  | 'alkali-metal'
  | 'alkaline-earth'
  | 'metalloid'
  | 'halogen'
  | 'post-transition'
  | 'transition-metal'
  | 'lanthanide'
  | 'actinide';

export interface ElementInfo {
  number: number;
  symbol: string;
  name: string;
  atomicWeight: number;
  exactMass: number;
  valences: number[];
  color: string;
  period: number;
  group: number;
  category: ElementCategory;
}
