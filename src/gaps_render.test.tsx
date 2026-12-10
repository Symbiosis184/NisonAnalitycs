// Гэпы на графике: client.ts считает gaps только для акций (порог 1%),
// CandlestickChart получает prop gaps и не падает с ними.
import { describe, it, expect, vi } from 'vitest';
import React from 'react';

// jsdom не даёт canvas 2D — lightweight-charts падает внутри. Мокаем библиотеку
// и проверяем КОНТРАКТ: компонент принимает prop gaps, для каждого гэпа рисует
// 2 price-line (верх/низ зоны) + 1 текстовый маркер, без падения на крипте [].
const calls = { priceLines: [] as any[], markers: [] as any[] };
vi.mock('lightweight-charts', () => ({
  createChart: () => ({
    addSeries: () => ({
      setData: () => {}, update: () => {},
      createPriceLine: (o: any) => { calls.priceLines.push(o); },
      attachPrimitive: () => {}, detachPrimitive: () => {},
      priceToCoordinate: (p: number) => 400 - p, // инвертированная «цена→px» для тестов
    }),
    priceScale: () => ({ applyOptions: () => {} }),
    priceToCoordinate: (p: number) => 400 - p,
    timeScale: () => ({ applyOptions: () => {}, fitContent: () => {}, scrollToRealTime: () => {}, timeToIndex: () => 0, timeToCoordinate: (t: any) => (Number(t) >= 0 ? Number(t) : null), logicalToCoordinate: () => 0, getVisibleLogicalRange: () => null, subscribeVisibleLogicalRangeChange: () => {}, unsubscribeVisibleLogicalRangeChange: () => {} }),
    remove: () => {}, resize: () => {},
    subscribeClick: () => {}, unsubscribeClick: () => {},
    subscribeCrosshairMove: () => {}, unsubscribeCrosshairMove: () => {},
    attachPrimitive: () => {},
  }),
  ColorType: { Solid: 'solid' },
  CandlestickSeries: {}, HistogramSeries: {}, LineSeries: {},
  BaselineSeries: {}, AreaSeries: {},
  createSeriesMarkers: (_s: any, m: any[]) => { calls.markers.push(...(m ?? [])); return { setMarkers: () => {}, markers: () => [] }; },
}));

import CandlestickChart from './components/CandlestickChart';
import { render } from '@testing-library/react';

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
if (!(window as any).matchMedia) {
  (window as any).matchMedia = (q: string) => ({ matches: false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
}
import { detectGaps } from './utils/gaps';
import type { CandleDTO, GapDTO, PatternDTO, SignalDTO } from './api/types';

const bar = (time: number, o: number, h: number, l: number, c: number): CandleDTO =>
  ({ time, open: o, high: h, low: l, close: c, volume: 10 });

describe('гэпы: книжная геометрия и рынок', () => {
  it('окно меньше 1% сохраняется: книга не задаёт минимальный процент', () => {
    const gaps = detectGaps([
      bar(0, 99, 100, 98, 99.5),
      bar(1, 100.4, 101, 100.5, 100.8),
    ], 'stock');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].bottom).toBe(100);
    expect(gaps[0].top).toBe(100.5);
    expect(gaps[0].pct).toBeLessThan(1);
  });

  it('аналитика возвращает все активные окна, а не только последние восемь', () => {
    const candles: CandleDTO[] = [];
    let base = 100;
    let time = 0;
    for (let i = 0; i < 9; i++) {
      candles.push(bar(time++, base - 0.2, base + 1, base - 1.2, base));
      candles.push(bar(time++, base + 4, base + 4.5, base + 3.5, base + 4.2));
      base += 4.5;
    }
    const gaps = detectGaps(candles, 'stock');
    expect(gaps).toHaveLength(9);
    expect(gaps[0].time).toBe(1);
    expect(gaps.every(g => !g.broken)).toBe(true);
  });

  it('overnight-открытие без разрыва диапазонов — НЕ гэп (канон Нисона)', () => {
    // prev: high=101; cur открывается на 102.6 (+1.8% от close), но low=100.5
    // перекрывает high предыдущей → общего диапазона нет → гэпа нет.
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 100.5, 101, 100, 100.8),
      bar(172800000, 102.6, 103, 100.5, 102.8),
    ];
    expect(detectGaps(candles, 'stock')).toHaveLength(0);
  });

  it('настоящий гэп: low текущей выше high предыдущей', () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 103.5, 105, 102.5, 104), // low 102.5 > high 101 → разрыв 1.485%
    ];
    const gaps = detectGaps(candles, 'stock');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].direction).toBe('up');
    expect(gaps[0].bottom).toBeCloseTo(101);
    expect(gaps[0].top).toBeCloseTo(102.5);
  });

  it('нисходящий гэп: high текущей ниже low предыдущей', () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 96, 97.4, 95, 96.5), // high 97.4 < low 99 → разрыв 1.6%+
    ];
    const gaps = detectGaps(candles, 'stock');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].direction).toBe('down');
  });

  it('на крипте всегда пусто', () => {
    const candles = [bar(0, 100, 101, 99, 100), bar(86400000, 105, 106, 104, 105)];
    expect(detectGaps(candles, 'crypto')).toEqual([]);
  });

  it('fill: гэп закрыт, если последующая свеча пересекла весь диапазон', () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 103.5, 105, 102.5, 104), // гэп вверх: зона 101..102.5
      bar(172800000, 102.8, 103.2, 99.8, 101), // прошла 101 и 102.5 → закрыт
    ];
    const gaps = detectGaps(candles, 'stock');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].unfilled).toBe(false);
    expect(gaps[0].filled).toBe(true);
    expect(gaps[0].broken).toBe(false);
  });

  it('внутрисессионное заполнение восходящего окна не равно его прорыву', () => {
    const gaps = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 103.5, 105, 102.5, 104),
      bar(2, 103, 103.5, 100.9, 102), // low заполнил окно, close остался выше 101
    ], 'stock');
    expect(gaps[0].filled).toBe(true);
    expect(gaps[0].unfilled).toBe(false);
    expect(gaps[0].broken).toBe(false);
  });

  it('окно пробито только закрытием за его дальней границей', () => {
    const up = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 103.5, 105, 102.5, 104),
      bar(2, 103, 103.5, 100.5, 100.9),
    ], 'stock');
    expect(up[0].filled).toBe(true);
    expect(up[0].broken).toBe(true);

    const down = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 96, 97.4, 95, 96.5),
      bar(2, 96.5, 99.2, 96, 98.8), // high заполнил окно, close остался ниже 99
    ], 'stock');
    expect(down[0].filled).toBe(true);
    expect(down[0].broken).toBe(false);
  });
});

