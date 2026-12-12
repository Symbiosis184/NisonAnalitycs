import { describe, it, expect } from 'vitest';

interface P {
  name: string;
  type: 'bullish' | 'bearish' | 'neutral';
  candleIndex: number;
  confirmationIndex?: number | null;
  confidence: number;
  confirmed: boolean;
  priceConfirmed?: boolean;
  priceDirection?: 'bullish' | 'bearish';
}
interface C { time: number; open: number; high: number; low: number; close: number; volume: number }

function direction(pattern: P): 'bullish' | 'bearish' | null {
  if (pattern.priceDirection) return pattern.priceDirection;
  return pattern.type === 'bullish' || pattern.type === 'bearish' ? pattern.type : null;
}

// Контракт данных CandlestickChart: candleIndex хранит конец формации, а время
// маркера и tooltip определяются фактическим confirmationIndex.
function buildMarkers(patterns: P[], candles: C[]) {
  const markerIndex = (p: P) => p.confirmationIndex ?? p.candleIndex;
  const valid = patterns.filter(p => {
    const i = markerIndex(p);
    return p.confirmed && p.priceConfirmed === true && direction(p) !== null && i >= 0 && i < candles.length;
  }).sort((a, b) => b.confidence - a.confidence);
  const byTime = new Map<string, { pattern: P; count: number; names: string[] }>();
  for (const p of valid) {
    const t = String(Math.floor(candles[markerIndex(p)].time / 1000));
    const prev = byTime.get(t);
    if (prev) {
      prev.count += 1;
      prev.names.push(p.name);
    } else {
      byTime.set(t, { pattern: p, count: 1, names: [p.name] });
    }
  }
  return [...byTime.entries()].map(([time, { pattern, count, names }]) => ({
    time: Number(time),
    position: direction(pattern) === 'bullish' ? 'belowBar' : 'aboveBar',
    count,
    __tip: names.join(' | '),
  }));
}

const mkCandles = (n: number, startMs: number, stepMs: number): C[] =>
  Array.from({ length: n }, (_, i) => ({
    time: startMs + i * stepMs, open: 100, high: 101, low: 99, close: 100, volume: 10,
  }));

const directional = (overrides: Partial<P> = {}): P => ({
  name: 'МОДЕЛЬ', type: 'bullish', candleIndex: 2, confidence: 78,
  confirmed: true, priceConfirmed: true, priceDirection: 'bullish', ...overrides,
});

describe('chart tooltip и фактический бар подтверждения', () => {
  it('маркер ставится на confirmationIndex, а не задним числом на конец формации', () => {
    const candles = mkCandles(6, 1700000000500, 60000);
    const markers = buildMarkers([
      directional({ name: 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ', type: 'bearish', priceDirection: 'bearish', candleIndex: 2, confirmationIndex: 4 }),
    ], candles);
    expect(markers).toHaveLength(1);
    expect(markers[0].time).toBe(Math.floor(candles[4].time / 1000));
    expect(markers[0].time).not.toBe(Math.floor(candles[2].time / 1000));
    expect(markers[0].position).toBe('aboveBar');
  });

  it('без отдельного подтверждения используется последняя свеча формации', () => {
    const candles = mkCandles(5, 1700000000000, 60000);
    const markers = buildMarkers([directional({ confirmationIndex: null })], candles);
    expect(markers[0].time).toBe(Math.floor(candles[2].time / 1000));
  });

  it('несколько моделей на одном confirmation bar дают одну стрелку и общий tooltip', () => {
    const candles = mkCandles(10, 1700000000000, 60000);
    const markers = buildMarkers([
      directional({ name: 'МОДЕЛЬ A', candleIndex: 2, confirmationIndex: 4, confidence: 80 }),
      directional({ name: 'МОДЕЛЬ B', candleIndex: 3, confirmationIndex: 4, confidence: 60 }),
    ], candles);
    expect(markers).toHaveLength(1);
    expect(markers[0].count).toBe(2);
    expect(markers[0].__tip).toBe('МОДЕЛЬ A | МОДЕЛЬ B');
  });

  it('pending и нейтральный дожи самостоятельной стрелки не получают', () => {
    const candles = mkCandles(5, 1700000000000, 60000);
    const markers = buildMarkers([
      directional({ confirmed: false, priceConfirmed: false, confirmationIndex: null }),
      directional({ name: 'ДОДЖИ', type: 'neutral', priceDirection: undefined, priceConfirmed: false }),
    ], candles);
    expect(markers).toHaveLength(0);
  });
});
