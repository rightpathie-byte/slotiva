/**
 * "380501234567" → "+380501234567"; anything that cannot be a phone → null. E.164: 7–15 digits, never a leading zero;
 * Ukrainian numbers always have 12, so a forgotten digit is caught.
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw.replace(/[\s()+-]/g, "");
  // Ukrainian numbers are often typed the local way: 067 123 45 67 → +380671234567.
  if (!raw.includes("+") && /^0\d{9}$/.test(digits)) digits = `38${digits}`;
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
  if (digits.startsWith("380") && digits.length !== 12) return null;
  return `+${digits}`;
}
