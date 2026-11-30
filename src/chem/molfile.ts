import { uid } from './chemistry';
import { BOND_LENGTH } from './layout';
import { Atom, Bond, BondOrder, BondStereo, Molecule } from './types';

function padLeft(str: string, len: number): string {
  return str.padStart(len, ' ');
}

function padRight(str: string, len: number): string {
  return str.padEnd(len, ' ');
}

/**
 * Export a Molecule to standard MDL Molfile V2000 format.
 */
export function moleculeToMolfile(mol: Molecule, name = 'ChemCanvas Molecule'): string {
  const { atoms, bonds } = mol;
  const lines: string[] = [];
  lines.push(name);
  lines.push('  ChemCanvas 2D Sketcher');
  lines.push('');

  const atomCount = padLeft(String(atoms.length), 3);
  const bondCount = padLeft(String(bonds.length), 3);
  lines.push(`${atomCount}${bondCount}  0  0  0  0  0  0  0  0999 V2000`);

  // Scale pixels to Angstroms (~1.54 A per 44px bond)
  const scale = 1.54 / BOND_LENGTH;
  let cx = 0;
  let cy = 0;
  if (atoms.length > 0) {
    cx = atoms.reduce((acc, a) => acc + a.x, 0) / atoms.length;
    cy = atoms.reduce((acc, a) => acc + a.y, 0) / atoms.length;
  }

  const indexMap = new Map<string, number>();
  atoms.forEach((a, idx) => {
    indexMap.set(a.id, idx + 1);
    const x = ((a.x - cx) * scale).toFixed(4);
    const y = (-(a.y - cy) * scale).toFixed(4); // Flip Y for standard Cartesian coordinates
    const z = '0.0000';
    const sym = padRight(a.element, 3);
    // V2000 charge code: 0=none, 1=+3, 2=+2, 3=+1, 5=-1, 6=-2, 7=-3
    let chgCode = 0;
    if (a.charge === 3) chgCode = 1;
    else if (a.charge === 2) chgCode = 2;
    else if (a.charge === 1) chgCode = 3;
    else if (a.charge === -1) chgCode = 5;
    else if (a.charge === -2) chgCode = 6;
    else if (a.charge === -3) chgCode = 7;

    lines.push(
      `${padLeft(x, 10)}${padLeft(y, 10)}${padLeft(z, 10)} ${sym} 0  ${chgCode}  0  0  0  0  0  0  0  0  0  0`
    );
  });

  for (const b of bonds) {
    const i1 = indexMap.get(b.from);
    const i2 = indexMap.get(b.to);
    if (!i1 || !i2) continue;
    let stereoCode = 0;
    if (b.stereo === 'up') stereoCode = 1;
    else if (b.stereo === 'down') stereoCode = 6;
    else if (b.stereo === 'either') stereoCode = 4;

    lines.push(
      `${padLeft(String(i1), 3)}${padLeft(String(i2), 3)}${padLeft(String(b.order), 3)}${padLeft(String(stereoCode), 3)}  0  0  0`
    );
  }

  // M  CHG lines for exact charge representation
  const chargedAtoms = atoms
    .map((a, idx) => ({ idx: idx + 1, charge: a.charge }))
    .filter((x) => x.charge !== 0);
  if (chargedAtoms.length > 0) {
    const pairs = chargedAtoms
      .slice(0, 8)
      .map((c) => `${padLeft(String(c.idx), 3)} ${padLeft(String(c.charge), 3)}`)
      .join(' ');
    lines.push(`M  CHG${padLeft(String(Math.min(chargedAtoms.length, 8)), 3)} ${pairs}`);
  }

  lines.push('M  END');
  return lines.join('\n');
}

/**
 * Parse an MDL Molfile V2000 string into a Molecule centered at (centerX, centerY).
 */
