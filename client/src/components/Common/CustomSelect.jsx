import { useState, useEffect, useRef, useId } from 'react';
import { FiChevronDown, FiCheck } from 'react-icons/fi';

/**
 * Reusable accessible fintech dropdown matching ByteBudget's slate/teal theme in light and dark modes.
 */
const CustomSelect = ({
  id,
  value,
  onChange,
  options = [],
  labelPrefix,
  ariaLabel,
  placeholder = 'Select...',
  size = 'md',
  className = '',
  align = 'left',
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapperRef = useRef(null);
  const optionRefs = useRef([]);
  const listboxId = useId();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0 && optionRefs.current[activeIndex]) {
      optionRefs.current[activeIndex].scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeIndex]);

  const openMenu = () => {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setIsOpen(true);
  };

  const closeMenu = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const selectOption = (opt) => {
    if (!opt) return;
    onChange?.(opt.value);
    closeMenu();
  };

  const handleKeyDown = (event) => {
    if (disabled) return;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          setActiveIndex((prev) => (prev + 1) % options.length);
        }
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
        }
        break;
      case 'Home':
        if (isOpen) {
          event.preventDefault();
          setActiveIndex(0);
        }
        break;
      case 'End':
        if (isOpen) {
          event.preventDefault();
          setActiveIndex(options.length - 1);
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!isOpen) {
          openMenu();
        } else if (activeIndex >= 0) {
          selectOption(options[activeIndex]);
        }
        break;
      case 'Escape':
        if (isOpen) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
        }
        break;
      case 'Tab':
        closeMenu();
        break;
      default:
        break;
    }
  };

  const wrapperClasses = [
    'bb-select',
    `bb-select-${size}`,
    align === 'right' ? 'bb-select-align-right' : '',
    isOpen ? 'is-open' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  return (
    <div className={wrapperClasses} ref={wrapperRef}>
      <button
        id={id}
        type="button"
        className="bb-select-trigger"
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-label={ariaLabel || (labelPrefix ? `${labelPrefix}: ${displayLabel}` : displayLabel)}
        disabled={disabled}
      >
        <span className="bb-select-value">
          {labelPrefix && <span className="bb-select-prefix">{labelPrefix}: </span>}
          {displayLabel}
        </span>
        <FiChevronDown className="bb-select-chevron" size={16} aria-hidden="true" />
      </button>

      {isOpen && (
        <ul
          id={listboxId}
          className="bb-select-menu"
          role="listbox"
          aria-label={ariaLabel || labelPrefix || 'Options'}
        >
          {options.map((opt, index) => {
            const isSelected = opt.value === value;
            const isHighlighted = index === activeIndex;
            return (
              <li
                key={opt.value}
                ref={(el) => {
                  optionRefs.current[index] = el;
                }}
                role="option"
                aria-selected={isSelected}
                className={[
                  'bb-select-option',
                  isSelected ? 'is-selected' : '',
                  isHighlighted ? 'is-highlighted' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(opt)}
              >
                <span className="bb-select-option-label">{opt.label}</span>
                {isSelected && (
                  <FiCheck className="bb-select-check" size={15} aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default CustomSelect;
