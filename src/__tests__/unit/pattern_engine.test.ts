import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector, VolumeAnalyzer, SupportResistance } from '../../utils/pattern_engine';
import { c } from '../helpers/candles';

describe('Candle — базовые геттеры', () => {
  it('body/bodyTop/bodyBottom/totalRange/направление', () => {
    const bull = c(100, 105, 98, 104);
    expect(bull.body).toBe(4);
    expect(bull.bodyTop).toBe(104);
    expect(bull.bodyBottom).toBe(100);
    expect(bull.totalRange).toBe(7);
    expect(bull.isBullish).toBe(true);
    expect(bull.isBearish).toBe(false);

    const bear = c(104, 105, 98, 100);
    expect(bear.isBearish).toBe(true);

    const doji = c(100, 103, 97, 100.001);
    expect(doji.isDoji).toBe(true);
  });
});

describe('PatternDetector.isHammer', () => {
  // Канон Нисона (гл. 4): молот — разворот ПОСЛЕ СНИЖЕНИЯ. История с падающими
  // закрытиями и повышенным объёмом даёт и локальное дно, и объёмную опору.
  const decliningFlat = (n: number, start: number, step: number, vol = 200) => {
    const arr: Candle[] = [];
    for (let i = 0; i < n; i++) {
      const close = start - i * step;
      arr.push(new Candle({ time: 1000 + i, open: close + 0.05, high: close + 0.3, low: close - 0.3, close, volume: vol }));
    }
    return arr;
  };
  const prev = decliningFlat(25, 108, 0.35); // closes 108 → ~99.6
  // Молот: маленькое тело вверху, длинная нижняя тень
  const hammer = c(100, 100.6, 94, 100.5);

  it('детектит корректную форму', () => {
    const res = PatternDetector.isHammer(hammer, prev);
    expect(res.found).toBe(true);
    expect(res.name).toContain('МОЛОТ');
  });

  it('не детектит молот при большом теле', () => {
    const fatBody = c(95, 100.5, 94, 100); // тело 5 из диапазона 6.5 > 45%
    expect(PatternDetector.isHammer(fatBody, prev).found).toBe(false);
  });

  it('не детектит при нулевом диапазоне', () => {
    const flatDoji = new Candle({ time: 999, open: 100, high: 100, low: 100, close: 100, volume: 1 });
    expect(PatternDetector.isHammer(flatDoji, prev).found).toBe(false);
  });

  it('тень сверху не должна быть длинной', () => {
    const starLike = c(100, 108, 94, 100.5); // верхняя тень огромная → это не молот
    expect(PatternDetector.isHammer(starLike, prev).found).toBe(false);
  });
});

