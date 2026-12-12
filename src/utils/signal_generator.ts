// Торговые сценарии поверх единого сканера свечных формаций.
// Числовые фильтры риска, gross/net RR, costR и качества — execution-политика
// проекта. Она не меняет книжные модели, направленные стрелки и lifecycle.

import { Candle } from './candle';
import type { PatternMarket } from './pattern_engine';
import { atr } from './indicators';
import { patternStory } from './patterns';
import { getPatternId, isReversalPatternName, requiresPriceConfirmation } from './pattern_ids';
import { nearestStructuralTarget } from './nison_targets';
import { resolveSignalLifecycle, type SignalStatus } from './signal_lifecycle';
import { computeSignalQuality } from './signal_quality';
import type { Zone } from './zone_voter';
import { evaluatePricePath, type PricePathInfo } from './price_path';
import { detectPhase, type PhaseInfo } from './wyckoff';
import { scanPatternCandidates, type PatternCandidate } from './pattern_scanner';
import { getTrendMacro } from './trend_detection';
import {
  DEFAULT_COSTS,
  plannedCostR,
  plannedNetRewardRisk,
  type CostModel,
} from './costs';

/** Execution-политика проекта; не меняет книжную формацию, стрелку и lifecycle. */
export interface ExecutionPolicy {
  costs: CostModel;
  maxCostR: number;
  minNetRR: number;
}

export type ExecutionPolicyInput = Partial<ExecutionPolicy>;

export const DEFAULT_EXECUTION_POLICY: ExecutionPolicy = {
  costs: DEFAULT_COSTS,
  maxCostR: 0.15,
  minNetRR: 2,
};

/** Исследовательский режим воспроизведения прежнего допуска только по gross RR. */
export const LEGACY_GROSS_RR_POLICY: ExecutionPolicy = {
  costs: DEFAULT_COSTS,
  maxCostR: Number.POSITIVE_INFINITY,
  minNetRR: 0,
};

export interface MarketContext {
  zones: { support: Zone[]; resistance: Zone[] };
  volumeBands?: Array<{ low: number; high: number; weight: number }>;
}

export interface Signal {
  direction: 'long' | 'short';
  pattern: string;
  /** Для pending — оценка сценария; для confirmed — фактический close входа. */
  entryPrice: number;
  stopLoss: number;
  target: number;
  risk: number;
  /** Соотношение структурной цели и риска до издержек. */
  rr: number;
  /** Плановые издержки полного цикла в единицах риска. */
  costR: number;
  /** Награда цели к полному убытку стопа после издержек. */
  netRr: number;
  /** Эвристическая оценка в [0, 1], не статистическая вероятность. */
  quality: number;
  timestamp: number;
  confirmed: boolean;
  status: SignalStatus;
  story: string;
  path?: PricePathInfo;
  phase?: PhaseInfo;
  isFreshEvent?: boolean;
  meta: {
    patternCandlesCount: number;
    patternStartIdx: number;
    patternEndIdx: number;
    patternLow: number;
    patternHigh: number;
    confirmationIndex: number | null;
    /** null у pending: фактического входа ещё не было. */
    entryIndex: number | null;
    entryTime: number | null;
    entryEstimated: boolean;
  };
}

function isWeeklyOrMonthly(timeframe: string): boolean {
  return /^(W|1W|M|1M|MO|1MO|2M|2MO|3M|3MO)$/i.test(timeframe.trim());
}

/**
 * ЯС гл. 6: на W/M пинцет значим сам по себе; на младших ТФ особое значение
 * получает после длительного тренда либо при подтверждении другой моделью.
 * Геометрия модели и право открыть сценарий остаются разными состояниями.
 */
export function hasTweezerBookSignificance(
  candidate: PatternCandidate,
  candidates: PatternCandidate[],
  candles: Candle[],
  timeframe = 'D',
): boolean {
  if (isWeeklyOrMonthly(timeframe)) return true;
  if (candidate.name.includes('(У ПОДДЕРЖКИ)') || candidate.name.includes('(У СОПРОТИВЛЕНИЯ)')) return true;

  const id = getPatternId(candidate.name);
  const corroborated = candidates.some(other =>
    other !== candidate &&
    other.patternEndIdx === candidate.patternEndIdx &&
    other.direction === candidate.direction &&
    getPatternId(other.name) !== id &&
    isReversalPatternName(other.name));
  if (corroborated) return true;

  const prior = candles.slice(0, candidate.patternStartIdx);
  if (prior.length === 0) return false;
  const priorTrend = getTrendMacro(prior, prior[prior.length - 1].close);
  return id === 'TWEEZER_BOTTOM'
    ? priorTrend === 'НИСХОДЯЩИЙ'
    : priorTrend === 'ВОСХОДЯЩИЙ';
}

