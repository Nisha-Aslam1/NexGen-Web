import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Check, Search, X } from 'lucide-react';

export interface BrandedSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
}

interface BrandedSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: BrandedSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  size?: 'sm' | 'md';
  error?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  ariaLabel?: string;
  className?: string;
}

export const BrandedSelect: React.FC<BrandedSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  searchable = false,
  searchPlaceholder = 'Search options...',
  size = 'md',
  error = false,
  disabled = false,
  icon,
  ariaLabel,
  className = ''
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find(opt => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      opt =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description || '').toLowerCase().includes(q) ||
        (opt.badge || '').toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(-1);
      return;
    }

    const idx = filteredOptions.findIndex(opt => opt.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);

    if (searchable) {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }

    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, searchable]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (prev + 1) % Math.max(filteredOptions.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev =>
        prev <= 0 ? Math.max(filteredOptions.length - 1, 0) : prev - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions[activeIndex]) {
        handleSelect(filteredOptions[activeIndex].value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  const isCompact = size === 'sm';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen(prev => !prev)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2.5 text-left transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none ${
          isCompact
            ? 'px-3 py-2 rounded-xl text-xs font-medium'
            : 'px-3.5 py-3 rounded-xl text-sm font-medium'
        } ${
          open
            ? 'bg-white border border-indigo-950 ring-2 ring-indigo-950/15 shadow-sm'
            : error
              ? 'bg-white border border-rose-400 hover:border-rose-500'
              : 'bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/20 shadow-2xs'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {icon && <span className={`shrink-0 ${open ? 'text-indigo-900' : 'text-slate-400'}`}>{icon}</span>}
          <span
            className={`truncate ${
              selectedOption ? 'text-slate-900 font-semibold' : 'text-slate-400 font-normal'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && !isCompact && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200/80 text-[10px] font-bold uppercase tracking-wider shrink-0">
              {selectedOption.badge}
            </span>
          )}
        </div>
        <span
          className={`shrink-0 flex items-center justify-center rounded-lg transition-colors ${
            isCompact ? 'w-5 h-5' : 'w-6 h-6'
          } ${open ? 'bg-indigo-950 text-amber-300' : 'bg-slate-100 text-slate-500'}`}
        >
          <ChevronDown
            className={`${isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'} transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 left-0 right-0 mt-1.5 rounded-2xl bg-white border border-indigo-950/15 shadow-xl shadow-indigo-950/12 overflow-hidden min-w-[200px]"
        >
          {/* Subtle brand top accent line */}
          <div
            aria-hidden="true"
            className="h-0.5 w-full bg-gradient-to-r from-indigo-950 via-amber-400 to-indigo-950"
          />

          {searchable && (
            <div className="p-2 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={e => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-slate-500">
                No matching options found.
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`w-full flex items-start justify-between gap-2.5 text-left rounded-xl transition-all duration-100 cursor-pointer ${
                      isCompact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-xs'
                    } ${
                      isSelected
                        ? 'bg-indigo-950 text-white shadow-xs'
                        : isHighlighted
                          ? 'bg-indigo-50 text-indigo-950'
                          : 'text-slate-700 hover:bg-indigo-50/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`font-semibold truncate ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                          {opt.label}
                        </span>
                        {opt.badge && (
                          <span
                            className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${
                              isSelected
                                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {opt.badge}
                          </span>
                        )}
                      </div>
                      {opt.description && (
                        <p
                          className={`text-[11px] mt-0.5 leading-snug line-clamp-2 ${
                            isSelected ? 'text-indigo-200' : 'text-slate-500'
                          }`}
                        >
                          {opt.description}
                        </p>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
