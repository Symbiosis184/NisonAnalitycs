import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector, type PatternContext } from '../../utils/pattern_engine';
import { patternDirection, scanPatternCandidates } from '../../utils/pattern_scanner';

const STOCKS: PatternContext = { market: 'stocks' };
const CRYPTO: PatternContext = { market: 'crypto' };
const c = (open: number, high: number, low: number, close: number, time = 0): Candle =>
  new Candle({ time, open, high, low, close, volume: 100 });
const zig = (n: number, start: number, step: number, up: boolean): Candle[] => {
  const out: Candle[] = [];
  let close = start;
  for (let i = 0; i < n; i++) {
    const impulse = i % 6 < 4 ? 1 : -0.7;
    close += (up ? 1 : -1) * step * impulse;
    out.push(c(close + (up ? -0.5 : 0.5), close + 1, close - 1, close, 1000 + i));
  }
  return out;
};

describe('рыночная геометрия завесы, просвета и семьи шеи', () => {
  const up = zig(24, 100, 3, true);
  const down = zig(24, 200, 3, false);

  it('завеса на акциях допускает открытие выше close, а не только выше high', () => {
    const first = c(100, 111, 99.5, 110);
    const second = c(110.5, 112, 101, 102);
    expect(PatternDetector.isDarkCloudCover(first, second, up, STOCKS).found).toBe(true);
    expect(PatternDetector.isDarkCloudCover(first, second, up, CRYPTO).found).toBe(true);
    expect(PatternDetector.isDarkCloudCover(first, c(111.5, 112, 101, 102), up, STOCKS).found).toBe(true);
    expect(PatternDetector.isDarkCloudCover(first, c(110, 112, 101, 102), up, STOCKS).found).toBe(false);
  });

  it('просвет на акциях требует открытие ниже предыдущего минимума', () => {
    const first = c(110, 110.5, 99, 100);
    expect(PatternDetector.isPiercingPattern(first, c(100, 109, 99.5, 108), down, STOCKS).found).toBe(false);
    expect(PatternDetector.isPiercingPattern(first, c(100, 109, 99.5, 108), down, CRYPTO).found).toBe(true);
    expect(PatternDetector.isPiercingPattern(first, c(98.5, 109, 98, 108), down, STOCKS).found).toBe(true);
  });

  it('семья шеи на акциях не принимает непрерывное открытие по закрытию', () => {
    const black = c(140, 140.5, 130, 130.5);
    const white = c(130.5, 130.9, 130.4, 130.8);
    expect(PatternDetector.isNeckFamily(black, white, down, STOCKS).found).toBe(false);
    expect(PatternDetector.isNeckFamily(black, white, down, CRYPTO).found).toBe(true);
    expect(PatternDetector.isNeckFamily(black, c(130.2, 130.9, 130.1, 130.8), down, STOCKS).found).toBe(true);
  });

  it('поглощение на акциях принимает равенство open второй и close первой', () => {
    expect(PatternDetector.isBullishEngulfing(c(102, 102.5, 99, 100), c(100, 104, 99, 103), down, STOCKS).found).toBe(true);
    expect(PatternDetector.isBearishEngulfing(c(100, 103, 99.5, 102), c(102, 102.5, 98, 99), up, STOCKS).found).toBe(true);
  });
});

