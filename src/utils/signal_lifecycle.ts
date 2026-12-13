// Модельно-специфичные ценовые подтверждения; универсального окна подтверждения нет.
import { Candle } from './candle';
import { getPatternId } from './pattern_ids';

export type SignalStatus = 'pending' | 'confirmed' | 'invalidated' | 'expired';
export interface FormationBoundsLite { patternLow: number; patternHigh: number }
export interface SignalLifecycle {
  status: SignalStatus;
  confirmationIndex: number | null;
  invalidationIndex: number | null;
  expirationIndex: number | null;
}
function state(status: SignalStatus, index: number | null): SignalLifecycle {
  return {
    status,
    confirmationIndex: status === 'confirmed' ? index : null,
    invalidationIndex: status === 'invalidated' ? index : null,
    expirationIndex: null,
  };
}

export function resolveSignalLifecycle(
  candles: Candle[], idx: number, direction: 'long' | 'short', _signalClose: number,
  bounds: FormationBoundsLite, closedCount: number, patternName?: string,
): SignalLifecycle {
  const id = getPatternId(patternName ?? '');
  const lastClosedIdx = Math.min(candles.length - 1, closedCount - 1);
  if (lastClosedIdx <= idx) return state('pending', null);
  const patternCandle = candles[idx];
  const nextIndex = idx + 1;
  const next = candles[nextIndex];

  if (id === 'GAPPING_DOJI_DOWN' || id === 'GAPPING_DOJI_UP') {
    const first = candles[idx - 1];
    const midpoint = (first.open + first.close) / 2;
    if (id === 'GAPPING_DOJI_DOWN') {
      if (next.isBullish && next.close > midpoint) return state('confirmed', nextIndex);
      return next.isBearish && next.close < patternCandle.close ? state('invalidated', nextIndex) : state('expired', nextIndex);
    }
    if (next.isBearish && next.close < midpoint) return state('confirmed', nextIndex);
    return next.isBullish && next.close > patternCandle.close ? state('invalidated', nextIndex) : state('expired', nextIndex);
  }
  if (id === 'THREE_WINDOWS_UP' || id === 'THREE_WINDOWS_DOWN') {
    const boundary = id === 'THREE_WINDOWS_UP' ? candles[idx - 1].high : candles[idx - 1].low;
    for (let i = nextIndex; i <= lastClosedIdx; i++) {
      if (id === 'THREE_WINDOWS_UP' && candles[i].close < boundary) return state('confirmed', i);
      if (id === 'THREE_WINDOWS_DOWN' && candles[i].close > boundary) return state('confirmed', i);
    }
    return state('pending', null);
  }
  if (id === 'DOJI_STAR_TOP' || id === 'DOJI_STAR_BOTTOM') {
    const first = candles[idx - 1];
    const midpoint = (first.open + first.close) / 2;
    const lastWaitIndex = Math.min(lastClosedIdx, idx + 2);
    for (let i = nextIndex; i <= lastWaitIndex; i++) {
      const candle = candles[i];
      if (id === 'DOJI_STAR_TOP') {
        if (candle.isBearish && candle.close < midpoint) return state('confirmed', i);
        if (candle.isBullish) return state('invalidated', i);
      } else {
        if (candle.isBullish && candle.close > midpoint) return state('confirmed', i);
        if (candle.isBearish) return state('invalidated', i);
      }
    }
    return lastClosedIdx >= idx + 2 ? state('expired', idx + 2) : state('pending', null);
  }
  if (id === 'INVERTED_HAMMER') {
    const confirmed = next.open > patternCandle.bodyTop || (next.isBullish && next.close > patternCandle.close);
    return state(confirmed ? 'confirmed' : 'invalidated', nextIndex);
  }
  if (id === 'HANGING_MAN') {
    const confirmed = next.open < patternCandle.bodyBottom || next.close < patternCandle.bodyBottom ||
      (next.isBearish && next.close < patternCandle.close);
    return state(confirmed ? 'confirmed' : 'invalidated', nextIndex);
  }
  if (id === 'TWO_CROWS') {
    return state(next.high < bounds.patternHigh ? 'confirmed' : 'invalidated', nextIndex);
  }
  if (id === 'LAST_ENGULFING_BOTTOM' || id === 'LAST_ENGULFING_TOP') {
    const confirmed = id === 'LAST_ENGULFING_BOTTOM' ? next.close > patternCandle.close : next.close < patternCandle.close;
    return state(confirmed ? 'confirmed' : 'invalidated', nextIndex);
  }
  if (id === 'SIDE_BY_SIDE_GAP') {
    const pairHigh = Math.max(patternCandle.high, candles[idx - 1].high);
    return state(next.close > pairHigh ? 'confirmed' : 'invalidated', nextIndex);
  }
  if (id === 'THRUSTING' || id === 'IN_NECK' || id === 'ON_NECK') {
    for (let i = idx + 1; i <= lastClosedIdx; i++) {
      if (direction === 'short' && candles[i].low < patternCandle.low) return state('confirmed', i);
    }
    return state('pending', null);
  }
  return state('confirmed', idx);
}
export function resolveSignalStatus(candles: Candle[], idx: number, direction: 'long' | 'short', signalClose: number, bounds: FormationBoundsLite, closedCount: number, patternName?: string): SignalStatus {
  return resolveSignalLifecycle(candles, idx, direction, signalClose, bounds, closedCount, patternName).status;
}
export const STATUS_LABEL: Record<SignalStatus, string> = {
  pending: 'ожидает подтверждения', confirmed: 'подтверждён',
  invalidated: 'подтверждение не выполнено', expired: 'истёк (нет подтверждения)',
};
