/**
 * Pure Egyptian mobile phone normalization & validation shared across API and Web.
 * After the fixed `+20` country prefix, valid Egyptian mobile numbers have EXACTLY 10 digits:
 *   10xxxxxxxx (Vodafone), 11xxxxxxxx (Etisalat/e&), 12xxxxxxxx (Orange), 15xxxxxxxx (WE)
 */
export const EGYPT_MOBILE_NATIONAL_REGEX = /^1[0125]\d{8}$/;

export function extractEgyptianNational10(raw: string): string {
  let digits = (raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('0020')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('20') && digits.length > 10) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

export interface EgyptianMobileValidation {
  valid: boolean;
  national10: string;
  local11: string;
  e164: string;
  whatsapp: string;
  isPrefixInvalid: boolean;
  errorAr?: string;
  errorEn?: string;
}

export function validateEgyptianMobile(raw: string): EgyptianMobileValidation {
  const national10 = extractEgyptianNational10(raw);
  const local11 = national10 ? `0${national10}` : '';
  const e164 = national10 ? `+20${national10}` : '';
  const whatsapp = national10 ? `20${national10}` : '';

  if (national10.length === 0) {
    return {
      valid: false,
      national10,
      local11,
      e164,
      whatsapp,
      isPrefixInvalid: false,
      errorAr: 'من فضلك أدخل رقم موبايل مصري (10 أرقام بعد +20).',
      errorEn: 'Please enter an Egyptian mobile number (10 digits after +20).',
    };
  }

  // Flag immediately while typing if prefix cannot possibly match a valid Egyptian mobile network
  const firstInvalid = national10[0] !== '1';
  const secondInvalid =
    national10.length >= 2 && !['0', '1', '2', '5'].includes(national10[1]);
  const isPrefixInvalid = firstInvalid || secondInvalid;

  if (isPrefixInvalid) {
    return {
      valid: false,
      national10,
      local11,
      e164,
      whatsapp,
      isPrefixInvalid: true,
      errorAr: 'الرقم ده مش رقم موبايل مصري صحيح (لازم يبدأ بـ 10 أو 11 أو 12 أو 15 بعد +20).',
      errorEn: 'Not a valid Egyptian mobile number (must start with 10, 11, 12, or 15 after +20).',
    };
  }

  if (!EGYPT_MOBILE_NATIONAL_REGEX.test(national10)) {
    return {
      valid: false,
      national10,
      local11,
      e164,
      whatsapp,
      isPrefixInvalid: false,
      errorAr: 'رقم الموبايل المصري لازم يكون 10 أرقام بعد +20.',
      errorEn: 'Egyptian mobile number must be 10 digits after +20.',
    };
  }

  return {
    valid: true,
    national10,
    local11,
    e164,
    whatsapp,
    isPrefixInvalid: false,
  };
}
