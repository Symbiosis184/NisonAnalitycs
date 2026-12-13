// Структурные цели слоя C строятся только по истории, доступной на входе.
// Здесь нет ATR-пола, фиксированного lookback или фильтра «силы» зоны.

import type { Candle } from './candle';
import { detectPatterns } from './patterns';
import { scanPatternCandidates, type PatternCandidate } from './pattern_scanner';
import { BookZones, type ZoneMarket } from './zone_voter';

export interface StructuralTarget {
  level: number;
  kind: 'zone';
  detail: string;
  source: string;
  formedAt: number;
  availableAt: number;
}

/**
 * Ближайшая противоположная книжная зона. Для лонга используется ближняя
 * граница сопротивления, для шорта — ближняя граница поддержки.
 * Все зоны материализуются на prefix, поэтому будущий пробой не меняет прошлый выбор.
 */
export function nearestStructuralTarget(
  entryPrice: number,
  direction: 'long' | 'short',
  closedCandles: Candle[],
  opts: {
    timeframe?: string;
    market?: ZoneMarket;
    patternCandidates?: readonly PatternCandidate[];
  } = {},
): StructuralTarget | null {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0 || closedCandles.length === 0) return null;
  const timeframe = opts.timeframe ?? 'D';
  const market = opts.market ?? 'crypto';
  const patternMarket = market === 'stock' ? 'stocks' : 'crypto';
  const candidates = opts.patternCandidates ?? scanPatternCandidates(closedCandles, {
    context: { timeframe, market: patternMarket },
  });
  const completed = detectPatterns(closedCandles, timeframe, { market: patternMarket }, candidates);
  const zones = BookZones.collect(closedCandles, market, candidates, completed);
  const source = direction === 'long' ? zones.resistance : zones.support;
  const candidatesInDirection = source.map(zone => ({
    zone,
    level: direction === 'long' ? zone.low : zone.high,
  })).filter(item => Number.isFinite(item.level) && item.level > 0 &&
    (direction === 'long' ? item.level > entryPrice : item.level < entryPrice));

  candidatesInDirection.sort((a, b) => {
    const distanceA = Math.abs(a.level - entryPrice);
    const distanceB = Math.abs(b.level - entryPrice);
    return distanceA - distanceB || b.zone.formedAt - a.zone.formedAt ||
      a.zone.source.localeCompare(b.zone.source) || a.level - b.level;
  });
  const best = candidatesInDirection[0];
  if (!best) return null;
  return {
    level: best.level,
    kind: 'zone',
    detail: direction === 'long' ? 'ближайшая зона сопротивления' : 'ближайшая зона поддержки',
    source: best.zone.source,
    formedAt: best.zone.formedAt,
    availableAt: best.zone.availableAt,
  };
}