describe('Локальный экстремум молота и зеркальных моделей', () => {
  const declining = Array.from({ length: 25 }, (_, i) => {
    const close = 130 - i * 1.2;
    return c(close + 0.2, close + 0.5, close - 0.5, close);
  });
  const rising = Array.from({ length: 25 }, (_, i) => {
    const close = 70 + i * 1.2;
    return c(close - 0.2, close + 0.5, close - 0.5, close);
  });

  it('отклоняет молот с телом и минимумом в середине предыдущего диапазона', () => {
    // Геометрия молота соблюдена, но low=104 не достигает нижней зоны предыстории.
    const middle = c(108, 108.6, 104, 108.5);
    const imperfectMiddle = c(107, 108.6, 105, 108.5);
    expect(PatternDetector.isHammer(middle, declining).found).toBe(false);
    expect(PatternDetector.isImperfectHammer(imperfectMiddle, declining).found).toBe(false);
  });

  it('допускает молот, чья длинная нижняя тень действительно достигает нижней зоны', () => {
    const wickToBottom = c(108, 108.6, 102.5, 108.5);
    expect(PatternDetector.isHammer(wickToBottom, declining).found).toBe(true);
  });

  it('отклоняет повешенного в середине предыдущего диапазона', () => {
    const middle = c(94, 94.1, 90, 93.5);
    expect(PatternDetector.isHangingMan(middle, rising).found).toBe(false);
  });

  it('допускает повешенного, если диапазон достигает верхней зоны предыстории', () => {
    // Близкий разворот close ограничивает текущий участок почти плоским хвостом.
    const localRising = rising.map((bar, i) => i < 17 ? bar : c(91, 95, 90, 94));
    const wickToTop = c(92.8, 93.5, 88, 92.6);
    expect(PatternDetector.isHangingMan(wickToTop, localRising).found).toBe(true);
  });

  it('отклоняет падающую звезду в середине предыдущего диапазона', () => {
    const middle = c(94, 96, 93.8, 93.9);
    expect(PatternDetector.isShootingStar(middle, rising).found).toBe(false);
  });

  it('допускает падающую звезду, чья верхняя тень достигает верхней зоны', () => {
    const wickToTop = c(93, 98, 92.8, 92.9);
    expect(PatternDetector.isShootingStar(wickToTop, rising).found).toBe(true);
  });

  it('не обрезает длительное снижение до произвольных последних восьми баров', () => {
    const longDecline = Array.from({ length: 25 }, (_, i) => {
      const close = i < 17 ? 130 - i * 1.75 : 101.75 - (i - 16) * 0.1;
      return c(close + 0.2, close + 0.5, close - 0.5, close);
    });
    // Минимум находится рядом с экстремумом всего участка. Узкий диапазон
    // последних восьми баров не должен самостоятельно отклонять формацию.
    const hammerNearLegLow = c(103, 103.6, 101.2, 103.5);
    expect(PatternDetector.isHammer(hammerNearLegLow, longDecline).found).toBe(true);
  });

  it('зеркально сохраняет контекст длительного роста для вершины', () => {
    const longRise = Array.from({ length: 25 }, (_, i) => {
      const close = i < 17 ? 70 + i : 86 + (i - 16) * 0.1;
      return c(close - 0.2, close + 0.5, close - 0.5, close);
    });
    const hangingNearLegHigh = c(86.6, 86.7, 85, 86.55);
    const starNearLegHigh = c(86.2, 86.7, 86.1, 86.15);
    expect(PatternDetector.isHangingMan(hangingNearLegHigh, longRise).found).toBe(true);
    expect(PatternDetector.isShootingStar(starNearLegHigh, longRise).found).toBe(true);
  });
});

describe('PatternDetector.isBullishEngulfing / isBearishEngulfing', () => {
  const bullishPrev = Array.from({ length: 25 }, (_, i) => {
    const close = 112 - i * 0.5;
    return c(close + 0.2, close + 0.5, close - 0.5, close);
  });
  const bearishPrev = Array.from({ length: 25 }, (_, i) => {
    const close = 88 + i * 0.5;
    return c(close - 0.2, close + 0.5, close - 0.5, close);
  });

  it('бычье поглощение: медвежья -> бычья, перекрывающая тело', () => {
    const c1 = c(100, 100.5, 97, 97.5); // bearish
    const c2 = c(97, 101, 96.8, 100.8); // bullish, engulfing
    const res = PatternDetector.isBullishEngulfing(c1, c2, bullishPrev);
    expect(res.found).toBe(true);
    expect(res.name).toContain('БЫЧЬЕ ПОГЛОЩЕНИЕ');
  });

  it('не срабатывает без реального поглощения', () => {
    const c1 = c(100, 100.5, 97, 97.5);
    const c2 = c(97.6, 98.5, 97.2, 98.2); // бычья, но меньше тела c1
    expect(PatternDetector.isBullishEngulfing(c1, c2, bullishPrev).found).toBe(false);
  });

  it('медвежье поглощение', () => {
    const c1 = c(100, 103, 99.5, 102.5); // bullish
    const c2 = c(103, 103.2, 98.8, 99.2); // bearish engulfing
    const res = PatternDetector.isBearishEngulfing(c1, c2, bearishPrev);
    expect(res.found).toBe(true);
    expect(res.name).toContain('МЕДВЕЖЬЕ ПОГЛОЩЕНИЕ');
  });

  it('первое тело должно быть противоположного направления', () => {
    const c1 = c(97, 100.5, 96.5, 100); // bullish
    const c2 = c(97, 101, 96.8, 100.8); // bullish
    expect(PatternDetector.isBullishEngulfing(c1, c2, bullishPrev).found).toBe(false);
  });
});

