import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';
import { getPatternId, isDojiPatternName } from '../../utils/pattern_ids';
import { detectPatterns } from '../../utils/patterns';
import { resolveSignalLifecycle } from '../../utils/signal_lifecycle';
import { BookZones } from '../../utils/zone_voter';

const c = (open: number, high: number, low: number, close: number, time = 0): Candle =>
  new Candle({ time, open, high, low, close, volume: 100 });
const trend = (direction: 'up' | 'down'): Candle[] => Array.from({ length: 18 }, (_, i) => {
  const close = direction === 'up' ? 70 + i : 130 - i;
  return direction === 'up' ? c(close - 0.2, close + 0.5, close - 0.5, close, i) : c(close + 0.2, close + 0.5, close - 0.5, close, i);
});

describe('книжный lifecycle направленных предупреждений', () => {
  it('одиночная дожи на вершине даёт медвежье предупреждение без смены нейтрального типа', () => {
    const bars = [...trend('up'), c(90, 92, 88, 90, 18)];
    const doji = detectPatterns(bars).find(p => p.candleIndex === 18 && isDojiPatternName(p.name));
    expect(doji).toMatchObject({ type: 'нейтральный', status: 'confirmed', confirmationIndex: 18, priceDirection: 'bearish' });
  });

  it('одиночная дожи в основании не получает автоматическую бычью стрелку', () => {
    const bars = [...trend('down'), c(110, 112, 108, 110, 18)];
    const doji = detectPatterns(bars).find(p => p.candleIndex === 18 && isDojiPatternName(p.name));
    expect(doji).toMatchObject({ type: 'нейтральный', status: 'confirmed', priceConfirmed: false });
    expect(doji?.priceDirection).toBeUndefined();
  });

  it('разрывающий дожи подтверждается в направлении разворотного предупреждения', () => {
    const down = [...trend('down'), c(100, 101, 89, 90, 18), c(88, 88.5, 87.5, 88, 19), c(88, 97, 87.8, 96, 20)];
    const up = [...trend('up'), c(100, 111, 99, 110, 18), c(112, 112.5, 111.5, 112, 19), c(112, 112.2, 103, 104, 20)];
    const downResult = detectPatterns(down, 'D', { market: 'stocks' }).find(p => getPatternId(p.name) === 'GAPPING_DOJI_DOWN');
    const upResult = detectPatterns(up, 'D', { market: 'stocks' }).find(p => getPatternId(p.name) === 'GAPPING_DOJI_UP');
    expect(downResult).toMatchObject({ confirmed: true, confirmationIndex: 20, priceDirection: 'bullish' });
    expect(upResult).toMatchObject({ confirmed: true, confirmationIndex: 20, priceDirection: 'bearish' });
  });

  it('неподтверждённая обязательная формация исключается после инвалидации', () => {
    const bars = [...trend('down'), c(100, 101, 89, 90, 18), c(88, 88.5, 87.5, 88, 19), c(88, 89, 86, 87, 20)];
    const candidates = PatternDetector.isDojiStar(bars[18], bars[19], bars.slice(0, 18), { market: 'stocks' });
    expect(candidates.found).toBe(true);
    expect(resolveSignalLifecycle(bars, 19, 'long', 88, { patternLow: 87.5, patternHigh: 101 }, bars.length, candidates.name).status).toBe('invalidated');
    expect(detectPatterns(bars, 'D', { market: 'stocks' }).some(p => getPatternId(p.name) === 'DOJI_STAR_BOTTOM')).toBe(false);
  });
});

