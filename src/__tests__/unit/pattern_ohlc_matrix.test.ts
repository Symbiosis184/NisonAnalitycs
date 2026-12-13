import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector, type PatternDetection } from '../../utils/pattern_engine';
import { getPatternId, isActiveBookPatternId, type PatternId } from '../../utils/pattern_ids';
import { PATTERN_CLASSIFICATION } from '../../utils/pattern_classification';

const c = (open: number, high: number, low: number, close: number): Candle =>
  new Candle({ time: 0, open, high, low, close, volume: 100 });
const STOCKS = { market: 'stocks' as const };
const CRYPTO = { market: 'crypto' as const };
const declining = (count = 18, start = 130, step = 1.2): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start - i * step;
  return c(close + 0.8, close + 1.3, close - 0.5, close);
});
const rising = (count = 18, start = 70, step = 1.2): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = start + i * step;
  return c(close - 0.8, close + 0.5, close - 1.3, close);
});
const methodPrior = (direction: 'up' | 'down'): Candle[] => Array.from({ length: 16 }, (_, i) => {
  const close = direction === 'up' ? 70 + i : 130 - i;
  return direction === 'up' ? c(close - 2, close + 0.5, close - 2.5, close) : c(close + 2, close + 2.5, close - 0.5, close);
});

const engulfBull = [c(100, 100.5, 97, 97.5), c(97, 101, 96.8, 100.8)] as const;
const engulfBear = [c(100, 103, 99.5, 102.5), c(103, 103.2, 98.8, 99.2)] as const;
const morning = [
  ...declining(12), c(108, 109, 100, 101), c(100.5, 101, 99.5, 100), c(100, 110, 99.8, 109),
];
const morningDoji = [
  ...declining(12), c(108, 109, 100, 101), c(100, 100.5, 99.5, 100), c(100, 110, 99.8, 109),
];
const evening = [
  ...rising(12), c(92, 103, 91, 102), c(103, 103.5, 102.5, 103.2), c(102, 102.5, 92, 93),
];
const eveningDoji = [
  ...rising(12), c(92, 103, 91, 102), c(103, 103.5, 102.5, 103), c(102, 102.5, 92, 93),
];
const soldiers = [
  ...declining(8, 108, 1), c(100, 103, 99.5, 102.5), c(102.5, 105.5, 102, 105), c(105, 108, 104.5, 107.5),
];
const crows = [
  ...rising(8, 96, 1), c(108, 108.5, 105, 105.5), c(105.6, 106, 102.5, 103), c(103.1, 103.5, 100, 100.5),
];
const identicalCrows = [
  ...rising(8, 96, 1), c(108, 108.5, 105, 105.5), c(105.5, 106, 102.5, 103), c(103, 103.5, 100, 100.5),
];
const towerTop = [
  ...rising(), c(92, 102.5, 91.5, 102), c(101.8, 102.3, 101.2, 101.6),
  c(101.6, 102.1, 101, 101.8), c(101.8, 102.2, 101.1, 101.6), c(101, 101.5, 89.5, 90),
];
const towerBottom = [
  ...declining(), c(108, 108.5, 97.5, 98), c(98.2, 99, 97.8, 98.4),
  c(98.4, 99.2, 98, 98.2), c(98.2, 99, 97.9, 98.4), c(99, 110.5, 98.5, 110),
];
const risingThree = [
  ...methodPrior('up'), c(100, 111, 99, 110), c(109, 111, 107, 107.5), c(107, 110, 103, 105.5), c(106, 113, 105.5, 112),
];
const fallingThree = [
  ...methodPrior('down'), c(110, 111, 99, 100), c(101, 105, 100.5, 102.5), c(102.5, 107, 100, 104), c(103.5, 104.5, 97, 98),
];
const matBase = rising()[rising().length - 1].close;
const matHold = [
  ...rising(), c(matBase, matBase + 10.2, matBase - 0.2, matBase + 10),
  c(matBase + 10.15, matBase + 10.2, matBase + 9.9, matBase + 10.05),
  c(matBase + 9.4, matBase + 9.6, matBase + 8.9, matBase + 9.1),
  c(matBase + 9.7, matBase + 10.1, matBase + 9.55, matBase + 9.8),
];
const tasukiUp = [
  ...rising(), c(100, 105, 99, 104.5), c(106, 112.5, 105.5, 112), c(111.5, 112, 104.8, 105.2),
];
const tasukiDown = [
  ...declining(), c(110, 110.5, 105, 105.5), c(103.5, 103.7, 100, 100.5), c(102, 104.8, 99, 104.5),
];
const sideUp = [
  ...rising(), c(100, 105, 99.5, 104.5), c(106, 112, 105.5, 111.5), c(106, 112.2, 105.6, 111.7),
];
const sideDown = [
  ...declining(), c(110, 110.5, 104, 104.5), c(101, 103, 100.5, 102.5), c(101, 103.2, 100.7, 102.7),
];
const gapPlayUp = [
  ...rising(), c(92, 100.3, 91.8, 100), c(100, 108.3, 99.8, 108),
  c(108, 110, 107.8, 108.2), c(108.2, 109.8, 108, 108.4), c(108.3, 109.7, 108.1, 108.5),
  c(114, 119, 113.5, 118.5),
];
const gapPlayDown = [
  ...declining(), c(120, 120.3, 112, 112), c(112, 112.3, 104, 104),
  c(104, 105, 102.8, 103.7), c(103.7, 104.6, 102.2, 103), c(103, 104.2, 101.8, 103.4),
  c(100, 101, 95, 96),
];
const windowsUp = [c(99, 100, 98, 99.5), c(101, 102, 100.5, 101.5), c(103, 104, 102.5, 103.5), c(105, 106, 104.5, 105.5)];
const windowsDown = [c(105, 106, 104, 105), c(101, 103, 102, 102.5), c(99, 101, 100, 100.5), c(97, 99, 98, 98.5)];
const doubleThrust = (() => {
  const base = declining();
  const last = base[base.length - 1].close;
  return [
    ...base, c(last + 10, last + 10.5, last - 0.5, last), c(last, last + 4.2, last - 0.2, last + 4),
    c(last + 14, last + 14.5, last + 3.5, last + 4), c(last + 4, last + 8.2, last + 3.8, last + 8),
  ];
})();