describe('PatternDetector.isThreeWhiteSoldiers / isThreeBlackCrows', () => {
  it('три белых солдата: три бычьих длинных свечи с ростом close', () => {
    const prior = Array.from({ length: 8 }, (_, i) => {
      const close = 108 - i;
      return c(close + 0.3, close + 0.6, close - 0.6, close);
    });
    const candles = [...prior, c(100, 103, 99.5, 102.5), c(102.5, 105.5, 102, 105), c(105, 108, 104.5, 107.5)];
    const res = PatternDetector.isThreeWhiteSoldiers(candles);
    expect(res.found).toBe(true);
    expect(res.name).toBe('ТРИ БЕЛЫХ СОЛДАТА');
  });

  it('не срабатывает без роста close', () => {
    const prior = Array.from({ length: 8 }, (_, i) => c(108 - i + 0.3, 108 - i + 0.6, 108 - i - 0.6, 108 - i));
    const candles = [...prior, c(100, 103, 99.5, 102.5), c(102.5, 105.5, 102, 105), c(105, 108, 104.5, 104.8)];
    expect(PatternDetector.isThreeWhiteSoldiers(candles).found).toBe(false);
  });

  it('три чёрных ворона', () => {
    const prior = Array.from({ length: 8 }, (_, i) => {
      const close = 96 + i;
      return c(close - 0.3, close + 0.6, close - 0.6, close);
    });
    const candles = [...prior, c(108, 108.5, 105, 105.5), c(105.5, 106, 102.5, 103), c(103, 103.5, 100, 100.5)];
    const res = PatternDetector.isThreeBlackCrows(candles);
    expect(res.found).toBe(true);
    expect(res.name).toBe('ТРИ ОДИНАКОВЫЕ ВОРОНЫ');
  });

  it('меньше трёх свечей — false', () => {
    expect(PatternDetector.isThreeWhiteSoldiers([c(100, 103, 99, 102)]).found).toBe(false);
  });
});

describe('PatternDetector.isMorningStar / isEveningStar', () => {
  it('утренняя звезда: длинная медвежья + короткая + длинная бычья выше середины первого тела', () => {
    // FIX канон-аудита: утренняя звезда — разворот ПОСЛЕ СПАДА (гл. 5), добавлен
    // контекст нисходящего движения; закрытие первой свечи в нижней трети окна.
    const candles = [
      c(118, 118.5, 115, 115.5), c(115.5, 116, 112, 112.5), c(112.5, 113, 109, 109.5),
      c(109.5, 110, 106, 106.5), c(106.5, 107, 103, 103.5), c(103.5, 104, 100, 100.5),
      c(100.5, 101, 97, 97.5), c(97.5, 98, 94, 94.5), c(94.5, 95, 91, 91.5),
      c(91.5, 92, 88, 88.5),     // локальное дно предшествующего спада
      c(88.5, 99, 88, 98.5),     // отскок-рост к сопротивлению (весь диапазон — «полка» над звездой)
      c(98.5, 99, 88.5, 89),     // длинная медвежья: тело 9.5 ≥ 1.5×медианы тел окна
      c(88.8, 89.2, 87.6, 88.1), // короткая НИЖЕ тела первой (close 88.1 < 88.5) + гэп по хайу
      c(88.5, 98, 88.1, 97),     // длинная бычья: open > close2, close > bodyMid(93.75)
    ];
    const res = PatternDetector.isMorningStar(candles);
    expect(res.found).toBe(true);
    expect(res.name).toContain('УТРЕННЯЯ');
  });

  it('вечерняя звезда', () => {
    // FIX канон-аудита: вечерняя звезда — разворот ПОСЛЕ РОСТА (гл. 5).
    const candles = [
      c(80, 84.5, 79.5, 84), c(84, 88.5, 83.5, 88), c(88, 92.5, 87.5, 92),
      c(92, 96.5, 91.5, 96), c(96, 100.5, 95.5, 100),
      c(100, 109.5, 99.5, 109), // длинная бычья на вершине роста
      c(109.2, 111, 109.1, 109.5), // короткая ВЫШЕ тела первой (open/close > 109) + гэп по лоу
      c(109.3, 110.5, 100, 100.5), // длинная медвежья: open > close2(109.5), close < bodyMid(104.5)
    ];
    const res = PatternDetector.isEveningStar(candles);
    expect(res.found).toBe(true);
    expect(res.name).toContain('ВЕЧЕРНЯЯ');
  });

  it('недостаточно свечей — false', () => {
    expect(PatternDetector.isMorningStar([c(100, 101, 99, 100.5)]).found).toBe(false);
  });
});

