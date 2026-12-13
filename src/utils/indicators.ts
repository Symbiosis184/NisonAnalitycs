/** Простая скользящая средняя; в отчёте используются SMA10 и SMA65 (ЯС, гл. 13). */
export function sma(values: number[], period: number): number[] {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError('Период SMA должен быть положительным целым числом');
  }
  const result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      result.push(NaN);
    } else {
      const sum = values.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0);
      result.push(sum / period);
    }
  }
  return result;
}
