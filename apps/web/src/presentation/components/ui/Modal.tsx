import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerBadge?: React.ReactNode;
  size?: ModalSize;
  footer?: React.ReactNode;
  children: React.ReactNode;
  closeLabel?: string;
  bodyClassName?: string;
  'data-testid'?: string;
  zIndexClass?: string;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerBadge,
  size = 'md',
  footer,
  children,
  closeLabel = 'Close',
  bodyClassName = 'p-5',
  'data-testid': dataTestId,
  zIndexClass = 'z-50',
}) => {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={dataTestId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`ps-modal-backdrop fixed inset-0 ${zIndexClass} bg-[#182024]/50 flex items-end sm:items-center justify-center p-0 sm:p-4`}
    >
      <div
        className={`ps-modal-panel bg-surface w-full ${SIZE_CLASSES[size]} rounded-t-xl sm:rounded-[10px] border border-border shadow-ps-modal max-h-[90vh] flex flex-col overflow-hidden`}
      >
        {/* Clean Light Header — No dark masthead bars */}
        <div className="px-5 py-4 bg-surface border-b border-border flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 id={titleId} className="text-base font-semibold text-ink-primary leading-snug">
                {title}
              </h3>
              {headerBadge}
            </div>
            {subtitle && (
              <p className="text-xs text-ink-muted leading-snug">{subtitle}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors shrink-0 -m-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`flex-1 min-h-0 overflow-y-auto ${bodyClassName} ${!footer ? 'safe-sheet-bottom sm:pb-5' : ''}`}>
          {children}
        </div>

        {footer && (
          <div className="px-5 py-3.5 bg-subtle/70 border-t border-border safe-sheet-bottom sm:pb-3.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