describe('PatternDetector.getFormationBounds', () => {
  const candles = [
    c(100, 101, 99, 100.5),
    c(101, 103, 100, 98.5),
    c(98, 105, 97, 104),
  ];

  it('односвечный паттерн (МОЛОТ) — границы одной свечи', () => {
    const b = PatternDetector.getFormationBounds('МОЛОТ', candles, 2);
    expect(b.patternCandlesCount).toBe(1);
    expect(b.patternStartIdx).toBe(2);
    expect(b.patternLow).toBe(97);
    expect(b.patternHigh).toBe(105);
  });

  it('двухсвечный (ПОГЛОЩЕНИЕ) — min/max двух свечей', () => {
    const b = PatternDetector.getFormationBounds('БЫЧЬЕ ПОГЛОЩЕНИЕ', candles, 2);
    expect(b.patternCandlesCount).toBe(2);
    expect(b.patternStartIdx).toBe(1);
    expect(b.patternLow).toBe(Math.min(100, 97));
    expect(b.patternHigh).toBe(Math.max(103, 105));
  });

  it('трёхсвечный (СОЛДАТА) — все три свечи', () => {
    const b = PatternDetector.getFormationBounds('ТРИ БЕЛЫХ СОЛДАТА', candles, 2);
    expect(b.patternCandlesCount).toBe(3);
    expect(b.patternStartIdx).toBe(0);
    expect(b.patternLow).toBe(97);
    expect(b.patternHigh).toBe(105);
  });

  it('разнесённая формация — стоповые границы включают промежуточные свечи', () => {
    const separated = [
      c(102, 104, 95, 103),
      c(103, 106, 96, 105),
      c(105, 105.5, 97, 98),
      c(98, 103, 95.1, 102),
    ];
    const b = PatternDetector.getFormationBounds('ОСНОВАНИЕ «ПИНЦЕТ»', separated, 3, 4);
    expect(b.patternStartIdx).toBe(0);
    expect(b.patternLow).toBe(95);
    expect(b.patternHigh).toBe(106);
  });

  it('неизвестный паттерн — фолбэк на последнюю свечу', () => {
    const b = PatternDetector.getFormationBounds('НЕСУЩЕСТВУЮЩИЙ', candles, 2);
    expect(b.patternCandlesCount).toBe(1);
  });
});

describe('VolumeAnalyzer', () => {
  it('средний объём по периоду', () => {
    const candles = [c(1, 2, 0.5, 1.5, 10), c(1, 2, 0.5, 1.5, 20), c(1, 2, 0.5, 1.5, 30)];
    expect(VolumeAnalyzer.getAverageVolume(candles, 3)).toBeCloseTo(20);
  });

  it('isHighVolume: >1.3x среднего', () => {
    // isHighVolume усредняет candles.slice(0,-1) — нужно >=20 свечей в истории
    const prev = Array.from({ length: 21 }, () => c(1, 2, 0.5, 1.5, 100));
    expect(VolumeAnalyzer.isHighVolume(c(1, 2, 0.5, 1.5, 200), prev, 1.3)).toBe(true);
    expect(VolumeAnalyzer.isHighVolume(c(1, 2, 0.5, 1.5, 110), prev, 1.3)).toBe(false);
  });
});

describe('SupportResistance.findLevels', () => {
  it('возвращает support ниже/на уровне цены и resistance выше', () => {
    // синусоида-подобная серия с явными экстремумами
    const candles: Candle[] = [];
    for (let i = 0; i < 60; i++) {
      const mid = 100 + 10 * Math.sin(i / 6);
      candles.push(c(mid - 0.2, mid + 1, mid - 1, mid + 0.2));
    }
    const { support, resistance } = SupportResistance.findLevels(candles, 60);
    expect(support.length).toBeGreaterThan(0);
    expect(resistance.length).toBeGreaterThan(0);
    const lastClose = candles[candles.length - 1].close;
    for (const s of support) expect(s).toBeLessThanOrEqual(lastClose + 1e-6);
    for (const r of resistance) expect(r).toBeGreaterThanOrEqual(lastClose - 1e-6);
  });
});
