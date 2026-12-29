import { useState, useEffect, useRef, useMemo, useCallback, useId } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addMonths,
  subMonths,
  addDays,
  subDays,
  addYears,
  subYears,
  setMonth,
  setYear,
  isSameMonth,
  isSameDay,
  isToday,
  isBefore,
  isAfter,
  startOfDay,
  getYear,
  getMonth,
} from 'date-fns';
import { FiCalendar, FiChevronLeft, FiChevronRight, FiX } from 'react-icons/fi';
import { parseLocalDate } from '../../utils/date';
import { CURRENCY_CONFIG } from '../../utils/currency';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toLocalValue = (date) => {
  if (!date) return '';
  return format(date, 'yyyy-MM-dd');
};

const isDateDisabled = (date, minDate, maxDate) => {
  const day = startOfDay(date);
  if (minDate && isBefore(day, minDate)) return true;
  if (maxDate && isAfter(day, maxDate)) return true;
  return false;
};

const clampDate = (date, minDate, maxDate) => {
  let target = startOfDay(date);
  if (minDate && isBefore(target, minDate)) target = minDate;
  if (maxDate && isAfter(target, maxDate)) target = maxDate;
  return target;
};

const getIsMobileViewport = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;

/**
 * Reusable accessible DatePicker powered by date-fns.
 * Value contract: strictly local `YYYY-MM-DD` strings (never converted through UTC).
 */
