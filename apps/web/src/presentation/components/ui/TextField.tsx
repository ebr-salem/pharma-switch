import React, { useId } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  helperText?: string;
  error?: string;
  loading?: boolean;
  leadingIcon?: React.ReactNode;
  trailingAdornment?: React.ReactNode;
  monospace?: boolean;
  containerClassName?: string;
  size?: 'sm' | 'md';
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  (
    {
      label,
      helperText,
      error,
      loading = false,
      leadingIcon,
      trailingAdornment,
      monospace = false,
      required,
      disabled,
      readOnly,
      id,
      className = '',
      containerClassName = '',
      size = 'md',
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const messageId = `${inputId}-msg`;
    const hasError = Boolean(error);

    const heightClass = size === 'sm' ? 'min-h-[38px] py-1.5' : 'min-h-[44px] py-2';
    const paddingStart = leadingIcon ? 'ps-10' : 'ps-3.5';
    const paddingEnd = trailingAdornment || loading ? 'pe-10' : 'pe-3.5';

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

        <div className="relative" dir={rest.dir}>
          {leadingIcon && (
            <span
              className="absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none inline-flex items-center"
              aria-hidden="true"
            >
              {leadingIcon}
            </span>
          )}

          <input
            ref={ref}
            id={inputId}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError || helperText ? messageId : undefined}
            className={`w-full rounded-lg border text-sm transition-colors duration-150 placeholder:text-ink-muted focus:outline-none focus:ring-[3px] ${heightClass} ${paddingStart} ${paddingEnd} ${
              monospace ? 'ps-code text-start' : ''
            } ${
              hasError
                ? 'bg-surface border-danger text-ink-primary focus:border-danger focus:ring-danger/15'
                : readOnly
                  ? 'bg-subtle border-border text-ink-secondary cursor-default focus:ring-primary/15'
                  : disabled
                    ? 'bg-subtle border-border text-ink-muted cursor-not-allowed'
                    : 'bg-surface border-border-strong text-ink-primary hover:border-ink-muted/70 focus:border-primary focus:ring-primary/20'
            } ${className}`}
            {...rest}
          />

          {loading ? (
            <span className="absolute end-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none inline-flex">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            </span>
          ) : trailingAdornment ? (
            <span className="absolute end-2 top-1/2 -translate-y-1/2 inline-flex items-center">
              {trailingAdornment}
            </span>
          ) : null}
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

TextField.displayName = 'TextField';
