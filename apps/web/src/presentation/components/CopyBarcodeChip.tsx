import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';
import { ActionTooltip } from './ActionControls';

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for restricted or mobile contexts.
    }
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.fontSize = '16px';

  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export interface CopyBarcodeChipProps {
  barcode: string;
  variant?: 'chip' | 'icon';
  className?: string;
}

export const CopyBarcodeChip: React.FC<CopyBarcodeChipProps> = ({
  barcode,
  variant = 'chip',
  className = '',
}) => {
  const { locale, showToast } = useApp();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const code = barcode.trim();
  if (!code) return null;

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();

    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      showToast(t(locale, `تم نسخ الباركود: ${code}`, `Barcode copied: ${code}`), 'success');
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1800);
    } else {
      showToast(t(locale, 'تعذر نسخ الباركود', 'Could not copy barcode'), 'error');
    }
  };

  const tooltipLabel = copied
    ? t(locale, 'تم النسخ', 'Copied')
    : t(locale, 'نسخ الباركود', 'Copy barcode');

  const ariaLabel = copied
    ? t(locale, `تم نسخ الباركود ${code}`, `Copied barcode ${code}`)
    : t(locale, `نسخ الباركود ${code}`, `Copy barcode ${code}`);

  if (variant === 'icon') {
    return (
      <ActionTooltip label={tooltipLabel} placement="top">
        <button
          type="button"
          onClick={handleCopy}
          aria-label={ariaLabel}
          className={`h-8 w-8 inline-flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 cursor-pointer ${
            copied
              ? 'text-success bg-success-soft'
              : 'text-ink-muted hover:text-primary hover:bg-subtle'
          } ${className}`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>
      </ActionTooltip>
    );
  }

  return (
    <ActionTooltip label={tooltipLabel} placement="top">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={ariaLabel}
        className={`group ps-stamp bg-surface border-border-strong inline-flex items-center gap-1.5 min-h-[28px] px-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
          copied
            ? 'border-success-border bg-success-soft text-success'
            : 'hover:border-primary hover:bg-primary-soft hover:text-primary'
        } ${className}`}
      >
        <bdi dir="ltr">{code}</bdi>
        {copied ? (
          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Copy
            className="w-3.5 h-3.5 shrink-0 text-ink-muted group-hover:text-primary transition-colors"
            aria-hidden="true"
          />
        )}
      </button>
    </ActionTooltip>
  );
};
