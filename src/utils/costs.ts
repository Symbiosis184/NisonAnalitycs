// Издержки относятся только к слою C (Trading Decision). Они не участвуют
// в распознавании модели, её направлении или книжном lifecycle.

export interface CostModel {
  /** Комиссия в долях номинала за одну сторону сделки. */
  feeRate: number;
  /** Дополнительное проскальзывание в долях цены за одну сторону. */
  slippageRate: number;
}

/** Без явных данных о брокере исследование не приписывает рынку чужие тарифы. */
export const ZERO_COSTS: CostModel = { feeRate: 0, slippageRate: 0 };
export const DEFAULT_COSTS = ZERO_COSTS;

export function cycleCostFraction(costs: CostModel = DEFAULT_COSTS): number {
  if (!Number.isFinite(costs.feeRate) || !Number.isFinite(costs.slippageRate) ||
    costs.feeRate < 0 || costs.slippageRate < 0) return NaN;
  return 2 * (costs.feeRate + costs.slippageRate);
}

/** Плановые издержки полного цикла в единицах первоначального риска. */
export function plannedCostR(
  entryPrice: number,
  stopLoss: number,
  costs: CostModel = DEFAULT_COSTS,
): number {
  const riskFraction = Math.abs(entryPrice - stopLoss) / entryPrice;
  const cycleFraction = cycleCostFraction(costs);
  if (!Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(stopLoss) || stopLoss <= 0 ||
    !(riskFraction > 0) || !Number.isFinite(cycleFraction)) return NaN;
  return cycleFraction / riskFraction;
}

/** Награда цели к полному убытку стопа после плановых издержек. */
export function plannedNetRewardRisk(
  direction: 'long' | 'short',
  entryPrice: number,
  stopLoss: number,
  target: number,
  costs: CostModel = DEFAULT_COSTS,
): number {
  const riskDistance = direction === 'long' ? entryPrice - stopLoss : stopLoss - entryPrice;
  const rewardDistance = direction === 'long' ? target - entryPrice : entryPrice - target;
  const costR = plannedCostR(entryPrice, stopLoss, costs);
  if (!Number.isFinite(target) || target <= 0 || !(riskDistance > 0) || !(rewardDistance > 0) ||
    !Number.isFinite(costR)) return NaN;
  const grossRR = rewardDistance / riskDistance;
  return (grossRR - costR) / (1 + costR);
}

/** Фактические линейные издержки входа и выхода в процентах от цены входа. */
export function costImpactPercent(
  direction: 'long' | 'short',
  entryPrice: number,
  exitPrice: number,
  costs: CostModel = DEFAULT_COSTS,
): number {
  void direction;
  if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice) || entryPrice <= 0 || exitPrice <= 0 ||
    !Number.isFinite(costs.feeRate) || !Number.isFinite(costs.slippageRate) ||
    costs.feeRate < 0 || costs.slippageRate < 0) return NaN;
  const side = costs.feeRate + costs.slippageRate;
  return -(side + side * (exitPrice / entryPrice)) * 100;
}

/** Фактические издержки сделки в R; возвращаемое значение не положительно. */
export function costImpactR(
  direction: 'long' | 'short',
  entryPrice: number,
  exitPrice: number,
  stopLoss: number,
  costs: CostModel = DEFAULT_COSTS,
): number {
  const impactPct = costImpactPercent(direction, entryPrice, exitPrice, costs);
  const riskPct = Math.abs(entryPrice - stopLoss) / entryPrice;
  if (!Number.isFinite(impactPct) || !(riskPct > 0)) return NaN;
  return impactPct / (riskPct * 100);
}
