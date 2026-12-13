import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { getPatternClassification } from '../../utils/pattern_classification';
import type { PatternId } from '../../utils/pattern_ids';
import type { PatternCandidate } from '../../utils/pattern_scanner';
import {
  generateTradingScenarios,
  SignalGenerator,
  type TargetResolutionContext,
} from '../../utils/signal_generator';

const bar = (index: number, open = 100, high = 101, low = 99, close = 100): Candle =>
  new Candle({ time: index * 1000, open, high, low, close, volume: 100 });
const bars = (count: number): Candle[] => Array.from({ length: count }, (_, i) => bar(i));

const CORE_NAMES: Partial<Record<PatternId, string>> = {
  HAMMER: 'МОЛОТ',
  INVERTED_HAMMER: 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
  DOJI_STAR_BOTTOM: 'ЗВЕЗДА ДОЖИ В ОСНОВАНИИ',
  DOJI: 'ДОДЖИ',
};

function candidate(id: PatternId, end = 2): PatternCandidate {
  const specification = getPatternClassification(id);
  return {
    name: CORE_NAMES[id] ?? specification.bookName,
    direction: specification.direction,
    formationSize: specification.minCandles,
    patternStartIdx: Math.max(0, end - specification.minCandles + 1),
    patternEndIdx: end,
    patternLow: 98,
    patternHigh: 102,
  };
}

const fixedTarget = (context: TargetResolutionContext) => ({
  level: context.direction === 'long' ? context.entryPrice + 4 : context.entryPrice - 4,
  detail: 'фиксированный тестовый структурный ориентир',
  source: 'test',
});

