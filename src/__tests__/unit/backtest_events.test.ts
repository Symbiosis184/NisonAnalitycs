// Аудит бэктеста: однократный полный сбор подтверждённых событий должен совпадать
// с эталонным пошаговым прогоном fresh-событий. Индексы входа остаются абсолютными,
// а каждый сценарий рассчитывается без данных после фактического бара входа.
import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { signalGenerator, LEGACY_GROSS_RR_POLICY } from '../../utils/signal_generator';
import { runBacktest } from '../../utils/backtest';

function mkCandles(n: number): Candle[] {
  // Основной восходящий тренд с краткими локальными откатами. Бычьи развороты
  // после отката соответствуют major trend и потому допускаются генератором.
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const phase = i % 14;
    let o = price, c: number, hi: number, lo: number;
    if (phase === 12) {
      // молот: малое тело вверху диапазона, длинная нижняя тень тестирует поддержку
      c = price * 1.004;
      o = price * 0.997;
      lo = Math.min(o, c) * 0.965;   // длинная нижняя тень ≥2× тела
      hi = Math.max(o, c) * 1.002;
    } else if (phase === 13) {
      // Продолжение роста после завершённого молота.
      c = price * 1.02;
      o = price * 1.001;
      hi = c * 1.002;
      lo = o * 0.999;
    } else if (phase === 10 || phase === 11) {
      // Двухбаровый локальный откат; прежний максимум остаётся структурной целью.
      c = price * 0.96;
      o = price * 1.001;
      hi = o * 1.003;
      lo = c * 0.998;
    } else {
      // Основной рост.
      c = price * 1.01;
      o = price * 0.999;
      hi = c * 1.002;
      lo = o * 0.998;
    }
    out.push(new Candle({ time: 1_700_000_000 + i * 86400, open: o, high: hi, low: lo, close: c, volume: 1000 + (i % 5) * 120 }));
    price = c;
  }
  return out;
}

