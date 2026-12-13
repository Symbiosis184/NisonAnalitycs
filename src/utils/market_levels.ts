import type { MarketOverviewItem, ZoneDTO } from '../api/types';

export type MarketZoneSide = 'support' | 'resistance';

export interface NearbyMarketZone {
  zone: ZoneDTO;
  /** Расстояние от цены до фактической границы диапазона; 0 внутри зоны. */
  distance: number;
  distancePct: number | null;
  containsPrice: boolean;
}

function isValidZone(zone: ZoneDTO): boolean {
  return Number.isFinite(zone.low) && Number.isFinite(zone.high) && zone.low <= zone.high;
}

/**
 * Выбирает ближайшую зону только с корректной стороны текущей цены.
 * Пробитая ранее зона допускается: BookZones уже изменил её текущую role после
 * смены полярности. Касания и доходность в ранжировании не участвуют.
 */
export function nearestMarketZone(
  zones: readonly ZoneDTO[],
  price: number,
  side: MarketZoneSide,
): NearbyMarketZone | null {
  if (!Number.isFinite(price) || price < 0) return null;
  let nearest: NearbyMarketZone | null = null;

  for (const zone of zones) {
    if (!isValidZone(zone)) continue;
    if (side === 'support' && zone.low > price) continue;
    if (side === 'resistance' && zone.high < price) continue;

    const containsPrice = price >= zone.low && price <= zone.high;
    const distance = containsPrice
      ? 0
      : side === 'support'
        ? price - zone.high
        : zone.low - price;
    const candidate: NearbyMarketZone = {
      zone,
      distance,
      distancePct: price > 0 ? distance / price * 100 : null,
      containsPrice,
    };

    if (!nearest || candidate.distance < nearest.distance ||
      (candidate.distance === nearest.distance && candidate.zone.availableAt > nearest.zone.availableAt)) {
      nearest = candidate;
    }
  }
  return nearest;
}

export function nearestMarketZones(item: Pick<MarketOverviewItem, 'price' | 'support' | 'resistance'>) {
  return {
    support: nearestMarketZone(item.support, item.price, 'support'),
    resistance: nearestMarketZone(item.resistance, item.price, 'resistance'),
  };
}

type OverviewPattern = MarketOverviewItem['patterns'][number];

/** Карточка показывает свежие подтверждения, а не первые события сканера. */
export function latestConfirmedPatterns(
  patterns: readonly OverviewPattern[],
  count = 2,
): OverviewPattern[] {
  return patterns
    .filter(pattern => pattern.confirmed)
    .sort((a, b) => (b.confirmedTime ?? -Infinity) - (a.confirmedTime ?? -Infinity))
    .slice(0, Math.max(0, count));
}

