import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';

// ЗГ, гл. 2; ЯС, гл. 6: длина тела определяется относительно уже закрытой
// предыстории. Процент диапазона сам по себе не делает свечу длинной.
const c = (time: number, open: number, high: number, low: number, close: number) =>
  new Candle({ time, open, high, low, close, volume: 100 });

describe('C4: относительная длина тела в поясах и контратаке', () => {
  // Нисходящий контекст для бычьего пояса: 20 баров со спадающими закрытиями.
  const decline: Candle[] = [];
  for (let i = 0; i < 20; i++) {
    const top = 300 - i * 5;
    decline.push(c(i, top, top + 1, top - 9, top - 10)); // чёрные, тело 10
  }

  it('бычий пояс требует длинное относительно предыстории тело без нижней тени', () => {
    const c1 = decline[decline.length - 1];
    expect(PatternDetector.isBullishBelt(
      c1, c(21, 190, 202, 190, 201), decline,
    ).found).toBe(true);
    expect(PatternDetector.isBullishBelt(
      c1, c(21, 190, 200, 190, 197), decline,
    ).found).toBe(false);
    expect(PatternDetector.isBullishBelt(
      c1, c(21, 190, 202, 189, 201), decline,
    ).found).toBe(false);
  });

  it('медвежий пояс зеркально требует длинное тело без верхней тени', () => {
    const rally: Candle[] = [];
    for (let i = 0; i < 20; i++) {
      const bot = 100 + i * 5;
      rally.push(c(i, bot, bot + 10, bot + 1, bot + 10));
    }
    const c1 = rally[rally.length - 1];
    expect(PatternDetector.isBearishBelt(c1, c(21, 205, 205, 193, 194), rally).found).toBe(true);
    expect(PatternDetector.isBearishBelt(c1, c(21, 205, 206, 193, 194), rally).found).toBe(false);
    expect(PatternDetector.isBearishBelt(c1, c(21, 205, 205, 195, 198), rally).found).toBe(false);
  });

  it('контратака сохраняет два длинных встречных тела и общее закрытие', () => {
    const c1 = c(21, 200, 201, 188, 189);
    const c2 = c(22, 178, 190, 177, 189);
    expect(PatternDetector.isCounterattack(c1, c2, decline, { market: 'stocks' }))
      .toMatchObject({ found: true, name: 'КОНТРАТАКА (БЫЧЬЯ)' });
    expect(PatternDetector.isCounterattack(c1, c(22, 184, 190, 183, 189), decline, { market: 'stocks' }).found)
      .toBe(false);
    expect(PatternDetector.isCounterattack(c1, c2, decline, { market: 'crypto' }).found).toBe(true);
  });
});
