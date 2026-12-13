import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import {
  getPatternClassification,
  getPatternClassificationByName,
  PATTERN_CLASSIFICATION,
} from '../../utils/pattern_classification';
import {
  CANONICAL_PATTERN_NAMES,
  isActiveBookPatternId,
  REVERSAL_PATTERN_IDS,
  type PatternId,
} from '../../utils/pattern_ids';
import { patternDirection } from '../../utils/pattern_scanner';
import { detectPatterns } from '../../utils/patterns';

const uniqueIds = [...new Set(CANONICAL_PATTERN_NAMES.map(([, id]) => id))];

describe('централизованная классификация PatternId', () => {
  it('содержит ровно одну полную запись для каждого зарегистрированного ID', () => {
    expect(Object.keys(PATTERN_CLASSIFICATION)).toHaveLength(uniqueIds.length);
    for (const id of uniqueIds) {
      expect(Object.prototype.hasOwnProperty.call(PATTERN_CLASSIFICATION, id), id).toBe(true);
    }
  });

  it.each(uniqueIds)('%s имеет явные и внутренне согласованные атрибуты', (id: PatternId) => {
    const rule = getPatternClassification(id);
    expect(['long', 'short', 'neutral']).toContain(rule.direction);
    expect(['reversal', 'continuation', 'neutral']).toContain(rule.kind);
    expect(['decline', 'rally', 'either', 'none']).toContain(rule.requiredTrend);
    expect(rule.minCandles).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(rule.minCandles)).toBe(true);
    expect(rule.bookName.length).toBeGreaterThan(0);
    expect(rule.geometry.length).toBeGreaterThan(0);
    expect(rule.confirmation.length).toBeGreaterThan(0);
    expect(rule.invalidation.length).toBeGreaterThan(0);
    expect(rule.source.length).toBeGreaterThan(0);
    expect(['PARTIAL', 'UNVERIFIED']).toContain(rule.verification);
    expect(rule.verification).not.toBe('VERIFIED');
    if (rule.kind === 'reversal' && rule.direction === 'long') {
      expect(rule.requiredTrend).toBe('decline');
    }
    if (rule.kind === 'reversal' && rule.direction === 'short') {
      expect(rule.requiredTrend).toBe('rally');
    }
    if (rule.direction === 'neutral') expect(rule.kind).toBe('neutral');
    expect(REVERSAL_PATTERN_IDS.includes(id), `${id}: reversal classification`).toBe(rule.kind === 'reversal');
  });

  it.each(CANONICAL_PATTERN_NAMES.filter(([, id]) => isActiveBookPatternId(id)))(
    'активное направление %s едино со сканером',
    (_name, id) => {
      expect(patternDirection(_name)).toBe(getPatternClassification(id).direction);
    },
  );

  it('Tri-Star и Doji Star имеют правильные противоположные направления', () => {
    expect(getPatternClassification('TRI_STAR_TOP')).toMatchObject({
      direction: 'short', kind: 'reversal', requiredTrend: 'rally', minCandles: 3,
    });
    expect(getPatternClassification('TRI_STAR_BOTTOM')).toMatchObject({
      direction: 'long', kind: 'reversal', requiredTrend: 'decline', minCandles: 3,
    });
    expect(getPatternClassification('DOJI_STAR_TOP')).toMatchObject({
      direction: 'short', kind: 'reversal', requiredTrend: 'rally', minCandles: 2,
    });
    expect(getPatternClassification('DOJI_STAR_BOTTOM')).toMatchObject({
      direction: 'long', kind: 'reversal', requiredTrend: 'decline', minCandles: 2,
    });
  });

  it('неизвестное имя остаётся неопределённым, а не становится LONG или neutral', () => {
    expect(getPatternClassificationByName('НЕЗАРЕГИСТРИРОВАННАЯ МОДЕЛЬ')).toBeNull();
    expect(patternDirection('НЕЗАРЕГИСТРИРОВАННАЯ МОДЕЛЬ')).toBeNull();
  });

  it('Tri-Star Top доходит до PatternResult как медвежья модель', () => {
    const candles = Array.from({ length: 6 }, (_, index) => new Candle({
      time: index, open: 100, high: 101, low: 99, close: 100, volume: 100,
    }));
    const direction = patternDirection('ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ');
    expect(direction).toBe('short');
    const result = detectPatterns(candles, 'D', {}, [{
      name: 'ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ',
      direction: direction!,
      formationSize: 3,
      patternStartIdx: 3,
      patternEndIdx: 5,
      patternLow: 99,
      patternHigh: 101,
    }]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: 'медвежий', confirmed: true, priceDirection: 'bearish', confirmationIndex: 5,
    });
  });
});
