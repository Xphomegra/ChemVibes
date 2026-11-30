import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Search,
} from 'lucide-react';
import { identifyMolecule, MoleculeIdentification } from '../chem/lookup';
import { DisplaySettings, MolecularProperties, Molecule } from '../chem/types';

interface PropertiesPanelProps {
  molecule: Molecule;
  properties: MolecularProperties;
  smiles: string;
  displaySettings: DisplaySettings;
  onUpdateDisplaySettings: (patch: Partial<DisplaySettings>) => void;
  onHighlightAtom?: (atomId: string | null) => void;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  molecule,
  properties,
  smiles,
  displaySettings,
  onUpdateDisplaySettings,
  onHighlightAtom,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [autoLookup, setAutoLookup] = useState<boolean>(true);
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'loading' | 'found' | 'not-found' | 'error'>('idle');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [identification, setIdentification] = useState<MoleculeIdentification | null>(null);
  const [showAllSynonyms, setShowAllSynonyms] = useState(false);

  const cacheRef = useRef<Map<string, MoleculeIdentification | null>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  const lookupFingerprint = useMemo(() => {
    const stereoSig = molecule.bonds
      .filter((b) => b.stereo !== 'none')
      .map((b) => `${b.from}-${b.to}:${b.stereo}`)
      .join(',');
    return `${smiles}|${stereoSig}`;
  }, [molecule.bonds, smiles]);