export class SignalGenerator {
  private markFresh(signals: Signal[], closedCount: number): void {
    for (const signal of signals) {
      // Свежесть выводится только из переданной истории: событие произошло на
      // последнем закрытом баре. Скрытый кэш здесь мог переносить состояние
      // между инструментами и подавлять одинаковые формации разных прогонов.
      const eventIndex = signal.meta.entryIndex ?? signal.meta.patternEndIdx;
      signal.isFreshEvent = eventIndex === closedCount - 1;
    }
  }

  private makeSignal(
    candidate: PatternCandidate,
    candles: Candle[],
    closedCount: number,
    timeframe: string,
    context: MarketContext | null,
    market: PatternMarket,
    execution: ExecutionPolicy,
    patternCandidates: readonly PatternCandidate[],
  ): Signal | null {
    const direction = candidate.direction;
    if (direction !== 'long' && direction !== 'short') return null;

    const patternEndIdx = candidate.patternEndIdx;
    const patternCandle = candles[patternEndIdx];
    let status: SignalStatus;
    let confirmationIndex: number | null;
    let entryIndex: number | null;

    if (requiresPriceConfirmation(candidate.name)) {
      const lifecycle = resolveSignalLifecycle(
        candles,
        patternEndIdx,
        direction,
        patternCandle.close,
        candidate,
        closedCount,
        candidate.name,
      );
      if (lifecycle.status === 'invalidated' || lifecycle.status === 'expired') return null;
      status = lifecycle.status;
      confirmationIndex = lifecycle.confirmationIndex;
      entryIndex = status === 'confirmed' ? confirmationIndex : null;
    } else {
      // Завершённая модель подтверждена своим последним закрытым баром.
      status = 'confirmed';
      confirmationIndex = patternEndIdx;
      entryIndex = patternEndIdx;
    }

    // Разворотная модель завершается в ожидаемом книжном контексте: бычья —
    // после снижения, медвежья — после роста. Дополнительный фильтр «новая
    // позиция только по основному тренду» здесь не применяется: он блокировал
    // именно книжные развороты. Допустимость сделки отдельно проверяется риском,
    // структурной целью и RR — это execution-политика проекта, не статус модели.

    const referenceIndex = entryIndex ?? patternEndIdx;
    const entryCandle = candles[referenceIndex];
    const history = candles.slice(0, referenceIndex + 1);
    const entryPrice = entryCandle.close;
    const stopLoss = direction === 'long' ? candidate.patternLow : candidate.patternHigh;
    if (!Number.isFinite(stopLoss) || !Number.isFinite(entryPrice) || entryPrice <= 0) return null;

    const riskDistance = direction === 'long' ? entryPrice - stopLoss : stopLoss - entryPrice;
    if (!Number.isFinite(riskDistance) || riskDistance <= 0) return null;
    const risk = riskDistance / entryPrice;
    if (risk > 0.10) return null;

    // ATR, лимиты 10%/20% и RR≥2 — настройки риска проекта, не правила книг.
    const noiseFloor = Math.max(entryPrice * 0.01, atr(history, 14));
    const maxReward = entryPrice * 0.20;
    const structural = nearestStructuralTarget(entryPrice, direction, history, {
      noiseFloor,
      maxReward,
      timeframe,
      market: market === 'stocks' ? 'stock' : 'crypto',
      patternCandidates,
    });
    if (!structural || !Number.isFinite(structural.level) || structural.level <= 0) return null;

    const reward = direction === 'long'
      ? structural.level - entryPrice
      : entryPrice - structural.level;
    if (!Number.isFinite(reward) || reward < noiseFloor || reward > maxReward) return null;
    const rr = reward / riskDistance;
    if (!Number.isFinite(rr) || rr < 2) return null;

    // До допуска сделки проверяем полную экономику исполнения. Пороги — заранее
    // заданная execution-политика проекта, не книжное правило формирования стрелки.
    const costR = plannedCostR(entryPrice, stopLoss, execution.costs);
    const netRr = plannedNetRewardRisk(direction, entryPrice, stopLoss, structural.level, execution.costs);
    if (!Number.isFinite(costR) || costR > execution.maxCostR) return null;
    if (!Number.isFinite(netRr) || netRr < execution.minNetRR) return null;

    const quality = computeSignalQuality({
      direction,
      pattern: candidate.name,
      confirmCandle: entryCandle,
      // Предшествующий книжный тренд заканчивается до первой свечи формации;
      // свечи самой модели и её подтверждения в эту историю не входят.
      priorCandles: candles.slice(0, candidate.patternStartIdx),
      status,
    });
    const phase = detectPhase(history);

    const signal: Signal = {
      direction,
      pattern: candidate.name,
      entryPrice,
      stopLoss,
      target: structural.level,
      risk,
      rr,
      costR,
      netRr,
      quality,
      timestamp: entryCandle.time,
      confirmed: status === 'confirmed',
      status,
      story: patternStory(candidate.name)
        + ` | ${status === 'confirmed' ? 'фактический вход по закрытию бара подтверждения' : 'оценочный сценарий до подтверждения'}`
        + ` | цель: ${structural.detail} (${structural.kind === 'zone' ? 'S/R-зона' : 'свинг'})`
        + ` | издержки: ${costR.toFixed(2)}R | net RR: ${netRr.toFixed(2)}`, 
      phase,
      meta: {
        patternCandlesCount: candidate.formationSize,
        patternStartIdx: candidate.patternStartIdx,
        patternEndIdx,
        patternLow: candidate.patternLow,
        patternHigh: candidate.patternHigh,
        confirmationIndex,
        entryIndex,
        entryTime: entryIndex === null ? null : candles[entryIndex].time,
        entryEstimated: status === 'pending',
      },
    };

    // Переданные зоны и объёмный профиль относятся к последнему закрытому бару.
    // Не применяем их к старому входу: это был бы lookahead в пояснении пути.
    if (context && referenceIndex === closedCount - 1) {
      const path = evaluatePricePath({
        direction,
        entry: entryPrice,
        target: signal.target,
        stop: stopLoss,
        zones: context.zones,
        volumeBands: context.volumeBands,
      });
      signal.path = path;
      signal.story += ` | путь: ${path.description}`;
    }
    return signal;
  }

