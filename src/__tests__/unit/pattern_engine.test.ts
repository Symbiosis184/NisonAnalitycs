import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';
import { c } from '../helpers/candles';

const declining = (count = 25, start = 130, step = 1.2): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start - i * step;
  return c(close + 0.8, close + 1.3, close - 0.5, close);
});
const rising = (count = 25, start = 70, step = 1.2): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start + i * step;
  return c(close - 0.8, close + 0.5, close - 1.3, close);
});

describe('книжная базовая геометрия', () => {
  it('считает тело, тени и направление без торговых свойств', () => {
    const bull = c(100, 105, 98, 104);
    expect(bull.body).toBe(4);
    expect(bull.bodyTop).toBe(104);
    expect(bull.bodyBottom).toBe(100);
    expect(bull.totalRange).toBe(7);
    expect(bull.isBullish).toBe(true);
    expect(c(104, 105, 98, 100).isBearish).toBe(true);
  });

  it('дожи требует ненулевой диапазон и точное равенство open/close', () => {
    expect(c(100, 103, 97, 100).isDoji).toBe(true);
    expect(c(100, 103, 97, 100.001).isDoji).toBe(false);
    expect(c(100, 100, 100, 100).isDoji).toBe(false);
  });

  it('длинные и малые тела определяются по закрытой предыстории', async () => {
    const { isLongBodyRelative, isSmallBodyRelative } = await import('../../utils/candle');
    const previous = [c(100, 101, 99, 100.5), c(100.5, 101.5, 99.5, 100)];
    expect(isLongBodyRelative(c(100, 104, 99.5, 103.5), previous)).toBe(true);
    expect(isSmallBodyRelative(c(100, 101, 99, 100.1), previous)).toBe(true);
    expect(isLongBodyRelative(c(100, 104, 99.5, 103.5), [])).toBe(false);
  });
});

describe('контекст и зеркальность односвечных моделей', () => {
  it('молот распознаётся после снижения и не распознаётся без него', () => {
    const hammer = c(100, 100.6, 94, 100.5);
    expect(PatternDetector.isHammer(hammer, declining()).found).toBe(true);
    expect(PatternDetector.isHammer(hammer, rising()).found).toBe(false);
  });

  it('молот не принимает большое тело или нулевой диапазон', () => {
    expect(PatternDetector.isHammer(c(95, 100.5, 94, 100), declining()).found).toBe(false);
    expect(PatternDetector.isHammer(c(100, 100, 100, 100), declining()).found).toBe(false);
  });

  it('падающая звезда зеркально требует предшествующего роста', () => {
    const star = c(100, 105, 99.85, 99.9);
    expect(PatternDetector.isShootingStar(star, rising()).found).toBe(true);
    expect(PatternDetector.isShootingStar(star, declining()).found).toBe(false);
  });

  it('классификация дожи различает стрекозу, надгробие и длинные тени', () => {
    expect(PatternDetector.classifyDoji(c(100, 100, 94, 100), declining()).name).toBe('ДОДЖИ-СТРЕКОЗА');
    expect(PatternDetector.classifyDoji(c(100, 106, 100, 100), rising()).name).toBe('НАДГРОБИЕ');
    expect(PatternDetector.classifyDoji(c(100, 108, 92, 100), rising()).name).toContain('ДЛИННОНОГАЯ ДОДЖИ');
  });
});

describe('двух- и трёхсвечные модели', () => {
  it('поглощение тел зеркально и не принимает неполное перекрытие', () => {
    const bull = PatternDetector.isBullishEngulfing(c(100, 100.5, 97, 97.5), c(97, 101, 96.8, 100.8), declining(25, 112, 0.5));
    const bear = PatternDetector.isBearishEngulfing(c(100, 103, 99.5, 102.5), c(103, 103.2, 98.8, 99.2), rising(25, 88, 0.5));
    expect(bull).toMatchObject({ found: true, formationSize: 2 });
    expect(bear).toMatchObject({ found: true, formationSize: 2 });
    expect(PatternDetector.isBullishEngulfing(c(100, 100.5, 97, 97.5), c(97.6, 98.5, 97.2, 98.2), declining()).found).toBe(false);
  });

  it('три солдата и вороны сохраняют зеркальное направление', () => {
    const soldiers = [...declining(8, 108, 1), c(100, 103, 99.5, 102.5), c(102.5, 105.5, 102, 105), c(105, 108, 104.5, 107.5)];
    const crows = [...rising(8, 96, 1), c(108, 108.5, 105, 105.5), c(105.5, 106, 102.5, 103), c(103, 103.5, 100, 100.5)];
    expect(PatternDetector.isThreeWhiteSoldiers(soldiers)).toMatchObject({ found: true, formationSize: 3 });
    expect(PatternDetector.isThreeBlackCrows(crows)).toMatchObject({ found: true, formationSize: 3 });
  });

  it('утренняя звезда принимает несколько малых свечей и возвращает фактический размер', () => {
    const candles = [
      ...declining(12, 130, 2),
      c(108, 109, 100, 101),
      c(100.5, 101, 99.5, 100),
      c(100, 100.5, 99, 99.5),
      c(100, 110, 99.8, 109),
    ];
    const result = PatternDetector.isMorningStar(candles, { market: 'stocks' });
    expect(result).toMatchObject({ found: true, formationSize: 4 });
  });
});

describe('фактические границы формации', () => {
  const candles = [c(100, 101, 99, 100.5), c(101, 103, 100, 98.5), c(98, 105, 97, 104)];

  it('использует переданное число свечей, включая промежуточные', () => {
    expect(PatternDetector.getFormationBounds('МОЛОТ', candles, 2, 1)).toMatchObject({ patternCandlesCount: 1, patternStartIdx: 2, patternLow: 97, patternHigh: 105 });
    expect(PatternDetector.getFormationBounds('БЫЧЬЕ ПОГЛОЩЕНИЕ', candles, 2, 2)).toMatchObject({ patternCandlesCount: 2, patternStartIdx: 1, patternLow: 97, patternHigh: 105 });
    expect(PatternDetector.getFormationBounds('ПИНЦЕТ (НИЗ)', candles, 2, 3)).toMatchObject({ patternCandlesCount: 3, patternStartIdx: 0 });
  });

  it('не подставляет типовой размер по имени или ID', () => {
    expect(() => PatternDetector.getFormationBounds('НЕСУЩЕСТВУЮЩИЙ', candles, 2)).toThrow(RangeError);
    expect(() => PatternDetector.getFormationBounds('МОЛОТ', candles, 2, 0)).toThrow(RangeError);
  });
});