describe('Trading Decision: граница Nison Core и фактического входа', () => {
  it('self-contained модель входит не раньше закрытия последнего бара формации', () => {
    const input = bars(4);
    const scenarios = generateTradingScenarios(input, 'D', {
      candidates: [candidate('HAMMER')], targetResolver: fixedTarget,
    });
    expect(scenarios).toHaveLength(1);
    expect(scenarios[0]).toMatchObject({
      patternId: 'HAMMER', direction: 'long', status: 'confirmed', formationIndex: 2,
      confirmationIndex: 2, entryIndex: 2, entryPrice: 100, stopLoss: 98,
      target: 104, rr: 2, eligible: true, layer: 'C',
    });
    expect(getPatternClassification('HAMMER').direction).toBe('long');
  });

  it('pending не получает entryIndex, а подтверждение следующей свечой переносит вход на неё', () => {
    const input = bars(4);
    const candidates = [candidate('INVERTED_HAMMER', 1)];
    const pending = generateTradingScenarios(input.slice(0, 2), 'D', {
      candidates, targetResolver: fixedTarget,
    })[0];
    expect(pending).toMatchObject({ status: 'pending', entryIndex: null, entryPrice: null, eligible: false });

    input[2] = bar(2, 100.5, 102, 100, 101);
    const confirmed = generateTradingScenarios(input, 'D', { candidates, targetResolver: fixedTarget })[0];
    expect(confirmed).toMatchObject({
      status: 'confirmed', formationIndex: 1, confirmationIndex: 2,
      entryIndex: 2, entryPrice: 101, eligible: true,
    });
  });

  it('invalidated и expired остаются в журнале, но никогда не становятся сделками', () => {
    const invalidatedInput = bars(3);
    invalidatedInput[2] = bar(2, 99, 100, 98, 98.5);
    const invalidated = generateTradingScenarios(invalidatedInput, 'D', {
      candidates: [candidate('INVERTED_HAMMER', 1)], targetResolver: fixedTarget,
    })[0];
    expect(invalidated).toMatchObject({
      status: 'invalidated', invalidationIndex: 2, entryIndex: null, eligible: false,
    });

    const expired = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('DOJI_STAR_BOTTOM', 1)], targetResolver: fixedTarget,
    })[0];
    expect(expired).toMatchObject({
      status: 'expired', expirationIndex: 3, entryIndex: null, eligible: false,
    });
    expect(new SignalGenerator().findSignals(bars(4), 'D', {
      candidates: [candidate('DOJI_STAR_BOTTOM', 1)], targetResolver: fixedTarget,
    })).toEqual([]);
  });

  it('нейтральная и неизвестная модели не получают направление слоя C', () => {
    const unknown = { ...candidate('HAMMER'), name: 'НЕЗАРЕГИСТРИРОВАННАЯ МОДЕЛЬ' };
    const scenarios = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('DOJI'), unknown], targetResolver: fixedTarget,
    });
    expect(scenarios).toEqual([]);
  });

  it('не подменяет отсутствующую структурную цель механическим ATR или RR-тейком', () => {
    const scenario = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('HAMMER')], targetResolver: () => null,
    })[0];
    expect(scenario).toMatchObject({ status: 'confirmed', target: null, eligible: false });
    expect(scenario.reason).toContain('нет доступной структурной цели');
  });

  it('отклоняет неправильный стоп, цель против направления и проектный предел RR', () => {
    const invalidStopInput = bars(4);
    invalidStopInput[2] = bar(2, 97, 98, 96, 97);
    const invalidStop = generateTradingScenarios(invalidStopInput, 'D', {
      candidates: [candidate('HAMMER')], targetResolver: fixedTarget,
    })[0];
    expect(invalidStop.eligible).toBe(false);

    const wrongTarget = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('HAMMER')],
      targetResolver: () => ({ level: 90, detail: 'неверная цель' }),
    })[0];
    expect(wrongTarget).toMatchObject({ eligible: false, rr: null });

    const lowRr = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('HAMMER')],
      targetResolver: context => ({ level: context.entryPrice + 2, detail: '1R' }),
      execution: { minNetRR: 2 },
    })[0];
    expect(lowRr).toMatchObject({ eligible: false, rr: 1, netRr: 1 });
    expect(getPatternClassification('HAMMER').direction).toBe('long');
  });

  it('издержки влияют только на допуск сценария, не на книжное подтверждение', () => {
    const result = generateTradingScenarios(bars(4), 'D', {
      candidates: [candidate('HAMMER')], targetResolver: fixedTarget,
      execution: { costs: { feeRate: 0.01, slippageRate: 0.01 }, maxCostR: 0.1 },
    })[0];
    expect(result).toMatchObject({ status: 'confirmed', confirmationIndex: 2, eligible: false });
    expect(result.costR).toBeGreaterThan(0.1);
  });

  it('возвращает всю историю без скрытого лимита; maxResults действует только явно', () => {
    const candidates = Array.from({ length: 75 }, (_, i) => candidate('HAMMER', i));
    const generator = new SignalGenerator();
    const all = generator.findSignals(bars(75), 'D', { candidates, targetResolver: fixedTarget });
    expect(all).toHaveLength(75);
    expect(all.some(signal => signal.meta.entryIndex < 15)).toBe(true);
    expect(generator.findSignals(bars(75), 'D', {
      candidates, targetResolver: fixedTarget, maxResults: 2,
    })).toHaveLength(2);
  });

  it('полный и prefix-прогоны дают одинаковые вход, стоп и цель', () => {
    const input = bars(8);
    const candidates = [candidate('HAMMER', 3)];
    const lengths: number[] = [];
    const resolver = (context: TargetResolutionContext) => {
      lengths.push(context.closedCandles.length);
      return fixedTarget(context);
    };
    const full = generateTradingScenarios(input, 'D', { candidates, targetResolver: resolver })[0];
    const prefix = generateTradingScenarios(input.slice(0, 4), 'D', { candidates, targetResolver: resolver })[0];
    expect(prefix).toMatchObject({
      entryIndex: full.entryIndex, entryPrice: full.entryPrice,
      stopLoss: full.stopLoss, target: full.target,
    });
    expect(lengths).toEqual([4, 4]);
  });

  it('формирующийся последний бар не попадает в сканер сценариев', () => {
    const input = bars(5);
    Object.assign(input[4], { isForming: true });
    const scenarios = generateTradingScenarios(input, 'D', {
      candidates: [candidate('HAMMER', 4), candidate('HAMMER', 3)], targetResolver: fixedTarget,
    });
    expect(scenarios.map(item => item.formationIndex)).toEqual([3]);
  });

  it('интеграция с общим сканером: молот остаётся бычьим после снижения', () => {
    const trend = Array.from({ length: 25 }, (_, i) => {
      const close = 130 - i * 1.2;
      return bar(i, close + 0.8, close + 1.3, close - 0.5, close);
    });
    const input = [...trend, bar(25, 100, 100.6, 94, 100.5)];
    const scenario = generateTradingScenarios(input).find(item => item.patternId === 'HAMMER');
    expect(scenario).toMatchObject({ direction: 'long', status: 'confirmed', entryIndex: 25, stopLoss: 94 });
  });

  it('будущий пробой сопротивления не изменяет цель уже подтверждённого сценария', () => {
    const prefix = [
      bar(0, 90, 95, 85, 92),
      bar(1, 92, 110, 91, 100),
      bar(2, 100, 105, 95, 100),
      bar(3, 100, 101, 99, 100),
    ];
    const futureBreak = bar(4, 100, 121, 99, 120);
    const scenario = generateTradingScenarios([...prefix, futureBreak], 'D', {
      candidates: [candidate('HAMMER', 3)],
    })[0];
    expect(scenario).toMatchObject({ entryIndex: 3, target: 110, targetSource: 'swing', eligible: true });
  });
});
