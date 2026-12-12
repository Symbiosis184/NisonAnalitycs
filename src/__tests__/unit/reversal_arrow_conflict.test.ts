import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { detectPatterns } from '../../utils/patterns';

const c = (o: number, h: number, l: number, cl: number) =>
  new Candle({ time: 0, open: o, high: h, low: l, close: cl, volume: 100 });

function majorTrendWithRecentPullback(direction: 'up' | 'down'): Candle[] {
  const candles: Candle[] = [];
  for (let i = 0; i < 20; i++) {
    const close = direction === 'up' ? 80 + i : 120 - i;
    candles.push(c(close - 0.4, close + 0.5, close - 0.9, close));
  }
  if (direction === 'up') {
    candles.push(
      c(99.6, 100.5, 99.1, 100),
      c(100, 101, 99.8, 100.5),
      c(100.5, 101.2, 100.1, 101),
      c(101, 101.2, 98.8, 99),
      c(99, 99.2, 96.8, 97),
    );
  } else {
    candles.push(
      c(101.4, 102, 100.8, 101),
      c(101, 101.2, 99.5, 100),
      c(100, 100.2, 98.5, 99),
      c(99, 100.5, 98.8, 100),
      c(100, 102.5, 99.8, 102),
    );
  }
  return candles;
}

// Одна и та же геометрия малого тела с длинной нижней тенью. По Нисону её
// название и направление определяются предшествующим движением, а не самой свечой.
const shadowCandle = () => c(102, 102.2, 97, 101.7);

function confirmedDirections(candles: Candle[]) {
  return detectPatterns(candles, 'D', { market: 'stocks' })
    .filter(p => p.priceConfirmed && p.priceDirection)
    .map(p => p.priceDirection);
}

describe('Книжный контекст молота и модельно-специфическое подтверждение повешенного', () => {
  it('завершённый молот не отменяется последующим подтверждением повешенного', () => {
    const candles = [
      ...majorTrendWithRecentPullback('up'),
      shadowCandle(),
      c(101.7, 102, 96, 96.5),
    ];
    const shadowIndex = candles.length - 2;
    const patterns = detectPatterns(candles, 'D', { market: 'stocks' });
    const hammer = patterns.find(p => p.name.startsWith('МОЛОТ'));
    const hangingMan = patterns.find(p => p.name.startsWith('ПОВЕШЕННЫЙ'));

    expect(hammer?.priceDirection).toBe('bullish');
    expect(hammer?.confirmationIndex).toBe(shadowIndex);
    expect(hangingMan?.priceDirection).toBe('bearish');
    expect(hangingMan?.confirmationIndex).toBe(candles.length - 1);
    expect(confirmedDirections(candles)).toContain('bullish');
    expect(confirmedDirections(candles)).toContain('bearish');
  });

  it('бычье закрытие подтверждает молот, но не медвежий повешенный', () => {
    const candles = [
      ...majorTrendWithRecentPullback('down'),
      shadowCandle(),
      c(102, 103, 98, 103),
    ];

    expect(confirmedDirections(candles)).toContain('bullish');
    expect(confirmedDirections(candles)).not.toContain('bearish');
  });
});
