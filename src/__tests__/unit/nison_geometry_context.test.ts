import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector, type PatternContext } from '../../utils/pattern_engine';
import { c } from '../helpers/candles';

const STOCKS: PatternContext = { market: 'stocks' };
const rising = (count = 12, start = 80, step = 1): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start + i * step;
  return c(close - 0.8, close + 0.5, close - 1.3, close);
});
const declining = (count = 12, start = 120, step = 1): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start - i * step;
  return c(close + 0.8, close + 1.3, close - 0.5, close);
});

describe('книжная геометрия: спринт контекста и формаций', () => {
  it('три белых солдата допускают стабилизацию в зоне низких цен', () => {
    const stabilization = [
      c(100, 100.6, 99.4, 100), c(100, 100.6, 99.4, 100),
      c(100, 100.6, 99.4, 100), c(100, 100.6, 99.4, 100),
    ];
    const soldiers = [
      ...stabilization,
      c(100, 103, 99.5, 102.5),
      c(102.5, 105.5, 102, 105),
      c(105, 108, 104.5, 107.5),
    ];
    expect(PatternDetector.isThreeWhiteSoldiers(soldiers)).toMatchObject({ found: true, formationSize: 3 });
    expect(PatternDetector.isThreeWhiteSoldiers([...rising(), ...soldiers.slice(-3)]).found).toBe(false);
  });

  it('торможение принимает малую белую звезду выше длинного тела', () => {
    const longWhite = c(110, 114.5, 109.5, 114);
    const starAbove = c(115, 115.5, 114.8, 115.1);
    expect(PatternDetector.isStalled([...rising(), longWhite, starAbove])).toMatchObject({
      found: true, name: 'ТОРМОЖЕНИЕ', formationSize: 2,
    });
    const smallNearLow = c(111, 111.5, 110.8, 111.1);
    expect(PatternDetector.isStalled([...rising(), longWhite, smallNearLow]).found).toBe(false);
  });

  it('разрывающий дожи требует длинную первую свечу правильного цвета', () => {
    const priorUp = rising(16, 80, 1.2);
    const longWhite = c(100, 111, 99.5, 110);
    const upperDoji = c(112, 113, 111.5, 112);
    expect(PatternDetector.isGappingDoji(longWhite, upperDoji, priorUp, STOCKS)).toMatchObject({
      found: true, name: 'РАЗРЫВАЮЩИЙ ДОЖИ ВВЕРХ', formationSize: 2,
    });
    expect(PatternDetector.isGappingDoji(c(110, 111, 100, 101), upperDoji, priorUp, STOCKS).found).toBe(false);
    expect(PatternDetector.isGappingDoji(c(100, 100.8, 99.5, 100.5), upperDoji, priorUp, STOCKS).found).toBe(false);

    const priorDown = declining(16, 140, 1.2);
    const longBlack = c(110, 110.5, 99, 100);
    const lowerDoji = c(98, 98.5, 97, 98);
    expect(PatternDetector.isGappingDoji(longBlack, lowerDoji, priorDown, STOCKS).found).toBe(true);
    expect(PatternDetector.isGappingDoji(c(100, 110, 99.5, 109), lowerDoji, priorDown, STOCKS).found).toBe(false);
  });

  it('харами сравнивает длину только с доступной предысторией', () => {
    const prior = [c(105, 105.5, 100, 100.5), c(100.5, 101, 96, 96.5)];
    const first = c(96, 98, 91, 91);
    const small = c(94, 94.4, 93.6, 94.1);
    expect(PatternDetector.isHarami(first, small, prior)).toMatchObject({ found: true, name: 'БЫЧИЙ ХАРАМИ' });
    expect(PatternDetector.isHarami(first, small, []).found).toBe(false);
  });
});