  findSignals(
    candles: Candle[],
    timeframe: string = 'D',
    opts?: {
      context?: MarketContext;
      market?: PatternMarket;
      maxResults?: number;
      execution?: ExecutionPolicyInput;
    },
  ): Signal[] {
    if (candles.length < 6) return [];
    const context = opts?.context ?? null;
    const market = opts?.market ?? 'crypto';
    const execution: ExecutionPolicy = { ...DEFAULT_EXECUTION_POLICY, ...opts?.execution };
    const last = candles[candles.length - 1];
    const forming = (last as unknown as { isForming?: boolean }).isForming === true;
    const closedCount = forming ? candles.length - 1 : candles.length;
    if (closedCount < 6) return [];

    // Торговые сценарии используют тот же полный диапазон закрытой истории,
    // что и сканер формаций. Свежесть — отдельный признак события, а не фильтр
    // старых кандидатов; execution-политика также не обрезает историю.
    const candidates = scanPatternCandidates(candles, {
      context: { timeframe, market },
      fromIndex: 1,
      toIndex: closedCount - 1,
    });
    const signals: Signal[] = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (!candidate.tradeable) continue;
      const id = getPatternId(candidate.name);
      if ((id === 'TWEEZER_BOTTOM' || id === 'TWEEZER_TOP')
        && !hasTweezerBookSignificance(candidate, candidates, candles, timeframe)) continue;
      const signal = this.makeSignal(candidate, candles, closedCount, timeframe, context, market, execution, candidates);
      if (!signal) continue;
      const key = `${signal.pattern}|${signal.direction}|${signal.meta.patternEndIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      signals.push(signal);
    }

    // При разнонаправленных сценариях сохраняется только одно фактически
    // подтверждённое направление. Если подтверждены обе стороны (или ни одной),
    // вся группа отклоняется: произвольный приоритет long/short недопустим.
    const byEnd = new Map<number, Signal[]>();
    for (const signal of signals) {
      const group = byEnd.get(signal.meta.patternEndIdx) ?? [];
      group.push(signal);
      byEnd.set(signal.meta.patternEndIdx, group);
    }
    const deduped = signals.filter(signal => {
      const group = byEnd.get(signal.meta.patternEndIdx) ?? [];
      if (new Set(group.map(item => item.direction)).size < 2) return true;
      const confirmedDirections = new Set(
        group.filter(item => item.status === 'confirmed').map(item => item.direction),
      );
      return confirmedDirections.size === 1
        && signal.status === 'confirmed'
        && confirmedDirections.has(signal.direction);
    });

    this.markFresh(deduped, closedCount);
    const rank: Record<SignalStatus, number> = {
      confirmed: 3,
      pending: 2,
      expired: 1,
      invalidated: 0,
    };
    const eventIndex = (signal: Signal) => signal.meta.entryIndex ?? signal.meta.patternEndIdx;
    deduped.sort((a, b) =>
      Number(Boolean(b.isFreshEvent)) - Number(Boolean(a.isFreshEvent))
      || eventIndex(b) - eventIndex(a)
      || rank[b.status] - rank[a.status]
      || Number(b.confirmed) - Number(a.confirmed)
      || b.quality - a.quality
      || b.rr - a.rr);
    // Полная история — поведение по умолчанию. Явный maxResults оставлен для
    // обратной совместимости специальных потребителей, но UI его не задаёт.
    const maxResults = opts?.maxResults ?? 0;
    return maxResults === 0 ? deduped : deduped.slice(0, Math.max(0, maxResults));
  }

  findSignal(candles: Candle[], timeframe: string = 'D'): Signal | null {
    return this.findSignals(candles, timeframe)[0] ?? null;
  }
}

export const signalGenerator = new SignalGenerator();
