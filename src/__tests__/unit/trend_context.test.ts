import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { assessTrendContext, extractPriceLegs, hasRequiredTrendContext } from '../../utils/trend_context';

const closes = (values: number[]): Candle[] => values.map((close, index) => new Candle({
  time: index,
  open: index === 0 ? close : values[index - 1],
  high: Math.max(index === 0 ? close : values[index - 1], close) + 0.5,
  low: Math.min(index === 0 ? close : values[index - 1], close) - 0.5,
  close,
  volume: 100,
}));

describe('структурный контекст Нисона без индикаторных порогов', () => {
  it('различает действующий рост и спад', () => {
    expect(assessTrendContext(closes([100, 101, 103, 104]), 'rally')).toMatchObject({
      status: 'VALID_TREND_CONTEXT', structuralDirection: 'up', currentLegDirection: 'up',
    });
    expect(assessTrendContext(closes([104, 103, 101, 100]), 'decline')).toMatchObject({
      status: 'VALID_TREND_CONTEXT', structuralDirection: 'down', currentLegDirection: 'down',
    });
  });

  it('отделяет локальную коррекцию от основной структуры', () => {
    const risingWithPullback = closes([100, 110, 105, 115, 108, 120, 117]);
    expect(assessTrendContext(risingWithPullback, 'rally')).toMatchObject({
      status: 'LOCAL_CORRECTION_CONTEXT', structuralDirection: 'up', currentLegDirection: 'down',
    });
    expect(hasRequiredTrendContext(risingWithPullback, 'rally')).toBe(true);

    const fallingWithReaction = closes([200, 190, 195, 185, 192, 180, 183]);
    expect(assessTrendContext(fallingWithReaction, 'decline')).toMatchObject({
      status: 'LOCAL_CORRECTION_CONTEXT', structuralDirection: 'down', currentLegDirection: 'up',
    });
    expect(hasRequiredTrendContext(fallingWithReaction, 'decline')).toBe(true);
  });

  it('не выдаёт боковик или противоположное движение за нужный тренд', () => {
    const sideways = closes([100, 110, 105, 110, 105]);
    expect(assessTrendContext(sideways, 'rally')).toMatchObject({
      status: 'NO_VALID_CONTEXT', structuralDirection: 'flat',
    });
    expect(assessTrendContext(sideways, 'decline').status).toBe('NO_VALID_CONTEXT');
    expect(assessTrendContext(closes([100, 101, 102]), 'decline').status).toBe('NO_VALID_CONTEXT');
    expect(assessTrendContext(closes([100]), 'either').status).toBe('NO_VALID_CONTEXT');
  });

  it('сохраняет фактические индексы плеч и игнорирует неизменный close', () => {
    const legs = extractPriceLegs(closes([100, 100, 101, 102, 101, 101, 103]));
    expect(legs).toEqual([
      { direction: 'up', startIndex: 0, endIndex: 3, start: 100, end: 102 },
      { direction: 'down', startIndex: 3, endIndex: 4, start: 102, end: 101 },
      { direction: 'up', startIndex: 4, endIndex: 6, start: 101, end: 103 },
    ]);
  });

  it('результат префикса не зависит от последующих свечей', () => {
    const all = closes([100, 110, 105, 115, 108, 120, 117, 130, 90]);
    for (let end = 1; end <= all.length; end++) {
      const prefix = all.slice(0, end);
      expect(assessTrendContext(prefix, 'rally')).toEqual(assessTrendContext(all.slice(0, end), 'rally'));
    }
  });
});
