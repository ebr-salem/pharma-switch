import React, { useId } from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode;
  description?: string;
  containerClassName?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  label,
  description,
  checked,
  disabled,
  id,
  containerClassName = '',
  className = '',
  ...rest
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <label
      htmlFor={inputId}
      className={`inline-flex items-start gap-2.5 ${
        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
      } ${containerClassName}`}
    >
      <span className="relative inline-flex items-center justify-center shrink-0 mt-0.5">
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          className={`peer sr-only ${className}`}
          {...rest}
        />
        <span
          aria-hidden="true"
          className={`w-[18px] h-[18px] rounded border transition-colors duration-150 inline-flex items-center justify-center peer-focus-visible:ring-[3px] peer-focus-visible:ring-primary/25 ${
            checked
              ? 'bg-primary border-primary text-white'
              : 'bg-surface border-border-strong hover:border-ink-muted'
          }`}
        >
          {checked && <Check className="w-3 h-3 stroke-[2.75]" />}
        </span>
      </span>

      <span className="min-w-0">
        <span className="block text-sm font-normal text-ink-primary leading-snug">{label}</span>
        {description && (
          <span className="block text-xs text-ink-muted leading-snug mt-0.5">{description}</span>
        )}
      </span>
    </label>
  );
};
