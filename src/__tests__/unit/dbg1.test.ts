import { describe, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { ZoneVoter } from '../../utils/zone_voter';
const mk = (time: number, open: number, high: number, low: number, close: number, volume = 100) =>
  new Candle({ time, open, high, low, close, volume });

describe('dbg', () => {
  it('task2 flip debug', () => {
    const hist = [
      ...Array.from({ length: 40 }, (_, i) => mk(i + 1, 99.95, 100.3, 99.7, 100.05)),
      mk(41, 100, 103.4, 99.5, 103),
      mk(42, 103, 103.2, 101.8, 102.2),
      mk(43, 99.0, 99.2, 98.5, 98.8),
      mk(44, 98.8, 99.0, 98.2, 98.5),
      mk(45, 98.5, 98.8, 98.0, 98.2),
      mk(46, 98.2, 98.5, 97.5, 98.0),
      mk(47, 98.0, 98.5, 97.8, 98.2),
      mk(48, 98.2, 98.8, 98.0, 98.5),
      mk(49, 98.5, 99.0, 98.2, 98.8),
      mk(50, 98.8, 99.5, 98.5, 99.2),
      mk(51, 99.2, 100.0, 99.0, 99.8),
      mk(52, 99.8, 102.0, 99.5, 101.8),
      mk(53, 101.8, 102.2, 101.5, 102.0),
      mk(54, 102.0, 102.5, 101.8, 102.2),
      mk(55, 102.2, 102.8, 102.0, 102.5),
    ];
    const zones = ZoneVoter.collect(hist[hist.length - 1].close, hist, 'swing');
    console.log('SUP', JSON.stringify(zones.support.map(z => ({ lvl: z.level, src: z.sources, bb: z.bookBand, bbi: z.bandBreakIndex }))));
    console.log('RES', JSON.stringify(zones.resistance.map(z => ({ lvl: z.level, src: z.sources, bb: z.bookBand, bbi: z.bandBreakIndex, r: z.reasons }))));
  });
});
