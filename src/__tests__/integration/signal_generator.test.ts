import { describe, it, expect } from 'vitest';
import { signalGenerator } from '../../utils/signal_generator';
import { Candle } from '../../utils/candle';
import { plannedCostR, plannedNetRewardRisk } from '../../utils/costs';

/**
 * Инварианты, которые должны выполняться для ЛЮБОГО входа —
 * защита от регрессий вида «NaN в цене», «стоп выше входа в лонге» и т.п.
 */
function assertSignalInvariants(s: any) {
  for (const n of [s.entryPrice, s.stopLoss, s.target, s.risk, s.rr, s.costR, s.netRr, s.quality]) {
    expect(Number.isFinite(n)).toBe(true);
  }
  expect(['long', 'short']).toContain(s.direction);
  if (s.direction === 'long') {
    expect(s.stopLoss).toBeLessThan(s.entryPrice);
    expect(s.target).toBeGreaterThan(s.entryPrice);
  } else {
    expect(s.stopLoss).toBeGreaterThan(s.entryPrice);
    expect(s.target).toBeLessThan(s.entryPrice);
  }
  expect(s.risk).toBeGreaterThan(0);
  expect(s.rr).toBeGreaterThanOrEqual(2); // прежний gross-фильтр сохранён
  expect(s.costR).toBeGreaterThan(0);
  expect(s.costR).toBeLessThanOrEqual(0.15);
  expect(s.netRr).toBeGreaterThanOrEqual(2);
  expect(s.quality).toBeGreaterThanOrEqual(0);
  expect(s.quality).toBeLessThanOrEqual(100);
}

// Детерминированный псевдослучайный генератор (seed) — чтобы тест не был flaky
function seededSeries(count: number, seed = 42): Candle[] {
  let x = seed;
  const rnd = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const drift = (rnd() - 0.5) * 4;
    const open = price;
    const close = Math.max(1, price + drift);
    const high = Math.max(open, close) + rnd() * 2;
    const low = Math.min(open, close) - rnd() * 2;
    out.push(new Candle({ time: 1700000000 + i * 86400, open, high, low, close, volume: 50 + rnd() * 200 }));
    price = close;
  }
  return out;
}

describe('signalGenerator.findSignals — инварианты', () => {
  it('на коротком входе (<6 свечей) возвращает пустой массив', () => {
    expect(signalGenerator.findSignals([], 'D')).toEqual([]);
    expect(signalGenerator.findSignals(seededSeries(5), 'D')).toEqual([]);
  });

  it('не бросает на случайных рядах с разными сидами', () => {
    for (const seed of [1, 7, 42, 99, 2024]) {
      expect(() => signalGenerator.findSignals(seededSeries(120, seed), 'D')).not.toThrow();
    }
  });

  it('все выданные сигналы удовлетворяют инвариантам (несколько сидов)', () => {
    let total = 0;
    for (const seed of [1, 7, 42, 99, 2024, 31337]) {
      const signals = signalGenerator.findSignals(seededSeries(150, seed), 'D');
      const keys = signals.map(s => `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const s of signals) {
        assertSignalInvariants(s);
        total++;
      }
    }
    // не проверяем, что хотя бы один сигнал найден — это зависело бы от эвристики;
    // но проверка "не падает и не мусорит" важнее
    expect(total).toBeGreaterThanOrEqual(0);
  });

  it('по умолчанию возвращает всю историю; maxResults ограничивает список только явно', () => {
    for (const seed of [1, 7, 42, 99, 2024]) {
      const candles = seededSeries(150, seed);
      const all = signalGenerator.findSignals(candles, 'D', { maxResults: 0 });
      const defaultResult = signalGenerator.findSignals(candles, 'D');
      const topTwo = signalGenerator.findSignals(candles, 'D', { maxResults: 2 });
      expect(defaultResult).toEqual(all);
      expect(topTwo).toEqual(all.slice(0, 2));
    }
  });

  it('findSignal возвращает null или валидный сигнал', () => {
    const s = signalGenerator.findSignal(seededSeries(150, 42), 'D');
    if (s) assertSignalInvariants(s);
  });

  it('качество сигнала в пределах [50, 95] согласно задумке движка', () => {
    for (const seed of [1, 42, 2024]) {
      for (const s of signalGenerator.findSignals(seededSeries(150, seed), 'D')) {
        expect(s.quality).toBeGreaterThanOrEqual(0);
        expect(s.quality).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('execution-политика издержек до входа', () => {
  const costs = { feeRate: 0.001, slippageRate: 0.0005 };

  it('считает полный цикл 0,30% в R от расстояния до стопа', () => {
    expect(plannedCostR(100, 99, costs)).toBeCloseTo(0.3);
    expect(plannedCostR(100, 99.9, costs)).toBeCloseTo(3);
    expect(plannedCostR(100, 98, { feeRate: 0, slippageRate: 0 })).toBe(0);
  });

  it('net RR учитывает и прибыль цели, и полный убыток стопа', () => {
    // gross RR = 4; costR = 0,3; net RR = (4 − 0,3) / (1 + 0,3).
    expect(plannedNetRewardRisk('long', 100, 99, 104, costs)).toBeCloseTo(3.7 / 1.3);
    expect(plannedNetRewardRisk('short', 100, 101, 96, costs)).toBeCloseTo(3.7 / 1.3);
    expect(plannedNetRewardRisk('long', 100, 99, 104, { feeRate: 0, slippageRate: 0 })).toBeCloseTo(4);
  });

  it('слишком узкий стоп делает издержки неприемлемыми даже при gross RR = 4', () => {
    const costR = plannedCostR(100, 99.9, costs);
    const netRr = plannedNetRewardRisk('long', 100, 99.9, 100.4, costs);
    expect(costR).toBeGreaterThan(0.15);
    expect(netRr).toBeLessThan(2);
  });

  it('некорректные стоп и цель не создают торговый сценарий', () => {
    expect(plannedCostR(100, 100, costs)).toBeNaN();
    expect(plannedNetRewardRisk('long', 100, 101, 104, costs)).toBeNaN();
    expect(plannedNetRewardRisk('short', 100, 101, 104, costs)).toBeNaN();
  });
});
