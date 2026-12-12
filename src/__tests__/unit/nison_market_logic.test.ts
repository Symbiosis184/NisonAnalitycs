import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector, type PatternContext } from '../../utils/pattern_engine';
import { scanPatternCandidates } from '../../utils/pattern_scanner';

const { detectPatternsMock } = vi.hoisted(() => ({ detectPatternsMock: vi.fn((): any[] => []) }));
vi.mock('../../utils/patterns', () => ({ detectPatterns: detectPatternsMock }));

import { detectTrendStart } from '../../utils/trend_detection';

const STOCKS: PatternContext = { market: 'stocks' };
const CRYPTO: PatternContext = { market: 'crypto' };
const c = (open: number, high: number, low: number, close: number, time = 0): Candle =>
  new Candle({ time, open, high, low, close, volume: 100 });

const zig = (n: number, start: number, step: number, up: boolean): Candle[] => {
  const out: Candle[] = [];
  let close = start;
  for (let i = 0; i < n; i++) {
    const phase = i % 6;
    const impulse = phase < 4 ? 1 : -0.7;
    close += (up ? 1 : -1) * step * impulse;
    out.push(c(close, close + 1, close - 1, close, 1000 + i));
  }
  return out;
};

const warmup = () => Array.from({ length: 20 }, (_, i) => c(90, 91, 89, 90, i));

describe('Рыночная геометра завесы, просвета и семьи шеи', () => {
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
    const second = c(100, 109, 99.5, 108);
    expect(PatternDetector.isPiercingPattern(first, second, down, STOCKS).found).toBe(false);
    expect(PatternDetector.isPiercingPattern(first, second, down, CRYPTO).found).toBe(true);
    expect(PatternDetector.isPiercingPattern(first, c(99.5, 109, 99, 108), down, STOCKS).found).toBe(false);
    expect(PatternDetector.isPiercingPattern(first, c(98.5, 109, 98, 108), down, STOCKS).found).toBe(true);
  });

  it('семья шеи на акциях не принимает непрерывное открытие по закрытию', () => {
    const black = c(140, 140.5, 130, 130.5);
    const white = c(130.5, 130.9, 130.4, 130.8);
    expect(PatternDetector.isNeckFamily(black, white, down, STOCKS).found).toBe(false);
    expect(PatternDetector.isNeckFamily(black, white, down, CRYPTO).found).toBe(true);
    expect(PatternDetector.isNeckFamily(black, c(130.2, 130.9, 130.1, 130.8), down, STOCKS).found).toBe(true);
  });

  it('поглощение на акциях принимает open второй свечи равный close первой', () => {
    const firstBlack = c(102, 102.5, 99, 100);
    const secondWhite = c(100, 104, 99, 103);
    expect(PatternDetector.isBullishEngulfing(firstBlack, secondWhite, down, STOCKS).found).toBe(true);
    const firstWhite = c(100, 103, 99.5, 102);
    const secondBlack = c(102, 102.5, 98, 99);
    expect(PatternDetector.isBearishEngulfing(firstWhite, secondBlack, up, STOCKS).found).toBe(true);
  });
});

describe('Книжный разрыв тел звёзд на акциях и непрерывный аналог на крипте', () => {
  const morning = [
    c(118, 118.5, 115, 115.5), c(115.5, 116, 112, 112.5), c(112.5, 113, 109, 109.5),
    c(109.5, 110, 106, 106.5), c(106.5, 107, 103, 103.5), c(103.5, 104, 100, 100.5),
    c(100.5, 101, 97, 97.5), c(97.5, 98, 94, 94.5), c(94.5, 95, 91, 91.5),
    c(91.5, 92, 88, 88.5), c(88.5, 99, 88, 98.5), c(98.5, 99, 88.5, 89),
    c(89.2, 89.4, 88.6, 88.8), c(88.5, 98, 88.1, 97),
  ];
  const evening = [
    c(80, 84.5, 79.5, 84), c(84, 88.5, 83.5, 88), c(88, 92.5, 87.5, 92),
    c(92, 96.5, 91.5, 96), c(96, 100.5, 95.5, 100), c(100, 109.5, 99.5, 109),
    c(108.5, 109, 108.4, 108.8), c(108.8, 109.2, 100, 100.5),
  ];

  it('утренняя звезда: акции отклоняют тело второй свечи внутри первого тела', () => {
    expect(PatternDetector.isMorningStar(morning, STOCKS).found).toBe(false);
    expect(PatternDetector.isMorningStar(morning, CRYPTO).found).toBe(true);
    const gapped = morning.map((bar, i) => i === morning.length - 2
      ? c(88.2, 88.4, 87.6, 88.1)
      : bar);
    expect(PatternDetector.isMorningStar(gapped, STOCKS).found).toBe(true);
    expect(scanPatternCandidates(morning, { context: STOCKS }).some(p => p.name.startsWith('УТРЕННЯЯ'))).toBe(false);
    expect(scanPatternCandidates(morning, { context: CRYPTO }).some(p => p.name.startsWith('УТРЕННЯЯ'))).toBe(true);
  });

  it('вечерняя звезда: на акциях тела могут пересекаться', () => {
    expect(PatternDetector.isEveningStar(evening, STOCKS).found).toBe(true);
    expect(PatternDetector.isEveningStar(evening, CRYPTO).found).toBe(true);
    const gapped = evening.map((bar, i) => i === evening.length - 2
      ? c(109.2, 109.6, 109.1, 109.5)
      : bar);
    expect(PatternDetector.isEveningStar(gapped, STOCKS).found).toBe(true);
  });

  it('вечерняя звезда допускает маленькое третье тело при глубоком проникновении', () => {
    const smallThird = evening.map((bar, i) => i === evening.length - 1
      ? c(108.8, 109.2, 103.5, 104)
      : bar);
    expect(smallThird[smallThird.length - 1].body).toBeLessThan(6);
    expect(PatternDetector.isEveningStar(smallThird, STOCKS).found).toBe(true);
  });
});

