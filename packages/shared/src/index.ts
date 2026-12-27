export const APP_NAME = "MenuGo" as const;
export const PLATFORM_CURRENCY = "SYP" as const;
export const PLATFORM_CURRENCY_LABEL = "ل.س" as const;
export const PLATFORM_CURRENCY_NAME = "الليرة السورية" as const;

/**
 * Monetary values are whole Syrian pounds (SYP), never minor/fractional units.
 * JavaScript numbers are limited to safe integers so displayed and submitted
 * values cannot silently lose precision when PostgreSQL BIGINT values cross JSON.
 */
export type SyrianPoundAmount = number;

export const MAX_SAFE_SYP_AMOUNT = Number.MAX_SAFE_INTEGER;

/** True only for finite, whole amounts that JavaScript can represent exactly. */
export function isWholeSypAmount(value: unknown): value is SyrianPoundAmount {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/**
 * Parse a user-entered amount without rounding or accepting decimal notation.
 * Arabic-Indic and Eastern Arabic-Indic digits are normalized for convenience.
 * Returns null for blanks, fractions, invalid values, and unsafe integers.
 */
export function parseSypAmount(
  raw: string | number,
  options: { allowNegative?: boolean } = {},
): SyrianPoundAmount | null {
  if (typeof raw === "number") {
    if (!isWholeSypAmount(raw)) return null;
    if (!options.allowNegative && raw < 0) return null;
    return raw;
  }

  const normalized = raw
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));

  if (!normalized || !/^-?\d+$/.test(normalized)) return null;

  const amount = Number(normalized);
  if (!isWholeSypAmount(amount)) return null;
  if (!options.allowNegative && amount < 0) return null;
  return amount;
}

/** Format a validated whole-SYP amount; fractions are rejected, never rounded. */
export function formatSyp(amount: SyrianPoundAmount): string {
  if (!isWholeSypAmount(amount)) {
    throw new RangeError("SYP amounts must be safe whole Syrian-pound integers.");
  }
  return `${new Intl.NumberFormat("ar-SY-u-nu-latn", { maximumFractionDigits: 0, useGrouping: false }).format(amount)} ${PLATFORM_CURRENCY_LABEL}`;
}


/**
 * Normalize Arabic-Indic and Eastern Arabic-Indic numerals to ASCII digits.
 * Use at input boundaries so phone numbers and numeric values are stored consistently.
 */
export function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

export type { Database } from './database.types';