describe('backtest event collection (no lookahead, fresh events)', () => {
  it('полный прогон сохраняет сценарии старше 20 и 60 баров и не обрезает список восемью', () => {
    const candles = mkCandles(240);
    const sigs = signalGenerator.findSignals(candles, 'D', { execution: LEGACY_GROSS_RR_POLICY });
    expect(sigs.length).toBeGreaterThan(8);
    expect(sigs.some(s => s.meta.patternEndIdx < candles.length - 60)).toBe(true);
    for (const s of sigs) {
      expect(s.meta.patternEndIdx).toBeGreaterThanOrEqual(0);
      expect(s.meta.patternEndIdx).toBeLessThan(candles.length);
      expect(s.meta.entryIndex ?? s.meta.patternEndIdx).toBeLessThan(candles.length);
    }
    const keys = sigs.map(s => `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('однократный полный сбор совпадает с пошаговыми fresh-событиями без lookahead', () => {
    const candles = mkCandles(120);
    const opts = { execution: LEGACY_GROSS_RR_POLICY } as const;
    const direct = signalGenerator.findSignals(candles, 'D', opts)
      .filter(s => s.status === 'confirmed' && (s.meta.entryIndex ?? -1) >= 60);
    const directByKey = new Map(direct.map(s => [
      `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`,
      s,
    ]));
    const steppedByKey = new Map<string, typeof direct[number]>();

    for (let i = 60; i < candles.length; i++) {
      const sigs = signalGenerator.findSignals(candles.slice(0, i + 1), 'D', opts);
      for (const s of sigs) {
        if (!s.isFreshEvent || s.status !== 'confirmed') continue;
        expect(s.meta.entryIndex).toBe(i);
        const key = `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`;
        expect(steppedByKey.has(key)).toBe(false);
        steppedByKey.set(key, s);
      }
    }

    expect(steppedByKey.size).toBeGreaterThan(0);
    expect([...directByKey.keys()].sort()).toEqual([...steppedByKey.keys()].sort());
    for (const [key, stepped] of steppedByKey) {
      const full = directByKey.get(key)!;
      expect(full.meta.entryIndex).toBe(stepped.meta.entryIndex);
      expect(full.entryPrice).toBe(stepped.entryPrice);
      expect(full.stopLoss).toBe(stepped.stopLoss);
      expect(full.target).toBe(stepped.target);
    }
  }, 90_000);

  it('dedup: same formation returned once per scan call', () => {
    const candles = mkCandles(120);
    const sigs = signalGenerator.findSignals(candles, 'D', { execution: LEGACY_GROSS_RR_POLICY });
    const keys = sigs.map((s) => `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

// === Сигнальный режим (signalManagement): проверка ТЕКУЩЕЙ стратегии целиком ===
describe('runBacktest signalManagement (структурная цель вместо 2R)', () => {
  const mk = (n: number, fn: (i: number) => [number, number, number, number]): Candle[] =>
    Array.from({ length: n }, (_, i) => { const [o, h, l, c] = fn(i); return new Candle({ time: 1000 + i, open: o, high: h, low: l, close: c, volume: 100 }); });

  it('цель ниже механического 2R достигается раньше — исход target по структурному уровню', () => {
    // Паттерн на баре 0: вход close=100, стоп patternLow=98 (risk=2).
    // Механика 2R => тейк 104. Структурная цель живой стратегии => 106 (rr=3 >= minRR=2).
    const candles = mk(5, (i) => (i === 0 ? [99, 101, 97.5, 100] : i === 1 ? [100, 106.1, 98.5, 101] : [101, 101.5, 100.5, 101.2]));
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 106, minRR: 2 } }
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', signalManagement: true, costs: { feeRate: 0, slippageRate: 0 } });
    expect(res.trades).toHaveLength(1);
    expect(res.trades[0].targetPrice).toBeCloseTo(106);
    expect(res.trades[0].outcome).toBe('target');
    expect(res.trades[0].exitIndex).toBe(1); // достигнута на баре с high=106.1
    expect(res.trades[0].grossR).toBeCloseTo(3); // (106-100)/2, а не механические 2R
  });

  it('вход с RR < minRR отсекается (согласованность с порогом генератора >= 2)', () => {
    const candles = mk(5, () => [100, 101.5, 99, 100.5]);
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 101.5, minRR: 2 } } // rr = 1.5/2 < 2
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', signalManagement: true });
    expect(res.trades).toHaveLength(0);
  });

  it('costR и net RR отсекают экономически невыгодный вход даже при gross RR >= 2', () => {
    const candles = mk(5, () => [100, 101.5, 99, 100.5]);
    const costs = { feeRate: 0.001, slippageRate: 0.0005 };
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 99.9, patternHigh: 101, target: { targetPrice: 100.4, minRR: 2, minNetRR: 2, maxCostR: 0.15 } }
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', signalManagement: true, costs });
    expect(res.trades).toHaveLength(0);
  });

  it('цель против направления сделки — сигнал не торгуется', () => {
    const candles = mk(5, () => [100, 101, 99, 100]);
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 90, minRR: 2 } } // лонг, цель ниже входа
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', signalManagement: true });
    expect(res.trades).toHaveLength(0);
  });

  it('без signalManagement поведение прежнее — механический 2R-тейк', () => {
    const candles = mk(5, (i) => (i === 0 ? [99, 101, 97.5, 100] : [100, 102.1, 99.5, 101]));
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 102, minRR: 2 } }
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', costs: { feeRate: 0, slippageRate: 0 } });
    expect(res.trades[0].targetPrice).toBeCloseTo(104); // 2R, структурная цель проигнорирована
  });

  it('гэп лонга через стоп — выход по open, а не по недоступной цене стопа', () => {
    const candles = mk(3, (i) => i === 0 ? [99, 101, 99, 100] : i === 1 ? [95, 101, 94, 100] : [100, 101, 99, 100]);
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 106, minRR: 2 } }
      : null;
    const res = runBacktest(candles, { detect, direction: 'long', signalManagement: true, costs: { feeRate: 0, slippageRate: 0 } });
    expect(res.trades[0]).toMatchObject({ outcome: 'stop', exitIndex: 1, exitPrice: 95 });
    expect(res.trades[0].grossR).toBeCloseTo(-2.5);
  });

  it('гэп шорта через стоп — выход по open с учётом проскальзывания гэпа', () => {
    const candles = mk(3, (i) => i === 0 ? [101, 102, 99, 100] : i === 1 ? [105, 106, 94, 100] : [100, 101, 99, 100]);
    const detect = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 99, patternHigh: 102, target: { targetPrice: 94, minRR: 2 } }
      : null;
    const res = runBacktest(candles, { detect, direction: 'short', signalManagement: true, costs: { feeRate: 0, slippageRate: 0 } });
    expect(res.trades[0]).toMatchObject({ outcome: 'stop', exitIndex: 1, exitPrice: 105 });
    expect(res.trades[0].grossR).toBeCloseTo(-2.5);
  });

  it('гэп через цель — выход по open; одновременный stop/target внутри бара — стоп', () => {
    const targetGap = mk(3, (i) => i === 0 ? [99, 101, 99, 100] : i === 1 ? [108, 109, 107, 108] : [108, 109, 107, 108]);
    const detectTarget = (_h: Candle[], idx: number) => idx === 0
      ? { patternLow: 98, patternHigh: 101, target: { targetPrice: 106, minRR: 2 } }
      : null;
    const targetRes = runBacktest(targetGap, { detect: detectTarget, direction: 'long', signalManagement: true, costs: { feeRate: 0, slippageRate: 0 } });
    expect(targetRes.trades[0]).toMatchObject({ outcome: 'target', exitPrice: 108 });

    const both = mk(3, (i) => i === 0 ? [99, 101, 99, 100] : i === 1 ? [100, 107, 97, 101] : [100, 101, 99, 100]);
    const bothRes = runBacktest(both, { detect: detectTarget, direction: 'long', signalManagement: true, costs: { feeRate: 0, slippageRate: 0 } });
    expect(bothRes.trades[0]).toMatchObject({ outcome: 'stop', exitPrice: 98 });
  });
});