type DetectorCase = { positive: () => PatternDetection; negative: () => PatternDetection };
const CASES: Partial<Record<PatternId, DetectorCase>> = {
  HAMMER: {
    positive: () => PatternDetector.isHammer(c(100, 100.6, 94, 100.5), declining()),
    negative: () => PatternDetector.isHammer(c(100, 100.6, 94, 100.5), rising()),
  },
  IMPERFECT_HAMMER: {
    positive: () => PatternDetector.isImperfectHammer(c(100, 100.12, 99.85, 100.1), declining()),
    negative: () => PatternDetector.isImperfectHammer(c(100, 102, 99.85, 100.1), declining()),
  },
  INVERTED_HAMMER: {
    positive: () => PatternDetector.isInvertedHammer(c(100, 106, 100, 100.1), declining()),
    negative: () => PatternDetector.isInvertedHammer(c(100, 106, 100, 100.1), rising()),
  },
  HANGING_MAN: {
    positive: () => PatternDetector.isHangingMan(c(100, 100.6, 94, 100.5), rising()),
    negative: () => PatternDetector.isHangingMan(c(100, 100.6, 94, 100.5), declining()),
  },
  SHOOTING_STAR: {
    positive: () => PatternDetector.isShootingStar(c(100, 105, 99.85, 99.9), rising()),
    negative: () => PatternDetector.isShootingStar(c(100, 105, 99.85, 99.9), declining()),
  },
  HIGH_WAVE: {
    positive: () => PatternDetector.isHighWave(c(100, 108, 92, 100.1), rising()),
    negative: () => PatternDetector.isHighWave(c(100, 100.1, 99, 100.1), rising()),
  },
  BULLISH_ENGULFING: {
    positive: () => PatternDetector.isBullishEngulfing(...engulfBull, declining(25, 112, 0.5)),
    negative: () => PatternDetector.isBullishEngulfing(engulfBull[0], c(97.6, 98.5, 97.2, 98.2), declining()),
  },
  BEARISH_ENGULFING: {
    positive: () => PatternDetector.isBearishEngulfing(...engulfBear, rising(25, 88, 0.5)),
    negative: () => PatternDetector.isBearishEngulfing(engulfBear[0], c(103, 104, 101, 102), rising()),
  },
  DARK_CLOUD_COVER: {
    positive: () => PatternDetector.isDarkCloudCover(c(100, 111, 99.5, 110), c(110.5, 112, 101, 102), rising(), STOCKS),
    negative: () => PatternDetector.isDarkCloudCover(c(100, 111, 99.5, 110), c(110.5, 112, 105, 108), rising(), STOCKS),
  },
  PIERCING_PATTERN: {
    positive: () => PatternDetector.isPiercingPattern(c(110, 110.5, 99, 100), c(98.5, 109, 98, 108), declining(), STOCKS),
    negative: () => PatternDetector.isPiercingPattern(c(110, 110.5, 99, 100), c(98.5, 105, 98, 102), declining(), STOCKS),
  },
  LAST_ENGULFING_BOTTOM: {
    positive: () => PatternDetector.isLastEngulfing(c(100, 101.2, 99.8, 101), c(101.5, 101.7, 99.3, 99.5), declining()),
    negative: () => PatternDetector.isLastEngulfing(c(100, 101.2, 99.8, 101), c(100.8, 101, 99, 99.5), declining()),
  },
  LAST_ENGULFING_TOP: {
    positive: () => PatternDetector.isLastEngulfing(c(101, 101.2, 99.8, 100), c(99.5, 102, 99.3, 101.5), rising()),
    negative: () => PatternDetector.isLastEngulfing(c(101, 101.2, 99.8, 100), c(99.5, 102, 99.3, 99.8), rising()),
  },
  GAPPING_DOJI_UP: {
    positive: () => PatternDetector.isGappingDoji(c(100, 111, 99, 110), c(112, 113, 111.5, 112), rising(), STOCKS),
    negative: () => PatternDetector.isGappingDoji(c(100, 111, 99, 110), c(112, 113, 111.5, 112.2), rising(), STOCKS),
  },
  GAPPING_DOJI_DOWN: {
    positive: () => PatternDetector.isGappingDoji(c(100, 101, 89, 90), c(88, 88.5, 87.5, 88), declining(), STOCKS),
    negative: () => PatternDetector.isGappingDoji(c(100, 101, 89, 90), c(88, 88.5, 87.5, 88.2), declining(), STOCKS),
  },
  TWO_BLACK_GAPPING: {
    positive: () => PatternDetector.isTwoBlackGapping([...declining(), c(120, 121, 119, 120), c(117, 118, 114, 115), c(115, 116, 112, 113)], STOCKS),
    negative: () => PatternDetector.isTwoBlackGapping([...declining(), c(120, 121, 119, 120), c(117, 118, 114, 115), c(115, 117, 114, 116)], STOCKS),
  },
  COLLAPSING_DOJI_STAR: {
    positive: () => PatternDetector.isCollapsingDojiStar([...rising(), c(92, 103, 91.5, 102), c(90, 90.4, 89.6, 90), c(89, 89.2, 87.5, 88)], STOCKS),
    negative: () => PatternDetector.isCollapsingDojiStar([...rising(), c(92, 103, 91.5, 102), c(90, 90.4, 89.6, 90), c(89, 92, 88.5, 91)], STOCKS),
  },
  THREE_WINDOWS_UP: {
    positive: () => PatternDetector.isThreeWindows(windowsUp, STOCKS),
    negative: () => PatternDetector.isThreeWindows(windowsUp, CRYPTO),
  },
  THREE_WINDOWS_DOWN: {
    positive: () => PatternDetector.isThreeWindows(windowsDown, STOCKS),
    negative: () => PatternDetector.isThreeWindows(windowsDown.slice(0, -1), STOCKS),
  },
  RECORD_SESSION_HIGHS: {
    positive: () => PatternDetector.isRecordSessions(Array.from({ length: 9 }, (_, i) => c(100 + i, 101 + i, 99 + i, 100.5 + i))),
    negative: () => PatternDetector.isRecordSessions(Array.from({ length: 8 }, (_, i) => c(100 + i, 101 + i, 99 + i, 100.5 + i))),
  },
  RECORD_SESSION_LOWS: {
    positive: () => PatternDetector.isRecordSessions(Array.from({ length: 9 }, (_, i) => c(100 - i, 101 - i, 99 - i, 100.5 - i))),
    negative: () => PatternDetector.isRecordSessions(Array.from({ length: 8 }, (_, i) => c(100 - i, 101 - i, 99 - i, 100.5 - i))),
  },
  DOJI_STAR_TOP: {
    positive: () => PatternDetector.isDojiStar(c(100, 111, 99, 110), c(112, 113, 111.5, 112), rising(), STOCKS),
    negative: () => PatternDetector.isDojiStar(c(100, 111, 99, 110), c(112, 113, 111.5, 112.2), rising(), STOCKS),
  },
  DOJI_STAR_BOTTOM: {
    positive: () => PatternDetector.isDojiStar(c(100, 101, 89, 90), c(88, 88.5, 87.5, 88), declining(), STOCKS),
    negative: () => PatternDetector.isDojiStar(c(100, 101, 89, 90), c(88, 88.5, 87.5, 88.2), declining(), STOCKS),
  },
  TRI_STAR_TOP: {
    positive: () => PatternDetector.isTriStar([...rising(), c(110, 112, 109, 110), c(113, 114, 112.5, 113), c(110, 112, 109, 110)], STOCKS),
    negative: () => PatternDetector.isTriStar([...rising(), c(110, 112, 109, 110.2), c(113, 114, 112.5, 113), c(110, 112, 109, 110)], STOCKS),
  },
  TRI_STAR_BOTTOM: {
    positive: () => PatternDetector.isTriStar([...declining(), c(90, 92, 89, 90), c(87, 88, 86.5, 87), c(90, 92, 89, 90)], STOCKS),
    negative: () => PatternDetector.isTriStar([...declining(), c(90, 92, 89, 90), c(90, 91, 89.5, 90), c(90, 92, 89, 90)], STOCKS),
  },
  UNIQUE_THREE_RIVER_BOTTOM: {
    positive: () => PatternDetector.isUniqueThreeRiverBottom([...declining(), c(110, 111, 99, 100), c(101, 101.2, 98, 100.5), c(100.4, 100.6, 100.2, 100.5)]),
    negative: () => PatternDetector.isUniqueThreeRiverBottom([...declining(), c(110, 111, 99, 100), c(101, 101.2, 98, 100.5), c(100.5, 100.6, 100.2, 100.4)]),
  },
  MORNING_STAR: {
    positive: () => PatternDetector.isMorningStar(morning, STOCKS),
    negative: () => PatternDetector.isMorningStar([...morning.slice(0, -1), c(100, 102, 99.8, 101)], STOCKS),
  },
  MORNING_DOJI_STAR: {
    positive: () => PatternDetector.isMorningStar(morningDoji, STOCKS),
    negative: () => PatternDetector.isMorningStar([...morningDoji.slice(0, -2), c(100, 101, 99.5, 100.2), morningDoji[morningDoji.length - 1]], STOCKS),
  },
  EVENING_STAR: {
    positive: () => PatternDetector.isEveningStar(evening, STOCKS),
    negative: () => PatternDetector.isEveningStar([...evening.slice(0, -1), c(102, 104, 101.5, 103.5)], STOCKS),
  },
  EVENING_DOJI_STAR: {
    positive: () => PatternDetector.isEveningStar(eveningDoji, STOCKS),
    negative: () => PatternDetector.isEveningStar([...eveningDoji.slice(0, -2), c(103, 103.5, 102.5, 102.8), eveningDoji[eveningDoji.length - 1]], STOCKS),
  },
  THREE_WHITE_SOLDIERS: {
    positive: () => PatternDetector.isThreeWhiteSoldiers(soldiers),
    negative: () => PatternDetector.isThreeWhiteSoldiers([...rising(8, 96, 1), ...soldiers.slice(-3)]),
  },
  THREE_BLACK_CROWS: {
    positive: () => PatternDetector.isThreeBlackCrows(crows),
    negative: () => PatternDetector.isThreeBlackCrows([...crows.slice(0, -1), c(102.9, 106, 102.5, 105.8)]),
  },
  THREE_IDENTICAL_CROWS: {
    positive: () => PatternDetector.isThreeBlackCrows(identicalCrows),
    negative: () => PatternDetector.isThreeBlackCrows([...identicalCrows.slice(0, -2), c(105.4, 106, 102.5, 103), identicalCrows[identicalCrows.length - 1]]),
  },
  TWO_CROWS: {
    positive: () => PatternDetector.isTwoCrows([...rising(), c(100, 106, 99, 105.5), c(106, 106.5, 105.6, 105.8), c(106.2, 106.4, 103, 105.6)], STOCKS),
    negative: () => PatternDetector.isTwoCrows([...rising(), c(100, 106, 99, 105.5), c(106, 106.5, 105.6, 105.8), c(106.2, 106.4, 105.7, 105.9)], STOCKS),
  },
  TOWER_TOP: {
    positive: () => PatternDetector.isTowerTop(towerTop),
    negative: () => PatternDetector.isTowerTop([...towerTop.slice(0, -1), c(101, 102, 100.5, 101.5)]),
  },
  TOWER_BOTTOM: {
    positive: () => PatternDetector.isTowerBottom(towerBottom),
    negative: () => PatternDetector.isTowerBottom([...towerBottom.slice(0, -1), c(99, 100, 98.5, 99.5)]),
  },
  BULL_HARAMI: {
    positive: () => PatternDetector.isHarami(c(110, 111, 99, 100), c(102, 103, 101, 102.5), declining()),
    negative: () => PatternDetector.isHarami(c(110, 111, 99, 100), c(98, 103, 97, 102.5), declining()),
  },
  BEAR_HARAMI: {
    positive: () => PatternDetector.isHarami(c(100, 111, 99, 110), c(106, 107, 105, 105.5), rising()),
    negative: () => PatternDetector.isHarami(c(100, 111, 99, 110), c(106, 112.5, 105, 112), rising()),
  },
  BULL_HARAMI_CROSS: {
    positive: () => PatternDetector.isHaramiCross(c(110, 111, 99, 100), c(105, 106, 104, 105), declining()),
    negative: () => PatternDetector.isHaramiCross(c(110, 111, 99, 100), c(105, 106, 104, 105.2), declining()),
  },
  BEAR_HARAMI_CROSS: {
    positive: () => PatternDetector.isHaramiCross(c(100, 111, 99, 110), c(105, 106, 104, 105), rising()),
    negative: () => PatternDetector.isHaramiCross(c(100, 111, 99, 110), c(105, 106, 104, 105.2), rising()),
  },
  TWEEZER_BOTTOM: {
    positive: () => PatternDetector.isTweezerBottom(c(105, 106, 100, 101), c(101, 104, 100, 103), declining()),
    negative: () => PatternDetector.isTweezerBottom(c(105, 106, 100, 101), c(101, 104, 99.5, 103), declining()),
  },
  TWEEZER_TOP: {
    positive: () => PatternDetector.isTweezerTop(c(100, 110, 99, 109), c(109, 110, 104, 105), rising()),
    negative: () => PatternDetector.isTweezerTop(c(100, 110, 99, 109), c(109, 110.5, 104, 105), rising()),
  },
  BELT_HOLD_BULL: {
    positive: () => PatternDetector.isBullishBelt(c(101, 102, 100, 100.5), c(100, 110, 100, 109.5), declining()),
    negative: () => PatternDetector.isBullishBelt(c(101, 102, 100, 100.5), c(100, 110, 99.5, 109.5), declining()),
  },
  BELT_HOLD_BEAR: {
    positive: () => PatternDetector.isBearishBelt(c(99, 100, 98, 99.5), c(110, 110, 100, 100.5), rising()),
    negative: () => PatternDetector.isBearishBelt(c(99, 100, 98, 99.5), c(110, 110.5, 100, 100.5), rising()),
  },
  COUNTERATTACK_BULL: {
    positive: () => PatternDetector.isCounterattack(c(102.5, 103, 96, 96.5), c(93.5, 97, 93, 96.5), declining(12), STOCKS),
    negative: () => PatternDetector.isCounterattack(c(102.5, 103, 96, 96.5), c(93.5, 98, 93, 97), declining(12), STOCKS),
  },
  COUNTERATTACK_BEAR: {
    positive: () => PatternDetector.isCounterattack(c(96.5, 103, 96, 102.5), c(106.5, 107, 102, 102.5), rising(12), STOCKS),
    negative: () => PatternDetector.isCounterattack(c(96.5, 103, 96, 102.5), c(106.5, 107, 102, 102), rising(12), STOCKS),
  },
  SEPARATING_LINE_BULL: {
    positive: () => PatternDetector.isSeparatingLines(c(100, 100.5, 97, 98), c(100, 104, 100, 103.5), rising()),
    negative: () => PatternDetector.isSeparatingLines(c(100, 100.5, 97, 98), c(99.5, 104, 99.5, 103.5), rising()),
  },
  SEPARATING_LINE_BEAR: {
    positive: () => PatternDetector.isSeparatingLines(c(100, 103.5, 99.5, 103), c(100, 100, 96, 97), declining()),
    negative: () => PatternDetector.isSeparatingLines(c(100, 103.5, 99.5, 103), c(100.5, 100.5, 96, 97), declining()),
  },
  KEY_REVERSAL_BULL: {
    positive: () => PatternDetector.isKeyReversal([...declining(), c(90, 91, 89, 89.5), c(89.4, 90.5, 88, 90)]),
    negative: () => PatternDetector.isKeyReversal([...declining(), c(90, 91, 89, 89.5), c(89.4, 90.5, 88, 89)]),
  },
  KEY_REVERSAL_BEAR: {
    positive: () => PatternDetector.isKeyReversal([...rising(), c(90, 91, 89, 90), c(90.2, 92, 89.8, 89.5)]),
    negative: () => PatternDetector.isKeyReversal([...rising(), c(90, 91, 89, 90), c(90.2, 92, 89.8, 90.5)]),
  },
  RISE_THREE_METHODS: {
    positive: () => PatternDetector.isRisingThree(risingThree),
    negative: () => PatternDetector.isRisingThree([...risingThree.slice(0, -2), c(105.5, 108, 105, 107.5), risingThree[risingThree.length - 1]]),
  },
  FALL_THREE_METHODS: {
    positive: () => PatternDetector.isFallingThree(fallingThree),
    negative: () => PatternDetector.isFallingThree([...fallingThree.slice(0, -2), c(104.5, 105, 102, 102.5), fallingThree[fallingThree.length - 1]]),
  },
  TATAMI: {
    positive: () => PatternDetector.isMatHold(matHold, STOCKS),
    negative: () => PatternDetector.isMatHold([...matHold.slice(0, -3), c(matBase + 9.8, matBase + 10, matBase + 9.3, matBase + 9.5), ...matHold.slice(-2)], STOCKS),
  },
  SIDE_BY_SIDE_GAP: {
    positive: () => PatternDetector.isGappingSideBySide(sideUp, STOCKS),
    negative: () => PatternDetector.isGappingSideBySide([...sideUp.slice(0, -1), c(110, 112.2, 109.5, 111.7)], STOCKS),
  },
  SIDE_BY_SIDE_GAP_DOWN: {
    positive: () => PatternDetector.isGappingSideBySide(sideDown, STOCKS),
    negative: () => PatternDetector.isGappingSideBySide([...sideDown.slice(0, -1), c(104, 106, 103.5, 105)], STOCKS),
  },
  TASUKI_UP_GAP: {
    positive: () => PatternDetector.isTasuki(tasukiUp, STOCKS),
    negative: () => PatternDetector.isTasuki([...tasukiUp.slice(0, -1), c(112.6, 113, 104.8, 105.2)], STOCKS),
  },
  TASUKI_DOWN_GAP: {
    positive: () => PatternDetector.isTasuki(tasukiDown, STOCKS),
    negative: () => PatternDetector.isTasuki([...tasukiDown.slice(0, -1), c(104, 105, 99, 104.5)], STOCKS),
  },
  GAPPING_PLAY_HIGH: {
    positive: () => PatternDetector.isGappingPlay(gapPlayUp, STOCKS),
    negative: () => PatternDetector.isGappingPlay([...gapPlayUp.slice(0, -1), c(108.5, 110, 108.3, 109.5)], STOCKS),
  },
  GAPPING_PLAY_LOW: {
    positive: () => PatternDetector.isGappingPlay(gapPlayDown, STOCKS),
    negative: () => PatternDetector.isGappingPlay([...gapPlayDown.slice(0, -1), c(103.5, 104, 102.5, 103)], STOCKS),
  },
  THRUSTING: {
    positive: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99, 104.5, 98.8, 104), declining()),
    negative: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99, 106, 98.8, 105.5), declining()),
  },
  THRUSTING_BULL: {
    positive: () => {
      const prev = rising(); const last = prev[prev.length - 1].close;
      return PatternDetector.isNeckFamily(c(last + 10, last + 10.5, last - 0.5, last), c(last, last + 4.2, last - 0.1, last + 4), prev);
    },
    negative: () => {
      const prev = rising(); const last = prev[prev.length - 1].close;
      return PatternDetector.isNeckFamily(c(last + 10, last + 10.5, last - 0.5, last), c(last, last + 6.2, last - 0.1, last + 6), prev);
    },
  },
  IN_NECK: {
    positive: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99.8, 100.6, 99.6, 100.2), declining()),
    negative: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99.8, 101, 99.6, 100.8), declining()),
  },
  ON_NECK: {
    positive: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99, 99.6, 98.8, 99.2), declining()),
    negative: () => PatternDetector.isNeckFamily(c(110, 111, 99, 100), c(99, 100.6, 98.8, 100.2), declining()),
  },
  DOUBLE_THRUSTING_BULL: {
    positive: () => PatternDetector.isDoubleThrusting(doubleThrust),
    negative: () => PatternDetector.isDoubleThrusting([...doubleThrust.slice(0, -1), c(100, 100.5, 99.5, 100)]),
  },
  ADVANCE_BLOCK: {
    positive: () => PatternDetector.isAdvanceBlock([...rising(), c(93, 98, 92.5, 97.5), c(97.6, 100.5, 97, 100), c(100.1, 101.6, 99.8, 101.2)]),
    negative: () => PatternDetector.isAdvanceBlock([...declining(), c(93, 98, 92.5, 97.5), c(97.6, 100.5, 97, 100), c(100.1, 101.6, 99.8, 101.2)]),
  },
  STALLED: {
    positive: () => PatternDetector.isStalled([...rising(), c(92, 103, 91.5, 102), c(102, 103, 101.8, 102.2)]),
    negative: () => PatternDetector.isStalled([...rising(), c(92, 103, 91.5, 102), c(96, 97, 95.8, 96.2)]),
  },
  DOJI: {
    positive: () => PatternDetector.classifyDoji(c(100, 100.4, 99.6, 100), rising()),
    negative: () => PatternDetector.classifyDoji(c(100, 101, 99, 100.1), rising()),
  },
  DRAGONFLY_DOJI: {
    positive: () => PatternDetector.classifyDoji(c(100, 100, 94, 100), declining()),
    negative: () => PatternDetector.classifyDoji(c(100, 101, 94, 100), declining()),
  },
  GRAVESTONE_DOJI: {
    positive: () => PatternDetector.classifyDoji(c(100, 106, 100, 100), rising()),
    negative: () => PatternDetector.classifyDoji(c(100, 106, 99, 100), rising()),
  },
  LONG_LEGGED_DOJI: {
    positive: () => PatternDetector.classifyDoji(c(100, 108, 91, 100), rising()),
    negative: () => PatternDetector.classifyDoji(c(100, 108, 91, 100.1), rising()),
  },
  RICKSHAW_MAN: {
    positive: () => PatternDetector.classifyDoji(c(100, 108, 92, 100), rising()),
    negative: () => PatternDetector.classifyDoji(c(100, 108, 91, 100), rising()),
  },
  SPRING: {
    positive: () => PatternDetector.isSpring([c(5, 6, 1, 5), c(10, 11, 9, 10), c(10, 11, 8, 10), c(10, 11, 9, 10), c(8.5, 9, 7, 8.5)]),
    negative: () => PatternDetector.isSpring([c(5, 6, 1, 5), c(10, 11, 9, 10), c(10, 11, 8, 10), c(10, 11, 9, 10), c(8.5, 9, 7, 7.5)]),
  },
  UPTHRUST: {
    positive: () => PatternDetector.isUpthrust([c(5, 20, 4, 5), c(10, 10, 9, 10), c(10, 12, 9, 10), c(10, 11, 9, 10), c(11.5, 13, 11, 11.5)]),
    negative: () => PatternDetector.isUpthrust([c(5, 20, 4, 5), c(10, 10, 9, 10), c(10, 12, 9, 10), c(10, 11, 9, 10), c(11.5, 13, 11, 12.5)]),
  },
  ABANDONED_BABY_BOTTOM: {
    positive: () => PatternDetector.isAbandonedBaby([...declining(), c(110, 110.5, 105, 105.2), c(103, 103.5, 102.5, 103), c(104.5, 110, 104.2, 109.5)], STOCKS),
    negative: () => PatternDetector.isAbandonedBaby([...declining(), c(110, 110.5, 105, 105.2), c(103, 103.5, 102.5, 103.2), c(104.5, 110, 104.2, 109.5)], STOCKS),
  },
  ABANDONED_BABY_TOP: {
    positive: () => PatternDetector.isAbandonedBaby([...rising(), c(100, 106, 99.5, 105.8), c(107, 107.5, 106.5, 107), c(105, 106.2, 100, 100.5)], STOCKS),
    negative: () => PatternDetector.isAbandonedBaby([...rising(), c(100, 106, 99.5, 105.8), c(107, 107.5, 106.5, 107.2), c(105, 106.2, 100, 100.5)], STOCKS),
  },
};

const ACTIVE_IDS = (Object.keys(PATTERN_CLASSIFICATION) as PatternId[]).filter(isActiveBookPatternId);

describe('OHLC-матрица каждой активной книжной модели', () => {
  it('матрица не пропускает активные ID и не добавляет отключённые', () => {
    expect(Object.keys(CASES).sort()).toEqual([...ACTIVE_IDS].sort());
  });

  describe.each(ACTIVE_IDS)('%s', id => {
    it('положительный OHLC-пример возвращает именно этот PatternId', () => {
      const result = CASES[id]!.positive();
      expect(result.found).toBe(true);
      expect(getPatternId(result.name)).toBe(id);
      expect(result.formationSize).toBeGreaterThan(0);
    });

    it('близкий отрицательный OHLC-пример не возвращает этот PatternId', () => {
      const result = CASES[id]!.negative();
      expect(result.found && getPatternId(result.name) === id).toBe(false);
    });
  });
});
