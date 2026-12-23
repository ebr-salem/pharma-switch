import React from 'react';
import { Loader2, Search, X } from 'lucide-react';

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  value: string;
  onValueChange?: (value: string) => void;
  onClear?: () => void;
  loading?: boolean;
  shortcut?: string;
  clearLabel?: string;
  size?: 'md' | 'lg';
  containerClassName?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      value,
      onValueChange,
      onChange,
      onClear,
      loading = false,
      shortcut,
      clearLabel = 'Clear search',
      size = 'md',
      containerClassName = '',
      className = '',
      ...rest
    },
    ref
  ) => {
    const heightClass = size === 'lg' ? 'min-h-[46px] py-2.5' : 'min-h-[44px] py-2';
    const hasTrailing = loading || Boolean(value) || Boolean(shortcut);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange?.(e);
      onValueChange?.(e.target.value);
    };

    const handleClear = () => {
      onValueChange?.('');
      onClear?.();
    };

    return (
      <div className={`relative min-w-0 ${containerClassName}`}>
        <Search
          className="w-4 h-4 text-ink-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="text"
          role="searchbox"
          autoComplete="off"
          value={value}
          onChange={handleChange}
          className={`w-full rounded-lg bg-surface border border-border-strong text-sm font-normal text-ink-primary placeholder:text-ink-muted transition-colors duration-150 hover:border-ink-muted/70 focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/20 ps-10 ${
            hasTrailing ? (shortcut && !value && !loading ? 'pe-14' : 'pe-10') : 'pe-3.5'
          } ${heightClass} ${className}`}
          {...rest}
        />

        {loading ? (
          <Loader2
            className="w-4 h-4 text-primary animate-spin absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        ) : value ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label={clearLabel}
            className="absolute end-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        ) : shortcut ? (
          <kbd className="hidden lg:inline-flex ps-stamp absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            {shortcut}
          </kbd>
        ) : null}
      </div>
    );
  }
);

SearchInput.displayName = 'SearchInput';
