import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface BrandedDatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  placeholder?: string;
  size?: 'sm' | 'md';
  min?: string; // YYYY-MM-DD
  max?: string; // YYYY-MM-DD
  yearRange?: [number, number];
  align?: 'left' | 'right';
  error?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  ariaLabel?: string;
  className?: string;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseIsoDate(iso: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function formatDisplayDate(iso: string): string {
  const dt = parseIsoDate(iso);
  if (!dt) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dd} ${MONTHS_SHORT[dt.getMonth()]} ${dt.getFullYear()}`;
}

export const BrandedDatePicker: React.FC<BrandedDatePickerProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Select date',
  size = 'md',
  min,
  max,
  yearRange,
  align = 'left',
  error = false,
  disabled = false,
  clearable = true,
  ariaLabel,
  className = ''
}) => {
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const todayIso = useMemo(
    () => toIsoDate(today.getFullYear(), today.getMonth(), today.getDate()),
    [today]
  );

  const selectedDate = useMemo(() => parseIsoDate(value), [value]);

  const [open, setOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'days' | 'months' | 'years'>('days');
  const [viewYear, setViewYear] = useState<number>(
    selectedDate ? selectedDate.getFullYear() : today.getFullYear()
  );
  const [viewMonth, setViewMonth] = useState<number>(
    selectedDate ? selectedDate.getMonth() : today.getMonth()
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Sync calendar view whenever opening
  useEffect(() => {
    if (open) {
      setPickerMode('days');
      const target = selectedDate || parseIsoDate(max || '') || today;
      const clampedYear = Math.min(target.getFullYear(), today.getFullYear() + 10);
      if (selectedDate) {
        setViewYear(selectedDate.getFullYear());
        setViewMonth(selectedDate.getMonth());
      } else {
        setViewYear(clampedYear);
        setViewMonth(target.getMonth());
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const years = useMemo(() => {
    const startYear = yearRange ? yearRange[0] : 1945;
    const endYear = yearRange ? yearRange[1] : today.getFullYear() + 10;
    const list: number[] = [];
    for (let y = endYear; y >= startYear; y--) {
      list.push(y);
    }
    if (!list.includes(viewYear)) {
      list.push(viewYear);
      list.sort((a, b) => b - a);
    }
    return list;
  }, [yearRange, today, viewYear]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: {
      day: number;
      iso: string;
      inCurrentMonth: boolean;
      isDisabled: boolean;
    }[] = [];

    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      const prevDate = new Date(viewYear, viewMonth - 1, day);
      const iso = toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), day);
      cells.push({
        day,
        iso,
        inCurrentMonth: false,
        isDisabled: Boolean((min && iso < min) || (max && iso > max))
      });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = toIsoDate(viewYear, viewMonth, day);
      cells.push({
        day,
        iso,
        inCurrentMonth: true,
        isDisabled: Boolean((min && iso < min) || (max && iso > max))
      });
    }

    const remaining = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= remaining; day++) {
      const nextDate = new Date(viewYear, viewMonth + 1, day);
      const iso = toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), day);
      cells.push({
        day,
        iso,
        inCurrentMonth: false,
        isDisabled: Boolean((min && iso < min) || (max && iso > max))
      });
    }

    return cells;
  }, [viewYear, viewMonth, min, max]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(y => y - 1);
    } else {
      setViewMonth(m => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(y => y + 1);
    } else {
      setViewMonth(m => m + 1);
    }
  };

  const handleSelectIso = (iso: string) => {
    if ((min && iso < min) || (max && iso > max)) return;
    onChange(iso);
    setOpen(false);
  };

  const isTodayDisabled = Boolean((min && todayIso < min) || (max && todayIso > max));
  const isCompact = size === 'sm';
  const displayValue = formatDisplayDate(value);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen(prev => !prev)}
        className={`w-full flex items-center justify-between gap-2 text-left transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none ${
          isCompact
            ? 'px-3 py-2 rounded-xl text-xs min-w-[148px]'
            : 'px-3.5 py-2.5 rounded-xl text-sm'
        } ${
          open
            ? 'bg-white border border-indigo-950 ring-2 ring-indigo-950/15 shadow-sm'
            : error
              ? 'bg-white border border-rose-400 hover:border-rose-500'
              : 'bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/20 shadow-2xs'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`shrink-0 flex items-center justify-center rounded-lg transition-colors ${
              isCompact ? 'w-5 h-5' : 'w-6 h-6'
            } ${
              open || displayValue
                ? 'bg-indigo-950 text-amber-300'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            <Calendar className={isCompact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          </span>
          <span
            className={`truncate tabular-nums ${
              displayValue ? 'text-slate-900 font-semibold' : 'text-slate-400 font-normal'
            }`}
          >
            {displayValue || placeholder}
          </span>
        </div>

        {clearable && displayValue && !disabled && (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear date"
            onClick={e => {
              e.stopPropagation();
              onChange('');
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
              }
            }}
            className="p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose date"
          className={`absolute z-50 mt-1.5 w-[280px] rounded-2xl bg-white border border-indigo-950/15 shadow-xl shadow-indigo-950/15 overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Branded top gradient accent */}
          <div
            aria-hidden="true"
            className="h-0.5 w-full bg-gradient-to-r from-indigo-950 via-amber-400 to-indigo-950"
          />

          {/* Calendar Header */}
          <div className="bg-indigo-950 text-white px-3 py-2.5 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              disabled={pickerMode !== 'days'}
              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 flex-1 justify-center">
              <button
                type="button"
                onClick={() => setPickerMode(m => (m === 'months' ? 'days' : 'months'))}
                className={`text-xs font-semibold rounded-lg px-2.5 py-1 border transition-colors cursor-pointer ${
                  pickerMode === 'months'
                    ? 'bg-amber-400 text-indigo-950 border-amber-400'
                    : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
                }`}
              >
                {MONTHS_SHORT[viewMonth]}
              </button>

              <button
                type="button"
                onClick={() => setPickerMode(m => (m === 'years' ? 'days' : 'years'))}
                className={`text-xs font-bold rounded-lg px-2.5 py-1 border tabular-nums transition-colors cursor-pointer ${
                  pickerMode === 'years'
                    ? 'bg-amber-400 text-indigo-950 border-amber-400'
                    : 'bg-white/10 hover:bg-white/20 text-amber-300 border-white/15'
                }`}
              >
                {viewYear}
              </button>
            </div>

            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Next month"
              disabled={pickerMode !== 'days'}
              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {pickerMode === 'months' && (
            <div className="grid grid-cols-3 gap-1.5 p-3">
              {MONTHS_SHORT.map((label, idx) => {
                const active = idx === viewMonth;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setViewMonth(idx);
                      setPickerMode('days');
                    }}
                    className={`py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-indigo-950 text-amber-300 shadow-xs ring-2 ring-amber-400/60'
                        : 'bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-950'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {pickerMode === 'years' && (
            <div className="grid grid-cols-4 gap-1.5 p-3 max-h-[224px] overflow-y-auto">
              {years.map(y => {
                const active = y === viewYear;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      setViewYear(y);
                      setPickerMode('days');
                    }}
                    className={`py-1.5 rounded-lg text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                      active
                        ? 'bg-indigo-950 text-amber-300 shadow-xs ring-2 ring-amber-400/60'
                        : 'bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-950'
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          )}

          {pickerMode === 'days' && (
            <>
              {/* Weekday Labels */}
              <div className="grid grid-cols-7 gap-0.5 px-2.5 pt-2.5 pb-1">
                {WEEKDAYS.map(wd => (
                  <div
                    key={wd}
                    className="text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 py-1"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Day Grid */}
              <div className="grid grid-cols-7 gap-0.5 px-2.5 pb-2.5">
                {calendarCells.map(cell => {
                  const isSelected = value === cell.iso;
                  const isToday = todayIso === cell.iso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      disabled={cell.isDisabled}
                      onClick={() => handleSelectIso(cell.iso)}
                      className={`h-8 w-full rounded-lg text-xs tabular-nums transition-all duration-100 flex items-center justify-center ${
                        cell.isDisabled
                          ? 'text-slate-300 cursor-not-allowed'
                          : isSelected
                            ? 'bg-indigo-950 text-white font-bold shadow-xs ring-2 ring-amber-400/70 cursor-pointer'
                            : isToday
                              ? 'bg-amber-50 text-indigo-950 font-bold border border-amber-400/80 hover:bg-amber-100 cursor-pointer'
                              : cell.inCurrentMonth
                                ? 'text-slate-800 font-medium hover:bg-indigo-50 hover:text-indigo-950 cursor-pointer'
                                : 'text-slate-300 hover:bg-slate-50 hover:text-slate-600 cursor-pointer'
                      }`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Footer Quick Actions */}
          <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={isTodayDisabled}
              onClick={() => handleSelectIso(todayIso)}
              className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-900 hover:bg-indigo-950 hover:text-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
