const WORD_TO_DIGIT: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  to: '2',
  too: '2',
  three: '3',
  four: '4',
  for: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  ate: '8',
  nine: '9',
};

export function normalizeSpokenName(raw: string): string {
  let cleaned = raw.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/^(?:my\s+name\s+is|i\s+am|i'm|this\s+is|call\s+me)\s+/i, '');
  cleaned = cleaned.replace(/[.,!?]+$/g, '').trim();
  if (!cleaned) return '';

  return cleaned
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function extractSpokenDigits(raw: string): string {
  const normalized = raw.toLowerCase().replace(/[,.-]/g, ' ');
  const tokens = normalized.split(/\s+/).filter(Boolean);
  let digits = '';
  let multiplier = 1;

  for (const token of tokens) {
    if (token === 'double') {
      multiplier = 2;
      continue;
    }
    if (token === 'triple') {
      multiplier = 3;
      continue;
    }
    if (token === 'plus') {
      multiplier = 1;
      continue;
    }

    if (token in WORD_TO_DIGIT) {
      digits += WORD_TO_DIGIT[token].repeat(multiplier);
      multiplier = 1;
      continue;
    }

    const numericChars = token.replace(/\D/g, '');
    if (numericChars) {
      if (numericChars.length === 1 && multiplier > 1) {
        digits += numericChars.repeat(multiplier);
      } else {
        digits += numericChars;
      }
      multiplier = 1;
    } else {
      multiplier = 1;
    }
  }

  return digits;
}

export interface NormalizedPhoneResult {
  e164: string;
  digitsOnly: string;
  isValid: boolean;
  reason?: string;
}

export function getDefaultCountryCode(): string {
  const configured = import.meta.env.VITE_DEFAULT_COUNTRY_CODE as string | undefined;
  if (configured && /^\+[1-9]\d{0,3}$/.test(configured.trim())) {
    return configured.trim();
  }
  return '+91';
}

export function normalizePhoneNumber(
  raw: string,
  defaultCountryCode = getDefaultCountryCode(),
): NormalizedPhoneResult {
  const trimmed = raw.trim();
  const hasExplicitPlus = /^\s*(?:\+|plus\b)/i.test(trimmed) || /^\s*00/.test(trimmed);
  let digits = extractSpokenDigits(trimmed);

  if (trimmed.startsWith('00') && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (!digits) {
    return {
      e164: '',
      digitsOnly: '',
      isValid: false,
      reason: 'No digits were detected in the phone number.',
    };
  }

  let e164 = '';
  if (hasExplicitPlus) {
    e164 = `+${digits}`;
  } else if (digits.length === 11 && digits.startsWith('0')) {
    e164 = `${defaultCountryCode}${digits.slice(1)}`;
  } else if (digits.length === 10) {
    e164 = `${defaultCountryCode}${digits}`;
  } else if (digits.length > 10 && digits.length <= 15) {
    e164 = `+${digits}`;
  } else {
    e164 = `${defaultCountryCode}${digits}`;
  }

  const finalDigits = e164.slice(1);
  const isValid = /^\+[1-9]\d{9,14}$/.test(e164);

  return {
    e164,
    digitsOnly: finalDigits,
    isValid,
    reason: isValid ? undefined : 'Please provide a valid 10-digit mobile number or include your country code.',
  };
}

export function formatPhoneDigitByDigit(e164: string): string {
  if (!e164) return '';
  const withoutPlus = e164.startsWith('+') ? e164.slice(1) : e164;
  const spaced = withoutPlus.split('').join(' ');
  return e164.startsWith('+') ? `plus ${spaced}` : spaced;
}

export function normalizeOtpCode(raw: string): string | null {
  const digits = extractSpokenDigits(raw);
  if (digits.length !== 6) {
    return null;
  }
  return digits;
}

export function formatOtpDigitByDigit(code: string): string {
  return code.split('').join(' ');
}
