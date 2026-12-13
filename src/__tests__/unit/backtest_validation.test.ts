import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import {
  computeStatsByPattern,
  runBacktest,
  runScenarioBacktest,
  type BacktestConfig,
} from '../../utils/backtest';
import { getPatternClassification } from '../../utils/pattern_classification';
import type { PatternId } from '../../utils/pattern_ids';
import type { PatternCandidate } from '../../utils/pattern_scanner';
import { generateTradingScenarios } from '../../utils/signal_generator';
import { runScenarioWalkForward, runWalkForward } from '../../utils/walkforward';

const c = (time: number, open: number, high: number, low: number, close: number): Candle =>
  new Candle({ time, open, high, low, close, volume: 100 });
const flat = (count: number): Candle[] => Array.from({ length: count }, (_, i) => c(i, 100, 101, 99, 100));

const CORE_NAMES: Partial<Record<PatternId, string>> = {
  HAMMER: 'МОЛОТ',
  INVERTED_HAMMER: 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
  SHOOTING_STAR: 'ПАДАЮЩАЯ ЗВЕЗДА',
};

function candidate(id: PatternId, end: number): PatternCandidate {
  const specification = getPatternClassification(id);
  return {
    name: CORE_NAMES[id] ?? specification.bookName,
    direction: specification.direction,
    formationSize: specification.minCandles,
    patternStartIdx: Math.max(0, end - specification.minCandles + 1),
    patternEndIdx: end,
    patternLow: 98,
    patternHigh: 102,
  };
}

const targetResolver = ({ direction, entryPrice }: { direction: 'long' | 'short'; entryPrice: number }) => ({
  level: direction === 'long' ? entryPrice + 4 : entryPrice - 4,
  detail: 'тестовая структурная цель',
});

function detectAtZero(targetPrice = 104): BacktestConfig['detect'] {
  return (_history, index) => index === 0 ? {
    patternLow: 98, patternHigh: 102, target: { targetPrice }, pattern: 'TEST',
  } : null;
}

