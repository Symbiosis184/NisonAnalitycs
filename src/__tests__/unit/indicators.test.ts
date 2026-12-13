import { describe, expect, it } from 'vitest';
import * as indicators from '../../utils/indicators';
import { sma } from '../../utils/indicators';

describe('SMA — единственный индикаторный расчёт книжного отчёта', () => {
  it('вычисляет среднее только после накопления полного периода', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([NaN, NaN, 2, 3, 4]);
  });

  it('поддерживает книжные периоды 10 и 65 без изменения данных', () => {
    const values = Array.from({ length: 65 }, (_, i) => i + 1);
    expect(sma(values, 10)[64]).toBe(60.5);
    expect(sma(values, 65)[64]).toBe(33);
  });

  it('не экспортирует RSI, MACD, ATR, EMA и трендовые эвристики', () => {
    expect(Object.keys(indicators)).toEqual(['sma']);
  });
});
