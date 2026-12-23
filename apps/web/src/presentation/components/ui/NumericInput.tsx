import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label?: string;
  helperText?: string;
  error?: string;
  suffix?: string;
  prefix?: string;
  size?: 'sm' | 'md';
  containerClassName?: string;
  align?: 'start' | 'center' | 'end';
  decimal?: boolean;
}

export const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  (
    {
      label,
      helperText,
      error,
      suffix,
      prefix,
      size = 'md',
      containerClassName = '',
      align = 'start',
      decimal = true,
      required,
      disabled,
      readOnly,
      id,
      className = '',
      inputMode,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const messageId = `${inputId}-msg`;
    const hasError = Boolean(error);

    const heightClass = size === 'sm' ? 'min-h-[38px]' : 'min-h-[44px]';
    const alignClass =
      align === 'center' ? 'text-center' : align === 'end' ? 'text-end' : 'text-start';

    return (
      <div className={`space-y-1.5 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={inputId}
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

        <div
          className={`flex items-stretch rounded-lg border overflow-hidden transition-colors duration-150 ${heightClass} ${
            hasError
              ? 'border-danger bg-surface focus-within:border-danger focus-within:ring-[3px] focus-within:ring-danger/15'
              : disabled
                ? 'border-border bg-subtle opacity-80'
                : readOnly
                  ? 'border-border bg-subtle'
                  : 'border-border-strong bg-surface hover:border-ink-muted/70 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20'
          }`}
        >
          {prefix && (
            <span className="inline-flex items-center px-2.5 bg-subtle border-e border-border text-xs font-medium text-ink-secondary shrink-0 select-none">
              {prefix}
            </span>
          )}

          <input
            ref={ref}
            id={inputId}
            type="number"
            inputMode={inputMode ?? (decimal ? 'decimal' : 'numeric')}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError || helperText ? messageId : undefined}
            className={`flex-1 min-w-0 px-3 py-1.5 bg-transparent text-sm font-medium text-ink-primary ps-num placeholder:text-ink-muted placeholder:font-normal focus:outline-none disabled:cursor-not-allowed disabled:text-ink-muted ${alignClass} ${className}`}
            {...rest}
          />

          {suffix && (
            <span className="inline-flex items-center px-2.5 bg-subtle border-s border-border text-xs font-medium text-ink-secondary shrink-0 select-none whitespace-nowrap">
              {suffix}
            </span>
          )}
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

NumericInput.displayName = 'NumericInput';
