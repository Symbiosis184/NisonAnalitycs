import type { PatternId } from './pattern_ids';

export type ConfirmationRuleKind =
  | 'self'
  | 'inverted-hammer'
  | 'hanging-man'
  | 'two-crows'
  | 'last-engulfing'
  | 'side-by-side-up'
  | 'gapping-doji'
  | 'three-windows'
  | 'doji-star'
  | 'neck-break';

export interface ConfirmationRule {
  kind: ConfirmationRuleKind;
  /** Число следующих закрытых свечей; null означает отсутствие книжного срока. */
  waitCandles: number | null;
  source: string;
  description: string;
}

const SELF_RULE: ConfirmationRule = {
  kind: 'self',
  waitCandles: 0,
  source: 'Japanese Candlesticks / Beyond Candlesticks — formation-specific geometry',
  description: 'The last closed candle of the formation completes the pattern; no additional universal confirmation is imposed.',
};

function rule(
  kind: Exclude<ConfirmationRuleKind, 'self'>,
  waitCandles: number | null,
  source: string,
  description: string,
): ConfirmationRule {
  return { kind, waitCandles, source, description };
}

/** Единственный behavior-реестр отдельных последующих подтверждений. */
export const PATTERN_CONFIRMATION_RULES = {
  INVERTED_HAMMER: rule('inverted-hammer', 1, 'Japanese Candlesticks, ch. 5', 'The next session must confirm the inverted hammer bullishly.'),
  HANGING_MAN: rule('hanging-man', 1, 'Japanese Candlesticks, ch. 4', 'The next session must confirm the hanging man bearishly.'),
  TWO_CROWS: rule('two-crows', 1, 'Japanese Candlesticks, ch. 6', 'The fourth session must remain below the formation high.'),
  LAST_ENGULFING_BOTTOM: rule('last-engulfing', 1, 'Beyond Candlesticks, ch. 3', 'The next close must exceed the engulfing candle close.'),
  LAST_ENGULFING_TOP: rule('last-engulfing', 1, 'Beyond Candlesticks, ch. 3', 'The next close must be below the engulfing candle close.'),
  SIDE_BY_SIDE_GAP: rule('side-by-side-up', 1, 'Japanese Candlesticks, ch. 7', 'The next close must exceed both white candles’ highs.'),
  GAPPING_DOJI_UP: rule('gapping-doji', 1, 'Beyond Candlesticks, ch. 3', 'The next session confirms, invalidates or expires the warning.'),
  GAPPING_DOJI_DOWN: rule('gapping-doji', 1, 'Beyond Candlesticks, ch. 3', 'The next session confirms, invalidates or expires the warning.'),
  THREE_WINDOWS_UP: rule('three-windows', null, 'Japanese Candlesticks, ch. 7', 'A close through the latest window boundary completes the warning; no fixed expiry is added.'),
  THREE_WINDOWS_DOWN: rule('three-windows', null, 'Japanese Candlesticks, ch. 7', 'A close through the latest window boundary completes the warning; no fixed expiry is added.'),
  DOJI_STAR_TOP: rule('doji-star', 2, 'Japanese Candlesticks, ch. 5 and 8', 'Confirmation is awaited for up to two following closed sessions.'),
  DOJI_STAR_BOTTOM: rule('doji-star', 2, 'Japanese Candlesticks, ch. 5 and 8', 'Confirmation is awaited for up to two following closed sessions.'),
  THRUSTING: rule('neck-break', null, 'Japanese Candlesticks, ch. 4', 'Continuation confirms when price moves below the white candle low.'),
  IN_NECK: rule('neck-break', null, 'Japanese Candlesticks, ch. 4', 'Continuation confirms when price moves below the white candle low.'),
  ON_NECK: rule('neck-break', null, 'Japanese Candlesticks, ch. 4', 'Continuation confirms when price moves below the white candle low.'),
} satisfies Partial<Record<PatternId, ConfirmationRule>>;

export const CONFIRMATION_REQUIRED_PATTERN_IDS = Object.keys(PATTERN_CONFIRMATION_RULES) as PatternId[];

export function getConfirmationRuleById(id: PatternId | null): ConfirmationRule {
  return id === null ? SELF_RULE : PATTERN_CONFIRMATION_RULES[id as keyof typeof PATTERN_CONFIRMATION_RULES] ?? SELF_RULE;
}

export function requiresPriceConfirmationById(id: PatternId | null): boolean {
  return getConfirmationRuleById(id).kind !== 'self';
}