describe('CandlestickChart принимает gaps', () => {
  it('гэп рисуется КОРОТКОЙ черточкой внутри разрыва (не ценовой линией через весь график)', async () => {
    const gaps: GapDTO[] = [{
      time: 86400000, prevClose: 101, open: 102.5, top: 102.5, bottom: 101,
      direction: 'up', pct: 1.5, unfilled: true, filled: false, broken: false,
    }];
    const candles = [bar(0, 100, 101, 99, 100), bar(86400000, 103, 104, 102.5, 103)];
    calls.priceLines.length = 0; calls.markers.length = 0;
    const { container } = render(
      <CandlestickChart candles={candles} patterns={[]} signals={[]} support={[]} resistance={[]} gaps={gaps} />,
    );
    await new Promise((r) => setTimeout(r, 0));
    // Ценовых линий-«полос» на весь график для гэпов больше нет
    expect(calls.priceLines.filter((l) => l.price === 101.75)).toHaveLength(0);
    // Маркеров-стрелок на баре тоже нет
    expect(calls.markers.filter((m: any) => String(m.text ?? '').includes('ГЭП'))).toHaveLength(0);
    // Вместо них — DOM-оверлей: короткая линия посередине зоны разрыва
    // ((101+102.5)/2 = 101.75 → в моке координата 400-101.75 = 298.25)
    const els = Array.from(container.parentElement!.querySelectorAll('div')).filter(
      (d) => d.style.borderTop && /rgba\((52|251)/.test(d.style.borderTop),
    );
    expect(els).toHaveLength(1);
    const el = els[0] as HTMLElement;
    expect(el.style.top).toBe('298.25px');       // уровень середины разрыва
    expect(el.style.width).toBe('86400px');      // НЕ на всю ширину — только место гэпа
    expect(el.textContent).toContain('ГЭП');
    expect(el.textContent).toContain('1.5%');
  });

  it('заполненный гэп — тусклая пунктирная черточка без подписи', async () => {
    const gaps: GapDTO[] = [{
      time: 86400000, prevClose: 101, open: 102.5, top: 102.5, bottom: 101,
      direction: 'down', pct: 1.5, unfilled: false, filled: true, broken: false,
    }];
    const candles = [bar(0, 100, 101, 99, 100), bar(86400000, 103, 104, 102.5, 103)];
    calls.priceLines.length = 0; calls.markers.length = 0;
    const { container } = render(
      <CandlestickChart candles={candles} patterns={[]} signals={[]} support={[]} resistance={[]} gaps={gaps} />,
    );
    await new Promise((r) => setTimeout(r, 0));
    const els = Array.from(container.parentElement!.querySelectorAll('div')).filter(
      (d) => d.style.borderTop && /rgba\((52|251)/.test(d.style.borderTop),
    );
    expect(els).toHaveLength(1);
    expect(els[0].style.borderTop).toContain('dashed');
    expect(els[0].textContent).toBe(''); // без подписи — не захламляем
  });

  it('пустой gaps (крипта) — ничего не рисуется, рендер ок', async () => {
    const candles = [bar(0, 100, 101, 99, 100), bar(86400000, 101, 102, 100, 101)];
    calls.priceLines.length = 0; calls.markers.length = 0;
    const { container } = render(
      <CandlestickChart candles={candles} patterns={[]} signals={[]} support={[]} resistance={[]} gaps={[]} />,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.markers.length).toBe(0);
    expect(container.firstChild).toBeTruthy();
  });
});

describe('CandlestickChart отличает модели от фактических входов', () => {
  const makeSignal = (confirmed: boolean): SignalDTO => ({
    direction: 'long', pattern: 'МОЛОТ', entry_price: confirmed ? 106 : 103,
    stop_loss: 95, target: 120, risk: 0.1, rr: 2, quality: 0.7,
    timestamp: confirmed ? 172800000 : 86400000,
    bar_time: confirmed ? 172800000 : 86400000,
    confirmation_index: confirmed ? 2 : null,
    entry_index: confirmed ? 2 : null,
    entry_time: confirmed ? 172800000 : null,
    entry_estimated: !confirmed, confirmed,
    lifecycle_status: confirmed ? 'confirmed' : 'pending',
    story: '',
  });

  const pattern: PatternDTO = {
    name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', type: 'bullish', candleIndex: 1,
    confidence: 72, confirmed: true, priceConfirmed: true, hasVolume: false, atLevel: false, story: '',
  };

  it('рисует только подтверждённые ценой направленные модели, без входов и S/R', async () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 101, 105, 100, 104),
      bar(172800000, 105, 107, 104, 106),
    ];
    calls.priceLines.length = 0; calls.markers.length = 0;
    render(
      <CandlestickChart
        candles={candles}
        patterns={[
          pattern,
          { ...pattern, name: 'ДОДЖИ', type: 'neutral', candleIndex: 2 },
          { ...pattern, name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', candleIndex: 2, priceConfirmed: false },
        ]}
        signals={[makeSignal(false), makeSignal(true)]}
        support={[{ level: 99, votes: 3, strong: true, reasons: ['swing'], touches: 3 }]}
        resistance={[{ level: 107, votes: 4, strong: true, reasons: ['window'], touches: 2 }]}
        gaps={[]}
      />,
    );
    await new Promise((r) => setTimeout(r, 0));

    const arrows = calls.markers.filter((m: any) => m.shape === 'arrowUp' || m.shape === 'arrowDown');
    expect(arrows).toHaveLength(1);
    expect(Number(arrows[0].time)).toBe(86400);
    expect(arrows[0].size).toBe(0.75);
    expect(calls.markers.filter((m: any) => m.shape === 'circle')).toHaveLength(0);
    expect(calls.markers.some((m: any) => Number(m.time) === 172800)).toBe(false);
    expect(calls.priceLines).toHaveLength(0);
  });

  it('подтверждённый дожи на вершине рисует красную стрелку без смены типа', async () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 101, 105, 100, 104),
      bar(172800000, 105, 107, 104, 106),
    ];
    calls.priceLines.length = 0; calls.markers.length = 0;
    render(
      <CandlestickChart
        candles={candles}
        patterns={[{
          ...pattern,
          name: 'ДОДЖИ',
          type: 'neutral',
          candleIndex: 1,
          priceConfirmed: true,
          priceDirection: 'bearish',
        }]}
        signals={[]}
        support={[]}
        resistance={[]}
        gaps={[]}
      />,
    );
    await new Promise((r) => setTimeout(r, 0));

    expect(calls.markers).toHaveLength(1);
    expect(calls.markers[0].shape).toBe('arrowDown');
    expect(calls.markers[0].position).toBe('aboveBar');
    expect(calls.markers[0].color).toBe('#fb7185');
  });

  it('вход на баре модели не создаёт отдельный маркер', async () => {
    const candles = [
      bar(0, 100, 101, 99, 100),
      bar(86400000, 101, 105, 100, 104),
      bar(172800000, 105, 107, 104, 106),
    ];
    calls.priceLines.length = 0; calls.markers.length = 0;
    render(
      <CandlestickChart
        candles={candles} patterns={[{ ...pattern, candleIndex: 2 }]} signals={[makeSignal(true)]}
        support={[]} resistance={[]} gaps={[]}
      />,
    );
    await new Promise((r) => setTimeout(r, 0));

    expect(calls.markers).toHaveLength(1);
    expect(calls.markers[0].shape).toBe('arrowUp');
  });
});
