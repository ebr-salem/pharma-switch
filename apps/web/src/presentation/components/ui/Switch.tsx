import React, { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id,
  className = '',
}) => {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const descId = description ? `${switchId}-desc` : undefined;

  return (
    <div className={`flex items-start justify-between gap-3 ${disabled ? 'opacity-60' : ''} ${className}`}>
      <label
        htmlFor={switchId}
        className={`flex-1 min-w-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className="block text-sm font-medium text-ink-primary leading-snug">{label}</span>
        {description && (
          <span id={descId} className="block text-xs text-ink-muted leading-snug mt-0.5">
            {description}
          </span>
        )}
      </label>

      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={descId}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25 ${
          disabled ? 'cursor-not-allowed' : 'cursor-pointer'
        } ${
          checked
            ? 'bg-primary border-primary'
            : 'bg-subtle border-border-strong'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked
              ? 'ltr:translate-x-[22px] rtl:-translate-x-[22px]'
              : 'ltr:translate-x-[2px] rtl:-translate-x-[2px]'
          }`}
        />
      </button>
    </div>
  );
};
