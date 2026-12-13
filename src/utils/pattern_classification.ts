import { getPatternId, isActiveBookPatternId, type PatternId } from './pattern_ids';

export type BookPatternDirection = 'long' | 'short' | 'neutral';
export type BookPatternKind = 'reversal' | 'continuation' | 'neutral';
export type RequiredTrendContext = 'decline' | 'rally' | 'either' | 'none';
export type SpecificationVerification = 'PARTIAL' | 'UNVERIFIED';

export interface PatternClassification {
  bookName: string;
  direction: BookPatternDirection;
  kind: BookPatternKind;
  requiredTrend: RequiredTrendContext;
  minCandles: number;
  geometry: string;
  confirmation: string;
  invalidation: string;
  source: string;
  verification: SpecificationVerification;
}

const SELF = 'The formation completes on its own last closed candle.';
const OBSERVATION = 'Book observation only; no directional trade confirmation is implied.';
const NOT_FORMALIZED = 'No separate numerical invalidation rule is formalized.';
const PARTIAL = 'PARTIAL' as const;
const UNVERIFIED = 'UNVERIFIED' as const;

function spec(
  bookName: string,
  direction: BookPatternDirection,
  kind: BookPatternKind,
  requiredTrend: RequiredTrendContext,
  minCandles: number,
  geometry: string,
  source: string,
  confirmation = SELF,
  invalidation = NOT_FORMALIZED,
  verification: SpecificationVerification = PARTIAL,
): PatternClassification {
  return {
    bookName, direction, kind, requiredTrend, minCandles, geometry,
    confirmation, invalidation, source, verification,
  };
}

/**
 * Единственный источник классификации для всех стабильных PatternId.
 * PARTIAL не означает полного книжного подтверждения реализации: геометрия,
 * подтверждение и эталонные OHLC-тесты проверяются отдельными спринтами.
 */
