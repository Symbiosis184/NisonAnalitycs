import { describe, expect, it } from 'vitest';
import { c } from '../helpers/candles';
import { PatternDetector } from '../../utils/pattern_engine';
import { getPatternId } from '../../utils/pattern_ids';
import { hasTweezerBookSignificance, scanPatternCandidates } from '../../utils/pattern_scanner';
import { detectPatterns } from '../../utils/patterns';

const STOCKS = { market: 'stocks' as const };
const rally = (count = 18, start = 80, step = 0.4) => Array.from({ length: count }, (_, i) => {
  const open = start + i * step;
  return c(open, open + step + 0.2, open - 0.2, open + step);
});
const decline = (count = 18, start = 120, step = 0.4) => Array.from({ length: count }, (_, i) => {
  const open = start - i * step;
  return c(open, open + 0.2, open - step - 0.2, open - step);
});

describe('регрессии книжных детекторов', () => {
  it('захват за пояс — односвечная формация', () => {
    const belt = scanPatternCandidates([...decline(), c(100, 110, 100, 109.5)]).find(p => p.name.startsWith('ЛИНИЯ ПОЯСА (БЫЧЬЯ)'));
    expect(belt).toMatchObject({ formationSize: 1 });
    expect(belt?.patternStartIdx).toBe(belt?.patternEndIdx);
  });

  it('несовершенный молот допускает короткую нижнюю тень, но не доминирующую верхнюю', () => {
    expect(PatternDetector.isImperfectHammer(c(100, 100.12, 99.85, 100.1), decline()).found).toBe(true);
    expect(PatternDetector.isImperfectHammer(c(59.03, 59.65, 58.91, 59.31), decline()).found).toBe(false);
  });

  it('«ниже шеи» относится к минимуму чёрной, «на шее» — к её закрытию', () => {
    const black = c(110, 111, 99, 100);
    expect(PatternDetector.isNeckFamily(black, c(99, 99.6, 98.8, 99.2), decline()).name).toBe('НИЖЕ ШЕИ');
    expect(PatternDetector.isNeckFamily(black, c(99.8, 100.6, 99.6, 100.2), decline()).name).toBe('НА ШЕЕ');
    expect(getPatternId('НИЖЕ ШЕИ')).toBe('ON_NECK');
    expect(getPatternId('НА ШЕЕ')).toBe('IN_NECK');
  });

  it('тасуки требуют открытие внутри второго тела и незакрытое окно', () => {
    const tasuki = [...rally(), c(100, 105, 99, 104.5), c(106, 112.5, 105.5, 112), c(111.5, 112, 104.8, 105.2)];
    expect(PatternDetector.isTasuki(tasuki, STOCKS).found).toBe(true);
    const wrongOpen = [...tasuki]; wrongOpen[wrongOpen.length - 1] = c(112.6, 113, 104.8, 105.2);
    const closedWindow = [...tasuki]; closedWindow[closedWindow.length - 1] = c(111.5, 112, 104.5, 104.9);
    expect(PatternDetector.isTasuki(wrongOpen, STOCKS).found).toBe(false);
    expect(PatternDetector.isTasuki(closedWindow, STOCKS).found).toBe(false);
  });

  it('скатившаяся звезда сохраняет отдельную геометрию на вершине', () => {
    const collapsing = [...rally(), c(92, 103, 91.5, 102), c(90, 90.4, 89.6, 90), c(89, 89.2, 87.5, 88)];
    const found = PatternDetector.isCollapsingDojiStar(collapsing, STOCKS);
    expect(found).toMatchObject({ found: true, formationSize: 3 });
    expect(getPatternId(found.name)).toBe('COLLAPSING_DOJI_STAR');
  });

  it('три окна образуют предупреждение только на рынке с сессионными окнами', () => {
    const candles = [c(99, 100, 98, 99.5), c(101, 102, 100.5, 101.5), c(103, 104, 102.5, 103.5), c(105, 106, 104.5, 105.5)];
    expect(PatternDetector.isThreeWindows(candles, STOCKS)).toMatchObject({ found: true, formationSize: 4 });
    expect(PatternDetector.isThreeWindows(candles, { market: 'crypto' }).found).toBe(false);
  });

  it('башни принимают переменную консолидацию без дополнительного пробоя правой ноги', () => {
    const top = [...rally(), c(92, 102.5, 91.5, 102), c(101.8, 102.3, 101.2, 101.6), c(101.6, 102.1, 101, 101.8), c(101.8, 102.2, 101.1, 101.6), c(101, 101.5, 89.5, 90)];
    const bottom = [...decline(), c(108, 108.5, 97.5, 98), c(98.2, 99, 97.8, 98.4), c(98.4, 99.2, 98, 98.2), c(98.2, 99, 97.9, 98.4), c(99, 110.5, 98.5, 110)];
    expect(PatternDetector.isTowerTop(top)).toMatchObject({ found: true, formationSize: 5 });
    expect(PatternDetector.isTowerBottom(bottom)).toMatchObject({ found: true, formationSize: 5 });
  });

  it('spring/upthrust используют последний подтверждённый свинг, а не экстремум всей истории', () => {
    const spring = [c(5, 6, 1, 5), c(10, 11, 9, 10), c(10, 11, 8, 10), c(10, 11, 9, 10), c(8.5, 9, 7, 8.5)];
    const upthrust = [c(5, 20, 4, 5), c(10, 10, 9, 10), c(10, 12, 9, 10), c(10, 11, 9, 10), c(11.5, 13, 11, 11.5)];
    expect(PatternDetector.isSpring(spring)).toMatchObject({ found: true, formationSize: 1 });
    expect(PatternDetector.isUpthrust(upthrust)).toMatchObject({ found: true, formationSize: 1 });
  });

  it('ключевой разворот использует экстремум текущего участка и предыдущий close', () => {
    const bearish = [...rally(), c(90, 91, 89, 90), c(90.2, 92, 89.8, 89.5)];
    const bullish = [...decline(), c(90, 91, 89, 89.5), c(89.4, 90.5, 88, 90)];
    expect(PatternDetector.isKeyReversal(bearish)).toMatchObject({ found: true, name: 'КЛЮЧЕВОЙ РАЗВОРОТ (МЕДВЕЖИЙ)', formationSize: 2 });
    expect(PatternDetector.isKeyReversal(bullish)).toMatchObject({ found: true, name: 'КЛЮЧЕВОЙ РАЗВОРОТ (БЫЧИЙ)', formationSize: 2 });
  });
});

