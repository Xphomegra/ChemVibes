import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileUp, X } from 'lucide-react';
import { downloadPngFromSvg, downloadTextFile, moleculeToSvgString } from '../chem/exportImage';
import { molfileToMolecule, moleculeToMolfile } from '../chem/molfile';
import { moleculeToSmiles, smilesToMolecule } from '../chem/smiles';
import { DisplaySettings, Molecule } from '../chem/types';

interface ImportExportModalProps {
  isOpen: boolean;
  initialTab: 'import' | 'export';
  molecule: Molecule;
  displaySettings: DisplaySettings;
  onImportMolecule: (mol: Molecule, mode: 'replace' | 'append') => void;
  onClose: () => void;
}

const SAMPLE_SMILES = [
  { label: 'Benzene', value: 'c1ccccc1' },
  { label: 'Aspirin', value: 'CC(=O)Oc1ccccc1C(=O)O' },
  { label: 'Caffeine', value: 'Cn1cnc2c1c(=O)n(c(=O)n2C)C' },
  { label: 'Glucose (open)', value: 'OCC(O)C(O)C(O)C(O)C=O' },
  { label: 'Atorvastatin', value: 'CC(C)c1c(C(=O)Nc2ccccc2)c(-c2ccccc2)c(-c2ccc(F)cc2)n1CCC(O)CC(O)CC(=O)O' },
];

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  isOpen,
  initialTab,
  molecule,
  displaySettings,
  onImportMolecule,
  onClose,
}) => {
  const [tab, setTab] = useState<'import' | 'export'>(initialTab);
  const [importFormat, setImportFormat] = useState<'smiles' | 'mol'>('smiles');
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [error, setError] = useState<string | null>(null);

  const [exportFormat, setExportFormat] = useState<'smiles' | 'mol' | 'svg'>('smiles');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
      setCopied(false);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const smilesStr = moleculeToSmiles(molecule);
  const molfileStr = moleculeToMolfile(molecule);
  const svgStr = moleculeToSvgString(molecule, displaySettings);

  const activeExportText =
    exportFormat === 'smiles' ? smilesStr : exportFormat === 'mol' ? molfileStr : svgStr;

  const handleImport = () => {
    setError(null);
    try {
      const trimmed = importText.trim();
      if (!trimmed) {
        setError('Please enter a SMILES string or paste an MDL Molfile V2000 block.');
        return;
      }
      let parsed: Molecule;
      if (importFormat === 'smiles' && !trimmed.includes('V2000')) {
        parsed = smilesToMolecule(trimmed, 0, 0);
      } else {
        parsed = molfileToMolecule(importText, 0, 0);
      }
      if (parsed.atoms.length === 0) {
        setError('No atoms were found in the provided input.');
        return;
      }
      onImportMolecule(parsed, importMode);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse chemical structure.');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeExportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-lg border border-slate-300 bg-white shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                tab === 'import'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Import Structure
            </button>
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                tab === 'export'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Export Structure
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'import' ? (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportFormat('smiles')}
                  className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                    importFormat === 'smiles'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  SMILES String
                </button>
                <button
                  type="button"
                  onClick={() => setImportFormat('mol')}
                  className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                    importFormat === 'mol'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  MDL Molfile (V2000)
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Action:</span>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                >
                  <option value="replace">Replace canvas</option>
                  <option value="append">Add to canvas</option>
                </select>
              </label>
            </div>

            {importFormat === 'smiles' && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500">Quick Examples</div>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_SMILES.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => {
                        setImportText(s.value);
                        setError(null);
                      }}
                      className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 transition-colors"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <textarea
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setError(null);
                }}
                rows={importFormat === 'smiles' ? 3 : 10}
                placeholder={
                  importFormat === 'smiles'
                    ? 'Paste SMILES (e.g. CC(=O)Oc1ccccc1C(=O)O)'
                    : 'Paste MDL Molfile V2000 block...'
                }
                className="w-full rounded border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {importFormat === 'mol' && (
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer">
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Load .mol file</span>
                  <input
                    type="file"
                    accept=".mol,.sdf,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          setImportText(reader.result);
                          setError(null);
                        }
                      };
                      reader.readAsText(file);
                    }}
                  />
                </label>
              </div>
            )}

            {error && (
              <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImport}
                className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                Import Structure
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['smiles', 'mol', 'svg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setExportFormat(fmt);
                      setCopied(false);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                      exportFormat === fmt
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {fmt === 'smiles' ? 'SMILES' : fmt === 'mol' ? 'Molfile V2000' : 'Vector SVG'}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={molecule.atoms.length === 0}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={molecule.atoms.length === 0}
                  onClick={() => {
                    if (exportFormat === 'smiles') {
                      downloadTextFile('structure.smi', smilesStr, 'text/plain;charset=utf-8');
                    } else if (exportFormat === 'mol') {
                      downloadTextFile('structure.mol', molfileStr, 'chemical/x-mdl-molfile');
                    } else {
                      downloadTextFile('structure.svg', svgStr, 'image/svg+xml;charset=utf-8');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .{exportFormat === 'smiles' ? 'smi' : exportFormat}</span>
                </button>
                <button
                  type="button"
                  disabled={molecule.atoms.length === 0}
                  onClick={() => downloadPngFromSvg('structure.png', svgStr, 3)}
                  className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export PNG (3x)</span>
                </button>
              </div>
            </div>

            <pre className="max-h-72 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 whitespace-pre-wrap break-all">
              {molecule.atoms.length === 0
                ? 'Canvas is empty. Draw a chemical structure to export.'
                : activeExportText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
