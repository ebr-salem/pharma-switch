import React, { useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { extractEgyptianNational10, validateEgyptianMobile } from '@pharma/shared-domain';
import type { Locale } from '../i18n/teamTranslations';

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

  const national10 = extractEgyptianNational10(value);
  const validation = validateEgyptianMobile(national10);

  const showError =
    national10.length > 0 &&
    (validation.isPrefixInvalid || (national10.length === 10 && !validation.valid) || (touched && !validation.valid));

  const showRequiredError = required && touched && national10.length === 0;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const nextNational = extractEgyptianNational10(raw);
    if (!nextNational) {
      onChange('');
      return;
    }
    if (emitFormat === 'e164') {
      onChange(`+20${nextNational}`);
    } else {
      onChange(`0${nextNational}`);
    }
  };

  return (
    <div className={`space-y-1 ${className}`}>
      <div
        dir="ltr"
        className={`flex items-stretch rounded-lg border bg-white overflow-hidden transition-colors focus-within:ring-2 ${
          showError || showRequiredError
            ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-100'
            : validation.valid
              ? 'border-emerald-500 focus-within:border-emerald-600 focus-within:ring-emerald-100'
              : 'border-ps-strong focus-within:border-brand-600 focus-within:ring-brand-600/20'
        }`}
      >
        {/* Fixed +20 Egyptian Country Prefix */}
        <span className="inline-flex items-center px-2.5 bg-ps-recessed border-r border-ps-border text-xs font-black text-ps-navy select-none ps-num shrink-0">
          +20
        </span>

        <input
          id={id}
          type="tel"
          inputMode="numeric"
          dir="ltr"
          required={required}
          maxLength={14} // Allows pasting +2010... or 010...; normalized & capped strictly to 10 digits in handler
          pattern="0?1[0125][0-9]{8}"
          value={national10}
          onChange={handleChange}
          onBlur={() => setTouched(true)}
          placeholder={placeholder}
          className={`flex-1 min-w-0 px-2.5 py-2 min-h-[42px] text-sm font-bold text-ps-navy bg-transparent focus:outline-none ps-num tracking-wide ${inputClassName}`}
        />

        {/* Compact live digit counter & valid checkmark */}
        <span
          className={`inline-flex items-center gap-1 px-2 text-[10px] font-extrabold ps-num shrink-0 ${
            validation.valid
              ? 'text-emerald-700'
              : showError
                ? 'text-red-600'
                : 'text-slate-400'
          }`}
        >
          {validation.valid ? (
            <CheckCircle2 className="w-3.5 h-3.5" />
          ) : (
            <span>{national10.length}/10</span>
          )}
        </span>
      </div>

      {(showError || showRequiredError) && (
        <p className="text-[11px] font-bold text-red-700 flex items-center gap-1 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{locale === 'en' ? validation.errorEn : validation.errorAr}</span>
        </p>
      )}
    </div>
  );
};
