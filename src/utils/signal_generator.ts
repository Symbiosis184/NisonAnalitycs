// Слой C (Trading Decision): проектные сценарии поверх неизменяемого Nison Core.
// RSI, MACD, EMA, ATR, Consensus Score и Wyckoff здесь не используются и не
// могут изменить направление или статус книжной модели.

import type { Candle } from './candle';
import type { PatternMarket } from './pattern_engine';
import { getActivePatternDirection } from './pattern_classification';
import { getPatternId, type PatternId } from './pattern_ids';
import { scanPatternCandidates, type PatternCandidate } from './pattern_scanner';
import { resolveSignalLifecycle, type SignalStatus } from './signal_lifecycle';
import { nearestStructuralTarget } from './nison_targets';
import {
  DEFAULT_COSTS,
  plannedCostR,
  plannedNetRewardRisk,
  type CostModel,
} from './costs';
import { patternStory } from './patterns';

export interface ExecutionPolicy {
  costs: CostModel;
  /** Проектный допуск сценария; по умолчанию не скрывает положительные RR. */
  minNetRR: number;
  maxCostR: number;
}

export type ExecutionPolicyInput = Partial<ExecutionPolicy>;

export const DEFAULT_EXECUTION_POLICY: ExecutionPolicy = {
  costs: DEFAULT_COSTS,
  minNetRR: 0,
  maxCostR: Number.POSITIVE_INFINITY,
};

export interface TargetResolution {
  level: number;
  detail: string;
  source?: string;
}

export interface TargetResolutionContext {
  direction: 'long' | 'short';
  entryPrice: number;
  entryIndex: number;
  closedCandles: Candle[];
  candidate: PatternCandidate;
  timeframe: string;
  market: PatternMarket;
}

export type TargetResolver = (context: TargetResolutionContext) => TargetResolution | null;

export interface TradingScenario {
  id: string;
  patternId: PatternId;
  pattern: string;
  direction: 'long' | 'short';
  layer: 'C';
  status: SignalStatus;
  formationIndex: number;
  formationTime: number;
  confirmationIndex: number | null;
  confirmationTime: number | null;
  invalidationIndex: number | null;
  invalidationTime: number | null;
  expirationIndex: number | null;
  expirationTime: number | null;
  entryIndex: number | null;
  entryTime: number | null;
  entryPrice: number | null;
  stopLoss: number | null;
  target: number | null;
  targetSource: string | null;
  risk: number | null;
  rr: number | null;
  costR: number | null;
  netRr: number | null;
  eligible: boolean;
  reason: string;
  story: string;
  meta: {
    patternCandlesCount: number;
    patternStartIdx: number;
    patternEndIdx: number;
    patternLow: number;
    patternHigh: number;
  };
}

/** Только фактически подтверждённый и экономически допущенный сценарий. */
export interface Signal {
  id: string;
  direction: 'long' | 'short';
  pattern: string;
  entryPrice: number;
  stopLoss: number;
  target: number;
  risk: number;
  rr: number;
  costR: number;
  netRr: number;
  timestamp: number;
  confirmed: true;
  status: 'confirmed';
  story: string;
  isFreshEvent: boolean;
  meta: TradingScenario['meta'] & {
    confirmationIndex: number;
    entryIndex: number;
    entryTime: number;
    entryEstimated: false;
  };
}

export interface SignalGenerationOptions {
  market?: PatternMarket;
  execution?: ExecutionPolicyInput;
  /** Тестовый/интеграционный вход; по умолчанию используется общий Nison Core. */
  candidates?: readonly PatternCandidate[];
  targetResolver?: TargetResolver;
  /** 0 или отсутствие значения означает полную историю. */
  maxResults?: number;
}

function defaultTargetResolver(context: TargetResolutionContext): TargetResolution | null {
  return nearestStructuralTarget(context.entryPrice, context.direction, context.closedCandles, {
    timeframe: context.timeframe,
    market: context.market === 'stocks' ? 'stock' : 'crypto',
  });
}

function terminalReason(status: SignalStatus): string {
  switch (status) {
    case 'pending': return 'Ожидается модельно-специфичное подтверждение; входа нет.';
    case 'invalidated': return 'Подтверждение отменено; сценарий не открывается.';
    case 'expired': return 'Срок подтверждения истёк; сценарий не открывается.';
    case 'confirmed': return 'Модель подтверждена; проверяются стоп, цель и издержки.';
  }
}

