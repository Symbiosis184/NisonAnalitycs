import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { detectPatterns } from '../../utils/patterns';

const c = (o: number, h: number, l: number, cl: number) =>
  new Candle({ time: 0, open: o, high: h, low: l, close: cl, volume: 100 });

function decline(): Candle[] {
  return Array.from({ length: 12 }, (_, i) => {
    const close = 140 - i * 3;
    return c(close + 1, close + 1.5, close - 1.5, close);
  });
}

const engulfing = [
  ...decline(),
  c(108, 108.3, 105.7, 106),
  c(105.5, 110, 105, 109.5),
];

function bullishEngulfing(candles: Candle[]) {
  return detectPatterns(candles, 'D', { market: 'stocks' })
    .find(p => p.name.startsWith('БЫЧЬЕ ПОГЛОЩЕНИЕ'));
}

describe('Стрелка завершённой модели не ждёт универсальной ценовой реакции', () => {
  it('завершённое поглощение получает бычью стрелку на собственном последнем баре', () => {
    const result = bullishEngulfing(engulfing);

    expect(result?.status).toBe('confirmed');
    expect(result?.confirmed).toBe(true);
    expect(result?.confirmationIndex).toBe(engulfing.length - 1);
    expect(result?.priceConfirmed).toBe(true);
    expect(result?.priceDirection).toBe('bullish');
  });

  it('обратная реакция не отменяет завершённую модель и не переносит её стрелку', () => {
    const result = bullishEngulfing([
      ...engulfing,
      c(109, 109.8, 106, 107),
    ]);

    expect(result?.status).toBe('confirmed');
    expect(result?.priceConfirmed).toBe(true);
    expect(result?.priceDirection).toBe('bullish');
    expect(result?.confirmationIndex).toBe(engulfing.length - 1);
  });

  it('закрытие выше формации не является обязательным и не переносит время завершения', () => {
    const result = bullishEngulfing([
      ...engulfing,
      c(109.5, 111.5, 109, 111),
    ]);

    expect(result?.status).toBe('confirmed');
    expect(result?.priceConfirmed).toBe(true);
    expect(result?.priceDirection).toBe('bullish');
    expect(result?.confirmationIndex).toBe(engulfing.length - 1);
  });
});
