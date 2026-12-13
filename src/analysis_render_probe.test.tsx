// Полный рендер Analysis на актуальном книжном AnalysisReport.
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import type { AnalysisReport, ZoneDTO } from './api/types';

const mkCandle = (time: number, base: number) => ({
  time,
  open: base,
  high: base * 1.01,
  low: base * 0.99,
  close: base,
  volume: 100,
});
const candles = Array.from({ length: 60 }, (_, i) => mkCandle(1700000000000 + i * 86400000, 100 + i));
const zone = (role: ZoneDTO['role'], low: number, high: number): ZoneDTO => ({
  level: (low + high) / 2,
  low,
  high,
  source: 'swing',
  sourceLabel: role === 'support' ? 'Локальный минимум' : 'Локальный максимум',
  initialRole: role,
  role,
  formedAt: candles[50].time,
  availableAt: candles[51].time,
  brokenAt: null,
  touches: 1,
});
const report: AnalysisReport = {
  symbol: 'BTCUSDT',
  timeframe: 'D',
  price: 159,
  change_24h: 1.2,
  candles,
  patterns: [{
    name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ',
    type: 'bullish',
    candleIndex: 58,
    confirmed: true,
    priceConfirmed: true,
    priceDirection: 'bullish',
    confirmationIndex: 58,
    confirmedTime: candles[58].time + 86400000,
    story: 'Второе тело полностью перекрыло первое.',
  }],
  support: [zone('support', 128, 132)],
  resistance: [zone('resistance', 168, 172)],
  gaps: [],
  sma10: 154.5,
  sma65: null,
  layers: {
    A: { layer: 'A', patterns: [], support: [], resistance: [], gaps: [] },
    B: { layer: 'B', sma10: 154.5, sma65: null, lastClosedVolume: 100 },
    C: {
      layer: 'C', scenarios: [], costs: { feeRate: 0, slippageRate: 0 },
      entryAssumption: 'CONFIRMATION_CLOSE_RESEARCH',
    },
  },
  generated: Date.now(),
};

vi.mock('../src/api/client', () => ({
  api: {
    getAnalysis: async () => report,
    getMultiTimeframeZones: async () => [],
  },
  tfCanonical: (timeframe: string) => timeframe,
}));
vi.mock('../src/hooks/useBybitLiveCandle', () => ({ useBybitLiveCandle: () => null }));
vi.mock('../src/components/CandlestickChart', () => ({ default: () => <div data-testid="chart-stub" /> }));

import Analysis from '../src/pages/Analysis';

(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
if (!(window as any).matchMedia) {
  (window as any).matchMedia = (query: string) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
}

describe('Analysis full render probe', () => {
  it('рендерится без React #310 на книжном отчёте', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { findAllByText, getByTestId } = render(
        <HelmetProvider>
          <MemoryRouter initialEntries={['/analysis/BTCUSDT']}>
            <Routes><Route path="/analysis/:symbol" element={<Analysis />} /></Routes>
          </MemoryRouter>
        </HelmetProvider>,
      );
      await findAllByText('BTCUSDT', undefined, { timeout: 4000 });
      await new Promise(resolve => setTimeout(resolve, 300));
      getByTestId('chart-stub');
      const messages = errSpy.mock.calls.flat().map(arg => String(arg?.message ?? arg))
        .filter(message => message.includes('Objects are not valid'));
      expect(messages).toEqual([]);
    } finally {
      errSpy.mockRestore();
    }
  });
});