const DatePicker = ({
  id,
  name,
  value = '',
  onChange,
  min,
  max,
  placeholder = 'Select date',
  ariaLabel,
  currency = 'INR',
  clearable = false,
  disabled = false,
  required = false,
  invalid = false,
  size = 'md',
  align = 'left',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState('days'); // 'days' | 'months' | 'years'
  const [isMobile, setIsMobile] = useState(getIsMobileViewport);
  const [flipUp, setFlipUp] = useState(false);
  const [alignRight, setAlignRight] = useState(align === 'right');

  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const pickerGridRef = useRef(null);
  const dayRefs = useRef(new Map());
  const dialogId = useId();
  const titleId = useId();

  const selectedDate = useMemo(() => parseLocalDate(value), [value]);
  const minDate = useMemo(() => parseLocalDate(min), [min]);
  const maxDate = useMemo(() => parseLocalDate(max), [max]);
  const todayLocal = useMemo(() => startOfDay(new Date()), []);
  const todayDisabled = isDateDisabled(todayLocal, minDate, maxDate);

  const initialFocusDate = useMemo(() => {
    if (selectedDate && !isDateDisabled(selectedDate, minDate, maxDate)) return selectedDate;
    return clampDate(todayLocal, minDate, maxDate);
  }, [selectedDate, minDate, maxDate, todayLocal]);

  const [viewMonth, setViewMonth] = useState(() => startOfMonth(initialFocusDate));
  const [focusedDate, setFocusedDate] = useState(() => initialFocusDate);
  const [yearRangeStart, setYearRangeStart] = useState(() => Math.floor(getYear(initialFocusDate) / 12) * 12);

  // Listen to mobile breakpoint for centered overlay vs anchored popover
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(max-width: 640px)');
    const handleChange = (e) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Recompute desktop popover placement when opened
  useEffect(() => {
    if (!isOpen || isMobile || !wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const estimatedHeight = 360;
    const estimatedWidth = 312;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setFlipUp(spaceBelow < estimatedHeight && spaceAbove > spaceBelow);

    if (align === 'right') {
      setAlignRight(true);
    } else {
      const overflowsRight = rect.left + estimatedWidth > window.innerWidth - 12;
      const fitsRightAligned = rect.right >= estimatedWidth + 12;
      setAlignRight(overflowsRight && fitsRightAligned);
    }
  }, [isOpen, isMobile, align]);

  // Body scroll lock on mobile overlay
  useEffect(() => {
    if (!isOpen || !isMobile) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isMobile]);

  const closeCalendar = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setView('days');
    if (restoreFocus && triggerRef.current) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openCalendar = useCallback(() => {
    if (disabled) return;
    const base = selectedDate
      ? selectedDate
      : clampDate(startOfDay(new Date()), minDate, maxDate);
    setFocusedDate(base);
    setViewMonth(startOfMonth(base));
    setYearRangeStart(Math.floor(getYear(base) / 12) * 12);
    setView('days');
    setIsOpen(true);
  }, [disabled, selectedDate, minDate, maxDate]);

  // Outside click / touch dismissal
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutside = (event) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target)
      ) {
        closeCalendar(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen, closeCalendar]);

  // Focus the active day cell when opening or navigating in days view
  useEffect(() => {
    if (!isOpen || view !== 'days') return;
    const key = toLocalValue(focusedDate);
    const btn = dayRefs.current.get(key);
    if (btn) {
      window.requestAnimationFrame(() => btn.focus({ preventScroll: true }));
    }
  }, [isOpen, view, focusedDate, viewMonth]);

  // Keep keyboard focus inside the dialog when switching to month/year quick-select views
  useEffect(() => {
    if (!isOpen || view === 'days') return;
    const container = pickerGridRef.current;
    if (!container) return;
    const target =
      container.querySelector('.is-selected:not(:disabled)') ||
      container.querySelector('.is-current:not(:disabled)') ||
      container.querySelector('button:not(:disabled)');
    if (target) {
      window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
  }, [isOpen, view, yearRangeStart]);

  // Build visible 42-cell (or 5/6 week) grid
  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(viewMonth), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(viewMonth), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [viewMonth]);

  const handleSelectDate = (date) => {
    if (isDateDisabled(date, minDate, maxDate)) return;
    onChange?.(toLocalValue(date));
    closeCalendar(true);
  };

  const handleTodayClick = () => {
    if (todayDisabled) return;
    handleSelectDate(todayLocal);
  };

  const handleClearClick = () => {
    onChange?.('');
    closeCalendar(true);
  };

  const moveFocus = (nextDate) => {
    const clamped = clampDate(nextDate, minDate, maxDate);
    setFocusedDate(clamped);
    if (!isSameMonth(clamped, viewMonth)) {
      setViewMonth(startOfMonth(clamped));
    }
  };

  const handleTriggerKeyDown = (event) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isOpen) openCalendar();
      else closeCalendar(false);
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeCalendar(true);
    }
  };

  const handlePopoverKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (view !== 'days') {
        setView('days');
      } else {
        closeCalendar(true);
      }
    }
  };

  const handleDayKeyDown = (event, day) => {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(subDays(day, 1));
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(addDays(day, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveFocus(subDays(day, 7));
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveFocus(addDays(day, 7));
        break;
      case 'Home':
        event.preventDefault();
        moveFocus(startOfWeek(day, { weekStartsOn: 0 }));
        break;
      case 'End':
        event.preventDefault();
        moveFocus(endOfWeek(day, { weekStartsOn: 0 }));
        break;
      case 'PageUp':
        event.preventDefault();
        moveFocus(event.shiftKey ? subYears(day, 1) : subMonths(day, 1));
        break;
      case 'PageDown':
        event.preventDefault();
        moveFocus(event.shiftKey ? addYears(day, 1) : addMonths(day, 1));
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        handleSelectDate(day);
        break;
      default:
        break;
    }
  };

  const handlePrevHeader = () => {
    if (view === 'days') {
      setViewMonth((prev) => subMonths(prev, 1));
    } else if (view === 'months') {
      setViewMonth((prev) => subYears(prev, 1));
    } else {
      setYearRangeStart((prev) => prev - 12);
    }
  };

  const handleNextHeader = () => {
    if (view === 'days') {
      setViewMonth((prev) => addMonths(prev, 1));
    } else if (view === 'months') {
      setViewMonth((prev) => addYears(prev, 1));
    } else {
      setYearRangeStart((prev) => prev + 12);
    }
  };

  const isMonthFullyDisabled = (monthIndex) => {
    const year = getYear(viewMonth);
    const mStart = startOfMonth(new Date(year, monthIndex, 1));
    const mEnd = endOfMonth(new Date(year, monthIndex, 1));
    if (minDate && isBefore(mEnd, minDate)) return true;
    if (maxDate && isAfter(mStart, maxDate)) return true;
    return false;
  };

  const isYearFullyDisabled = (year) => {
    const yStart = new Date(year, 0, 1);
    const yEnd = new Date(year, 11, 31);
    if (minDate && isBefore(yEnd, minDate)) return true;
    if (maxDate && isAfter(yStart, maxDate)) return true;
    return false;
  };

  const locale = CURRENCY_CONFIG[currency]?.locale || 'en-IN';
  const displayValue = selectedDate
    ? selectedDate.toLocaleDateString(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';

  const wrapperClasses = [
    'bb-dp',
    `bb-dp-${size}`,
    isOpen ? 'is-open' : '',
    invalid ? 'is-invalid' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const popoverClasses = [
    'bb-dp-popover',
    isMobile ? 'is-mobile' : 'is-desktop',
    !isMobile && flipUp ? 'is-flip-up' : '',
    !isMobile && alignRight ? 'is-align-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const headerLabel =
    view === 'days'
      ? format(viewMonth, 'MMMM yyyy')
      : view === 'months'
        ? String(getYear(viewMonth))
        : `${yearRangeStart} – ${yearRangeStart + 11}`;

  const years = useMemo(
    () => Array.from({ length: 12 }, (_, idx) => yearRangeStart + idx),
    [yearRangeStart]
  );

  const calendarCard = (
    <div
      id={dialogId}
      ref={popoverRef}
      className={popoverClasses}
      role="dialog"
      aria-modal={isMobile ? 'true' : undefined}
      aria-labelledby={titleId}
      onKeyDown={handlePopoverKeyDown}
    >
      {/* Header: Prev | Month/Year Quick Selector | Next | Close (mobile) */}
      <div className="bb-dp-header">
        <button
          type="button"
          className="bb-dp-nav-btn"
          onClick={handlePrevHeader}
          aria-label={
            view === 'days'
              ? 'Previous month'
              : view === 'months'
                ? 'Previous year'
                : 'Previous 12 years'
          }
        >
          <FiChevronLeft size={18} aria-hidden="true" />
        </button>

        <div className="bb-dp-header-center">
          {view === 'days' ? (
            <div className="bb-dp-title-group" id={titleId}>
              <button
                type="button"
                className="bb-dp-title-btn"
                onClick={() => setView('months')}
                aria-label={`Select month (currently ${format(viewMonth, 'MMMM')})`}
              >
                {format(viewMonth, 'MMMM')}
              </button>
              <button
                type="button"
                className="bb-dp-title-btn"
                onClick={() => {
                  setYearRangeStart(Math.floor(getYear(viewMonth) / 12) * 12);
                  setView('years');
                }}
                aria-label={`Select year (currently ${format(viewMonth, 'yyyy')})`}
              >
                {format(viewMonth, 'yyyy')}
              </button>
            </div>
          ) : view === 'months' ? (
            <button
              type="button"
              id={titleId}
              className="bb-dp-title-btn"
              onClick={() => {
                setYearRangeStart(Math.floor(getYear(viewMonth) / 12) * 12);
                setView('years');
              }}
              aria-label={`Select year (currently ${headerLabel})`}
            >
              {headerLabel}
            </button>
          ) : (
            <span id={titleId} className="bb-dp-title-static">
              {headerLabel}
            </span>
          )}
        </div>

        <button
          type="button"
          className="bb-dp-nav-btn"
          onClick={handleNextHeader}
          aria-label={
            view === 'days'
              ? 'Next month'
              : view === 'months'
                ? 'Next year'
                : 'Next 12 years'
          }
        >
          <FiChevronRight size={18} aria-hidden="true" />
        </button>

        {isMobile && (
          <button
            type="button"
            className="bb-dp-close-btn"
            onClick={() => closeCalendar(true)}
            aria-label="Close calendar"
          >
            <FiX size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Days View */}
      {view === 'days' && (
        <>
          <div className="bb-dp-weekdays" aria-hidden="true">
            {WEEKDAYS.map((wd) => (
              <span key={wd} className="bb-dp-weekday">
                {wd}
              </span>
            ))}
          </div>

          <div className="bb-dp-grid" role="grid" aria-label={format(viewMonth, 'MMMM yyyy')}>
            {calendarDays.map((day) => {
              const key = toLocalValue(day);
              const isOutside = !isSameMonth(day, viewMonth);
              const isSelected = Boolean(selectedDate && isSameDay(day, selectedDate));
              const isDayToday = isToday(day);
              const isDisabledDay = isDateDisabled(day, minDate, maxDate);
              const isFocused = isSameDay(day, focusedDate);

              return (
                <button
                  key={key}
                  ref={(el) => {
                    if (el) dayRefs.current.set(key, el);
                    else dayRefs.current.delete(key);
                  }}
                  type="button"
                  role="gridcell"
                  tabIndex={isFocused ? 0 : -1}
                  aria-label={format(day, 'EEEE, d MMMM yyyy')}
                  aria-selected={isSelected}
                  aria-disabled={isDisabledDay || undefined}
                  aria-current={isDayToday ? 'date' : undefined}
                  disabled={isDisabledDay}
                  className={[
                    'bb-dp-day',
                    isOutside ? 'is-outside' : '',
                    isSelected ? 'is-selected' : '',
                    isDayToday ? 'is-today' : '',
                    isDisabledDay ? 'is-disabled' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => handleSelectDate(day)}
                  onFocus={() => setFocusedDate(day)}
                  onKeyDown={(e) => handleDayKeyDown(e, day)}
                >
                  {format(day, 'd')}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Months Quick-Select View */}
      {view === 'months' && (
        <div ref={pickerGridRef} className="bb-dp-picker-grid" role="listbox" aria-label="Select month">
          {MONTHS_SHORT.map((label, idx) => {
            const isSelectedMonth =
              Boolean(selectedDate) &&
              getYear(selectedDate) === getYear(viewMonth) &&
              getMonth(selectedDate) === idx;
            const isCurrentMonth =
              getYear(todayLocal) === getYear(viewMonth) && getMonth(todayLocal) === idx;
            const monthDisabled = isMonthFullyDisabled(idx);
            return (
              <button
                key={label}
                type="button"
                role="option"
                aria-selected={isSelectedMonth}
                disabled={monthDisabled}
                className={[
                  'bb-dp-picker-item',
                  isSelectedMonth ? 'is-selected' : '',
                  isCurrentMonth ? 'is-current' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  const next = clampDate(setMonth(viewMonth, idx), minDate, maxDate);
                  setViewMonth(startOfMonth(setMonth(viewMonth, idx)));
                  setFocusedDate(next);
                  setView('days');
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Years Quick-Select View */}
      {view === 'years' && (
        <div ref={pickerGridRef} className="bb-dp-picker-grid" role="listbox" aria-label="Select year">
          {years.map((yr) => {
            const isSelectedYear = Boolean(selectedDate) && getYear(selectedDate) === yr;
            const isCurrentYear = getYear(todayLocal) === yr;
            const yearDisabled = isYearFullyDisabled(yr);
            return (
              <button
                key={yr}
                type="button"
                role="option"
                aria-selected={isSelectedYear}
                disabled={yearDisabled}
                className={[
                  'bb-dp-picker-item',
                  isSelectedYear ? 'is-selected' : '',
                  isCurrentYear ? 'is-current' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  setViewMonth((prev) => startOfMonth(setYear(prev, yr)));
                  setView('months');
                }}
              >
                {yr}
              </button>
            );
          })}
        </div>
      )}

      {/* Footer Actions */}
      <div className="bb-dp-footer">
        <button
          type="button"
          className="bb-dp-footer-btn bb-dp-today-btn"
          onClick={handleTodayClick}
          disabled={todayDisabled}
        >
          Today
        </button>
        <div className="bb-dp-footer-right">
          {clearable && (
            <button
              type="button"
              className="bb-dp-footer-btn bb-dp-clear-btn"
              onClick={handleClearClick}
              disabled={!value}
            >
              Clear
            </button>
          )}
          {view !== 'days' && (
            <button
              type="button"
              className="bb-dp-footer-btn"
              onClick={() => setView('days')}
            >
              Back
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className={wrapperClasses} ref={wrapperRef}>
      {name && <input type="hidden" name={name} value={value || ''} />}
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className="bb-dp-trigger"
        onClick={() => (isOpen ? closeCalendar(false) : openCalendar())}
        onKeyDown={handleTriggerKeyDown}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? dialogId : undefined}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel || (displayValue ? `Date: ${displayValue}` : placeholder)}
      >
        <FiCalendar className="bb-dp-icon" size={16} aria-hidden="true" />
        <span className={`bb-dp-value ${!displayValue ? 'is-placeholder' : ''}`}>
          {displayValue || placeholder}
        </span>
      </button>

      {isOpen &&
        (isMobile ? (
          <div
            className="bb-dp-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeCalendar(true);
            }}
          >
            {calendarCard}
          </div>
        ) : (
          calendarCard
        ))}
    </div>
  );
};

export default DatePicker;