describe('Переменное число малых свечей в трёх методах', () => {
  it('восходящие три метода принимают две малые свечи и возвращают размер 4', () => {
    const candles = [
      ...warmup(),
      c(90, 96.2, 89.8, 96, 20),
      c(95.8, 96, 94.2, 94.4, 21),
      c(94.4, 94.6, 93, 93.2, 22),
      c(93.2, 98.6, 93, 98, 23),
    ];
    const result = PatternDetector.isRisingThree(candles);
    expect(result.found).toBe(true);
    expect(result.formationSize).toBe(4);
    const scanned = scanPatternCandidates(candles).find(p => p.name === 'ВОСХОДЯЩИЕ ТРИ МЕТОДА');
    expect(scanned?.formationSize).toBe(4);
    expect(scanned?.patternStartIdx).toBe(candles.length - 4);
  });

  it('восходящие три метода принимают больше трёх малых свечей', () => {
    const candles = [
      ...warmup(),
      c(90, 96.2, 89.8, 96, 20),
      c(95.8, 96, 94.8, 95, 21),
      c(95, 95.2, 94.1, 94.3, 22),
      c(94.3, 94.5, 93.4, 93.6, 23),
      c(93.6, 93.8, 92.7, 92.9, 24),
      c(92.9, 98.6, 92.7, 98, 25),
    ];
    const result = PatternDetector.isRisingThree(candles);
    expect(result.found).toBe(true);
    expect(result.formationSize).toBe(6);
  });

  it('нисходящие три метода принимают две малые свечи и возвращают размер 4', () => {
    const candles = [
      ...warmup(),
      c(110.2, 110.4, 103.8, 104, 20),
      c(104.2, 105.8, 104, 105.6, 21),
      c(105.6, 107.2, 105.4, 107, 22),
      c(107, 107.2, 101.6, 102, 23),
    ];
    const result = PatternDetector.isFallingThree(candles);
    expect(result.found).toBe(true);
    expect(result.formationSize).toBe(4);
  });
});

describe('Альтернативные условия завершения удержания на татами', () => {
  it('достаточно открытия выше тени последней чёрной, закрытие выше всей паузы не обязательно', () => {
    const history = zig(24, 80, 2, true);
    const base = history[history.length - 1].close;
    const candles = [
      ...history,
      c(base, base + 10.2, base - 0.2, base + 10),
      c(base + 9.8, base + 10, base + 9.3, base + 9.5),
      c(base + 9.4, base + 9.6, base + 9, base + 9.1),
      c(base + 9.7, base + 10.1, base + 9.55, base + 9.8),
    ];
    const last = candles[candles.length - 1];
    expect(last.close).toBeLessThan(base + 10);
    expect(PatternDetector.isMatHold(candles, CRYPTO).found).toBe(true);
    expect(PatternDetector.isMatHold(candles, STOCKS).found).toBe(false);

    const gapped = candles.map((bar, i) => i === candles.length - 3
      ? c(base + 10.15, base + 10.2, base + 9.9, base + 10.05)
      : bar);
    expect(PatternDetector.isMatHold(gapped, STOCKS).found).toBe(true);
    expect(PatternDetector.isMatHold(gapped, STOCKS).name).toContain('ГЭП ВВЕРХ');
  });
});

describe('Окна и рынок в определении начала тренда', () => {
  beforeEach(() => detectPatternsMock.mockReset());

  const flatWithWindow = () => Array.from({ length: 40 }, (_, i) => {
    const price = i < 30 ? 100 : i === 39 ? 111 : 110;
    const volume = i === 39 ? 200 : 100;
    return new Candle({
      time: i, open: price, high: price + 0.5, low: price - 0.5, close: price, volume,
    });
  });

  it('окно учитывается на акциях и игнорируется на крипте', () => {
    detectPatternsMock.mockReturnValue([{ confirmed: true, type: 'бычий', candleIndex: 39 }]);
    const candles = flatWithWindow();
    const stocks = detectTrendStart(candles, 111, 'stocks');
    const crypto = detectTrendStart(candles, 111, 'crypto');
    expect(stocks.reasons).toContain('окно вверх открыто и не закрыто (гл. 7)');
    expect(crypto.reasons.length).toBeGreaterThan(0);
    expect(crypto.reasons).not.toContain('окно вверх открыто и не закрыто (гл. 7)');
  });

  it('детектор моделей внутри trendStart получает рынок акций', () => {
    const candles = flatWithWindow();
    detectTrendStart(candles, 110, 'stocks');
    expect(detectPatternsMock).toHaveBeenCalledWith(candles, 'D', { market: 'stocks' });
  });
});
