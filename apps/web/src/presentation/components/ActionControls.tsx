import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface ActionTooltipProps {
  label: string;
  placement?: 'top' | 'bottom';
  children: React.ReactElement;
  className?: string;
}

/**
 * Viewport-clamped Deep Navy tooltip rendered in a portal so it never clips
 * inside overflow-hidden cards, scroll containers, or narrow 320px viewports.
 */
export const ActionTooltip: React.FC<ActionTooltipProps> = ({
  label,
  placement = 'top',
  children,
  className = 'inline-flex',
}) => {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; actualPlacement: 'top' | 'bottom' }>({
    top: -9999,
    left: -9999,
    actualPlacement: placement,
  });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const tipWidth = tip?.offsetWidth ?? Math.min(220, label.length * 7 + 20);
    const tipHeight = tip?.offsetHeight ?? 28;
    const gap = 8;

    let actualPlacement: 'top' | 'bottom' = placement;
    if (placement === 'top' && rect.top < tipHeight + gap + 4) {
      actualPlacement = 'bottom';
    } else if (placement === 'bottom' && window.innerHeight - rect.bottom < tipHeight + gap + 4) {
      actualPlacement = 'top';
    }

    const rawTop =
      actualPlacement === 'top' ? rect.top - tipHeight - gap : rect.bottom + gap;
    const rawLeft = rect.left + rect.width / 2 - tipWidth / 2;
    const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - tipWidth - 8));
    const clampedTop = Math.max(8, Math.min(rawTop, window.innerHeight - tipHeight - 8));

    setCoords({ top: clampedTop, left: clampedLeft, actualPlacement });
  }, [label.length, placement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const hide = () => setOpen(false);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [open]);

  if (!label) return children;

  return (
    <span
      ref={triggerRef}
      className={`${className} relative`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onPointerDown={() => setOpen(false)}
    >
      {children}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            data-ps-tooltip-visible="true"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            className="fixed z-[90] pointer-events-none px-2.5 py-1 rounded-md bg-ps-dark text-white text-[11px] font-bold leading-snug border border-slate-700 shadow-ps-elevated whitespace-nowrap max-w-[calc(100vw-16px)] truncate"
          >
            {label}
          </div>,
          document.body
        )}
    </span>
  );
};

export type IconActionVariant = 'default' | 'brand' | 'danger' | 'dark';

export interface IconActionButtonProps {
  label: string;
  icon: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  variant?: IconActionVariant;
  placement?: 'top' | 'bottom';
  className?: string;
  type?: 'button' | 'submit';
  'data-testid'?: string;
  'aria-haspopup'?: 'menu' | 'dialog' | 'listbox';
  'aria-expanded'?: boolean;
}

const ICON_VARIANT_CLASSES: Record<IconActionVariant, string> = {
  default:
    'bg-white hover:bg-brand-50 hover:border-brand-300 hover:text-brand-800 border border-ps-border text-ps-navy',
  brand:
    'bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-800',
  danger:
    'bg-white hover:bg-red-50 hover:border-red-300 border border-ps-border text-red-700',
  dark:
    'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100',
};

/**
 * Standardized 36x36 icon action button with accessible aria-label and styled hover/focus tooltip.
 */
export const IconActionButton: React.FC<IconActionButtonProps> = ({
  label,
  icon,
  onClick,
  disabled = false,
  variant = 'default',
  placement = 'top',
  className = '',
  type = 'button',
  'data-testid': dataTestId,
  'aria-haspopup': ariaHasPopup,
  'aria-expanded': ariaExpanded,
}) => {
  return (
    <ActionTooltip label={label} placement={placement}>
      <button
        type={type}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        data-testid={dataTestId}
        aria-haspopup={ariaHasPopup}
        aria-expanded={ariaExpanded}
        className={`w-9 h-9 min-w-[36px] min-h-[36px] rounded-lg inline-flex items-center justify-center transition-colors duration-150 disabled:opacity-45 disabled:pointer-events-none shrink-0 ${ICON_VARIANT_CLASSES[variant]} ${className}`}
      >
        {icon}
      </button>
    </ActionTooltip>
  );
};

export interface OverflowMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  dividerBefore?: boolean;
}

export interface RowOverflowMenuProps {
  buttonLabel: string;
  items: OverflowMenuItem[];
  placement?: 'top' | 'bottom';
  'data-testid'?: string;
}

const MENU_TONE_CLASSES: Record<NonNullable<OverflowMenuItem['tone']>, string> = {
  default: 'text-ps-navy hover:bg-ps-recessed',
  success: 'text-emerald-800 hover:bg-emerald-50',
  warning: 'text-amber-900 hover:bg-amber-50',
  danger: 'text-red-700 hover:bg-red-50',
};

/**
 * Clean `...` overflow dropdown menu rendered in a portal so row menus never clip
 * inside bordered lists or overflow-hidden cards in either RTL or LTR.
 */
export const RowOverflowMenu: React.FC<RowOverflowMenuProps> = ({
  buttonLabel,
  items,
  placement = 'top',
  'data-testid': dataTestId,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: -9999,
    left: -9999,
  });

  const updateMenuPosition = useCallback(() => {
    const trigger = containerRef.current;
    const menu = menuRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const isRtl =
      typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    const menuWidth = menu?.offsetWidth ?? 210;
    const menuHeight = menu?.offsetHeight ?? items.length * 40 + 16;
    const gap = 6;

    const spaceBelow = window.innerHeight - rect.bottom;
    const rawTop =
      spaceBelow >= menuHeight + gap + 8 || rect.top < menuHeight + gap + 8
        ? rect.bottom + gap
        : rect.top - menuHeight - gap;

    const rawLeft = isRtl ? rect.left : rect.right - menuWidth;
    const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8));
    const clampedTop = Math.max(8, Math.min(rawTop, window.innerHeight - menuHeight - 8));

    setCoords({ top: clampedTop, left: clampedLeft });
  }, [items.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const raf = window.requestAnimationFrame(updateMenuPosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleViewportChange = () => setOpen(false);

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={containerRef} className="relative inline-flex">
      <IconActionButton
        label={buttonLabel}
        icon={<MoreHorizontal className="w-4 h-4" />}
        placement={placement}
        data-testid={dataTestId}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={open ? 'bg-ps-recessed border-brand-500 text-brand-800' : ''}
      />
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            className="fixed z-[85] min-w-[204px] max-w-[calc(100vw-16px)] bg-white border border-ps-strong rounded-xl shadow-ps-elevated py-1.5"
          >
            {items.map((item) => {
              const tone = item.tone ?? 'default';
              return (
                <React.Fragment key={item.id}>
                  {item.dividerBefore && (
                    <div className="my-1 border-t border-ps-border" role="separator" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(false);
                      item.onClick();
                    }}
                    className={`w-full px-3.5 py-2.5 text-start text-xs font-extrabold flex items-center gap-2.5 transition-colors disabled:opacity-45 disabled:pointer-events-none ${MENU_TONE_CLASSES[tone]}`}
                  >
                    <span className="w-4 h-4 shrink-0 inline-flex items-center justify-center">
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};
