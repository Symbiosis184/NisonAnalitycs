// Длинное тело — ОДНА книжная зона, а не две точки.
// ЗГ гл. 2, рис. 2.11: белая свеча задаёт полосу [low…середина тела],
// чёрная — [середина тела…high]. Правило 3× приведено в книге как мнение
// некоторых трейдеров, поэтому здесь проверяется относительная длина, а не 3×.
import { describe, it, expect, beforeEach } from 'vitest';
import { Candle } from '../../utils/candle';
import { ZoneVoter } from '../../utils/zone_voter';

const mk = (time: number, open: number, high: number, low: number, close: number, volume = 100) =>
  new Candle({ time, open, high, low, close, volume });

const neutral = (count: number, startTime = 1) =>
  Array.from({ length: count }, (_, i) => mk(startTime + i, 99.95, 100.3, 99.7, 100.05));

const longBodyHistory = [
  ...neutral(25),
  mk(26, 100, 103.4, 99.5, 103),
  mk(27, 103, 103.2, 101.8, 102.2),
  mk(28, 102.2, 102.4, 100.6, 101.2),
  mk(29, 101.2, 101.4, 99.8, 100.8),
  mk(30, 100.8, 101.6, 100.4, 101.4),
  mk(31, 101.4, 101.8, 101.0, 101.6),
  mk(32, 101.6, 102.0, 101.2, 101.8),
  mk(33, 101.8, 102.2, 101.5, 102.0),
  mk(34, 102.0, 102.4, 101.7, 102.2),
  mk(35, 102.2, 102.6, 101.9, 102.4),
];

const collectDirect = (hist: Candle[]) => {
  const supMap = new Map(); const resMap = new Map();
  (ZoneVoter as any).addLongBodyLevels(hist, supMap, resMap, {
    tolerance: 0.005, breakPct: 0.003, lookback: 150, swingSpan: 3,
  });
  return { supMap, resMap };
};

describe('Длинное тело как книжная зона', () => {
  beforeEach(() => ZoneVoter.clearCache());

  it('белое тело создаёт одну полосу [low…mid] с правильной геометрией', () => {
    const lastClose = longBodyHistory[longBodyHistory.length - 1].close;
    const zones = ZoneVoter.collect(lastClose, longBodyHistory, 'swing');
    const zone = zones.support.find((z) => z.sources.includes('long-body') && Math.abs(z.level - 100.5) < 0.01);
    expect(zone).toBeDefined();
    expect(zone!.halfWidth).toBeCloseTo(1, 6);
    expect(zone!.touches).toBe(0);
    expect(zone!.reasons.some((r) => /основания свечи, включая нижнюю тень/.test(r))).toBe(true);
  });

  it('откат в любую часть полосы распознаётся как поддержка', () => {
    const lastClose = longBodyHistory[longBodyHistory.length - 1].close;
    expect(ZoneVoter.isNearSupport(101.0, longBodyHistory, 0.015, 'swing')).toBe(true);
    expect(ZoneVoter.isNearSupport(lastClose, longBodyHistory, 0.015, 'swing')).toBe(true);
  });

  it('чёрное тело создаёт полосу [mid…high]', () => {
    const hist = [
      ...neutral(25),
      mk(26, 103, 103.5, 99.6, 100),
      mk(27, 100, 101.2, 99.8, 101),
      mk(28, 101, 101.6, 100.6, 100.9),
      mk(29, 100.9, 101.3, 100.4, 100.7),
      mk(30, 100.7, 101.1, 100.4, 100.6),
      mk(31, 100.6, 101.0, 100.3, 100.5),
      mk(32, 100.5, 100.9, 100.2, 100.4),
      mk(33, 100.4, 100.8, 100.1, 100.3),
      mk(34, 100.3, 100.7, 100.0, 100.2),
      mk(35, 100.2, 100.6, 99.9, 100.1),
    ];
    const zones = ZoneVoter.collect(hist[hist.length - 1].close, hist, 'swing');
    const zone = zones.resistance.find((z) => z.sources.includes('long-body') && Math.abs(z.level - 102.5) < 0.01);
    expect(zone).toBeDefined();
    expect(zone!.halfWidth).toBeCloseTo(1, 6);
    expect(zone!.reasons.some((r) => /вершины свечи, включая верхнюю тень/.test(r))).toBe(true);
  });

  it('не требует 3× и допускает длинное тело непосредственно после дожи', () => {
    const hist = [
      ...Array.from({ length: 25 }, (_, i) => mk(i + 1, 100, 100.3, 99.7, 100)),
      mk(26, 100, 103.4, 99.5, 103),
      mk(27, 103, 103.2, 102, 102.5),
      ...Array.from({ length: 10 }, (_, i) => mk(28 + i, 102.5, 102.8, 102.2, 102.6)),
    ];
    const zones = ZoneVoter.collect(hist[hist.length - 1].close, hist, 'swing');
    const zone = zones.support.find((z) => z.sources.includes('long-body'));
    expect(zone).toBeDefined();
    expect(zone!.level).toBeCloseTo(100.5, 6);
  });

  it('отсекает тело, которое не является длинным относительно предшествующих', () => {
    const hist = [
      ...Array.from({ length: 20 }, (_, i) => mk(i + 1, 100, 101.2, 99.8, 101)),
      // body=1.0 < 1.5× медианы предшествующих тел; уровень около 200 изолирован.
      mk(21, 200, 201.2, 199.8, 201),
    ];
    const { supMap, resMap } = collectDirect(hist);
    const all = [...supMap.entries(), ...resMap.entries()] as Array<[number, any]>;
    expect(all.some(([level]) => level > 150)).toBe(false);
  });

  it('доля тела 30% диапазона не проходит проектную формализацию длинного тела', () => {
    const hist = [
      mk(1, 100, 100.2, 99.8, 100),
      mk(2, 100, 102, 100, 100.6),
    ];
    const { supMap, resMap } = collectDirect(hist);
    expect(supMap.size + resMap.size).toBe(0);
  });
});
