// Модельно-специфичные ценовые подтверждения; универсального окна подтверждения нет.
import { Candle } from './candle';
import { getConfirmationRuleById } from './confirmation_rules';
import { getPatternId } from './pattern_ids';

export type SignalStatus = 'pending' | 'confirmed' | 'invalidated' | 'expired';
export interface FormationBoundsLite { patternLow: number; patternHigh: number }
export interface SignalLifecycle {
  status: SignalStatus;
  /** Фактический последний бар формации, а не бар последнего сканирования. */
  formationIndex: number;
  confirmationIndex: number | null;
  invalidationIndex: number | null;
  expirationIndex: number | null;
}

function state(status: SignalStatus, index: number | null, formationIndex: number): SignalLifecycle {
  return {
    status,
    formationIndex,
    confirmationIndex: status === 'confirmed' ? index : null,
    invalidationIndex: status === 'invalidated' ? index : null,
    expirationIndex: status === 'expired' ? index : null,
  };
}

export function resolveSignalLifecycle(
  candles: Candle[], idx: number, direction: 'long' | 'short', _signalClose: number,
  bounds: FormationBoundsLite, closedCount: number, patternName?: string,
): SignalLifecycle {
  if (!Number.isInteger(idx) || idx < 0 || idx >= candles.length) {
    throw new RangeError(`Некорректный индекс формации: ${idx}`);
  }
  const id = getPatternId(patternName ?? '');
  const rule = getConfirmationRuleById(id);
  const lastClosedIdx = Math.min(candles.length - 1, Math.max(-1, closedCount - 1));
  if (idx > lastClosedIdx) return state('pending', null, idx);
  if (rule.kind === 'self') return state('confirmed', idx, idx);
  if (lastClosedIdx <= idx) return state('pending', null, idx);

  const patternCandle = candles[idx];
  const nextIndex = idx + 1;
  const next = candles[nextIndex];

  switch (rule.kind) {
    case 'gapping-doji': {
      const first = candles[idx - 1];
      const midpoint = (first.open + first.close) / 2;
      if (id === 'GAPPING_DOJI_DOWN') {
        if (next.isBullish && next.close > midpoint) return state('confirmed', nextIndex, idx);
        const status = next.isBearish && next.close < patternCandle.close ? 'invalidated' : 'expired';
        return state(status, nextIndex, idx);
      }
      if (next.isBearish && next.close < midpoint) return state('confirmed', nextIndex, idx);
      const status = next.isBullish && next.close > patternCandle.close ? 'invalidated' : 'expired';
      return state(status, nextIndex, idx);
    }
    case 'three-windows': {
      const boundary = id === 'THREE_WINDOWS_UP' ? candles[idx - 1].high : candles[idx - 1].low;
      for (let i = nextIndex; i <= lastClosedIdx; i++) {
        if (id === 'THREE_WINDOWS_UP' && candles[i].close < boundary) return state('confirmed', i, idx);
        if (id === 'THREE_WINDOWS_DOWN' && candles[i].close > boundary) return state('confirmed', i, idx);
      }
      return state('pending', null, idx);
    }
    case 'doji-star': {
      const first = candles[idx - 1];
      const midpoint = (first.open + first.close) / 2;
      const lastWaitIndex = Math.min(lastClosedIdx, idx + (rule.waitCandles ?? 0));
      for (let i = nextIndex; i <= lastWaitIndex; i++) {
        const candle = candles[i];
        if (id === 'DOJI_STAR_TOP') {
          if (candle.isBearish && candle.close < midpoint) return state('confirmed', i, idx);
          if (candle.isBullish) return state('invalidated', i, idx);
        } else {
          if (candle.isBullish && candle.close > midpoint) return state('confirmed', i, idx);
          if (candle.isBearish) return state('invalidated', i, idx);
        }
      }
      return lastClosedIdx >= idx + (rule.waitCandles ?? 0)
        ? state('expired', idx + (rule.waitCandles ?? 0), idx)
        : state('pending', null, idx);
    }
    case 'inverted-hammer': {
      const confirmed = next.open > patternCandle.bodyTop || (next.isBullish && next.close > patternCandle.close);
      return state(confirmed ? 'confirmed' : 'invalidated', nextIndex, idx);
    }
    case 'hanging-man': {
      const confirmed = next.open < patternCandle.bodyBottom || next.close < patternCandle.bodyBottom ||
        (next.isBearish && next.close < patternCandle.close);
      return state(confirmed ? 'confirmed' : 'invalidated', nextIndex, idx);
    }
    case 'two-crows':
      return state(next.high < bounds.patternHigh ? 'confirmed' : 'invalidated', nextIndex, idx);
    case 'last-engulfing': {
      const confirmed = id === 'LAST_ENGULFING_BOTTOM'
        ? next.close > patternCandle.close
        : next.close < patternCandle.close;
      return state(confirmed ? 'confirmed' : 'invalidated', nextIndex, idx);
    }
    case 'side-by-side-up': {
      const pairHigh = Math.max(patternCandle.high, candles[idx - 1].high);
      return state(next.close > pairHigh ? 'confirmed' : 'invalidated', nextIndex, idx);
    }
    case 'neck-break': {
      for (let i = nextIndex; i <= lastClosedIdx; i++) {
        if (direction === 'short' && candles[i].low < patternCandle.low) return state('confirmed', i, idx);
      }
      return state('pending', null, idx);
    }
  }
}

export function resolveSignalStatus(
  candles: Candle[], idx: number, direction: 'long' | 'short', signalClose: number,
  bounds: FormationBoundsLite, closedCount: number, patternName?: string,
): SignalStatus {
  return resolveSignalLifecycle(candles, idx, direction, signalClose, bounds, closedCount, patternName).status;
}

export const STATUS_LABEL: Record<SignalStatus, string> = {
  pending: 'ожидает подтверждения', confirmed: 'подтверждён',
  invalidated: 'подтверждение не выполнено', expired: 'истёк (нет подтверждения)',
};
