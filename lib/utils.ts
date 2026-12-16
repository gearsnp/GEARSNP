import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')           // Replace spaces with -
    .replace(/[^\w\-]+/g, '')       // Remove all non-word chars
    .replace(/\-\-+/g, '-')         // Replace multiple - with single -
    .replace(/^-+/, '')             // Trim - from start of text
    .replace(/-+$/, '');            // Trim - from end of text
}

export function formatNepaliCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return 'Nrs. 0';
  return `Nrs. ${amount.toLocaleString('en-NP')}`;
}

export function parseNepaliCurrency(formatted: string): number {
  return parseFloat(formatted.replace(/[^0-9.]/g, ''));
}

/**
 * Normalizes customer-entered promo codes for an exact match.
 * Codes are stored uppercase; returns null for anything outside A-Z, 0-9, "-" and "_"
 * so input can never act as a wildcard pattern.
 */
export function normalizePromoCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9_-]{1,50}$/.test(code) ? code : null;
}
