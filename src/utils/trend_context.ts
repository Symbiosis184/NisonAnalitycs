import type { Candle } from './candle';
import type { RequiredTrendContext } from './pattern_classification';

export type TrendContextStatus =
  | 'VALID_TREND_CONTEXT'
  | 'LOCAL_CORRECTION_CONTEXT'
  | 'NO_VALID_CONTEXT';

export type StructuralDirection = 'up' | 'down' | 'flat';

export interface PriceLeg {
  direction: Exclude<StructuralDirection, 'flat'>;
  startIndex: number;
  endIndex: number;
  start: number;
  end: number;
}

export interface TrendContextAssessment {
  status: TrendContextStatus;
  required: RequiredTrendContext;
  structuralDirection: StructuralDirection;
  currentLegDirection: StructuralDirection;
  /** Все индексы относятся только к уже переданным закрытым свечам. */
  legs: readonly PriceLeg[];
}

/**
 * Сжимает последовательные движения close в ценовые плечи. Нулевые изменения
 * не создают разворот и не используют будущие свечи для подтверждения пивота.
 */
export function extractPriceLegs(candles: readonly Candle[]): PriceLeg[] {
  const legs: PriceLeg[] = [];
  let anchorIndex = 0;
  for (let i = 1; i < candles.length; i++) {
    const difference = candles[i].close - candles[anchorIndex].close;
    if (difference === 0) continue;
    const direction = difference > 0 ? 'up' : 'down';
    const last = legs[legs.length - 1];
    if (last?.direction === direction && last.endIndex === anchorIndex) {
      last.endIndex = i;
      last.end = candles[i].close;
    } else {
      legs.push({
        direction,
        startIndex: anchorIndex,
        endIndex: i,
        start: candles[anchorIndex].close,
        end: candles[i].close,
      });
    }
    anchorIndex = i;
  }
  return legs;
}

function structuralDirection(candles: readonly Candle[], legs: readonly PriceLeg[]): StructuralDirection {
  if (candles.length < 2 || legs.length === 0) return 'flat';
  const peaks = legs.filter(leg => leg.direction === 'up').map(leg => leg.end);
  const troughs = legs.filter(leg => leg.direction === 'down').map(leg => leg.end);
  if (peaks.length >= 2 && troughs.length >= 2) {
    const rising = peaks[peaks.length - 1] > peaks[peaks.length - 2] &&
      troughs[troughs.length - 1] > troughs[troughs.length - 2];
    const falling = peaks[peaks.length - 1] < peaks[peaks.length - 2] &&
      troughs[troughs.length - 1] < troughs[troughs.length - 2];
    // Чередование одинаковых или разнонаправленных экстремумов — боковик,
    // а не повод выбирать направление по последнему бару.
    return rising ? 'up' : falling ? 'down' : 'flat';
  }
  const move = candles[candles.length - 1].close - candles[0].close;
  return move > 0 ? 'up' : move < 0 ? 'down' : 'flat';
}

/**
 * Качественная формализация книжного контекста без EMA, ATR и фиксированного
 * окна. LOCAL_CORRECTION_CONTEXT означает, что последнее плечо направлено
 * против сохраняющейся структуры; это отдельное состояние, а не новый тренд.
 */
export function assessTrendContext(
  candles: readonly Candle[],
  required: RequiredTrendContext,
): TrendContextAssessment {
  const legs = extractPriceLegs(candles);
  const structural = structuralDirection(candles, legs);
  const lastLeg: PriceLeg | undefined = legs.length > 0 ? legs[legs.length - 1] : undefined;
  const currentLeg: StructuralDirection = lastLeg?.direction ?? 'flat';
  const requiredDirection = required === 'decline' ? 'down' : required === 'rally' ? 'up' : null;

  let status: TrendContextStatus = 'NO_VALID_CONTEXT';
  if (required === 'none') {
    status = 'NO_VALID_CONTEXT';
  } else if (required === 'either') {
    if (structural !== 'flat') {
      status = currentLeg !== 'flat' && currentLeg !== structural
        ? 'LOCAL_CORRECTION_CONTEXT'
        : 'VALID_TREND_CONTEXT';
    }
  } else if (structural === requiredDirection) {
    status = currentLeg !== 'flat' && currentLeg !== structural
      ? 'LOCAL_CORRECTION_CONTEXT'
      : 'VALID_TREND_CONTEXT';
  }

  return {
    status,
    required,
    structuralDirection: structural,
    currentLegDirection: currentLeg,
    legs,
  };
}

export function hasRequiredTrendContext(
  candles: readonly Candle[],
  required: RequiredTrendContext,
): boolean {
  if (required === 'none') return true;
  return assessTrendContext(candles, required).status !== 'NO_VALID_CONTEXT';
}
