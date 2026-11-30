import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { ELEMENTS } from '../chem/elements';
import { ElementCategory, ElementInfo } from '../chem/types';

interface PeriodicTableModalProps {
  isOpen: boolean;
  activeElement: string;
  onSelectElement: (symbol: string) => void;
  onClose: () => void;
}

const CATEGORY_COLORS: Record<ElementCategory, string> = {
  nonmetal: 'bg-blue-50 border-blue-200 text-blue-900 hover:bg-blue-100',
  halogen: 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100',
  'noble-gas': 'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100',
  'alkali-metal': 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100',
  'alkaline-earth': 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100',
  metalloid: 'bg-teal-50 border-teal-200 text-teal-900 hover:bg-teal-100',
  'post-transition': 'bg-slate-100 border-slate-300 text-slate-900 hover:bg-slate-200',
  'transition-metal': 'bg-indigo-50/60 border-indigo-200 text-slate-900 hover:bg-indigo-100',
  lanthanide: 'bg-violet-50 border-violet-200 text-violet-900 hover:bg-violet-100',
  actinide: 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-900 hover:bg-fuchsia-100',
};

export const PeriodicTableModal: React.FC<PeriodicTableModalProps> = ({
  isOpen,
  activeElement,
  onSelectElement,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState<ElementInfo | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!normalizedQuery) return null;
    return new Set(
      ELEMENTS.filter(
        (e) =>
          e.symbol.toLowerCase().includes(normalizedQuery) ||
          e.name.toLowerCase().includes(normalizedQuery) ||
          String(e.number) === normalizedQuery
      ).map((e) => e.symbol)
    );
  }, [normalizedQuery]);

  if (!isOpen) return null;

  const displayInfo =
    hovered || ELEMENTS.find((e) => e.symbol === activeElement) || ELEMENTS[5];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-lg border border-slate-300 bg-white shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-4">
            <h2 className="text-base font-semibold text-slate-900 whitespace-nowrap">
              Periodic Table of Elements
            </h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search symbol, name, or Z..."
                autoFocus
                className="w-56 rounded border border-slate-300 bg-white pl-8 pr-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors"
            aria-label="Close periodic table"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Element Inspector Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded border border-slate-300 font-semibold text-base"
              style={{ color: displayInfo.color }}
            >
              {displayInfo.symbol}
            </div>
            <div>
              <div className="font-semibold text-slate-900">
                {displayInfo.number}. {displayInfo.name}
              </div>
              <div className="text-slate-500 font-mono tabular-nums">
                Atomic Weight: {displayInfo.atomicWeight.toFixed(4)} g/mol
                <span className="mx-2">·</span>
                Valence: {displayInfo.valences.join(', ')}
              </div>
            </div>
          </div>
          <div className="text-slate-500 text-xs">
            Click any element to activate it as your atom placement tool.
          </div>
        </div>

        {/* 18-column Periodic Grid */}
        <div className="p-4 overflow-x-auto bg-slate-50/50">
          <div
            className="grid gap-1 min-w-[780px]"
            style={{
              gridTemplateColumns: 'repeat(18, minmax(0, 1fr))',
              gridTemplateRows: 'repeat(9, minmax(0, 1fr))',
            }}
          >
            {ELEMENTS.map((el) => {
              const isSelected = activeElement === el.symbol;
              const isDimmed = matches !== null && !matches.has(el.symbol);
              const catStyle = CATEGORY_COLORS[el.category];
              return (
                <button
                  key={el.symbol}
                  type="button"
                  onMouseEnter={() => setHovered(el)}
                  onClick={() => {
                    onSelectElement(el.symbol);
                    onClose();
                  }}
                  style={{
                    gridColumn: el.group,
                    gridRow: el.period,
                  }}
                  title={`${el.number} ${el.name} (${el.atomicWeight})`}
                  className={`relative flex flex-col items-center justify-center rounded border py-1 px-0.5 transition-all cursor-pointer ${catStyle} ${
                    isSelected ? 'ring-2 ring-blue-600 border-blue-600 z-10' : ''
                  } ${isDimmed ? 'opacity-20' : 'opacity-100'}`}
                >
                  <span className="text-[9px] leading-none font-mono tabular-nums text-slate-500 self-start pl-0.5">
                    {el.number}
                  </span>
                  <span className="text-xs font-semibold leading-tight mt-0.5">
                    {el.symbol}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
