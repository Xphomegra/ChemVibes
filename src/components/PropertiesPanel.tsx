import React, { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy } from 'lucide-react';
import { DisplaySettings, MolecularProperties } from '../chem/types';

interface PropertiesPanelProps {
  properties: MolecularProperties;
  smiles: string;
  displaySettings: DisplaySettings;
  onUpdateDisplaySettings: (patch: Partial<DisplaySettings>) => void;
  onHighlightAtom?: (atomId: string | null) => void;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  properties,
  smiles,
  displaySettings,
  onUpdateDisplaySettings,
  onHighlightAtom,
}) => {
  const [copiedSmiles, setCopiedSmiles] = useState(false);

  const handleCopySmiles = async () => {
    if (!smiles) return;
    try {
      await navigator.clipboard.writeText(smiles);
      setCopiedSmiles(true);
      setTimeout(() => setCopiedSmiles(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const hasStructure = properties.heavyAtomCount > 0 || properties.totalAtomCount > 0;

  return (
    <aside className="w-72 shrink-0 border-l border-slate-200 bg-slate-50/90 flex flex-col overflow-y-auto">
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
            onClick={handleCopySmiles}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 disabled:opacity-40 cursor-pointer"
          >
            {copiedSmiles ? (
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
