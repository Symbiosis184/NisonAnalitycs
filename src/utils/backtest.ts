// Исследовательский бэктест слоя C. Это не симулятор портфеля: пересекающиеся
// события оцениваются независимо. Вход возможен только после подтверждения,
// управление начинается со следующей закрытой свечи.

import type { Candle } from './candle';
import {
  costImpactR,
  DEFAULT_COSTS,
  plannedCostR,
  plannedNetRewardRisk,
  type CostModel,
} from './costs';
import type { TradingScenario } from './signal_generator';

export interface SignalManagementParams {
  targetPrice: number;
  minRR?: number;
  minNetRR?: number;
  maxCostR?: number;
}

export interface FormationBounds {
  patternLow: number;
  patternHigh: number;
  target?: SignalManagementParams;
  pattern?: string;
  formationIndex?: number;
  confirmationIndex?: number;
}

export interface BacktestConfig {
  detect: (history: Candle[], i: number) => FormationBounds | null;
  direction: 'long' | 'short';
  maxHoldingBars?: number;
  rewardRiskRatio?: number;
  signalManagement?: boolean;
  costs?: CostModel;
}

export interface ScenarioBacktestConfig {
  maxHoldingBars?: number;
  costs?: CostModel;
}

export interface BacktestTrade {
  scenarioId: string | null;
  pattern: string | null;
  formationIndex: number | null;
  confirmationIndex: number | null;
  entryIndex: number;
  entryTime: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  exitIndex: number;
  exitTime: number;
  exitPrice: number;
  outcome: 'target' | 'stop' | 'timeout' | 'end-of-data';
  grossR: number;
  netR: number;
}

export interface BacktestStats {
  totalTrades: number;
  wins: number;
  winRate: number;
  winRateGross: number;
  avgGrossR: number;
  avgNetR: number;
  profitFactor: number;
  totalNetR: number;
  maxDrawdownR: number;
  costsDragR: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  stats: BacktestStats;
  equityCurve: number[];
}

interface SimulationInput {
  direction: 'long' | 'short';
  entryIndex: number;
  stop: number;
  target: number;
  maxHoldingBars: number;
  costs: CostModel;
  scenarioId?: string | null;
  pattern?: string | null;
  formationIndex?: number | null;
  confirmationIndex?: number | null;
}

function simulateTrade(candles: Candle[], input: SimulationInput): BacktestTrade | null {
  const { direction, entryIndex, stop, target, maxHoldingBars, costs } = input;
  if (!Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex >= candles.length - 1) return null;
  if (!Number.isInteger(maxHoldingBars) || maxHoldingBars < 1) {
    throw new RangeError('maxHoldingBars должен быть положительным целым числом');
  }
  const entry = candles[entryIndex].close;
  const risk = direction === 'long' ? entry - stop : stop - entry;
  const reward = direction === 'long' ? target - entry : entry - target;
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(stop) || stop <= 0 ||
    !Number.isFinite(target) || target <= 0 || !(risk > 0) || !(reward > 0)) return null;

  const horizonEnd = Math.min(entryIndex + maxHoldingBars, candles.length - 1);
  let exitIndex = -1;
  let exitPrice = 0;
  let outcome: BacktestTrade['outcome'] = 'timeout';

  for (let j = entryIndex + 1; j <= horizonEnd; j++) {
    const candle = candles[j];
    const stopAtOpen = direction === 'long' ? candle.open <= stop : candle.open >= stop;
    const targetAtOpen = direction === 'long' ? candle.open >= target : candle.open <= target;
    const stopTouched = stopAtOpen || (direction === 'long' ? candle.low <= stop : candle.high >= stop);
    const targetTouched = targetAtOpen || (direction === 'long' ? candle.high >= target : candle.low <= target);
    if (!stopTouched && !targetTouched) continue;

    exitIndex = j;
    // OHLC не раскрывает последовательность внутри бара. Даже если open уже
    // за целью, одновременное касание стопа обрабатывается консервативно.
    if (stopTouched) {
      outcome = 'stop';
      exitPrice = stopAtOpen ? candle.open : stop;
    } else {
      outcome = 'target';
      exitPrice = targetAtOpen ? candle.open : target;
    }
    break;
  }

  if (exitIndex === -1) {
    exitIndex = horizonEnd;
    exitPrice = candles[exitIndex].close;
    outcome = entryIndex + maxHoldingBars <= candles.length - 1 ? 'timeout' : 'end-of-data';
  }

  const move = direction === 'long' ? exitPrice - entry : entry - exitPrice;
  const grossR = move / risk;
  const costsR = costImpactR(direction, entry, exitPrice, stop, costs);
  if (!Number.isFinite(grossR) || !Number.isFinite(costsR)) return null;
  return {
    scenarioId: input.scenarioId ?? null,
    pattern: input.pattern ?? null,
    formationIndex: input.formationIndex ?? null,
    confirmationIndex: input.confirmationIndex ?? null,
    entryIndex,
    entryTime: candles[entryIndex].time,
    entryPrice: entry,
    stopPrice: stop,
    targetPrice: target,
    exitIndex,
    exitTime: candles[exitIndex].time,
    exitPrice,
    outcome,
    grossR,
    netR: grossR + costsR,
  };
}

