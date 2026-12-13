const SYMBOL_RE = /^[A-Z0-9]{3,20}(?::STOCK)?$/;
const ALLOWED_TIMEFRAMES = new Set(['1m', '5m', '15m', '30m', '1H', '2H', '4H', '1D', 'D', '1W', 'W', '1M']);
const NUMERIC_TF_CANON: Record<string, string> = {
  '1': '1m', '3': '5m', '5': '5m', '15': '15m', '30': '30m',
  '60': '1H', '120': '2H', '240': '4H', '480': '1D',
};
export function assertValidSymbol(symbol: unknown): string {
  if (typeof symbol !== 'string') throw new Error('Invalid symbol: not a string');
  const normalized = symbol.trim().toUpperCase();
  if (!SYMBOL_RE.test(normalized)) throw new Error(`Invalid symbol: ${JSON.stringify(symbol).slice(0, 64)}`);
  return normalized;
}
export function isValidSymbol(symbol: unknown): boolean {
  return typeof symbol === 'string' && SYMBOL_RE.test(symbol.trim().toUpperCase());
}
export function isValidTimeframe(tf: unknown): tf is string {
  return typeof tf === 'string' && (ALLOWED_TIMEFRAMES.has(tf) || ALLOWED_TIMEFRAMES.has(NUMERIC_TF_CANON[tf] ?? ''));
}
export function clampNumber(value: unknown, min: number, max: number, fallbackOrMax: number = max): number {
  const fallback = arguments.length >= 4 ? fallbackOrMax : max;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
export function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}