describe('книжные окна и явно маркированные непрерывные аналоги', () => {
  const morning = [
    c(118, 118.5, 115, 115.5), c(115.5, 116, 112, 112.5), c(112.5, 113, 109, 109.5),
    c(109.5, 110, 106, 106.5), c(106.5, 107, 103, 103.5), c(103.5, 104, 100, 100.5),
    c(100.5, 101, 97, 97.5), c(97.5, 98, 94, 94.5), c(94.5, 95, 91, 91.5),
    c(91.5, 92, 88, 88.5), c(88.5, 99, 88, 98.5), c(98.5, 99, 88.5, 89),
    c(89.2, 89.5, 88.5, 88.8), c(88.5, 98, 88.1, 97),
  ];

  it('утренняя звезда на акциях требует разделения тел, криптоаналог обозначен отдельно', () => {
    expect(PatternDetector.isMorningStar(morning, STOCKS).found).toBe(false);
    const crypto = PatternDetector.isMorningStar(morning, CRYPTO);
    expect(crypto.found).toBe(true);
    expect(crypto.name).toContain('(НЕПРЕРЫВНЫЙ АНАЛОГ)');
    const gapped = morning.map((bar, i) => i === morning.length - 2 ? c(88.2, 88.5, 87.5, 88.1) : bar);
    expect(PatternDetector.isMorningStar(gapped, STOCKS).found).toBe(true);
    expect(scanPatternCandidates(morning, { context: STOCKS }).some(p => p.name.startsWith('УТРЕННЯЯ'))).toBe(false);
    expect(scanPatternCandidates(morning, { context: CRYPTO }).some(p => p.name.includes('НЕПРЕРЫВНЫЙ АНАЛОГ'))).toBe(true);
  });

  it('оконные модели на крипте не выдаются за буквальное книжное окно', () => {
    const result = PatternDetector.isGappingDoji(c(100, 111, 99, 110), c(112, 113, 111.5, 112), zig(24, 80, 2, true), CRYPTO);
    expect(result).toMatchObject({ found: true, formationSize: 2 });
    expect(result.name).toContain('НЕПРЕРЫВНЫЙ АНАЛОГ');
  });

  it('удержание на татами допускает завершение открытием выше последней тени', () => {
    const history = zig(24, 80, 2, true);
    const base = history[history.length - 1].close;
    const candles = [
      ...history,
      c(base, base + 10.2, base - 0.2, base + 10),
      c(base + 9.8, base + 10, base + 9.3, base + 9.5),
      c(base + 9.4, base + 9.6, base + 8.9, base + 9.1),
      c(base + 9.7, base + 10.1, base + 9.55, base + 9.8),
    ];
    expect(PatternDetector.isMatHold(candles, CRYPTO).found).toBe(true);
    expect(PatternDetector.isMatHold(candles, STOCKS).found).toBe(false);
    const gapped = candles.map((bar, i) => i === candles.length - 3 ? c(base + 10.15, base + 10.2, base + 9.9, base + 10.05) : bar);
    expect(PatternDetector.isMatHold(gapped, STOCKS).name).toContain('ГЭП ВВЕРХ');
  });
});


describe('Непрерывные аналоги скатившейся звезды и трёх звёзд', () => {
  it('скатившаяся звезда сохраняет оба нисходящих перехода, но не требует окна на крипте', () => {
    const bars = [
      ...zig(24, 80, 2, true),
      c(100, 111, 99, 110),
      c(100, 102, 98, 100),
      c(100, 101, 89, 90),
    ];
    expect(PatternDetector.isCollapsingDojiStar(bars, STOCKS).found).toBe(false);
    expect(PatternDetector.isCollapsingDojiStar(bars, CRYPTO).name)
      .toBe('СКАТИВШАЯСЯ ЗВЕЗДА ДОЖИ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    const risingThird = bars.map((bar, index) => index === bars.length - 1 ? c(100, 102, 99, 101) : bar);
    expect(PatternDetector.isCollapsingDojiStar(risingThird, CRYPTO).found).toBe(false);
  });

  it('три звезды зеркальны, а общая граница тела обозначена как криптоаналог', () => {
    const top = [...zig(24, 80, 2, true), c(110, 112, 109, 110), c(110, 111, 108, 110), c(110, 112, 109, 110)];
    expect(PatternDetector.isTriStar(top, STOCKS).found).toBe(false);
    const detectedTop = PatternDetector.isTriStar(top, CRYPTO);
    expect(detectedTop.name).toBe('ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(patternDirection(detectedTop.name)).toBe('short');

    const bottom = [...zig(24, 200, 2, false), c(90, 92, 89, 90), c(90, 91, 88, 90), c(90, 92, 89, 90)];
    const detectedBottom = PatternDetector.isTriStar(bottom, CRYPTO);
    expect(detectedBottom.name).toBe('ТРИ ЗВЕЗДЫ В ОСНОВАНИИ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(patternDirection(detectedBottom.name)).toBe('long');
    const withoutStar = [...top.slice(0, -2), c(109, 111, 108, 109), top[top.length - 1]];
    expect(PatternDetector.isTriStar(withoutStar, CRYPTO).found).toBe(false);
  });
});
