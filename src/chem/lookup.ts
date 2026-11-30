import { moleculeToMolfile } from './molfile';
import { moleculeToSmiles } from './smiles';
import { Molecule } from './types';

export interface MoleculeIdentification {
  cid: number;
  title: string | null;
  iupacName: string | null;
  inchikey: string | null;
  casNumbers: string[];
  synonyms: string[];
  pubchemUrl: string;
  querySmiles: string;
}

/**
 * Validate a CAS Registry Number using the official check-digit algorithm.
 */
export function isValidCasNumber(candidate: string): boolean {
  const match = candidate.match(/^(\d{2,7})-(\d{2})-(\d)$/);
  if (!match) return false;
  const digits = match[1] + match[2];
  const checkDigit = parseInt(match[3], 10);

  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = parseInt(digits[digits.length - 1 - i], 10);
    sum += digit * (i + 1);
  }
  return sum % 10 === checkDigit;
}

const NOISE_SYNONYM_REGEX =
  /^(SCHEMBL|CHEMBL|DTXSID|DTXCID|ZINC|AKOS|MFCD|UNII-|EINECS|EC \d|NSC\s?\d|BRN\s?\d|HSDB\s?\d|PubChem|CID\s?\d|SID\s?\d|DB\d{4,}|NCGC|MLS\d|SMR\d|HMS\d|Tox21|ACMC|ST\d|BBL\d|STL\d|CHEBI:|InChI=|Q\d{4,}|CAS-|CCR|RTECS|AI3-|DSSTox|EN\d{4,}|FT-\d|HY-\d|KS-\d|MB\d|NA\s?\d|OPREA|PD\d|SR-\d|STK\d|V\d{4}|WLN:|\[|\d{4,})/i;

interface PubChemProperty {
  CID: number;
  Title?: string;
  IUPACName?: string;
  InChIKey?: string;
}

async function queryPubChemBySdf(
  molfile: string,
  signal?: AbortSignal
): Promise<PubChemProperty | null> {
  const res = await fetch(
    'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/sdf/property/Title,IUPACName,InChIKey/JSON',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `sdf=${encodeURIComponent(molfile)}`,
      signal,
    }
  );
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`PubChem lookup failed (HTTP ${res.status})`);
  const data = await res.json();
  const prop = data?.PropertyTable?.Properties?.[0];
  return prop && prop.CID > 0 ? prop : null;
}

async function queryPubChemBySmiles(
  smiles: string,
  signal?: AbortSignal
): Promise<PubChemProperty | null> {
  const res = await fetch(
    'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/property/Title,IUPACName,InChIKey/JSON',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `smiles=${encodeURIComponent(smiles)}`,
      signal,
    }
  );
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`PubChem lookup failed (HTTP ${res.status})`);
  const data = await res.json();
  const prop = data?.PropertyTable?.Properties?.[0];
  return prop && prop.CID > 0 ? prop : null;
}

async function fetchPubChemSynonyms(cid: number, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/synonyms/JSON`,
    { signal }
  );
  if (!res.ok) return [];
  const data = await res.json();
  const raw = data?.InformationList?.Information?.[0]?.Synonym;
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * Fallback lookup on NCI/CADD Chemical Identifier Resolver if PubChem lacks a CAS number.
 */
async function fetchCactusCasFallback(smiles: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch(
      `https://cactus.nci.nih.gov/chemical/structure/${encodeURIComponent(smiles)}/cas`,
      { signal }
    );
    if (!res.ok) return [];
    const text = await res.text();
    return text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => isValidCasNumber(s));
  } catch {
    return [];
  }
}

/**
 * Identify chemical names, IUPAC name, synonyms, and CAS Registry Number(s) for a drawn Molecule.
 */
export async function identifyMolecule(
  molecule: Molecule,
  signal?: AbortSignal
): Promise<MoleculeIdentification | null> {
  if (molecule.atoms.length === 0) return null;

  const smiles = moleculeToSmiles(molecule);
  if (!smiles) return null;

  const hasStereo = molecule.bonds.some((b) => b.stereo !== 'none');

  let prop: PubChemProperty | null = null;
  if (hasStereo) {
    try {
      const molfile = moleculeToMolfile(molecule);
      prop = await queryPubChemBySdf(molfile, signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
    }
  }

  if (!prop) {
    prop = await queryPubChemBySmiles(smiles, signal);
  }

  if (!prop) {
    return null;
  }

  const rawSynonyms = await fetchPubChemSynonyms(prop.CID, signal);

  const casSet = new Set<string>();
  const cleanSynonyms: string[] = [];
  const seenLower = new Set<string>();

  if (prop.Title) seenLower.add(prop.Title.toLowerCase());
  if (prop.IUPACName) seenLower.add(prop.IUPACName.toLowerCase());

  for (const syn of rawSynonyms) {
    const trimmed = syn.trim();
    if (!trimmed) continue;

    if (isValidCasNumber(trimmed)) {
      casSet.add(trimmed);
      continue;
    }

    // Also catch "CAS-50-78-2" or "50-78-2 (CAS)"
    const embeddedCas = trimmed.match(/\b(\d{2,7}-\d{2}-\d)\b/);
    if (embeddedCas && isValidCasNumber(embeddedCas[1])) {
      casSet.add(embeddedCas[1]);
      if (trimmed.toUpperCase().startsWith('CAS')) continue;
    }

    if (
      cleanSynonyms.length < 10 &&
      trimmed.length <= 64 &&
      !NOISE_SYNONYM_REGEX.test(trimmed) &&
      !/^\d+$/.test(trimmed)
    ) {
      const low = trimmed.toLowerCase();
      if (!seenLower.has(low)) {
        seenLower.add(low);
        cleanSynonyms.push(trimmed);
      }
    }
  }

  if (casSet.size === 0) {
    const cactusCas = await fetchCactusCasFallback(smiles, signal);
    for (const c of cactusCas) casSet.add(c);
  }

  return {
    cid: prop.CID,
    title: prop.Title ?? null,
    iupacName: prop.IUPACName ?? null,
    inchikey: prop.InChIKey ?? null,
    casNumbers: Array.from(casSet),
    synonyms: cleanSynonyms,
    pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
    querySmiles: smiles,
  };
}