/** Все допустимые сценарии по всей истории, без ограничения количества. */
export function runScenarioBacktest(
  candles: Candle[],
  scenarios: readonly TradingScenario[],
  config: ScenarioBacktestConfig = {},
): BacktestResult {
  const maxHoldingBars = config.maxHoldingBars ?? 60;
  const costs = config.costs ?? DEFAULT_COSTS;
  const seen = new Set<string>();
  const trades: BacktestTrade[] = [];
  const ordered = [...scenarios].sort((a, b) =>
    (a.entryIndex ?? Number.MAX_SAFE_INTEGER) - (b.entryIndex ?? Number.MAX_SAFE_INTEGER) ||
    a.id.localeCompare(b.id));
  for (const scenario of ordered) {
    if (!scenario.eligible || scenario.status !== 'confirmed' || scenario.entryIndex === null ||
      scenario.stopLoss === null || scenario.target === null || seen.has(scenario.id)) continue;
    seen.add(scenario.id);
    const trade = simulateTrade(candles, {
      direction: scenario.direction,
      entryIndex: scenario.entryIndex,
      stop: scenario.stopLoss,
      target: scenario.target,
      maxHoldingBars,
      costs,
      scenarioId: scenario.id,
      pattern: scenario.pattern,
      formationIndex: scenario.formationIndex,
      confirmationIndex: scenario.confirmationIndex,
    });
    if (trade) trades.push(trade);
  }
  return { trades, stats: computeStats(trades), equityCurve: buildEquity(trades) };
}

/** Совместимый детекторный режим: detect видит только prefix [0..i]. */
export function runBacktest(candles: Candle[], config: BacktestConfig): BacktestResult {
  const maxHoldingBars = config.maxHoldingBars ?? 60;
  const rewardRiskRatio = config.rewardRiskRatio ?? 2;
  const costs = config.costs ?? DEFAULT_COSTS;
  if (!(rewardRiskRatio > 0) || !Number.isFinite(rewardRiskRatio)) {
    throw new RangeError('rewardRiskRatio должен быть положительным конечным числом');
  }
  const trades: BacktestTrade[] = [];
  for (let i = 0; i < candles.length; i++) {
    const bounds = config.detect(candles.slice(0, i + 1), i);
    if (!bounds) continue;
    const entry = candles[i].close;
    const stop = config.direction === 'long' ? bounds.patternLow : bounds.patternHigh;
    const risk = config.direction === 'long' ? entry - stop : stop - entry;
    if (!(risk > 0)) continue;

    let target: number;
    const management = config.signalManagement ? bounds.target : undefined;
    if (management) {
      const reward = config.direction === 'long' ? management.targetPrice - entry : entry - management.targetPrice;
      if (!(reward > 0)) continue;
      if (management.minRR !== undefined && reward / risk < management.minRR) continue;
      const costR = plannedCostR(entry, stop, costs);
      const netRr = plannedNetRewardRisk(config.direction, entry, stop, management.targetPrice, costs);
      if (management.maxCostR !== undefined && (!(costR >= 0) || costR > management.maxCostR)) continue;
      if (management.minNetRR !== undefined && (!Number.isFinite(netRr) || netRr < management.minNetRR)) continue;
      target = management.targetPrice;
    } else {
      target = config.direction === 'long'
        ? entry + rewardRiskRatio * risk
        : entry - rewardRiskRatio * risk;
    }
    const trade = simulateTrade(candles, {
      direction: config.direction,
      entryIndex: i,
      stop,
      target,
      maxHoldingBars,
      costs,
      pattern: bounds.pattern ?? null,
      formationIndex: bounds.formationIndex ?? null,
      confirmationIndex: bounds.confirmationIndex ?? null,
    });
    if (trade) trades.push(trade);
  }
  return { trades, stats: computeStats(trades), equityCurve: buildEquity(trades) };
}

export function computeStats(trades: readonly BacktestTrade[]): BacktestStats {
  const n = trades.length;
  if (n === 0) return {
    totalTrades: 0, wins: 0, winRate: 0, winRateGross: 0, avgGrossR: 0, avgNetR: 0,
    profitFactor: 0, totalNetR: 0, maxDrawdownR: 0, costsDragR: 0,
  };
  let grossSum = 0;
  let netSum = 0;
  let wins = 0;
  let grossWins = 0;
  let netProfit = 0;
  let netLossAbs = 0;
  let costsDragR = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const trade of trades) {
    grossSum += trade.grossR;
    netSum += trade.netR;
    costsDragR += trade.grossR - trade.netR;
    if (trade.grossR > 0) grossWins += 1;
    if (trade.netR > 0) {
      wins += 1;
      netProfit += trade.netR;
    } else {
      netLossAbs += -trade.netR;
    }
    equity += trade.netR;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
  }
  return {
    totalTrades: n,
    wins,
    winRate: wins / n * 100,
    winRateGross: grossWins / n * 100,
    avgGrossR: grossSum / n,
    avgNetR: netSum / n,
    profitFactor: netLossAbs > 0 ? netProfit / netLossAbs : netProfit > 0 ? Infinity : 0,
    totalNetR: netSum,
    maxDrawdownR,
    costsDragR,
  };
}

export function computeStatsByPattern(trades: readonly BacktestTrade[]): Record<string, BacktestStats> {
  const groups = new Map<string, BacktestTrade[]>();
  for (const trade of trades) {
    const key = trade.pattern ?? 'UNSPECIFIED';
    const group = groups.get(key) ?? [];
    group.push(trade);
    groups.set(key, group);
  }
  return Object.fromEntries([...groups.entries()].map(([pattern, items]) => [pattern, computeStats(items)]));
}

export function buildEquity(trades: readonly BacktestTrade[]): number[] {
  let total = 0;
  return trades.map(trade => {
    total += trade.netR;
    return total;
  });
}
