// Последовательные train/test-отрезки без оптимизации параметров на test.
// Детектор и сценарии рассчитываются один раз по prefix-правилам, а атрибуция
// сделки выполняется по фактическому entryIndex.

import type { Candle } from './candle';
import {
  computeStats,
  runBacktest,
  runScenarioBacktest,
  type BacktestConfig,
  type BacktestStats,
  type BacktestTrade,
  type ScenarioBacktestConfig,
} from './backtest';
import type { TradingScenario } from './signal_generator';

export interface WalkForwardWindow {
  trainStart: number;
  trainEnd: number;
  /** Начало test-окна в глобальной нумерации; testEnd не включается. */
  testStart: number;
  testEnd: number;
  tradesInSample: BacktestTrade[];
  tradesOutOfSample: BacktestTrade[];
  inSampleStats: BacktestStats;
  outOfSampleStats: BacktestStats;
}

export interface WalkForwardResult {
  windows: WalkForwardWindow[];
  oosTrades: BacktestTrade[];
  oosStats: BacktestStats;
  isExpectancy: number | null;
  oosExpectancy: number | null;
}

export interface WalkForwardConfig {
  trainBars?: number;
  testBars?: number;
  /** Самый ранний разрешённый entryIndex; вся предыстория остаётся доступной детектору. */
  warmup?: number;
}

function meanNetR(trades: readonly BacktestTrade[]): number | null {
  return trades.length === 0 ? null : trades.reduce((sum, trade) => sum + trade.netR, 0) / trades.length;
}

function partitionTrades(
  candles: Candle[],
  allTrades: readonly BacktestTrade[],
  config: WalkForwardConfig,
): WalkForwardResult {
  const trainBars = config.trainBars ?? 300;
  const testBars = config.testBars ?? 100;
  const warmup = config.warmup ?? 0;
  if (!Number.isInteger(trainBars) || trainBars < 1 || !Number.isInteger(testBars) || testBars < 1 ||
    !Number.isInteger(warmup) || warmup < 0) {
    throw new RangeError('trainBars/testBars должны быть положительными, warmup — неотрицательным целым');
  }

  const windows: WalkForwardWindow[] = [];
  const oosTrades: BacktestTrade[] = [];
  const isTrades: BacktestTrade[] = [];
  for (let trainStart = warmup; trainStart + trainBars + testBars <= candles.length;
    trainStart += trainBars + testBars) {
    const testStart = trainStart + trainBars;
    const testEnd = testStart + testBars;
    const tradesInSample = allTrades.filter(trade =>
      trade.entryIndex >= trainStart && trade.entryIndex < testStart);
    const tradesOutOfSample = allTrades.filter(trade =>
      trade.entryIndex >= testStart && trade.entryIndex < testEnd);
    windows.push({
      trainStart,
      trainEnd: testStart,
      testStart,
      testEnd,
      tradesInSample,
      tradesOutOfSample,
      inSampleStats: computeStats(tradesInSample),
      outOfSampleStats: computeStats(tradesOutOfSample),
    });
    isTrades.push(...tradesInSample);
    oosTrades.push(...tradesOutOfSample);
  }
  return {
    windows,
    oosTrades,
    oosStats: computeStats(oosTrades),
    isExpectancy: meanNetR(isTrades),
    oosExpectancy: meanNetR(oosTrades),
  };
}

export function runWalkForward(
  candles: Candle[],
  config: BacktestConfig,
  wf: WalkForwardConfig = {},
): WalkForwardResult {
  return partitionTrades(candles, runBacktest(candles, config).trades, wf);
}

export function runScenarioWalkForward(
  candles: Candle[],
  scenarios: readonly TradingScenario[],
  config: ScenarioBacktestConfig = {},
  wf: WalkForwardConfig = {},
): WalkForwardResult {
  return partitionTrades(candles, runScenarioBacktest(candles, scenarios, config).trades, wf);
}