export const PATTERN_CLASSIFICATION = {
  HAMMER: spec('Hammer', 'long', 'reversal', 'decline', 1, 'Small body near the high; lower shadow at least twice the body; tiny upper shadow allowed.', 'Japanese Candlesticks, ch. 3–4'),
  IMPERFECT_HAMMER: spec('Imperfect Hammer', 'long', 'reversal', 'decline', 1, 'Hammer-family shape with a documented non-ideal proportion.', 'Japanese Candlesticks, fig. 4.8–4.9', SELF, NOT_FORMALIZED, UNVERIFIED),
  INVERTED_HAMMER: spec('Inverted Hammer', 'long', 'reversal', 'decline', 1, 'Small body near the low; upper shadow at least twice the body; tiny lower shadow allowed.', 'Japanese Candlesticks, ch. 5', 'A following closed candle must provide bullish confirmation.', 'A following candle without the required bullish confirmation invalidates the warning.'),
  HANGING_MAN: spec('Hanging Man', 'short', 'reversal', 'rally', 1, 'Hammer geometry after a rally.', 'Japanese Candlesticks, ch. 4', 'A following closed candle must provide bearish confirmation.', 'A following candle without the required bearish confirmation invalidates the warning.'),
  SHOOTING_STAR: spec('Shooting Star', 'short', 'reversal', 'rally', 1, 'Small body near the low and long upper shadow at a new price-leg high.', 'Japanese Candlesticks, ch. 5'),
  BULLISH_ENGULFING: spec('Bullish Engulfing', 'long', 'reversal', 'decline', 2, 'A white real body engulfs the preceding black real body.', 'Japanese Candlesticks, ch. 4'),
  BEARISH_ENGULFING: spec('Bearish Engulfing', 'short', 'reversal', 'rally', 2, 'A black real body engulfs the preceding white real body.', 'Japanese Candlesticks, ch. 4'),
  COLLAPSING_DOJI_STAR: spec('Collapsing Doji Star', 'short', 'reversal', 'rally', 3, 'A doji drops below a white candle and a following black candle drops again.', 'Beyond Candlesticks, ch. 3'),
  GAPPING_DOJI_UP: spec('Gapping Doji Up', 'short', 'reversal', 'rally', 2, 'A doji gaps upward after a long white candle.', 'Beyond Candlesticks, ch. 3', 'A following black close below the first candle midpoint confirms.', 'A strong white following candle invalidates; an ambiguous candle expires the warning.'),
  GAPPING_DOJI_DOWN: spec('Gapping Doji Down', 'long', 'reversal', 'decline', 2, 'A doji gaps downward after a long black candle.', 'Beyond Candlesticks, ch. 3', 'A following white close above the first candle midpoint confirms.', 'A strong black following candle invalidates; an ambiguous candle expires the warning.'),
  TWO_BLACK_GAPPING: spec('Two Black Gapping Candles', 'short', 'continuation', 'decline', 3, 'Two falling black candles follow a downside window.', 'Japanese Candlesticks, ch. 7'),
  THREE_WINDOWS_UP: spec('Three Windows Up', 'short', 'neutral', 'rally', 4, 'Three rising windows indicate a mature advance.', 'Japanese Candlesticks, ch. 7', 'A close through the latest window boundary completes the reversal warning.', 'No fixed expiry is imposed without a specific book rule.'),
  THREE_WINDOWS_DOWN: spec('Three Windows Down', 'long', 'neutral', 'decline', 4, 'Three falling windows indicate a mature decline.', 'Japanese Candlesticks, ch. 7', 'A close through the latest window boundary completes the reversal warning.', 'No fixed expiry is imposed without a specific book rule.'),
  DUMPLING_TOP: spec('Dumpling Top', 'short', 'reversal', 'rally', 3, 'Small bodies form a rounded top; a downside window confirms.', 'Japanese Candlesticks, ch. 6', 'Unverified until the complete variable-length construction is implemented.', NOT_FORMALIZED, UNVERIFIED),
  FRY_PAN_BOTTOM: spec('Fry Pan Bottom', 'long', 'reversal', 'decline', 3, 'Small bodies form a rounded base; an upside window usually confirms.', 'Japanese Candlesticks, ch. 6', 'Unverified until the complete variable-length construction is implemented.', NOT_FORMALIZED, UNVERIFIED),
  RECORD_SESSION_HIGHS: spec('Record Session Highs', 'neutral', 'neutral', 'rally', 8, 'Eight to ten new highs occur nearly consecutively, allowing short pauses.', 'Japanese Candlesticks, ch. 7', OBSERVATION),
  RECORD_SESSION_LOWS: spec('Record Session Lows', 'neutral', 'neutral', 'decline', 8, 'Eight to ten new lows occur nearly consecutively, allowing short pauses.', 'Japanese Candlesticks, ch. 7', OBSERVATION),
  DOJI_STAR_TOP: spec('Doji Star Top', 'short', 'reversal', 'rally', 2, 'A doji star follows a long white candle after a rally.', 'Japanese Candlesticks, ch. 5 and 8', 'A black close below the first candle midpoint confirms within the documented wait.', 'A white following candle invalidates; no confirmation by the deadline expires the warning.'),
  DOJI_STAR_BOTTOM: spec('Doji Star Bottom', 'long', 'reversal', 'decline', 2, 'A doji star follows a long black candle after a decline.', 'Japanese Candlesticks, ch. 5 and 8', 'A white close above the first candle midpoint confirms within the documented wait.', 'A black following candle invalidates; no confirmation by the deadline expires the warning.'),
  TRI_STAR_TOP: spec('Tri-Star Top', 'short', 'reversal', 'rally', 3, 'Three doji appear after a rally and the middle doji forms an upward star.', 'Japanese Candlesticks, ch. 8'),
  TRI_STAR_BOTTOM: spec('Tri-Star Bottom', 'long', 'reversal', 'decline', 3, 'Three doji appear after a decline and the middle doji forms a downward star.', 'Japanese Candlesticks, ch. 8'),
  UNIQUE_THREE_RIVER_BOTTOM: spec('Unique Three River Bottom', 'long', 'reversal', 'decline', 3, 'A long black candle, a hammer-like new low and a very small white candle form the base.', 'Japanese Candlesticks, ch. 6'),
  INVERTED_THREE_BUDDHA: spec('Inverted Three Buddha', 'long', 'reversal', 'decline', 5, 'The central trough is lower than the two surrounding troughs.', 'Beyond Candlesticks, ch. 8', 'Unverified until shoulder-break confirmation is implemented.', NOT_FORMALIZED, UNVERIFIED),
  THREE_BUDDHA_TOP: spec('Three Buddha Top', 'short', 'reversal', 'rally', 5, 'The central peak is higher than the two surrounding peaks.', 'Beyond Candlesticks, ch. 8', 'Unverified until shoulder-break confirmation is implemented.', NOT_FORMALIZED, UNVERIFIED),
  MORNING_DOJI_STAR: spec('Morning Doji Star', 'long', 'reversal', 'decline', 3, 'A doji star and a following white recovery complete the morning-star variant.', 'Japanese Candlesticks, ch. 5'),
  EVENING_DOJI_STAR: spec('Evening Doji Star', 'short', 'reversal', 'rally', 3, 'A doji star and a following black decline complete the evening-star variant.', 'Japanese Candlesticks, ch. 5'),
  MORNING_STAR: spec('Morning Star', 'long', 'reversal', 'decline', 3, 'A small star follows a long black candle and a white candle recovers into its body.', 'Japanese Candlesticks, ch. 5'),
  EVENING_STAR: spec('Evening Star', 'short', 'reversal', 'rally', 3, 'A small star follows a long white candle and a black candle falls into its body.', 'Japanese Candlesticks, ch. 5'),
  THREE_IDENTICAL_CROWS: spec('Three Identical Crows', 'short', 'reversal', 'rally', 3, 'Three black candles open near the preceding closes and successively decline.', 'Japanese Candlesticks, ch. 6'),
  THREE_WHITE_SOLDIERS: spec('Three White Soldiers', 'long', 'reversal', 'decline', 3, 'Three white candles make progressively higher closes at or near their highs in a low-price area after a decline or stabilization.', 'Japanese Candlesticks, ch. 7'),
  THREE_BLACK_CROWS: spec('Three Black Crows', 'short', 'reversal', 'rally', 3, 'Three black candles make progressively lower closes at or near their lows.', 'Japanese Candlesticks, ch. 6'),
  TWO_CROWS: spec('Upside Gap Two Crows', 'short', 'reversal', 'rally', 3, 'Two black crows follow an upside window after a white candle.', 'Japanese Candlesticks, ch. 6', 'A following session below the formation high confirms.', 'A following session at or above the formation high invalidates.'),
  DRAGONFLY_DOJI: spec('Dragonfly Doji', 'neutral', 'neutral', 'either', 1, 'Open and close coincide at or near the high with a long lower shadow.', 'Japanese Candlesticks, ch. 8', OBSERVATION),
  GRAVESTONE_DOJI: spec('Gravestone Doji', 'neutral', 'neutral', 'either', 1, 'Open and close coincide at or near the low with a long upper shadow.', 'Japanese Candlesticks, ch. 8', OBSERVATION),
  RICKSHAW_MAN: spec('Rickshaw Man', 'neutral', 'neutral', 'either', 1, 'A long-legged doji has its body near the centre of the range.', 'Japanese Candlesticks, ch. 8', OBSERVATION),
  LONG_LEGGED_DOJI: spec('Long-Legged Doji', 'neutral', 'neutral', 'either', 1, 'Open equals close and both shadows are long.', 'Japanese Candlesticks, ch. 8', OBSERVATION),
  DOJI: spec('Doji', 'neutral', 'neutral', 'either', 1, 'Open equals close.', 'Japanese Candlesticks, ch. 8', OBSERVATION),
  HIGH_WAVE: spec('High Wave', 'neutral', 'neutral', 'either', 1, 'A small real body is combined with long upper and lower shadows.', 'Japanese Candlesticks, ch. 2 and 8', OBSERVATION),
  SPRING: spec('Spring', 'long', 'reversal', 'decline', 2, 'Price falsely breaks a prior low and closes back inside the range.', 'Japanese Candlesticks, ch. 11'),
  UPTHRUST: spec('Upthrust', 'short', 'reversal', 'rally', 2, 'Price falsely breaks a prior high and closes back inside the range.', 'Japanese Candlesticks, ch. 11'),
  TOWER_TOP: spec('Tower Top', 'short', 'reversal', 'rally', 3, 'A tall white candle and tall black candle surround a variable-length pause.', 'Japanese Candlesticks, ch. 6'),
  TOWER_BOTTOM: spec('Tower Bottom', 'long', 'reversal', 'decline', 3, 'A tall black candle and tall white candle surround a variable-length pause.', 'Japanese Candlesticks, ch. 6'),
  THREE_MOUNTAINS: spec('Three Mountains', 'short', 'reversal', 'rally', 5, 'Three unsuccessful attacks form a triple-top structure.', 'Japanese Candlesticks, ch. 6', 'Unverified until the complete price structure is implemented.', NOT_FORMALIZED, UNVERIFIED),
  THREE_RIVERS: spec('Three Rivers', 'long', 'reversal', 'decline', 5, 'Three tests of lows precede a break above intervening peaks.', 'Japanese Candlesticks, ch. 6', 'Unverified until the complete price structure is implemented.', NOT_FORMALIZED, UNVERIFIED),
  BULL_HARAMI_CROSS: spec('Bullish Harami Cross', 'long', 'reversal', 'decline', 2, 'A doji is contained within the preceding long black real body.', 'Japanese Candlesticks, ch. 6'),
  BEAR_HARAMI_CROSS: spec('Bearish Harami Cross', 'short', 'reversal', 'rally', 2, 'A doji is contained within the preceding long white real body.', 'Japanese Candlesticks, ch. 6'),
  BULL_HARAMI: spec('Bullish Harami', 'long', 'reversal', 'decline', 2, 'A small white real body is contained within the preceding long black body.', 'Japanese Candlesticks, ch. 6'),
  BEAR_HARAMI: spec('Bearish Harami', 'short', 'reversal', 'rally', 2, 'A small black real body is contained within the preceding long white body.', 'Japanese Candlesticks, ch. 6'),
  TWEEZER_BOTTOM: spec('Tweezer Bottom', 'long', 'reversal', 'decline', 2, 'Two or more sessions test the same low without an intervening break.', 'Japanese Candlesticks, ch. 6'),
  TWEEZER_TOP: spec('Tweezer Top', 'short', 'reversal', 'rally', 2, 'Two or more sessions test the same high without an intervening break.', 'Japanese Candlesticks, ch. 6'),
  DARK_CLOUD_COVER: spec('Dark Cloud Cover', 'short', 'reversal', 'rally', 2, 'A black candle closes below the midpoint of the preceding long white body.', 'Japanese Candlesticks, ch. 4'),
  PIERCING_PATTERN: spec('Piercing Pattern', 'long', 'reversal', 'decline', 2, 'A white candle closes above the midpoint of the preceding long black body.', 'Japanese Candlesticks, ch. 4'),
  BELT_HOLD_BULL: spec('Bullish Belt Hold', 'long', 'reversal', 'decline', 1, 'A long white candle opens at its low in the low-price area.', 'Japanese Candlesticks, ch. 6'),
  BELT_HOLD_BEAR: spec('Bearish Belt Hold', 'short', 'reversal', 'rally', 1, 'A long black candle opens at its high in the high-price area.', 'Japanese Candlesticks, ch. 6'),
  COUNTERATTACK_BULL: spec('Bullish Counterattack', 'long', 'reversal', 'decline', 2, 'Opposing long candles close at the same level after a decline.', 'Japanese Candlesticks, ch. 6'),
  COUNTERATTACK_BEAR: spec('Bearish Counterattack', 'short', 'reversal', 'rally', 2, 'Opposing long candles close at the same level after a rally.', 'Japanese Candlesticks, ch. 6'),
  SEPARATING_LINE_BULL: spec('Bullish Separating Line', 'long', 'continuation', 'rally', 2, 'Opposite-colour candles share an opening level in an advance.', 'Japanese Candlesticks, ch. 7'),
  SEPARATING_LINE_BEAR: spec('Bearish Separating Line', 'short', 'continuation', 'decline', 2, 'Opposite-colour candles share an opening level in a decline.', 'Japanese Candlesticks, ch. 7'),
  ON_NECK: spec('On Neck', 'short', 'continuation', 'decline', 2, 'A small white candle closes near the low of a long black candle.', 'Japanese Candlesticks, ch. 4', 'A later move below the white candle low confirms continuation.', 'No fixed expiry is imposed without a specific book rule.'),
  IN_NECK: spec('In Neck', 'short', 'continuation', 'decline', 2, 'A small white candle closes slightly above the black candle close.', 'Japanese Candlesticks, ch. 4', 'A later move below the white candle low confirms continuation.', 'No fixed expiry is imposed without a specific book rule.'),
  THRUSTING_BULL: spec('Bullish Thrusting', 'long', 'continuation', 'rally', 2, 'The thrusting geometry appears in the book-defined rising-market context.', 'Japanese Candlesticks, ch. 4'),
  THRUSTING: spec('Thrusting', 'short', 'continuation', 'decline', 2, 'A white candle closes inside but below the midpoint of a long black body.', 'Japanese Candlesticks, ch. 4', 'A later move below the white candle low confirms continuation.', 'No fixed expiry is imposed without a specific book rule.'),
  DOUBLE_THRUSTING_BULL: spec('Double Bullish Thrusting', 'long', 'continuation', 'rally', 4, 'Two adjacent non-overlapping thrusting formations appear in a rising market.', 'Japanese Candlesticks, ch. 4'),
  SIDE_BY_SIDE_GAP_DOWN: spec('Bearish Side-by-Side White Lines', 'short', 'continuation', 'decline', 3, 'Two similar white candles follow a downside window.', 'Japanese Candlesticks, ch. 7'),
  SIDE_BY_SIDE_GAP: spec('Bullish Side-by-Side Lines', 'long', 'continuation', 'rally', 3, 'Two similar candles follow an upside window.', 'Japanese Candlesticks, ch. 7', 'The next close above the pair high confirms.', 'A next close not above the pair high invalidates the continuation warning.'),
  RISE_THREE_METHODS: spec('Rising Three Methods', 'long', 'continuation', 'rally', 4, 'Small corrective candles remain within a long white candle before a white continuation close.', 'Japanese Candlesticks, ch. 7'),
  FALL_THREE_METHODS: spec('Falling Three Methods', 'short', 'continuation', 'decline', 4, 'Small corrective candles remain within a long black candle before a black continuation close.', 'Japanese Candlesticks, ch. 7'),
  TATAMI: spec('Mat Hold', 'long', 'continuation', 'rally', 4, 'Small candles hold near the top of a long white candle before continuation.', 'Japanese Candlesticks, ch. 7'),
  LADDER_BOTTOM: spec('Ladder Bottom', 'long', 'neutral', 'decline', 4, 'Legacy project adaptation retained only for persisted-data compatibility.', 'PROJECT ADAPTATION', OBSERVATION),
  ABANDONED_BABY_BOTTOM: spec('Abandoned Baby Bottom', 'long', 'reversal', 'decline', 3, 'A doji is separated on both sides at a market bottom.', 'Japanese Candlesticks, ch. 5'),
  ABANDONED_BABY_TOP: spec('Abandoned Baby Top', 'short', 'reversal', 'rally', 3, 'A doji is separated on both sides at a market top.', 'Japanese Candlesticks, ch. 5'),
  TASUKI_UP_GAP: spec('Upside Tasuki Gap', 'long', 'continuation', 'rally', 3, 'A corrective candle partially addresses an upside tasuki window.', 'Japanese Candlesticks, ch. 7'),
  TASUKI_DOWN_GAP: spec('Downside Tasuki Gap', 'short', 'continuation', 'decline', 3, 'A corrective candle partially addresses a downside tasuki window.', 'Japanese Candlesticks, ch. 7'),
  GAPPING_PLAY_HIGH: spec('High Price Gapping Play', 'long', 'continuation', 'rally', 4, 'A long impulse and a pause of no more than eleven sessions precede an upside break.', 'Japanese Candlesticks, ch. 7'),
  GAPPING_PLAY_LOW: spec('Low Price Gapping Play', 'short', 'continuation', 'decline', 4, 'A long impulse and a pause of no more than eleven sessions precede a downside break.', 'Japanese Candlesticks, ch. 7'),
  CONSOLIDATION_BREAKOUT_BULL: spec('Consolidation Breakout Bull', 'long', 'continuation', 'either', 2, 'Legacy project breakout adaptation.', 'PROJECT ADAPTATION', OBSERVATION),
  CONSOLIDATION_BREAKOUT_BEAR: spec('Consolidation Breakout Bear', 'short', 'continuation', 'either', 2, 'Legacy project breakout adaptation.', 'PROJECT ADAPTATION', OBSERVATION),
  KEY_REVERSAL_BULL: spec('Key Reversal Bull', 'long', 'reversal', 'decline', 2, 'A new low closes above the preceding close.', 'Japanese Candlesticks, glossary'),
  KEY_REVERSAL_BEAR: spec('Key Reversal Bear', 'short', 'reversal', 'rally', 2, 'A new high closes below the preceding close.', 'Japanese Candlesticks, glossary'),
  LAST_ENGULFING_BOTTOM: spec('Last Engulfing Bottom', 'long', 'reversal', 'decline', 2, 'A large candle engulfs a small body near the end of a decline.', 'Beyond Candlesticks, ch. 3', 'A close above the engulfing candle confirms.', 'A close not above the engulfing candle on the next session invalidates.'),
  LAST_ENGULFING_TOP: spec('Last Engulfing Top', 'short', 'reversal', 'rally', 2, 'A large candle engulfs a small body near the end of an advance.', 'Beyond Candlesticks, ch. 3', 'A close below the engulfing candle confirms.', 'A close not below the engulfing candle on the next session invalidates.'),
  VOL_SPIN_ACCUMULATION: spec('Volume Spinning Accumulation', 'long', 'neutral', 'decline', 1, 'Legacy project volume adaptation.', 'PROJECT ADAPTATION', OBSERVATION),
  VOL_SPIN_DISTRIBUTION: spec('Volume Spinning Distribution', 'short', 'neutral', 'rally', 1, 'Legacy project volume adaptation.', 'PROJECT ADAPTATION', OBSERVATION),
  LEVEL_TEST_BULL: spec('Level Test Bull', 'long', 'continuation', 'decline', 1, 'Legacy project support-test context.', 'PROJECT CONTEXT', OBSERVATION),
  LEVEL_TEST_BEAR: spec('Level Test Bear', 'short', 'continuation', 'rally', 1, 'Legacy project resistance-test context.', 'PROJECT CONTEXT', OBSERVATION),
  TREND_PULLBACK_WHITE: spec('Trend Pullback White', 'long', 'continuation', 'rally', 1, 'Legacy project pullback context.', 'PROJECT CONTEXT', OBSERVATION),
  TREND_PULLBACK_BLACK: spec('Trend Pullback Black', 'short', 'continuation', 'decline', 1, 'Legacy project pullback context.', 'PROJECT CONTEXT', OBSERVATION),
  ADVANCE_BLOCK: spec('Advance Block', 'neutral', 'neutral', 'rally', 3, 'Weakening white candles warn that the advance is meeting resistance.', 'Japanese Candlesticks, ch. 7', OBSERVATION),
  STALLED: spec('Stalled Pattern', 'neutral', 'neutral', 'rally', 2, 'A small white candle stalls on the shoulder of, or stars above, a long white candle.', 'Japanese Candlesticks, ch. 7', OBSERVATION),
} satisfies Record<PatternId, PatternClassification>;

export function getPatternClassification(id: PatternId): PatternClassification {
  return PATTERN_CLASSIFICATION[id];
}

export function getPatternClassificationByName(name: string): PatternClassification | null {
  const id = getPatternId(name);
  return id === null ? null : getPatternClassification(id);
}

export function getActivePatternDirection(name: string): BookPatternDirection | null {
  const id = getPatternId(name);
  if (id === null) return null;
  if (!isActiveBookPatternId(id)) return 'neutral';
  return getPatternClassification(id).direction;
}