  const [lastQueriedKey, setLastQueriedKey] = useState<string>('');

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const runLookup = useCallback(
    async (forceRefresh = false) => {
      if (!smiles || molecule.atoms.length === 0) {
        setIdentification(null);
        setLookupStatus('idle');
        setLookupError(null);
        return;
      }

      if (!forceRefresh && cacheRef.current.has(lookupFingerprint)) {
        const cached = cacheRef.current.get(lookupFingerprint) ?? null;
        setIdentification(cached);
        setLastQueriedKey(lookupFingerprint);
        setLookupStatus(cached ? 'found' : 'not-found');
        setLookupError(null);
        setShowAllSynonyms(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLookupStatus('loading');
      setLookupError(null);

      try {
        const result = await identifyMolecule(molecule, controller.signal);
        if (controller.signal.aborted) return;

        cacheRef.current.set(lookupFingerprint, result);
        setIdentification(result);
        setLastQueriedKey(lookupFingerprint);
        setLookupStatus(result ? 'found' : 'not-found');
        setShowAllSynonyms(false);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setLookupStatus('error');
        setLookupError(err instanceof Error ? err.message : 'Unable to query PubChem');
      }
    },
    [lookupFingerprint, molecule, smiles]
  );

  useEffect(() => {
    if (!smiles || molecule.atoms.length === 0) {
      abortRef.current?.abort();
      setIdentification(null);
      setLookupStatus('idle');
      setLookupError(null);
      setLastQueriedKey('');
      return;
    }

    if (!autoLookup) return;

    if (cacheRef.current.has(lookupFingerprint)) {
      const cached = cacheRef.current.get(lookupFingerprint) ?? null;
      setIdentification(cached);
      setLastQueriedKey(lookupFingerprint);
      setLookupStatus(cached ? 'found' : 'not-found');
      setLookupError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void runLookup(false);
    }, 650);

    return () => {
      window.clearTimeout(timer);
    };
  }, [autoLookup, lookupFingerprint, molecule.atoms.length, runLookup, smiles]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const hasStructure = properties.heavyAtomCount > 0 || properties.totalAtomCount > 0;
  const isStale =
    hasStructure &&
    lastQueriedKey !== '' &&
    lastQueriedKey !== lookupFingerprint &&
    lookupStatus !== 'loading';

  const visibleSynonyms = identification
    ? showAllSynonyms
      ? identification.synonyms
      : identification.synonyms.slice(0, 4)
    : [];

  return (
    <aside className="w-76 shrink-0 border-l border-slate-200 bg-slate-50/90 flex flex-col overflow-y-auto">
      {/* Formula & Mass Header */}
      <div className="border-b border-slate-200 bg-white px-4 py-3.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Molecular Formula
          </span>
          {hasStructure && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                properties.warnings.length === 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {properties.warnings.length === 0 ? (
                <>
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Valence OK</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3" />
                  <span>
                    {properties.warnings.length} Warning{properties.warnings.length > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <div className="text-xl font-semibold text-slate-900 font-mono tracking-tight min-h-[28px]">
          {hasStructure ? (
            <span>
              {properties.formulaParts.map((part) => (
                <React.Fragment key={part.element}>
                  <span>{part.element}</span>
                  {part.count > 1 && (
                    <sub className="text-xs font-medium">{part.count}</sub>
                  )}
                </React.Fragment>
              ))}
              {properties.formalCharge !== 0 && (
                <sup className="text-xs font-medium text-blue-700 ml-0.5">
                  {properties.formalCharge > 0
                    ? properties.formalCharge === 1
                      ? '+'
                      : `${properties.formalCharge}+`
                    : properties.formalCharge === -1
                      ? '−'
                      : `${Math.abs(properties.formalCharge)}−`}
                </sup>
              )}
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          )}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-3 pt-2.5 border-t border-slate-100">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Mol. Weight</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {hasStructure ? properties.molecularWeight.toFixed(3) : '—'}
              {hasStructure && (
                <span className="text-[10px] font-normal text-slate-400 ml-1">g/mol</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Exact Mass</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
              {hasStructure ? properties.exactMass.toFixed(4) : '—'}
              {hasStructure && (
                <span className="text-[10px] font-normal text-slate-400 ml-1">Da</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Compound Name & CAS Registry Lookup */}
      <div className="border-b border-slate-200 bg-white px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Name & CAS Lookup
          </span>
          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={autoLookup}
                onChange={(e) => setAutoLookup(e.target.checked)}
                className="h-3 w-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Auto</span>
            </label>
            <button
              type="button"
              disabled={!hasStructure || lookupStatus === 'loading'}
              onClick={() => void runLookup(true)}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-400 disabled:opacity-40 transition-colors cursor-pointer"
            >
              {lookupStatus === 'loading' ? (
                <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
              ) : (
                <Search className="w-3 h-3 text-slate-500" />
              )}
              <span>{lookupStatus === 'loading' ? 'Searching' : 'Identify'}</span>
            </button>
          </div>
        </div>

        {!hasStructure ? (
          <div className="text-xs text-slate-400">
            Draw a structure to identify its chemical names and CAS number.
          </div>
        ) : lookupStatus === 'loading' && !identification ? (
          <div className="flex items-center gap-2 py-1 text-xs text-slate-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
            <span>Querying PubChem registry...</span>
          </div>
        ) : lookupStatus === 'error' ? (
          <div className="rounded border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 flex items-center justify-between gap-2">
            <span className="truncate">{lookupError || 'Lookup failed'}</span>
            <button
              type="button"
              onClick={() => void runLookup(true)}
              className="font-medium underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : lookupStatus === 'not-found' && !isStale ? (
          <div className="text-xs text-slate-500 py-0.5">
            No matching compound found in PubChem for this structure.
          </div>
        ) : identification ? (
          <div className={`space-y-2 ${isStale ? 'opacity-65' : ''}`}>
            {isStale && (
              <div className="flex items-center justify-between text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                <span>Structure modified</span>
                <button
                  type="button"
                  onClick={() => void runLookup(true)}
                  className="font-semibold underline cursor-pointer"
                >
                  Update
                </button>
              </div>
            )}

            {/* Common Name + PubChem Link */}
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 leading-snug">
                  {identification.title || identification.iupacName || 'Unnamed Compound'}
                </div>
                <a
                  href={identification.pubchemUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open in PubChem"
                  className="inline-flex items-center gap-0.5 text-[11px] font-mono text-blue-600 hover:text-blue-800 shrink-0 mt-0.5"
                >
                  <span>CID {identification.cid}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>

            {/* CAS Registry Number */}
            <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  CAS Number
                </span>
                {identification.casNumbers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleCopy('cas', identification.casNumbers[0])}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    {copiedKey === 'cas' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              {identification.casNumbers.length > 0 ? (
                <div className="mt-0.5">
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 select-all">
                    {identification.casNumbers[0]}
                  </div>
                  {identification.casNumbers.length > 1 && (
                    <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                      Alt: {identification.casNumbers.slice(1, 5).join(' · ')}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-0.5 text-xs text-slate-500">
                  No CAS RN registered
                </div>
              )}
            </div>

            {/* IUPAC Name */}
            {identification.iupacName && (
              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    IUPAC Name
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('iupac', identification.iupacName!)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    {copiedKey === 'iupac' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="text-xs text-slate-800 leading-relaxed break-words select-all">
                  {identification.iupacName}
                </div>
              </div>
            )}

            {/* Additional Synonyms */}
            {identification.synonyms.length > 0 && (
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-0.5">
                  Synonyms & Trade Names
                </div>
                <div className="text-xs text-slate-600 leading-relaxed break-words">
                  {visibleSynonyms.map((syn, idx) => (
                    <React.Fragment key={syn}>
                      {idx > 0 && <span className="mx-1.5 text-slate-300">·</span>}
                      <span>{syn}</span>
                    </React.Fragment>
                  ))}
                </div>
                {identification.synonyms.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSynonyms((v) => !v)}
                    className="mt-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    {showAllSynonyms
                      ? 'Show fewer'
                      : `Show all (${identification.synonyms.length})`}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-slate-400">
            Click Identify to look up IUPAC name, common names, and CAS RN.
          </div>
        )}
      </div>

      {/* Valence Warnings if any */}
      {properties.warnings.length > 0 && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-2.5 space-y-1">
          <div className="text-[11px] font-semibold text-rose-800">Valence Alerts</div>
          {properties.warnings.map((w) => (
            <div
              key={w.atomId}
              onMouseEnter={() => onHighlightAtom?.(w.atomId)}
              onMouseLeave={() => onHighlightAtom?.(null)}
              className="text-[11px] text-rose-700 font-mono cursor-default hover:underline"
            >
              • {w.message}
            </div>
          ))}
        </div>
      )}

      {/* Descriptors Grid */}
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-2">
          Topological Descriptors
        </div>
        <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Heavy Atoms</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.heavyAtomCount}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Total Atoms</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.totalAtomCount}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Bonds</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.bondCount}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Rings (SSSR)</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.ringCount}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Rot. Bonds</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.rotatableBonds}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">TPSA</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.tpsa.toFixed(1)} <span className="text-[10px] text-slate-400">Å²</span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">H-Donors</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.hbd}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">H-Acceptors</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {properties.hba}
            </span>
          </div>
        </div>
      </div>

      {/* Live SMILES */}
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            SMILES Notation
          </span>
          <button
            type="button"
            disabled={!smiles}
            onClick={() => handleCopy('smiles', smiles)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 disabled:opacity-40 cursor-pointer"
          >
            {copiedKey === 'smiles' ? (
              <>
                <Check className="w-3 h-3 text-emerald-600" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        <div className="rounded border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-800 break-all select-all min-h-[34px]">
          {smiles || <span className="text-slate-400 select-none">Draw to generate SMILES</span>}
        </div>
      </div>

      {/* Elemental Composition */}
      {properties.composition.length > 0 && (
        <div className="border-b border-slate-200 px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-2">
            Elemental Analysis
          </div>
          <div className="space-y-1.5">
            {properties.composition.map((item) => (
              <div key={item.element} className="flex items-center gap-2 text-xs">
                <span className="w-6 font-mono font-semibold text-slate-800">{item.element}</span>
                <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-slate-700 rounded-full"
                    style={{ width: `${Math.min(100, item.percentage)}%` }}
                  />
                </div>
                <span className="w-14 text-right font-mono tabular-nums text-[11px] text-slate-600">
                  {item.percentage.toFixed(2)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Rendering Preferences */}
      <div className="px-4 py-3 space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1">
          Display Preferences
        </div>
        {[
          { key: 'cpkColors' as const, label: 'CPK Atom Colors' },
          { key: 'showImplicitHydrogens' as const, label: 'Implicit Hydrogens' },
          { key: 'showTerminalMethyls' as const, label: 'Terminal –CH₃ Labels' },
          { key: 'showExplicitCarbons' as const, label: 'All Carbon Labels' },
          { key: 'showAtomNumbers' as const, label: 'Atom Index Numbers' },
          { key: 'showValenceWarnings' as const, label: 'Valence Alerts' },
          { key: 'showGrid' as const, label: 'Calibration Grid' },
        ].map((item) => (
          <label
            key={item.key}
            className="flex items-center justify-between text-xs text-slate-700 cursor-pointer py-0.5"
          >
            <span>{item.label}</span>
            <input
              type="checkbox"
              checked={displaySettings[item.key]}
              onChange={(e) => onUpdateDisplaySettings({ [item.key]: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </label>
        ))}
      </div>
    </aside>
  );
};
