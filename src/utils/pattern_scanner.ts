import type { Candle } from './candle';
import {
  PatternDetector,
  type PatternContext,
  type PatternDetection,
} from './pattern_engine';
import { getPatternId, isActiveBookPatternId, isReversalPatternName, type PatternId } from './pattern_ids';

export type CandidateDirection = 'long' | 'short' | 'neutral';

export interface PatternCandidate {
  name: string;
  direction: CandidateDirection;
  formationSize: number;
  patternStartIdx: number;
  patternEndIdx: number;
  patternLow: number;
  patternHigh: number;
}

export interface PatternScanOptions {
  context?: PatternContext;
  fromIndex?: number;
  toIndex?: number;
}

function isWeeklyOrMonthly(timeframe: string): boolean {
  return /^(W|1W|M|1M|MO|1MO|2M|2MO|3M|3MO)$/i.test(timeframe.trim());
}

/**
 * ЯС гл. 6: на W/M пинцет значим сам по себе; на младших ТФ особое значение
 * получает после длительного тренда либо при подтверждении другой моделью.
 * Геометрия модели и направленная стрелка — разные состояния.
 */
export function hasTweezerBookSignificance(
  candidate: PatternCandidate,
  candidates: readonly PatternCandidate[],
  _candles: Candle[],
  timeframe = 'D',
): boolean {
  if (isWeeklyOrMonthly(timeframe)) return true;

  const id = getPatternId(candidate.name);
  const corroborated = candidates.some(other =>
    other !== candidate &&
    other.patternEndIdx === candidate.patternEndIdx &&
    other.direction === candidate.direction &&
    getPatternId(other.name) !== id &&
    isReversalPatternName(other.name));
  return corroborated;
}

const CONTEXT_ONLY_IDS = new Set<PatternId>([
  'ADVANCE_BLOCK', 'STALLED', 'TRI_STAR_TOP', 'TRI_STAR_BOTTOM',
  'RECORD_SESSION_HIGHS', 'RECORD_SESSION_LOWS',
]);

/** Тип модели по стабильному ID, а не по случайным совпадениям подстрок. */
export function patternDirection(name: string): CandidateDirection {
  const id = getPatternId(name);
  if (!id || !isActiveBookPatternId(id)) return 'neutral';
  if (CONTEXT_ONLY_IDS.has(id) || [
    'DOJI', 'DRAGONFLY_DOJI', 'GRAVESTONE_DOJI', 'LONG_LEGGED_DOJI',
    'RICKSHAW_MAN', 'HIGH_WAVE',
  ].includes(id)) return 'neutral';

  const bearish = new Set<PatternId>([
    'HANGING_MAN', 'SHOOTING_STAR', 'BEARISH_ENGULFING', 'DARK_CLOUD_COVER',
    'EVENING_STAR', 'EVENING_DOJI_STAR', 'DOJI_STAR_TOP', 'ABANDONED_BABY_TOP',
    'THREE_BUDDHA_TOP', 'GAPPING_DOJI_UP', 'COLLAPSING_DOJI_STAR',
    'TWO_BLACK_GAPPING', 'THREE_WINDOWS_UP', 'DUMPLING_TOP',
    'THREE_BLACK_CROWS', 'THREE_IDENTICAL_CROWS', 'TWO_CROWS', 'THREE_MOUNTAINS',
    'TOWER_TOP', 'BEAR_HARAMI', 'BEAR_HARAMI_CROSS', 'TWEEZER_TOP',
    'BELT_HOLD_BEAR', 'COUNTERATTACK_BEAR', 'SEPARATING_LINE_BEAR',
    'LAST_ENGULFING_TOP', 'KEY_REVERSAL_BEAR', 'FALL_THREE_METHODS',
    'SIDE_BY_SIDE_GAP_DOWN', 'TASUKI_DOWN_GAP', 'GAPPING_PLAY_LOW', 'THRUSTING', 'IN_NECK', 'ON_NECK',
    'UPTHRUST',
  ]);
  return bearish.has(id) ? 'short' : 'long';
}

/**
 * Единый чистый сканер формаций. Он только распознаёт модели и их фактические
 * границы: книжное ценовое подтверждение рассчитывается отдельным слоем.
 * Все двухсвечные проверки получают историю ДО первой свечи формации.
 */
