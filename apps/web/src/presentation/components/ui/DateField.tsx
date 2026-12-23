import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

export interface DateFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label?: string;
  helperText?: string;
  error?: string;
  size?: 'sm' | 'md';
  containerClassName?: string;
  includeTime?: boolean;
}

export const DateField = React.forwardRef<HTMLInputElement, DateFieldProps>(
  (
    {
      label,
      helperText,
      error,
      size = 'md',
      containerClassName = '',
      className = '',
      includeTime = false,
      required,
      disabled,
      id,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const messageId = `${inputId}-msg`;
    const hasError = Boolean(error);
    const heightClass = size === 'sm' ? 'min-h-[38px] py-1.5' : 'min-h-[44px] py-2';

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

        <input
          ref={ref}
          id={inputId}
          type={includeTime ? 'datetime-local' : 'date'}
          dir="ltr"
          required={required}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError || helperText ? messageId : undefined}
          className={`w-full rounded-lg border px-3 text-sm font-medium ps-num text-center transition-colors duration-150 focus:outline-none focus:ring-[3px] ${heightClass} ${
            hasError
              ? 'bg-surface border-danger text-ink-primary focus:border-danger focus:ring-danger/15'
              : disabled
                ? 'bg-subtle border-border text-ink-muted cursor-not-allowed'
                : 'bg-surface border-border-strong text-ink-primary hover:border-ink-muted/70 focus:border-primary focus:ring-primary/20'
          } ${className}`}
          {...rest}
        />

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

DateField.displayName = 'DateField';
