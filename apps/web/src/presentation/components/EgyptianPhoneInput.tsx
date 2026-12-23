import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { extractEgyptianNational10, validateEgyptianMobile } from '@pharma/shared-domain';
import type { Locale } from '../i18n/teamTranslations';

const IN_PROGRESS_PREFIXES = new Set([
  '+',
  '+2',
  '+20',
  '+200',
  '0',
  '00',
  '002',
  '0020',
  '00200',
  '02',
  '020',
  '0200',
]);

function sanitizePhoneDraft(raw: string): string {
  const ascii = (raw ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  const hasPlus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

function getRecognizedPrefix(cleanedRaw: string): string {
  for (const prefix of ['+200', '+20', '00200', '0020', '0200', '020', '0']) {
    if (cleanedRaw.startsWith(prefix)) {
      return prefix;
    }
  }
  return '';
}

interface EgyptianPhoneInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  locale?: Locale;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  /** Value format emitted on change: 'e164' (+2010...) or 'local' (010...). Defaults to 'local'. */
  emitFormat?: 'e164' | 'local';
}

export const EgyptianPhoneInput: React.FC<EgyptianPhoneInputProps> = ({
  id,
  value,
  onChange,
  required = false,
  locale = 'ar',
  placeholder = '10xxxxxxxx',
  className = '',
  inputClassName = '',
  emitFormat = 'local',
}) => {
  const [touched, setTouched] = useState(false);
  const [draft, setDraft] = useState(() => extractEgyptianNational10(value));
  const lastEmittedRef = useRef<string>(value);

  useEffect(() => {
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      setDraft(extractEgyptianNational10(value));
    }
  }, [value]);

  const isTypingPrefix = draft.length > 0 && IN_PROGRESS_PREFIXES.has(draft);
  const national10 = isTypingPrefix ? '' : extractEgyptianNational10(draft);
  const validation = validateEgyptianMobile(national10);

  const showError =
    (national10.length > 0 &&
      (validation.isPrefixInvalid ||
        (national10.length === 10 && !validation.valid) ||
        (touched && !validation.valid))) ||
    (touched && draft.length > 0 && !validation.valid);

  const showRequiredError = required && touched && national10.length === 0 && draft.length === 0;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizePhoneDraft(e.target.value);
    if (!cleaned) {
      setDraft('');
      lastEmittedRef.current = '';
      onChange('');
      return;
    }
    if (IN_PROGRESS_PREFIXES.has(cleaned)) {
      setDraft(cleaned);
      lastEmittedRef.current = '';
      onChange('');
      return;
    }
    const nextNational = extractEgyptianNational10(cleaned);
    const prefix = getRecognizedPrefix(cleaned);
    setDraft(prefix ? `${prefix}${nextNational}` : nextNational);
    const emitted = !nextNational
      ? ''
      : emitFormat === 'e164'
        ? `+20${nextNational}`
        : `0${nextNational}`;
    lastEmittedRef.current = emitted;
    onChange(emitted);
  };

  const handleBlur = () => {
    setTouched(true);
    if (validation.valid) {
      setDraft(national10);
    }
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div
        dir="ltr"
        className={`flex items-stretch min-h-[44px] rounded-lg border bg-surface overflow-hidden transition-colors focus-within:ring-[3px] ${
          showError || showRequiredError
            ? 'border-danger focus-within:border-danger focus-within:ring-danger/15'
            : validation.valid
              ? 'border-success focus-within:border-success focus-within:ring-success/15'
              : 'border-border-strong hover:border-ink-muted/70 focus-within:border-primary focus-within:ring-primary/20'
        }`}
      >
        <span className="inline-flex items-center px-3 bg-subtle border-r border-border text-xs font-medium text-ink-secondary select-none ps-code shrink-0">
          +20
        </span>

        <input
          id={id}
          type="tel"
          inputMode="numeric"
          dir="ltr"
          required={required}
          maxLength={20}
          pattern="(\+?20|00?20)?0?1[0125][0-9]{8}"
          value={draft}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder={placeholder}
          aria-invalid={showError || showRequiredError || undefined}
          className={`flex-1 min-w-0 px-3 py-2 text-sm font-medium text-ink-primary bg-transparent placeholder:text-ink-muted placeholder:font-normal focus:outline-none ps-code ${inputClassName}`}
        />

        <span
          className={`inline-flex items-center gap-1 px-2.5 text-xs font-medium ps-num shrink-0 ${
            validation.valid
              ? 'text-success'
              : showError
                ? 'text-danger'
                : 'text-ink-muted'
          }`}
        >
          {validation.valid ? (
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          ) : (
            <span>{national10.length}/10</span>
          )}
        </span>
      </div>

      {(showError || showRequiredError) && (
        <p role="alert" className="text-xs font-medium text-danger flex items-center gap-1.5 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{locale === 'en' ? validation.errorEn : validation.errorAr}</span>
        </p>
      )}
    </div>
  );
};
