import { describe, it, expect } from 'vitest';
import { PatternDetector } from '../../utils/pattern_engine';
import { Candle } from '../../utils/candle';

const c = (o: number, h: number, l: number, cl: number, v = 100): Candle =>
  new Candle({ time: 1, open: o, high: h, low: l, close: cl, volume: v });

const CRYPTO = { market: 'crypto' as const };
const STOCKS = { market: 'stocks' as const };
const risingHistory = Array.from({ length: 6 }, (_, i) => {
  const open = 80 + i * 2;
  return c(open, open + 2.4, open - 0.3, open + 2);
});
const decliningHistory = Array.from({ length: 6 }, (_, i) => {
  const open = 130 - i * 2;
  return c(open, open + 0.3, open - 2.4, open - 2);
});

const sideBySide = [
  ...risingHistory,
  c(100, 105, 99.5, 104.5),
  c(106, 112, 105.5, 111.5),
  c(106, 112.2, 105.6, 111.7),
];
const tasuki = [
  ...risingHistory,
  c(100, 105, 99, 104.5),
  c(106, 112.5, 105.5, 112),
  c(111.5, 112, 104.8, 105.2),
];
const baby = [
  ...decliningHistory,
  c(110, 110.5, 105, 105.2), c(103, 103.5, 102.5, 103), c(104.5, 110, 104.2, 109.5),
];
const gapPlay = [
  ...risingHistory,
  c(92, 100.3, 91.8, 100), c(100, 108.3, 99.8, 108),
  c(108, 110, 107.8, 108.2), c(108.2, 109.8, 108, 108.4),
  c(108.3, 109.7, 108.1, 108.5), c(108.4, 109.9, 108.2, 108.6),
  c(108.5, 110, 108.3, 108.7),
  c(114, 119, 113.5, 118.5),
];

const cryptoSideBySideUp = [
  ...risingHistory,
  c(100, 105, 99.5, 104.5),
  c(104.5, 110, 104, 109.5),
  c(104.5, 110.2, 104.2, 109.7),
];
const cryptoSideBySideDown = [
  ...decliningHistory,
  c(110, 110.5, 104, 104.5),
  c(103, 106, 102.5, 104),
  c(103, 106.2, 102.7, 104.2),
];
const cryptoTasukiUp = [
  ...risingHistory,
  c(100, 105, 99, 104.5),
  c(104.5, 110.5, 104, 110),
  c(110, 110.5, 105, 105.5),
];
const cryptoTasukiDown = [
  ...decliningHistory,
  c(110, 110.5, 105, 105.5),
  c(105.5, 106, 100, 100.5),
  c(100.5, 106, 100, 105),
];
const cryptoBabyBottom = [
  ...decliningHistory,
  c(110, 110.5, 105, 105.2),
  c(104, 106, 103, 104),
  c(104, 110, 103.8, 109.5),
];
const cryptoBabyTop = [
  ...risingHistory,
  c(100, 106, 99.5, 105.8),
  c(106, 108, 104, 106),
  c(106, 106.2, 100, 100.5),
];
const cryptoGapPlayUp = [
  ...risingHistory,
  c(92, 100.3, 91.8, 100), c(100, 108.3, 99.8, 108),
  c(108, 110, 107.8, 108.2), c(108.2, 109.8, 108, 108.4),
  c(108.3, 109.7, 108.1, 108.5), c(108.4, 109.9, 108.2, 108.6),
  c(108.5, 110, 108.3, 108.7),
  c(108.7, 115, 108.6, 114.5),
];
const cryptoGapPlayDown = [
  ...decliningHistory,
  c(120, 120.3, 112, 112), c(112, 112.3, 104, 104),
  c(104, 105, 102.8, 103.7), c(103.7, 104.6, 102.2, 103),
  c(103, 104.2, 101.8, 103.4), c(103.4, 104.1, 102.4, 103.1),
  c(103.1, 104, 102.3, 103.5),
  c(103.5, 104, 96, 96.5),
];
const cryptoTwoCrows = [
  ...risingHistory,
  c(100, 106, 99, 105.5),
  c(105.5, 106, 104.8, 105.3),
  c(105.4, 105.6, 102.8, 103),
];

describe('Книжные гэповые модели на акциях', () => {
  it('исходные гэповые фикстуры продолжают распознаваться', () => {
    expect(PatternDetector.isGappingSideBySide(sideBySide, STOCKS).found).toBe(true);
    expect(PatternDetector.isAbandonedBaby(baby, STOCKS).found).toBe(true);
    expect(PatternDetector.isGappingPlay(gapPlay, STOCKS).found).toBe(true);
    expect(PatternDetector.isTasuki(tasuki, STOCKS).found).toBe(true);
  });
});

