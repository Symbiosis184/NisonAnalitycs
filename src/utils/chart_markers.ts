import type { PatternDTO } from '../api/types';
import { getPatternPresentation } from './pattern_presentation';

export type WarningDirection = 'bullish' | 'bearish';
export type WarningDisplayMode = 'all' | 'reversal';

export interface BookWarningPattern {
  name: string;
  type: PatternDTO['type'];
  candleIndex: number;
  confirmationIndex?: number | null;
  confirmed: boolean;
  priceConfirmed?: boolean;
  priceDirection?: WarningDirection;
}

export interface BookWarningMarker {
  time: number;
  candleIndex: number;
  direction: WarningDirection;
  names: string[];
  count: number;
}

export function warningDirection(pattern: BookWarningPattern): WarningDirection | null {
  if (pattern.priceDirection) return pattern.priceDirection;
  return pattern.type === 'bullish' || pattern.type === 'bearish' ? pattern.type : null;
}

export function warningCandleIndex(pattern: BookWarningPattern): number {
  return pattern.confirmationIndex ?? pattern.candleIndex;
}

/**
 * Строит только книжные предупреждения. fromIndex — явная видимая область UI,
 * а не фильтр сканера. Противоположные направления одного бара не смешиваются.
 * mode=reversal скрывает continuation/neutral только на графике; журнал полный.
 */
export function buildBookWarningMarkers(
  patterns: readonly BookWarningPattern[],
  candles: readonly { time: number }[],
  fromIndex = 0,
  mode: WarningDisplayMode = 'all',
): BookWarningMarker[] {
  const groups = new Map<string, BookWarningMarker>();
  const eligible = patterns
    .filter(pattern => {
      const index = warningCandleIndex(pattern);
      const isRequestedKind = mode === 'all' ||
        getPatternPresentation(pattern.name)?.classification.kind === 'reversal';
      return isRequestedKind && pattern.confirmed && pattern.priceConfirmed === true && warningDirection(pattern) !== null
        && index >= Math.max(0, fromIndex) && index < candles.length;
    })
    .sort((a, b) => warningCandleIndex(a) - warningCandleIndex(b) || a.name.localeCompare(b.name));

  for (const pattern of eligible) {
    const candleIndex = warningCandleIndex(pattern);
    const direction = warningDirection(pattern)!;
    const time = Math.floor(candles[candleIndex].time / 1000);
    const key = `${time}|${direction}`;
    const previous = groups.get(key);
    if (previous) {
      previous.names.push(pattern.name);
      previous.count += 1;
    } else {
      groups.set(key, { time, candleIndex, direction, names: [pattern.name], count: 1 });
    }
  }
  return [...groups.values()].sort((a, b) => a.time - b.time || a.direction.localeCompare(b.direction));
}
