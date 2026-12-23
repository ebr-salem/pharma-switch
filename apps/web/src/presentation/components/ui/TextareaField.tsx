import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

export interface TextareaFieldProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  containerClassName?: string;
}

export const TextareaField = React.forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  (
    {
      label,
      helperText,
      error,
      containerClassName = '',
      className = '',
      required,
      disabled,
      id,
      rows = 3,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const messageId = `${textareaId}-msg`;
    const hasError = Boolean(error);

    return (
      <div className={`space-y-1.5 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={textareaId}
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

        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          required={required}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError || helperText ? messageId : undefined}
          className={`w-full min-h-[88px] rounded-lg border px-3.5 py-2.5 text-sm resize-y transition-colors duration-150 placeholder:text-ink-muted focus:outline-none focus:ring-[3px] ${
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

TextareaField.displayName = 'TextareaField';
