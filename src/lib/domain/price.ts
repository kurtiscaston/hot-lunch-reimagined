/** Largest price the form accepts: $9999.99. */
export const MAX_PRICE_CENTS = 999_999;

const PRICE = /^(\d{1,4})(?:\.(\d{1,2}))?$/;

export type PriceParse =
  | { ok: true; cents: number }
  | { ok: false; reason: "invalid" };

/**
 * Dollars and cents to an integer number of cents.
 * The fraction is padded and added. It is never multiplied as a float,
 * so "8.10" is 810 and not 810.0000000000001.
 */
export function parsePriceCents(raw: string): PriceParse {
  const match = PRICE.exec(raw.trim());
  const dollarsText = match?.[1];
  if (!match || dollarsText === undefined) {
    return { ok: false, reason: "invalid" };
  }
  const dollars = Number(dollarsText);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = dollars * 100 + fraction;
  if (!isCents(cents)) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, cents };
}

export function isCents(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_PRICE_CENTS;
}

/** Editable dollars-and-cents field for a stored cent amount. */
export function formatCentsInput(cents: number): string {
  const dollars = Math.trunc(cents / 100);
  const fraction = Math.abs(cents % 100);
  return `${dollars}.${String(fraction).padStart(2, "0")}`;
}