describe('BookZones: доступность, касания, пробой и полярность', () => {
  it('свинг доступен после правой соседней свечи, а её касание не засчитывается', () => {
    const bars = [
      c(9, 10, 8, 9, 0),
      c(9.5, 12, 9, 11, 1),
      c(11, 11, 10, 10.5, 2),
      c(11.2, 12.2, 11.5, 11.8, 3),
    ];
    const zone = BookZones.collect(bars, 'crypto').resistance.find(z => z.source === 'swing' && z.formedAt === 1);
    expect(zone).toMatchObject({ availableAt: 2, touches: 1, lastTouch: 3, brokenAt: null, initialRole: 'resistance' });
  });

  it('пробой фиксируется закрытием за дальней границей и меняет полярность один раз', () => {
    const bars = [
      c(9, 10, 8, 9, 0), c(9.5, 12, 9, 11, 1), c(11, 11, 10, 10.5, 2),
      c(11.2, 12.2, 11.5, 11.8, 3), c(12.2, 13, 12, 12.5, 4), c(12.4, 12.6, 11.8, 12, 5),
    ];
    const zone = BookZones.collect(bars, 'crypto').support.find(z => z.initialRole === 'resistance' && z.formedAt === 1);
    expect(zone).toMatchObject({ source: 'polarity', brokenAt: 4, touches: 1, role: 'support', low: 12, high: 12 });
  });

  it('pattern-зона требует подтверждённый результат и фактический бар доступности', () => {
    const bars = [
      ...Array.from({ length: 5 }, (_, i) => c(100, 101, 99, 100, i)),
      c(110, 111, 109, 110, 5), c(110, 111, 109, 110, 6),
    ];
    const candidate = { name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', direction: 'long' as const, formationSize: 2, patternStartIdx: 1, patternEndIdx: 2, patternLow: 90, patternHigh: 100 };
    expect(BookZones.collect(bars, 'crypto', [candidate], []).support.some(z => z.source === 'pattern')).toBe(false);
    const zones = BookZones.collect(bars, 'crypto', [candidate], [{ name: candidate.name, candleIndex: 2, confirmed: true, confirmationIndex: 4 }]);
    const zone = zones.support.find(z => z.source === 'pattern');
    expect(zone).toMatchObject({ formedAt: 2, availableAt: 4, low: 90, high: 100, touches: 0 });
  });

  it('дожи и длинное тело сохраняют собственные книжные границы', () => {
    const dojiZones = BookZones.collect([
      c(100, 100.5, 99.5, 100.2, 0),
      c(100.2, 100.7, 99.7, 100, 1),
      c(100, 106, 100, 100, 2),
      c(100, 100.5, 99.5, 100.2, 3),
    ], 'crypto');
    expect(dojiZones.resistance.some(z => z.source === 'doji' && z.low === 100 && z.high === 106)).toBe(true);

    const bodyZones = BookZones.collect([
      c(100, 100.5, 99.5, 100.2, 0),
      c(100.2, 100.7, 99.7, 100, 1),
      c(100, 100.5, 99.5, 100.2, 2),
      c(100, 110, 99, 109, 3),
    ], 'crypto');
    expect(bodyZones.support.some(z => z.source === 'long-body' && z.low === 99 && z.high === 104.5)).toBe(true);
  });
});


describe('Модельно-специфичные подтверждения продолжения', () => {
  it('верхние смежные белые подтверждаются только закрытием выше максимумов пары', () => {
    const formation = [
      c(100, 105, 99, 104, 0),
      c(104.5, 110, 104, 109.5, 1),
      c(104.5, 110.2, 104.2, 109.7, 2),
    ];
    const candidate = {
      name: 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ', direction: 'long' as const, formationSize: 3,
      patternStartIdx: 0, patternEndIdx: 2, patternLow: 99, patternHigh: 110.2,
    };
    const confirmed = detectPatterns(
      [...formation, c(110, 113, 109.8, 112, 3)], 'D', { market: 'stocks' }, [candidate],
    ).find(pattern => getPatternId(pattern.name) === 'SIDE_BY_SIDE_GAP');
    expect(confirmed).toMatchObject({
      status: 'confirmed', confirmationIndex: 3, priceConfirmed: true, priceDirection: 'bullish',
    });

    const rejected = detectPatterns(
      [...formation, c(110, 112, 109.8, 110.1, 3)], 'D', { market: 'stocks' }, [candidate],
    );
    expect(rejected.some(pattern => getPatternId(pattern.name) === 'SIDE_BY_SIDE_GAP')).toBe(false);

    const pending = detectPatterns(formation, 'D', { market: 'stocks' }, [candidate])
      .find(pattern => getPatternId(pattern.name) === 'SIDE_BY_SIDE_GAP');
    expect(pending).toMatchObject({ status: 'pending', confirmationIndex: null, priceConfirmed: false });
  });

  it('бычий и двойной толчок завершаются собственным баром', () => {
    const bars = [
      c(110, 111, 99, 100, 0), c(99.5, 101, 99.2, 100.5, 1),
      c(100, 101, 89, 90, 2), c(89.5, 91, 89.2, 90.5, 3),
    ];
    for (const [name, index, id] of [
      ['ТОЛЧОК (БЫЧИЙ)', 1, 'THRUSTING_BULL'],
      ['ДВОЙНОЙ ТОЛЧОК (БЫЧИЙ)', 3, 'DOUBLE_THRUSTING_BULL'],
    ] as const) {
      const result = detectPatterns(bars.slice(0, index + 1), 'D', {}, [{
        name, direction: 'long', formationSize: id === 'THRUSTING_BULL' ? 2 : 4,
        patternStartIdx: id === 'THRUSTING_BULL' ? 0 : 0, patternEndIdx: index,
        patternLow: 89, patternHigh: 111,
      }]).find(pattern => getPatternId(pattern.name) === id);
      expect(result).toMatchObject({
        status: 'confirmed', confirmationIndex: index, priceConfirmed: true, priceDirection: 'bullish',
      });
    }
  });

  it('медвежья семья шеи ждёт выхода ниже минимума белой свечи', () => {
    const formation = [c(110, 111, 99, 100, 0), c(99.5, 101, 99.5, 100.5, 1)];
    for (const name of ['ТОЛЧОК', 'НА ШЕЕ', 'НИЖЕ ШЕИ']) {
      const candidate = {
        name, direction: 'short' as const, formationSize: 2,
        patternStartIdx: 0, patternEndIdx: 1, patternLow: 99, patternHigh: 111,
      };
      const pending = detectPatterns(
        [...formation, c(100.5, 101, 99.6, 100.2, 2)], 'D', {}, [candidate],
      )[0];
      expect(pending).toMatchObject({ status: 'pending', priceConfirmed: false });

      const confirmed = detectPatterns([
        ...formation,
        c(100.5, 101, 99.6, 100.2, 2),
        c(100.2, 100.4, 99.4, 99.8, 3),
      ], 'D', {}, [candidate])[0];
      expect(confirmed).toMatchObject({
        status: 'confirmed', confirmationIndex: 3, priceDirection: 'bearish',
      });
    }
  });
});
