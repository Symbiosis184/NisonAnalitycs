import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { detectPatterns, sortPatternsForDisplay } from '../../utils/patterns';
import type { PatternCandidate } from '../../utils/pattern_scanner';

const candles = Array.from({ length: 40 }, (_, i) => new Candle({
  time: i * 60_000, open: 100 + i * 0.2, high: 101 + i * 0.2,
  low: 99 + i * 0.2, close: 100.5 + i * 0.2, volume: 100,
}));

describe('независимые таймфреймы', () => {
  it('последовательные вызовы не изменяют глобальное состояние', () => {
    const first = detectPatterns(candles, '15m');
    detectPatterns(candles, 'W');
    expect(detectPatterns(candles, '15m')).toEqual(first);
  });

  it('одинаковые свечи на D и W сохраняют различие только в книжной значимости пинцета', () => {
    const candidate: PatternCandidate = {
      name: 'ПИНЦЕТ (ВЕРХ)', direction: 'short', formationSize: 2,
      patternStartIdx: 38, patternEndIdx: 39, patternLow: 98, patternHigh: 108,
    };
    const daily = detectPatterns(candles, 'D', {}, [candidate]);
    const weekly = detectPatterns(candles, 'W', {}, [candidate]);
    expect(daily[0].priceConfirmed).toBe(false);
    expect(weekly[0].priceConfirmed).toBe(true);
    expect(daily[0].candleIndex).toBe(weekly[0].candleIndex);
  });
});

describe('полная история без проектного ранжирования', () => {
  it('sortPatternsForDisplay не обрезает старые наблюдения и не использует балл', () => {
    const arr = [
      { candleIndex: 5, confirmed: true, confidence: 90 },
      { candleIndex: 120, confirmed: true, confidence: 60 },
      { candleIndex: 175, confirmed: false, confidence: 80 },
    ];
    expect(sortPatternsForDisplay(arr, 180).map(p => p.candleIndex)).toEqual([175, 120, 5]);
  });

  it('detectPatterns сохраняет всю переданную книжную историю', () => {
    const supplied: PatternCandidate[] = Array.from({ length: 30 }, (_, i) => ({
      name: 'ДОДЖИ', direction: 'neutral', formationSize: 1,
      patternStartIdx: i + 1, patternEndIdx: i + 1,
      patternLow: candles[i + 1].low, patternHigh: candles[i + 1].high,
    }));
    const results = detectPatterns(candles, 'D', {}, supplied);
    expect(results).toHaveLength(30);
    expect(Math.min(...results.map(p => p.candleIndex))).toBe(1);
    expect(Math.max(...results.map(p => p.candleIndex))).toBe(30);
  });

  it('даже внешне переданные проектные ID не попадают в книжный отчёт', () => {
    const supplied: PatternCandidate[] = [{
      name: 'ЛЕСТНИЧНОЕ ДНО', direction: 'neutral', formationSize: 4,
      patternStartIdx: 35, patternEndIdx: 38, patternLow: 98, patternHigh: 108,
    }];
    expect(detectPatterns(candles, 'D', {}, supplied)).toEqual([]);
  });
});
