// Завершённая формация на последней закрытой свече появляется сразу; отдельное
// pending применяется только к моделям с обязательным книжным подтверждением.
// Завершённая направленная модель получает стрелку без универсальной реакции.
import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { detectPatterns } from '../../utils/patterns';

const mk = (t: number, o: number, h: number, l: number, c: number, v = 100): Candle =>
  new Candle({ time: t, open: o, high: h, low: l, close: c, volume: v });

describe('последняя закрытая свеча проверяется без задержки', () => {
  it('завершённый молот на последнем баре возвращается сразу как confirmed', () => {
    const candles: Candle[] = [];
    // нисходящий дрейф к зоне ~95 с отскоками (формируем зону поддержки)
    for (let i = 0; i < 60; i++) {
      const base = 120 - i * 0.4;
      candles.push(mk(i, base + 0.2, base + 0.8, base - 0.8, base - 0.3));
      if (i % 12 === 5) candles.push(mk(i + 1000, base - 0.3, base + 1.2, base - 1.0, base + 0.9));
    }
    // последний бар — чистый молот у поддержки: малое тело В ВЕРХНЕЙ части диапазона,
    // длинная нижняя тень, закрытие на уровне предыдущих тел (96.4→96.6, low 93.5)
    candles.push(mk(9999, 96.4, 96.7, 93.5, 96.6, 220));
    const pats = detectPatterns(candles, 'D');
    const lastIdx = candles.length - 1;
    const hammer = pats.find(p => p.candleIndex === lastIdx && p.name.startsWith('МОЛОТ'));
    expect(hammer).toBeDefined();
    expect(hammer?.status).toBe('confirmed');
    expect(hammer?.confirmationIndex).toBe(lastIdx);
    expect(hammer?.priceConfirmed).toBe(true);
    expect(hammer?.priceDirection).toBe('bullish');
  });
});
