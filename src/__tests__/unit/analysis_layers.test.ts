import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/bybit', () => ({
  fetchKlines: vi.fn(async () => Array.from({ length: 20 }, (_, index) => ({
    openTime: 1_700_000_000_000 + index * 60_000,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100.5 + index,
    volume: 10 + index,
  }))),
  fetch24hTicker: vi.fn(async () => null),
  fetchInstrumentInfo: vi.fn(),
  fetchMarketOverviewBatch: vi.fn(),
}));

import { ApiClient } from '../../api/client';

describe('контракт независимых слоёв AnalysisReport', () => {
  it('сохраняет совместимые поля и возвращает A/B/C из одного закрытого набора', async () => {
    const report = await new ApiClient().getAnalysis('BTCUSDT', 'D');
    expect(report.candles).toHaveLength(20);
    expect(report.layers.A.patterns).toEqual(report.patterns);
    expect(report.layers.A.support).toEqual(report.support);
    expect(report.layers.A.resistance).toEqual(report.resistance);
    expect(report.layers.A.gaps).toEqual(report.gaps);
    expect(report.layers.B).toEqual({
      layer: 'B', sma10: report.sma10, sma65: null, lastClosedVolume: 28,
    });
    expect(report.layers.C.layer).toBe('C');
    expect(report.layers.C.costs).toEqual({ feeRate: 0, slippageRate: 0 });
    expect(report.layers.C.entryAssumption).toBe('CONFIRMATION_CLOSE_RESEARCH');
    expect(Array.isArray(report.layers.C.scenarios)).toBe(true);
  });
});