export function molfileToMolecule(molText: string, centerX = 400, centerY = 300): Molecule {
  const lines = molText.replace(/\r\n/g, '\n').split('\n');
  if (lines.length < 4) {
    throw new Error('Invalid Molfile: too few lines.');
  }

  // Find counts line (contains V2000 or at index 3)
  let countsIdx = 3;
  const v2000Idx = lines.findIndex((l) => l.includes('V2000'));
  if (v2000Idx !== -1) countsIdx = v2000Idx;

  const countsLine = lines[countsIdx];
  const atomCount = parseInt(countsLine.slice(0, 3).trim(), 10);
  const bondCount = parseInt(countsLine.slice(3, 6).trim(), 10);

  if (Number.isNaN(atomCount) || Number.isNaN(bondCount)) {
    throw new Error('Invalid Molfile V2000 counts line.');
  }

  const rawCoords: Array<{ x: number; y: number; element: string; charge: number }> = [];
  for (let i = 0; i < atomCount; i++) {
    const line = lines[countsIdx + 1 + i];
    if (!line) throw new Error(`Missing atom line ${i + 1}.`);
    const x = parseFloat(line.slice(0, 10).trim());
    const y = parseFloat(line.slice(10, 20).trim());
    const element = line.slice(31, 34).trim() || 'C';
    const chgCode = parseInt(line.slice(36, 39).trim(), 10) || 0;
    let charge = 0;
    if (chgCode === 1) charge = 3;
    else if (chgCode === 2) charge = 2;
    else if (chgCode === 3) charge = 1;
    else if (chgCode === 5) charge = -1;
    else if (chgCode === 6) charge = -2;
    else if (chgCode === 7) charge = -3;

    rawCoords.push({
      x: Number.isNaN(x) ? 0 : x,
      y: Number.isNaN(y) ? 0 : y,
      element,
      charge,
    });
  }

  const parsedBondsRaw: Array<{ a1: number; a2: number; order: BondOrder; stereo: BondStereo }> = [];
  for (let i = 0; i < bondCount; i++) {
    const line = lines[countsIdx + 1 + atomCount + i];
    if (!line) continue;
    const a1 = parseInt(line.slice(0, 3).trim(), 10);
    const a2 = parseInt(line.slice(3, 6).trim(), 10);
    const orderRaw = parseInt(line.slice(6, 9).trim(), 10) || 1;
    const stereoRaw = parseInt(line.slice(9, 12).trim(), 10) || 0;

    const order: BondOrder =
      orderRaw === 2 ? 2 : orderRaw === 3 ? 3 : orderRaw === 4 ? 4 : 1;
    let stereo: BondStereo = 'none';
    if (stereoRaw === 1) stereo = 'up';
    else if (stereoRaw === 6) stereo = 'down';
    else if (stereoRaw === 4) stereo = 'either';

    parsedBondsRaw.push({ a1, a2, order, stereo });
  }

  // Parse M  CHG lines
  for (let i = countsIdx + 1 + atomCount + bondCount; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('M  END')) break;
    if (line.startsWith('M  CHG')) {
      const parts = line.slice(6).trim().split(/\s+/).map(Number);
      const count = parts[0] || 0;
      for (let k = 0; k < count; k++) {
        const atomIdx = parts[1 + k * 2] - 1;
        const chg = parts[2 + k * 2];
        if (rawCoords[atomIdx] && !Number.isNaN(chg)) {
          rawCoords[atomIdx].charge = chg;
        }
      }
    }
  }

  // Determine average bond length in input coordinates to scale nicely to BOND_LENGTH
  let avgLen = 0;
  let lenCount = 0;
  for (const b of parsedBondsRaw) {
    const p1 = rawCoords[b.a1 - 1];
    const p2 = rawCoords[b.a2 - 1];
    if (p1 && p2) {
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (d > 0.01) {
        avgLen += d;
        lenCount++;
      }
    }
  }
  const scale = lenCount > 0 ? BOND_LENGTH / (avgLen / lenCount) : BOND_LENGTH / 1.54;

  let cx = 0;
  let cy = 0;
  if (rawCoords.length > 0) {
    cx = rawCoords.reduce((acc, a) => acc + a.x, 0) / rawCoords.length;
    cy = rawCoords.reduce((acc, a) => acc + a.y, 0) / rawCoords.length;
  }

  const atoms: Atom[] = rawCoords.map((rc) => ({
    id: uid('a'),
    element: rc.element,
    x: centerX + (rc.x - cx) * scale,
    y: centerY - (rc.y - cy) * scale,
    charge: rc.charge,
  }));

  const bonds: Bond[] = [];
  for (const b of parsedBondsRaw) {
    const fromAtom = atoms[b.a1 - 1];
    const toAtom = atoms[b.a2 - 1];
    if (fromAtom && toAtom) {
      bonds.push({
        id: uid('b'),
        from: fromAtom.id,
        to: toAtom.id,
        order: b.order,
        stereo: b.stereo,
      });
    }
  }

  return { atoms, bonds };
}
