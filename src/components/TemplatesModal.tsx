import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { moleculeToSvgString } from '../chem/exportImage';
import { TEMPLATE_PRESETS, TemplatePreset } from '../chem/templates';
import { DisplaySettings, FunctionalGroupId, Molecule } from '../chem/types';

interface TemplatesModalProps {
  isOpen: boolean;
  displaySettings: DisplaySettings;
  onLoadTemplate: (mol: Molecule, mode: 'replace' | 'append') => void;
  onSelectGroupTool: (groupId: FunctionalGroupId) => void;
  onClose: () => void;
}

const FUNCTIONAL_GROUPS: Array<{ id: FunctionalGroupId; label: string; formula: string; name: string }> = [
  { id: 'Me', label: '–Me', formula: '–CH₃', name: 'Methyl' },
  { id: 'Et', label: '–Et', formula: '–CH₂CH₃', name: 'Ethyl' },
  { id: 'iPr', label: '–iPr', formula: '–CH(CH₃)₂', name: 'Isopropyl' },
  { id: 'tBu', label: '–tBu', formula: '–C(CH₃)₃', name: 'tert-Butyl' },
  { id: 'Ph', label: '–Ph', formula: '–C₆H₅', name: 'Phenyl' },
  { id: 'OH', label: '–OH', formula: '–OH', name: 'Hydroxyl' },
  { id: 'OMe', label: '–OMe', formula: '–OCH₃', name: 'Methoxy' },
  { id: 'NH2', label: '–NH₂', formula: '–NH₂', name: 'Amino' },
  { id: 'NO2', label: '–NO₂', formula: '–NO₂', name: 'Nitro' },
  { id: 'COOH', label: '–COOH', formula: '–CO₂H', name: 'Carboxylic Acid' },
  { id: 'CHO', label: '–CHO', formula: '–CHO', name: 'Aldehyde' },
  { id: 'Ac', label: '–Ac', formula: '–C(O)CH₃', name: 'Acetyl' },
  { id: 'CN', label: '–CN', formula: '–C≡N', name: 'Cyano' },
  { id: 'CF3', label: '–CF₃', formula: '–CF₃', name: 'Trifluoromethyl' },
  { id: 'SO3H', label: '–SO₃H', formula: '–SO₃H', name: 'Sulfonic Acid' },
];

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  isOpen,
  displaySettings,
  onLoadTemplate,
  onSelectGroupTool,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [insertMode, setInsertMode] = useState<'replace' | 'append'>('replace');

  const previews = useMemo(() => {
    const map = new Map<string, string>();
    for (const preset of TEMPLATE_PRESETS) {
      const mol = preset.build(0, 0);
      const svg = moleculeToSvgString(mol, { ...displaySettings, cpkColors: true });
      map.set(preset.id, svg);
    }
    return map;
  }, [displaySettings]);

  if (!isOpen) return null;

  const categories = ['All', 'Pharmaceuticals', 'Heterocycles', 'Biomolecules', 'Aromatics'];
  const q = search.trim().toLowerCase();

  const filteredPresets = TEMPLATE_PRESETS.filter((p) => {
    if (category !== 'All' && p.category !== category) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.formulaHint.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  const handleSelectPreset = (preset: TemplatePreset) => {
    const mol = preset.build(0, 0);
    onLoadTemplate(mol, insertMode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-lg border border-slate-300 bg-white shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-4">
            <h2 className="text-base font-semibold text-slate-900 whitespace-nowrap">
              Structure & Functional Group Library
            </h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search structures..."
                className="w-48 rounded border border-slate-300 bg-white pl-8 pr-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Insert:</span>
              <select
                value={insertMode}
                onChange={(e) => setInsertMode(e.target.value as 'replace' | 'append')}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="replace">Replace canvas</option>
                <option value="append">Add to canvas</option>
              </select>
            </label>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              aria-label="Close templates"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Functional Groups Section */}
          <div>
            <div className="flex items-baseline justify-between mb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Substituents & Functional Groups (Click to activate attachment tool)
              </h3>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {FUNCTIONAL_GROUPS.map((fg) => (
                <button
                  key={fg.id}
                  type="button"
                  onClick={() => {
                    onSelectGroupTool(fg.id);
                    onClose();
                  }}
                  className="flex flex-col items-start rounded border border-slate-200 bg-slate-50/70 px-3 py-2 text-left hover:border-blue-500 hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  <span className="text-xs font-semibold font-mono text-slate-900">{fg.formula}</span>
                  <span className="text-[11px] text-slate-500 truncate w-full">{fg.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Molecular Templates Section */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Reference Molecules & Ring Systems
              </h3>
              <div className="flex items-center gap-1 rounded bg-slate-100 p-0.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      category === cat
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredPresets.map((preset) => {
                const svgDataUri = `data:image/svg+xml;utf8,${encodeURIComponent(
                  previews.get(preset.id) || ''
                )}`;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className="group flex flex-col rounded border border-slate-200 bg-white p-3 text-left hover:border-blue-500 hover:shadow-xs transition-all cursor-pointer"
                  >
                    <div className="h-24 w-full flex items-center justify-center overflow-hidden mb-2">
                      <img
                        src={svgDataUri}
                        alt={preset.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="text-xs font-semibold text-slate-900 group-hover:text-blue-700 truncate w-full">
                      {preset.name}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate w-full">
                      {preset.formulaHint} · {preset.category}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