export function scanPatternCandidates(
  candles: Candle[],
  options: PatternScanOptions = {},
): PatternCandidate[] {
  const context = options.context;
  const first = Math.max(1, options.fromIndex ?? 1);
  const last = Math.min(candles.length - 1, options.toIndex ?? candles.length - 1);
  const found: PatternCandidate[] = [];

  for (let i = first; i <= last; i++) {
    const candle = candles[i];
    const prior = candles.slice(0, i);
    const closed = candles.slice(0, i + 1);
    const checks: PatternDetection[] = [
      PatternDetector.isHammer(candle, prior, context),
      PatternDetector.isImperfectHammer(candle, prior, context),
      PatternDetector.isInvertedHammer(candle, prior, context),
      PatternDetector.isHangingMan(candle, prior, context),
      PatternDetector.isShootingStar(candle, prior, context),
      PatternDetector.classifyDoji(candle, prior),
      PatternDetector.isHighWave(candle, prior),
      PatternDetector.isSpring(closed),
      PatternDetector.isUpthrust(closed),
      PatternDetector.isKeyReversal(closed),
      PatternDetector.isRecordSessions(closed),
    ];

    if (i > 0) {
      const previous = candles[i - 1];
      // История строго до c1: c1 уже принадлежит двухсвечной формации.
      const history = candles.slice(0, i - 1);
      checks.push(
        PatternDetector.isBullishEngulfing(previous, candle, history, context),
        PatternDetector.isBearishEngulfing(previous, candle, history, context),
        PatternDetector.isHarami(previous, candle, history),
        PatternDetector.isHaramiCross(previous, candle, history),
        PatternDetector.isTweezerBottom(previous, candle, history, context),
        PatternDetector.isTweezerTop(previous, candle, history, context),
        PatternDetector.isDarkCloudCover(previous, candle, history, context),
        PatternDetector.isPiercingPattern(previous, candle, history, context),
        PatternDetector.isBullishBelt(previous, candle, history, context),
        PatternDetector.isBearishBelt(previous, candle, history, context),
        PatternDetector.isCounterattack(previous, candle, history, context),
        PatternDetector.isSeparatingLines(previous, candle, history),
        PatternDetector.isNeckFamily(previous, candle, history, context),
        PatternDetector.isLastEngulfing(previous, candle, history),
        PatternDetector.isDojiStar(previous, candle, history, context),
        PatternDetector.isGappingDoji(previous, candle, history, context),
      );

      // Пинцет может формироваться не только на соседних сессиях. Промежуточные
      // свечи участвуют и в проверке непробитого уровня, и в фактических границах.
      for (let lag = 2; lag <= i; lag++) {
        const firstIndex = i - lag;
        const first = candles[firstIndex];
        const priorToFirst = candles.slice(0, firstIndex);
        const intermediate = candles.slice(firstIndex + 1, i);
        const bottom = PatternDetector.isTweezerBottom(first, candle, priorToFirst, context, intermediate);
        if (bottom.found) checks.push({ ...bottom, formationSize: lag + 1 });
        const top = PatternDetector.isTweezerTop(first, candle, priorToFirst, context, intermediate);
        if (top.found) checks.push({ ...top, formationSize: lag + 1 });
      }
    }

    if (i >= 2) {
      checks.push(
        PatternDetector.isMorningStar(closed, context),
        PatternDetector.isEveningStar(closed, context),
        PatternDetector.isThreeWhiteSoldiers(closed),
        PatternDetector.isThreeBlackCrows(closed),
        PatternDetector.isAdvanceBlock(closed),
        PatternDetector.isStalled(closed),
        PatternDetector.isTwoCrows(closed, context),
        PatternDetector.isAbandonedBaby(closed, context),
        PatternDetector.isTasuki(closed, context),
        PatternDetector.isTriStar(closed, context),
        PatternDetector.isUniqueThreeRiverBottom(closed),
        PatternDetector.isTwoBlackGapping(closed, context),
        PatternDetector.isCollapsingDojiStar(closed, context),
        PatternDetector.isThreeWindows(closed, context),
        PatternDetector.isGappingSideBySide(closed, context),
        PatternDetector.isTowerTop(closed),
        PatternDetector.isTowerBottom(closed),
      );
    }
    if (i >= 3) {
      checks.push(
        PatternDetector.isMatHold(closed, context),
        PatternDetector.isDoubleThrusting(closed, context),
      );
    }
    // Минимальная книжная формация: импульс + две малые + подтверждение.
    if (i >= 3) {
      checks.push(
        PatternDetector.isRisingThree(closed),
        PatternDetector.isFallingThree(closed),
      );
    }
    if (i >= 5) checks.push(PatternDetector.isGappingPlay(closed, context));

    for (const check of checks) {
      if (!check.found || !Number.isInteger(check.formationSize) || (check.formationSize ?? 0) < 1) continue;
      const id = getPatternId(check.name);
      if (!id || !isActiveBookPatternId(id)) continue;
      const bounds = PatternDetector.getFormationBounds(
        check.name,
        candles,
        check.endIndex ?? i,
        check.formationSize,
      );
      const direction = patternDirection(check.name);
      found.push({
        name: check.name,
        direction,
        formationSize: bounds.patternCandlesCount,
        patternStartIdx: bounds.patternStartIdx,
        patternEndIdx: bounds.patternEndIdx,
        patternLow: bounds.patternLow,
        patternHigh: bounds.patternHigh,
      });
    }
  }

  const unique = new Map<string, PatternCandidate>();
  for (const candidate of found) {
    const key = `${candidate.name}|${candidate.patternEndIdx}`;
    // Для пинцетов приоритет у ближайшей пары; дальние дубли не перезаписывают её.
    if (!unique.has(key)) unique.set(key, candidate);
  }
  return [...unique.values()];
}