function toSignal(scenario: TradingScenario, closedCount: number): Signal | null {
  if (!scenario.eligible || scenario.status !== 'confirmed' ||
    scenario.confirmationIndex === null || scenario.entryIndex === null ||
    scenario.entryTime === null || scenario.entryPrice === null || scenario.stopLoss === null ||
    scenario.target === null || scenario.risk === null || scenario.rr === null ||
    scenario.costR === null || scenario.netRr === null) return null;
  return {
    id: scenario.id,
    direction: scenario.direction,
    pattern: scenario.pattern,
    entryPrice: scenario.entryPrice,
    stopLoss: scenario.stopLoss,
    target: scenario.target,
    risk: scenario.risk,
    rr: scenario.rr,
    costR: scenario.costR,
    netRr: scenario.netRr,
    timestamp: scenario.entryTime,
    confirmed: true,
    status: 'confirmed',
    story: scenario.story,
    isFreshEvent: scenario.entryIndex === closedCount - 1,
    meta: {
      ...scenario.meta,
      confirmationIndex: scenario.confirmationIndex,
      entryIndex: scenario.entryIndex,
      entryTime: scenario.entryTime,
      entryEstimated: false,
    },
  };
}

/** Полный аудит решений, включая pending, invalidated, expired и отклонённые RR. */
export function generateTradingScenarios(
  candles: Candle[],
  timeframe = 'D',
  opts: SignalGenerationOptions = {},
): TradingScenario[] {
  const last = candles[candles.length - 1];
  const forming = (last as unknown as { isForming?: boolean } | undefined)?.isForming === true;
  const closedCount = forming ? candles.length - 1 : candles.length;
  if (closedCount <= 0) return [];
  const market = opts.market ?? 'crypto';
  const execution: ExecutionPolicy = {
    ...DEFAULT_EXECUTION_POLICY,
    ...opts.execution,
    costs: { ...DEFAULT_COSTS, ...opts.execution?.costs },
  };
  const targetResolver = opts.targetResolver ?? defaultTargetResolver;
  const candidates = (opts.candidates ?? scanPatternCandidates(candles, {
    context: { timeframe, market },
    fromIndex: 1,
    toIndex: closedCount - 1,
  })).filter(candidate => candidate.patternEndIdx >= 0 && candidate.patternEndIdx < closedCount);
  const scenarios: TradingScenario[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    const id = getPatternId(candidate.name);
    const direction = getActivePatternDirection(candidate.name);
    if (!id || (direction !== 'long' && direction !== 'short')) continue;
    const key = `${id}|${direction}|${candidate.patternEndIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const formationIndex = candidate.patternEndIdx;
    const formation = candles[formationIndex];
    const lifecycle = resolveSignalLifecycle(
      candles,
      formationIndex,
      direction,
      formation.close,
      candidate,
      closedCount,
      candidate.name,
    );
    const timeAt = (index: number | null): number | null => index === null ? null : candles[index]?.time ?? null;
    const scenario: TradingScenario = {
      id: key,
      patternId: id,
      pattern: candidate.name,
      direction,
      layer: 'C',
      status: lifecycle.status,
      formationIndex,
      formationTime: formation.time,
      confirmationIndex: lifecycle.confirmationIndex,
      confirmationTime: timeAt(lifecycle.confirmationIndex),
      invalidationIndex: lifecycle.invalidationIndex,
      invalidationTime: timeAt(lifecycle.invalidationIndex),
      expirationIndex: lifecycle.expirationIndex,
      expirationTime: timeAt(lifecycle.expirationIndex),
      entryIndex: null,
      entryTime: null,
      entryPrice: null,
      stopLoss: null,
      target: null,
      targetSource: null,
      risk: null,
      rr: null,
      costR: null,
      netRr: null,
      eligible: false,
      reason: terminalReason(lifecycle.status),
      story: patternStory(candidate.name),
      meta: {
        patternCandlesCount: candidate.formationSize,
        patternStartIdx: candidate.patternStartIdx,
        patternEndIdx: candidate.patternEndIdx,
        patternLow: candidate.patternLow,
        patternHigh: candidate.patternHigh,
      },
    };

    if (lifecycle.status !== 'confirmed' || lifecycle.confirmationIndex === null) {
      scenarios.push(scenario);
      continue;
    }

    const entryIndex = lifecycle.confirmationIndex;
    const entryCandle = candles[entryIndex];
    const entryPrice = entryCandle.close;
    const stopLoss = direction === 'long' ? candidate.patternLow : candidate.patternHigh;
    scenario.entryIndex = entryIndex;
    scenario.entryTime = entryCandle.time;
    scenario.entryPrice = entryPrice;
    scenario.stopLoss = stopLoss;
    const riskDistance = direction === 'long' ? entryPrice - stopLoss : stopLoss - entryPrice;
    if (!Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(stopLoss) || stopLoss <= 0 ||
      !(riskDistance > 0)) {
      scenario.reason = 'Стоп формации находится не за ценой входа: сценарий отклонён.';
      scenarios.push(scenario);
      continue;
    }
    scenario.risk = riskDistance / entryPrice;

    const target = targetResolver({
      direction,
      entryPrice,
      entryIndex,
      closedCandles: candles.slice(0, entryIndex + 1),
      candidate,
      timeframe,
      market,
    });
    if (!target || !Number.isFinite(target.level) || target.level <= 0) {
      scenario.reason = 'На баре подтверждения нет доступной структурной цели.';
      scenarios.push(scenario);
      continue;
    }
    scenario.target = target.level;
    scenario.targetSource = target.source ?? 'structure';
    const rewardDistance = direction === 'long' ? target.level - entryPrice : entryPrice - target.level;
    if (!(rewardDistance > 0)) {
      scenario.reason = 'Структурная цель находится против направления сделки.';
      scenarios.push(scenario);
      continue;
    }
    scenario.rr = rewardDistance / riskDistance;
    scenario.costR = plannedCostR(entryPrice, stopLoss, execution.costs);
    scenario.netRr = plannedNetRewardRisk(direction, entryPrice, stopLoss, target.level, execution.costs);
    if (!Number.isFinite(scenario.costR) || scenario.costR > execution.maxCostR) {
      scenario.reason = 'Плановые издержки превышают явно заданный проектный предел.';
      scenarios.push(scenario);
      continue;
    }
    if (!Number.isFinite(scenario.netRr) || scenario.netRr < execution.minNetRR) {
      scenario.reason = 'Чистое reward:risk ниже явно заданного проектного предела.';
      scenarios.push(scenario);
      continue;
    }
    scenario.eligible = true;
    scenario.reason = 'Подтверждённый сценарий слоя C; это не книжная команда Нисона.';
    scenario.story += ` | Вход слоя C по закрытию подтверждения; стоп — граница формации; ${target.detail}.`;
    scenarios.push(scenario);
  }

  return scenarios.sort((a, b) => a.formationIndex - b.formationIndex || a.id.localeCompare(b.id));
}

export class SignalGenerator {
  findScenarios(candles: Candle[], timeframe = 'D', opts: SignalGenerationOptions = {}): TradingScenario[] {
    return generateTradingScenarios(candles, timeframe, opts);
  }

  findSignals(candles: Candle[], timeframe = 'D', opts: SignalGenerationOptions = {}): Signal[] {
    const last = candles[candles.length - 1];
    const forming = (last as unknown as { isForming?: boolean } | undefined)?.isForming === true;
    const closedCount = forming ? candles.length - 1 : candles.length;
    const signals = generateTradingScenarios(candles, timeframe, opts)
      .map(scenario => toSignal(scenario, closedCount))
      .filter((signal): signal is Signal => signal !== null)
      .sort((a, b) => b.meta.entryIndex - a.meta.entryIndex || a.id.localeCompare(b.id));
    const maxResults = opts.maxResults ?? 0;
    return maxResults === 0 ? signals : signals.slice(0, Math.max(0, maxResults));
  }

  findSignal(candles: Candle[], timeframe = 'D', opts: SignalGenerationOptions = {}): Signal | null {
    return this.findSignals(candles, timeframe, opts)[0] ?? null;
  }
}

export const signalGenerator = new SignalGenerator();
