import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Copy, Phone, PhoneCall } from 'lucide-react';
import { validateEgyptianMobile } from '@pharma/shared-domain';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';
import { ActionTooltip } from './ActionControls';
import { copyTextToClipboard } from './CopyBarcodeChip';
import { WhatsAppIcon } from './WhatsAppIcon';

function resolveWhatsAppDigits(raw: string): string {
  const eg = validateEgyptianMobile(raw);
  if (eg.valid) return eg.whatsapp;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (/^01\d{9}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

export interface CopyPhoneChipProps {
  phone: string;
  whatsapp?: string;
  className?: string;
}

export const CopyPhoneChip: React.FC<CopyPhoneChipProps> = ({
  phone,
  whatsapp,
  className = '',
}) => {
  const { locale, showToast } = useApp();
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: -9999,
    left: -9999,
  });

  const cleanPhone = phone.trim();
  const waDigits = resolveWhatsAppDigits((whatsapp ?? phone).trim());
  const dialHref = cleanPhone.replace(/\s+/g, '');

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const isRtl =
      typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    const menuWidth = menu?.offsetWidth ?? 200;
    const menuHeight = menu?.offsetHeight ?? (waDigits ? 156 : 116);
    const gap = 6;

    const spaceBelow = window.innerHeight - rect.bottom;
    const rawTop =
      spaceBelow >= menuHeight + gap + 8 || rect.top < menuHeight + gap + 8
        ? rect.bottom + gap
        : rect.top - menuHeight - gap;

    const rawLeft = isRtl ? rect.right - menuWidth : rect.left;
    const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8));
    const clampedTop = Math.max(8, Math.min(rawTop, window.innerHeight - menuHeight - 8));

    setCoords({ top: clampedTop, left: clampedLeft });
  }, [waDigits]);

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
      if (triggerRef.current?.contains(target)) return;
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

  if (!cleanPhone) return null;

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    setOpen(false);

    const ok = await copyTextToClipboard(cleanPhone);
    if (ok) {
      setCopied(true);
      showToast(
        t(locale, `تم نسخ رقم الهاتف: ${cleanPhone}`, `Phone copied: ${cleanPhone}`),
        'success'
      );
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1800);
    } else {
      showToast(t(locale, 'تعذر نسخ رقم الهاتف', 'Could not copy phone number'), 'error');
    }
  };

  const tooltipLabel = copied
    ? t(locale, 'تم النسخ', 'Copied')
    : t(locale, 'نسخ أو اتصال أو واتساب', 'Copy, Call, or WhatsApp');

  return (
    <div ref={triggerRef} className="relative inline-flex">
      <ActionTooltip label={open ? '' : tooltipLabel} placement="top">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setOpen((prev) => !prev);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t(locale, `خيارات الرقم ${cleanPhone}`, `Actions for ${cleanPhone}`)}
          className={`group ps-stamp bg-surface border-border-strong inline-flex items-center gap-1.5 min-h-[28px] px-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
            copied
              ? 'border-success-border bg-success-soft text-success'
              : open
                ? 'border-primary bg-primary-soft text-primary'
                : 'hover:border-primary hover:bg-primary-soft hover:text-primary'
          } ${className}`}
        >
          <Phone
            className={
              copied ? 'w-3.5 h-3.5 shrink-0 text-success' : 'w-3.5 h-3.5 shrink-0 text-primary'
            }
            aria-hidden="true"
          />
          <bdi dir="ltr">{cleanPhone}</bdi>
          {copied ? (
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-ink-muted group-hover:text-primary transition-transform duration-150 ${
                open ? 'rotate-180 text-primary' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </button>
      </ActionTooltip>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            className="fixed z-[85] min-w-[196px] max-w-[calc(100vw-16px)] bg-surface border border-border rounded-[10px] shadow-ps-elevated py-1"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-1.5 border-b border-border text-xs text-ink-muted ps-code">
              <bdi dir="ltr">{cleanPhone}</bdi>
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={handleCopy}
              className="w-full px-3 py-2 text-start text-[13px] font-medium flex items-center gap-2.5 text-ink-primary hover:bg-subtle transition-colors"
            >
              <Copy className="w-4 h-4 shrink-0 text-ink-secondary" aria-hidden="true" />
              <span>{t(locale, 'نسخ الرقم', 'Copy number')}</span>
            </button>

            <a
              role="menuitem"
              href={`tel:${dialHref}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
              }}
              className="w-full px-3 py-2 text-start text-[13px] font-medium flex items-center gap-2.5 text-ink-primary hover:bg-primary-soft hover:text-primary transition-colors"
            >
              <PhoneCall className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t(locale, 'اتصال', 'Call')}</span>
            </a>

            {waDigits && (
              <a
                role="menuitem"
                href={`https://wa.me/${waDigits}`}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
                className="w-full px-3 py-2 text-start text-[13px] font-medium flex items-center gap-2.5 text-success hover:bg-success-soft transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>{t(locale, 'واتساب', 'WhatsApp')}</span>
              </a>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