describe('пинцеты через несколько сессий', () => {
  it('сохраняют повторный экстремум и фактические границы', () => {
    const candles = [...rally(25, 50, 2), c(100, 110, 99, 105), c(105, 106, 100, 101), c(101, 110, 100.5, 106)];
    const result = scanPatternCandidates(candles).find(p => p.name.startsWith('ПИНЦЕТ (ВЕРХ)') && p.patternEndIdx === candles.length - 1);
    expect(result).toMatchObject({ patternStartIdx: candles.length - 3, formationSize: 3, patternHigh: 110 });
  });

  it('не признают возврат к уровню после промежуточного пробоя', () => {
    const top = [...rally(25, 50, 2), c(100, 110, 99, 105), c(105, 112, 101, 111), c(103, 110, 102, 104)];
    const bottom = [...decline(25, 150, 2), c(105, 106, 100, 101), c(101, 104, 98, 99), c(103, 104, 100, 102)];
    expect(scanPatternCandidates(top).some(p => p.name.startsWith('ПИНЦЕТ (ВЕРХ)') && p.patternEndIdx === top.length - 1)).toBe(false);
    expect(scanPatternCandidates(bottom).some(p => p.name.startsWith('ПИНЦЕТ (НИЗ)') && p.patternEndIdx === bottom.length - 1)).toBe(false);
  });

  it('на D второстепенный пинцет остаётся в списке без стрелки, на W значим сам', () => {
    const candles = [...rally(45, 50, 2), c(100, 110, 99, 105), c(106, 110, 102, 109)];
    const dailyCandidates = scanPatternCandidates(candles, { context: { timeframe: 'D' } });
    const daily = dailyCandidates.find(p => p.name === 'ПИНЦЕТ (ВЕРХ)' && p.patternEndIdx === candles.length - 1);
    expect(hasTweezerBookSignificance(daily!, dailyCandidates, candles, 'D')).toBe(false);
    expect(hasTweezerBookSignificance(daily!, dailyCandidates, candles, 'W')).toBe(true);
    expect(detectPatterns(candles, 'D', {}, dailyCandidates).find(p => p.name === 'ПИНЦЕТ (ВЕРХ)' && p.candleIndex === candles.length - 1)?.priceConfirmed).toBe(false);
    expect(detectPatterns(candles, 'W', {}, dailyCandidates).find(p => p.name === 'ПИНЦЕТ (ВЕРХ)' && p.candleIndex === candles.length - 1)?.priceDirection).toBe('bearish');
  });
});

describe('отбитое наступление', () => {
  it('принимает убывающие тела либо длинные верхние тени после роста', () => {
    const shrinking = [...rally(), c(93, 98, 92.5, 97.5), c(97.6, 100.5, 97, 100), c(100.1, 101.6, 99.8, 101.2)];
    const wicks = [...rally(), c(93, 99, 92.5, 97), c(97, 103, 96.5, 101), c(101, 109, 100.5, 106)];
    expect(PatternDetector.isAdvanceBlock(shrinking)).toMatchObject({ found: true, formationSize: 3 });
    expect(PatternDetector.isAdvanceBlock(wicks)).toMatchObject({ found: true, formationSize: 3 });
    expect(PatternDetector.isAdvanceBlock([...decline(), ...shrinking.slice(-3)]).found).toBe(false);
  });
});
