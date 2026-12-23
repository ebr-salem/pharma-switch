import React, { useId } from 'react';
import { AlertCircle, ChevronDown } from 'lucide-react';

export interface SelectFieldProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string;
  helperText?: string;
  error?: string;
  size?: 'sm' | 'md';
  containerClassName?: string;
}

export const SelectField = React.forwardRef<HTMLSelectElement, SelectFieldProps>(
  (
    {
      label,
      helperText,
      error,
      size = 'md',
      containerClassName = '',
      className = '',
      required,
      disabled,
      id,
      children,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const messageId = `${selectId}-msg`;
    const hasError = Boolean(error);
    const heightClass = size === 'sm' ? 'min-h-[38px] py-1.5' : 'min-h-[44px] py-2';

    return (
      <div className={`space-y-1.5 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={selectId}
            className="block text-[13px] font-medium text-ink-primary leading-snug"
          >
            {label}
            {required && (
              <span className="text-danger ms-0.5" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}

        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            required={required}
            disabled={disabled}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError || helperText ? messageId : undefined}
            className={`w-full appearance-none rounded-lg border ps-3.5 pe-9 text-sm font-medium transition-colors duration-150 focus:outline-none focus:ring-[3px] ${heightClass} ${
              hasError
                ? 'bg-surface border-danger text-ink-primary focus:border-danger focus:ring-danger/15'
                : disabled
                  ? 'bg-subtle border-border text-ink-muted cursor-not-allowed'
                  : 'bg-surface border-border-strong text-ink-primary hover:border-ink-muted/70 focus:border-primary focus:ring-primary/20'
            } ${className}`}
            {...rest}
          >
            {children}
          </select>
          <ChevronDown
            className="w-4 h-4 text-ink-muted absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {hasError ? (
          <p
            id={messageId}
            role="alert"
            className="text-xs font-medium text-danger flex items-start gap-1.5 leading-snug"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : helperText ? (
          <p id={messageId} className="text-xs text-ink-muted leading-snug">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

SelectField.displayName = 'SelectField';
