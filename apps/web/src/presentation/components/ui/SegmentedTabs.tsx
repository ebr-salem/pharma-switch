import React from 'react';

export interface TabOption<T extends string> {
  id: T;
  label: React.ReactNode;
  count?: number;
}

export interface SegmentedTabsProps<T extends string> {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  variant?: 'underline' | 'segmented';
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'underline',
  fullWidth = false,
  className = '',
}: SegmentedTabsProps<T>) {
  if (variant === 'segmented') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`max-w-full p-1 rounded-lg bg-subtle border border-border gap-0.5 ${
          fullWidth ? 'w-full grid' : 'inline-flex flex-wrap sm:flex-nowrap items-center'
        } ${className}`}
        style={
          fullWidth
            ? { gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }
            : undefined
        }
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.id)}
              className={`min-w-0 min-h-[36px] py-1.5 rounded-md text-xs sm:text-[13px] transition-colors duration-150 inline-flex items-center justify-center gap-1 ps-num ${
                fullWidth
                  ? 'px-2 sm:px-3 text-center leading-snug'
                  : 'px-3 whitespace-nowrap'
              } ${
                active
                  ? 'bg-surface text-ink-primary font-semibold shadow-ps-card border border-border'
                  : 'text-ink-secondary font-medium hover:text-ink-primary border border-transparent'
              }`}
            >
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span
                  className={`text-xs ps-num shrink-0 ${
                    active ? 'text-primary font-semibold' : 'text-ink-muted'
                  }`}
                >
                  {opt.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`max-w-full items-stretch gap-x-1 gap-y-0.5 border-b border-border ${
        fullWidth ? 'grid w-full' : 'flex flex-wrap sm:flex-nowrap'
      } ${className}`}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`relative min-w-0 min-h-[44px] py-2 transition-colors duration-150 inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 ps-num ${
              fullWidth
                ? 'px-1.5 sm:px-3 text-xs sm:text-sm text-center leading-snug'
                : 'px-2.5 sm:px-4 text-[13px] sm:text-sm whitespace-nowrap'
            } ${
              active
                ? 'text-primary font-semibold'
                : 'text-ink-secondary font-medium hover:text-ink-primary'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`px-1.5 py-0.5 rounded text-xs ps-num leading-none shrink-0 ${
                  active
                    ? 'bg-primary-soft text-primary font-medium'
                    : 'bg-subtle text-ink-muted font-normal'
                }`}
              >
                {opt.count}
              </span>
            )}
            {active && (
              <span
                className="absolute inset-x-0 bottom-0 h-[2px] bg-primary rounded-t-sm"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