describe('Непрерывные аналоги всех ранее stock-only моделей на крипте', () => {
  it('смежные белые свечи работают в обоих направлениях без разрыва диапазонов', () => {
    expect(PatternDetector.isGappingSideBySide(cryptoSideBySideUp).found).toBe(true);
    expect(PatternDetector.isGappingSideBySide(cryptoSideBySideUp, CRYPTO).name)
      .toBe('ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(PatternDetector.isGappingSideBySide(cryptoSideBySideDown, CRYPTO).name)
      .toBe('ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (ВНИЗ) (НЕПРЕРЫВНЫЙ АНАЛОГ)');
  });

  it('тасуки работают как откат внутри продолжения без окна', () => {
    expect(PatternDetector.isTasuki(cryptoTasukiUp, CRYPTO).name)
      .toBe('ТАСУКИ ВОСХОДЯЩЕГО ГЭПА (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(PatternDetector.isTasuki(cryptoTasukiDown, CRYPTO).name)
      .toBe('ТАСУКИ НИСХОДЯЩЕГО ГЭПА (НЕПРЕРЫВНЫЙ АНАЛОГ)');
  });

  it('покинутый младенец требует экстремум дожи и перекрытие её диапазона', () => {
    expect(PatternDetector.isAbandonedBaby(cryptoBabyBottom, CRYPTO).name)
      .toBe('ПОКИНУТЫЙ МЛАДЕНЕЦ (НИЗ) (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(PatternDetector.isAbandonedBaby(cryptoBabyTop, CRYPTO).name)
      .toBe('ПОКИНУТЫЙ МЛАДЕНЕЦ (ВЕРХ) (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    const withoutNewLow = [
      ...decliningHistory,
      cryptoBabyBottom[cryptoBabyBottom.length - 3],
      c(106, 107, 105.5, 106.05),
      cryptoBabyBottom[cryptoBabyBottom.length - 1],
    ];
    expect(PatternDetector.isAbandonedBaby(withoutNewLow, CRYPTO).found).toBe(false);
    expect(PatternDetector.isAbandonedBaby(cryptoBabyBottom.slice(-3), CRYPTO).found).toBe(false);
  });

  it('гэп на экстремумах заменяется закрытием за консолидацией', () => {
    expect(PatternDetector.isGappingPlay(cryptoGapPlayUp, CRYPTO).name)
      .toBe('ГЭП НА МАКСИМУМАХ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    expect(PatternDetector.isGappingPlay(cryptoGapPlayDown, CRYPTO).name)
      .toBe('ГЭП НА МИНИМУМАХ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
    const inside = [...cryptoGapPlayUp.slice(0, -1), c(108.7, 110.2, 108.4, 109.5)];
    expect(PatternDetector.isGappingPlay(inside, CRYPTO).found).toBe(false);
  });

  it('две вороны допускают непрерывные открытия внутри предыдущих тел', () => {
    expect(PatternDetector.isTwoCrows(cryptoTwoCrows, CRYPTO).name)
      .toBe('ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ (НЕПРЕРЫВНЫЙ АНАЛОГ)');
  });

  it('контратака сохраняет встречный цвет и общее закрытие без гэпа', () => {
    const down = [c(112, 113, 110, 111), c(111, 111.5, 108, 108.5), c(108.5, 109, 105, 105.5), c(105.5, 106, 102, 102.5)];
    const bullish = PatternDetector.isCounterattack(
      c(102.5, 103, 96, 96.5), c(93.5, 97, 93, 96.5), down, CRYPTO,
    );
    expect(bullish.name).toBe('КОНТРАТАКА (БЫЧЬЯ)');

    const up = [c(90, 91, 89, 90.5), c(90.5, 93, 90, 92.5), c(92.5, 95, 92, 94.5), c(94.5, 97, 94, 96.5)];
    const bearish = PatternDetector.isCounterattack(
      c(96.5, 103, 96, 102.5), c(106.5, 107, 102, 102.5), up, CRYPTO,
    );
    expect(bearish.name).toBe('КОНТРАТАКА (МЕДВЕЖЬЯ)');
  });

  it('вызов для акций не изменяет непрерывный режим следующего crypto-вызова', () => {
    expect(PatternDetector.isGappingSideBySide(sideBySide, STOCKS).found).toBe(true);
    expect(PatternDetector.isGappingSideBySide(cryptoSideBySideUp, CRYPTO).found).toBe(true);
    expect(PatternDetector.isGappingSideBySide(cryptoSideBySideUp).found).toBe(true);
  });
});
