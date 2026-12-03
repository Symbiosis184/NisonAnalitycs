import { it } from 'vitest';
import { c, flat } from '../helpers/candles';
import { ZoneVoter } from '../../utils/zone_voter';

it('dbg window down', () => {
  const candles = [
    ...flat(20, 103),
    c(103, 104, 102, 103),
    c(100, 100.5, 98, 99),
    c(99, 100, 97.5, 98),
  ];
  ZoneVoter.clearCache();
  const zones = ZoneVoter.collect(98, candles, 'swing', 'stock');
  for (const z of [...zones.support, ...zones.resistance]) {
    console.log('ZONE lvl=', z.level.toFixed(2), 'src=', z.sources.join(','), 'band=', JSON.stringify(z.bookBand), 'bbi=', z.bandBreakIndex);
  }
});