describe('OHLC execution без lookahead', () => {
  it('цель достигается не раньше свечи после входа', () => {
    const input = [c(0, 99, 105, 97, 100), c(1, 100, 104.1, 99.5, 101)];
    const result = runBacktest(input, { detect: detectAtZero(), direction: 'long' });
    expect(result.trades[0]).toMatchObject({
      entryIndex: 0, exitIndex: 1, outcome: 'target', exitPrice: 104, grossR: 2,
    });
  });

  it('не использует high/low бара входа для задним числом найденного выхода', () => {
    const input = [c(0, 99, 105, 97, 100), c(1, 100, 101, 99, 100)];
    const result = runBacktest(input, { detect: detectAtZero(), direction: 'long' });
    expect(result.trades[0]).toMatchObject({ exitIndex: 1, outcome: 'end-of-data', grossR: 0 });
  });

  it('одновременный stop/target лонга внутри бара консервативно считает стоп', () => {
    const input = [c(0, 99, 101, 99, 100), c(1, 100, 107, 97, 101)];
    const result = runBacktest(input, { detect: detectAtZero(106), direction: 'long' });
    expect(result.trades[0]).toMatchObject({ outcome: 'stop', exitPrice: 98, grossR: -1 });
  });

  it('одновременный stop/target шорта также считает стоп', () => {
    const input = [c(0, 101, 102, 99, 100), c(1, 100, 103, 95, 100)];
    const result = runBacktest(input, {
      detect: (_history, index) => index === 0 ? { patternLow: 99, patternHigh: 102 } : null,
      direction: 'short', rewardRiskRatio: 2,
    });
    expect(result.trades[0]).toMatchObject({ outcome: 'stop', exitPrice: 102, grossR: -1 });
  });

  it('гэп через стоп исполняется по доступному open', () => {
    const input = [c(0, 99, 101, 99, 100), c(1, 95, 101, 94, 100)];
    const result = runBacktest(input, { detect: detectAtZero(106), direction: 'long' });
    expect(result.trades[0]).toMatchObject({ outcome: 'stop', exitPrice: 95, grossR: -2.5 });
  });

  it('гэп через цель исполняется по open, а не по заниженной цене цели', () => {
    const input = [c(0, 99, 101, 99, 100), c(1, 108, 109, 107, 108)];
    const result = runBacktest(input, { detect: detectAtZero(106), direction: 'long' });
    expect(result.trades[0]).toMatchObject({ outcome: 'target', exitPrice: 108, grossR: 4 });
  });

  it('отличает запланированный timeout от конца данных и пропускает вход на последнем баре', () => {
    const timeout = runBacktest(flat(5), { detect: detectAtZero(), direction: 'long', maxHoldingBars: 2 });
    expect(timeout.trades[0]).toMatchObject({ exitIndex: 2, outcome: 'timeout' });
    const end = runBacktest(flat(5), { detect: detectAtZero(), direction: 'long', maxHoldingBars: 10 });
    expect(end.trades[0]).toMatchObject({ exitIndex: 4, outcome: 'end-of-data' });
    const noExit = runBacktest(flat(1), { detect: detectAtZero(), direction: 'long' });
    expect(noExit.trades).toEqual([]);
  });

  it('detect получает только prefix, а full и prefix дают одинаковую закрытую сделку', () => {
    const input = [
      ...flat(3), c(3, 100, 105, 99, 101), c(4, 101, 106, 100, 105), ...flat(4).map((x, i) => c(i + 5, x.open, x.high, x.low, x.close)),
    ];
    const lengths: number[] = [];
    const detect: BacktestConfig['detect'] = (history, index) => {
      lengths.push(history.length);
      return index === 2 ? { patternLow: 98, patternHigh: 102 } : null;
    };
    const config = { detect, direction: 'long', rewardRiskRatio: 2 } as const;
    const full = runBacktest(input, config).trades[0];
    const prefix = runBacktest(input.slice(0, 5), config).trades[0];
    expect(prefix).toEqual(full);
    expect(lengths.slice(0, 5)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('Слой C → сделки, издержки и статистика', () => {
  it('торгует только eligible confirmed, а pending/invalidated не попадают в результат', () => {
    const input = flat(7);
    input[2] = c(2, 99, 100, 98, 98.5);
    const scenarios = generateTradingScenarios(input, 'D', {
      candidates: [candidate('INVERTED_HAMMER', 1), candidate('HAMMER', 4)],
      targetResolver,
    });
    const result = runScenarioBacktest(input, scenarios, { maxHoldingBars: 2 });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ entryIndex: 4, pattern: 'МОЛОТ' });
    expect(scenarios.some(item => item.status === 'invalidated')).toBe(true);
  });

  it('не дублирует один scenarioId и не открывает сценарий на последнем баре', () => {
    const scenarios = generateTradingScenarios(flat(3), 'D', {
      candidates: [candidate('HAMMER', 2)], targetResolver,
    });
    const result = runScenarioBacktest(flat(3), [...scenarios, ...scenarios]);
    expect(result.trades).toEqual([]);
  });

  it('вычитает фактические издержки входа и выхода из expectancy в R', () => {
    const input = [c(0, 99, 101, 99, 100), c(1, 100, 105, 99, 104)];
    const result = runBacktest(input, {
      detect: detectAtZero(), direction: 'long', costs: { feeRate: 0.001, slippageRate: 0 },
    });
    const trade = result.trades[0];
    expect(trade.grossR).toBeCloseTo(2);
    // 0,1% на входе и 0,104% на выходе при риске 2% от entry.
    expect(trade.netR).toBeCloseTo(1.898);
    expect(result.stats.avgNetR).toBeCloseTo(1.898);
    expect(result.stats.costsDragR).toBeCloseTo(0.102);
    expect(result.equityCurve).toEqual([trade.netR]);
  });

  it('считает expectancy и profit factor по netR, просадку по накопленному netR', () => {
    const input = [
      c(0, 99, 101, 99, 100), c(1, 100, 105, 99, 104),
      c(2, 100, 101, 99, 100), c(3, 100, 101, 97, 98),
    ];
    const result = runBacktest(input, {
      detect: (_history, index) => index === 0 || index === 2 ? { patternLow: 98, patternHigh: 102 } : null,
      direction: 'long', rewardRiskRatio: 2,
    });
    expect(result.trades.map(trade => trade.grossR)).toEqual([2, -1]);
    expect(result.stats).toMatchObject({ totalTrades: 2, wins: 1, winRate: 50, avgNetR: 0.5, totalNetR: 1 });
    expect(result.stats.profitFactor).toBe(2);
    expect(result.stats.maxDrawdownR).toBe(1);
  });

  it('группирует статистику по моделям без подмены общего expectancy', () => {
    const scenarios = generateTradingScenarios(flat(8), 'D', {
      candidates: [candidate('HAMMER', 1), candidate('SHOOTING_STAR', 4)], targetResolver,
    });
    const result = runScenarioBacktest(flat(8), scenarios, { maxHoldingBars: 2 });
    const groups = computeStatsByPattern(result.trades);
    expect(groups['МОЛОТ'].totalTrades).toBe(1);
    expect(groups['ПАДАЮЩАЯ ЗВЕЗДА'].totalTrades).toBe(1);
    expect(result.stats.totalTrades).toBe(2);
  });
});

describe('Walk-forward без оптимизации на test', () => {
  const detect: BacktestConfig['detect'] = (_history, index) =>
    index > 0 && index % 10 === 0 ? { patternLow: 98, patternHigh: 102, pattern: 'TEST' } : null;

  it('формирует последовательные непересекающиеся train/test отрезки', () => {
    const result = runWalkForward(flat(240), { detect, direction: 'long', maxHoldingBars: 2 }, {
      trainBars: 40, testBars: 20,
    });
    expect(result.windows).toHaveLength(4);
    for (let i = 0; i < result.windows.length; i++) {
      const window = result.windows[i];
      expect(window.trainEnd).toBe(window.testStart);
      expect(window.testEnd - window.testStart).toBe(20);
      if (i > 0) expect(window.testStart).toBeGreaterThanOrEqual(result.windows[i - 1].testEnd);
      for (const trade of window.tradesOutOfSample) {
        expect(trade.entryIndex).toBeGreaterThanOrEqual(window.testStart);
        expect(trade.entryIndex).toBeLessThan(window.testEnd);
      }
    }
    expect(result.oosStats.totalTrades).toBe(result.oosTrades.length);
    expect(result.oosExpectancy).toBe(result.oosStats.avgNetR);
  });

  it('сценарный walk-forward использует те же границы и не создаёт сделок на короткой истории', () => {
    const input = flat(80);
    const scenarios = generateTradingScenarios(input, 'D', {
      candidates: [10, 30, 50, 70].map(index => candidate('HAMMER', index)), targetResolver,
    });
    const result = runScenarioWalkForward(input, scenarios, { maxHoldingBars: 2 }, { trainBars: 20, testBars: 20 });
    expect(result.windows).toHaveLength(2);
    expect(result.oosTrades.map(trade => trade.entryIndex)).toEqual([30, 70]);
    expect(runWalkForward(flat(40), { detect, direction: 'long' }, { trainBars: 30, testBars: 20 }).windows).toEqual([]);
  });

  it('отклоняет некорректные размеры окон вместо молчаливой подгонки', () => {
    expect(() => runWalkForward(flat(100), { detect, direction: 'long' }, { trainBars: 0 })).toThrow(RangeError);
  });
});
