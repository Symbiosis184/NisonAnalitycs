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

function confirmedDirections(candles: Candle[], namePrefix?: string) {
  return detectPatterns(candles, 'D', { market: 'stocks' })
    .filter(p => (!namePrefix || p.name.startsWith(namePrefix)) && p.priceConfirmed && p.priceDirection)
    .map(p => p.priceDirection);
}

describe('Книжный контекст молота и модельно-специфическое подтверждение повешенного', () => {
  it('завершённый молот не отменяется последующей свечой, а повешенный подтверждается отдельно', () => {
    const bearishNext = c(101.7, 102, 96, 96.5);
    const downCandles = [...majorTrendWithRecentPullback('down'), shadowCandle(), bearishNext];
    const downPatterns = detectPatterns(downCandles, 'D', { market: 'stocks' });
    const hammer = downPatterns.find(p => p.name.startsWith('МОЛОТ'));
    expect(hammer?.priceDirection).toBe('bullish');
    expect(hammer?.confirmationIndex).toBe(downCandles.length - 2);
    expect(downPatterns.some(p => p.name.startsWith('ПОВЕШЕННЫЙ') && p.priceConfirmed)).toBe(false);

    const upCandles = [...majorTrendWithRecentPullback('up'), shadowCandle(), bearishNext];
    const upPatterns = detectPatterns(upCandles, 'D', { market: 'stocks' });
    const hangingMan = upPatterns.find(p => p.name.startsWith('ПОВЕШЕННЫЙ'));
    expect(hangingMan?.priceDirection).toBe('bearish');
    expect(hangingMan?.confirmationIndex).toBe(upCandles.length - 1);
    expect(upPatterns.some(p => p.name.startsWith('МОЛОТ') && p.priceConfirmed)).toBe(false);
  });

  it('бычье закрытие подтверждает молот, но не медвежий повешенный', () => {
    const candles = [
      ...majorTrendWithRecentPullback('down'),
      shadowCandle(),
      c(102, 103, 98, 103),
    ];

    expect(confirmedDirections(candles)).toContain('bullish');
    // Независимая дожи-стрекоза может дать своё предупреждение на локальном
    // подъёме; этот тест проверяет только отсутствие подтверждения повешенного.
    expect(confirmedDirections(candles, 'ПОВЕШЕННЫЙ')).not.toContain('bearish');
  });
});
