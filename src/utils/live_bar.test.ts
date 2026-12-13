import { describe, expect, it } from 'vitest';
import { Candle } from './candle';
import { lastClosedOnly, splitLiveBar } from './live_bar';
import { scanPatternCandidates } from './pattern_scanner';
import { BookZones } from './zone_voter';

const c = (time: number, open: number, high: number, low: number, close: number): Candle =>
  new Candle({ time, open, high, low, close, volume: 10 });

describe('закрытая история', () => {
  it('splitLiveBar отбрасывает ровно один хвостовой бар и возвращает его цену', () => {
    const bars = [c(0, 1, 2, 0, 1), c(1, 2, 4, 2, 3), c(2, 4, 6, 4, 5)];
    const { closed, livePrice } = splitLiveBar(bars);
    expect(closed.map(bar => bar.time)).toEqual([0, 1]);
    expect(livePrice).toBe(5);
    expect(splitLiveBar([]).livePrice).toBe(0);
    expect(splitLiveBar([bars[0]]).closed).toHaveLength(1);
  });

  it('lastClosedOnly делает модели и зоны независимыми от живого бара', () => {
    const closed = [
      c(0, 12, 13, 10, 11),
      c(1, 11, 12, 8, 9),
      c(2, 9, 10, 7, 8),
      c(3, 8, 9, 6, 8),
    ];
    const variants = [1, 5, 20, 100].map((liveLow, index) => {
      const raw = [...closed, c(4, 8, 9 + index, liveLow, 8)];
      const onlyClosed = lastClosedOnly(raw);
      return {
        patterns: scanPatternCandidates(onlyClosed, { context: { market: 'crypto' } }),
        zones: BookZones.collect(onlyClosed, 'crypto'),
      };
    });
    for (const variant of variants) expect(variant).toEqual(variants[0]);
  });

  it('prefix-сканирование не изменяет уже завершённые кандидаты при добавлении будущих баров', () => {
    const prefix = [
      c(0, 100, 102, 99, 101), c(1, 101, 103, 100, 102), c(2, 102, 106, 101, 105),
      c(3, 105, 106, 104, 105), c(4, 105, 105, 104, 104), c(5, 104, 103, 100, 101),
    ];
    const future = [c(6, 101, 102, 96, 97), c(7, 97, 98, 94, 95)];
    const before = scanPatternCandidates(prefix, { context: { market: 'crypto' } });
    const after = scanPatternCandidates([...prefix, ...future], { context: { market: 'crypto' } })
      .filter(candidate => candidate.patternEndIdx < prefix.length);
    expect(after).toEqual(before);
  });
});
