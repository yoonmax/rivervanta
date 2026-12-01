import { SUIT_SYMBOLS, type Card } from '@rivervanta/shared';

export const pct = (v: number, digits = 1): string => `${(v * 100).toFixed(digits)}%`;
export const ms = (v: number | null | undefined): string =>
  v == null ? '—' : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;
export const cardLabel = (c: Card): string =>
  `${c.rank === 'T' ? '10' : c.rank}${SUIT_SYMBOLS[c.suit]}`;
export const chips = (v: number): string =>
  Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
export const dateTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function downloadText(filename: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
