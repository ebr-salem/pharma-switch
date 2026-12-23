import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'destructive-outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  iconEnd?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-white border border-transparent hover:bg-primary-hover active:bg-primary-active',
  secondary:
    'bg-surface text-ink-primary border border-border-strong hover:bg-subtle active:bg-[#e7e4dc]',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink-primary active:bg-[#e7e4dc]',
  destructive:
    'bg-danger text-white border border-transparent hover:bg-[#991b1b] active:bg-[#7f1d1d]',
  'destructive-outline':
    'bg-surface text-danger border border-danger-border hover:bg-danger-soft active:bg-[#fee2e2]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs rounded-lg gap-1.5',
  md: 'min-h-[44px] px-4 py-2 text-sm rounded-lg gap-2',
  lg: 'min-h-[48px] px-5 py-2.5 text-sm rounded-lg gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      icon,
      iconEnd,
      fullWidth = false,
      disabled,
      className = '',
      type = 'button',
      children,
      ...rest
    },
    ref
  ) => {
    const isDisabled = disabled || loading;
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={`inline-flex items-center justify-center max-w-full min-w-0 font-medium leading-snug text-center transition-colors duration-150 select-none disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
        {...rest}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : icon ? (
          <span className="shrink-0 inline-flex items-center" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        {children}
        {!loading && iconEnd ? (
          <span className="shrink-0 inline-flex items-center" aria-hidden="true">
            {iconEnd}
          </span>
        ) : null}
      </button>
    );
  }
);

Button.displayName = 'Button';
