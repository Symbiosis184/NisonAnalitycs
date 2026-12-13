import { useEffect, useRef } from 'react';
import { createChart, ColorType, CandlestickSeries, HistogramSeries, LineSeries, createSeriesMarkers } from 'lightweight-charts';
import type { CandleDTO, GapDTO } from '../api/types';
import { useI18n } from '../i18n';
import {
  buildBookWarningMarkers,
  type BookWarningPattern,
  type WarningDisplayMode,
} from '../utils/chart_markers';

// Единые типы данных графика — из общего контракта src/api/types.ts
type Candle = CandleDTO;

type Pattern = BookWarningPattern;

/** Живая (незакрытая) свеча из WebSocket-потока Bybit */
export interface LiveCandleProp {
  start: number; // openTime, мс
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface Props {
  candles: Candle[];
  patterns?: Pattern[];
  /** Гэпы Нисона (только акции): зоны-разрывы на графике */
  gaps?: GapDTO[];
  height?: number;
  live?: LiveCandleProp | null;
  /** Только видимая область предупреждений; полный журнал не изменяется. */
  markerFromIndex?: number;
  /** Фильтр представления; не меняет сканер, классификацию или журнал. */
  markerDisplayMode?: WarningDisplayMode;
}

export default function CandlestickChart({ 
  candles, 
  patterns = [],
  gaps = [],
  height = 500,
  live = null,
  markerFromIndex = 0,
  markerDisplayMode = 'all',
}: Props) {
  const { t } = useI18n();
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<any>(null);
  // Живая свеча обновляется через WebSocket каждые ~сотни миллисекунд —
  // пересоздавать весь график на каждый тик нельзя. Держим ссылки на серии
  // и обновляем только последний бар отдельным «тихим» эффектом.
  const seriesRef = useRef<{ candle: any; volume: any } | null>(null);

  useEffect(() => {
    if (!chartContainerRef.current || candles.length === 0) return;

    // Очищаем предыдущий график если есть
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#94a3b8',
      },
      grid: {
        vertLines: { color: '#1e293b' },
        horzLines: { color: '#1e293b' },
      },
      width: chartContainerRef.current.clientWidth,
      height: height,
      // Touch (мобильные): пан — пальцем, зум — щипком; на десктопе привычный drag/колесо
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      timeScale: {
        borderColor: '#334155',
        timeVisible: true,
        secondsVisible: false,
      },
      rightPriceScale: {
        borderColor: '#334155',
      },
    });

    chartRef.current = chart;

    const candlestickSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#34d399',
      downColor: '#fb7185',
      borderDownColor: '#fb7185',
      borderUpColor: '#34d399',
      wickDownColor: '#fb7185',
      wickUpColor: '#34d399',
    });

    const chartData = candles.map(candle => ({
      time: (candle.time / 1000) as any,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    }));

    // Живая (незакрытая) свеча из WebSocket: если её бар новее последнего
    // закрытого — добавляем его в данные графика; если это тот же незакрытый
    // бар (REST-кэш отдаёт текущий) — заменяем на актуальные значения.
    if (live && live.start > 0) {
      const lastClosed = candles[candles.length - 1];
      const liveBar = {
        time: (Math.floor(live.start / 1000)) as any,
        open: live.open,
        high: live.high,
        low: live.low,
        close: live.close,
      };
      if (lastClosed && Math.floor(lastClosed.time / 1000) === liveBar.time) {
        chartData[chartData.length - 1] = liveBar;
      } else if (!lastClosed || liveBar.time > Math.floor(lastClosed.time / 1000)) {
        chartData.push(liveBar);
      }
    }

    candlestickSeries.setData(chartData);

    // Добавляем объем
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: {
        type: 'volume',
      },
      priceScaleId: 'volume',
    });

    chart.priceScale('volume').applyOptions({
      scaleMargins: {
        // Объём опущен ниже (было top: 0.8): исторические столбики не должны
        // подниматься в зону последних свечей — между ними есть зазор.
        top: 0.85,
        bottom: 0,
      },
    });

    const volumeData = candles.map(candle => ({
      time: (candle.time / 1000) as any,
      value: candle.volume,
      color: candle.close >= candle.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)',
    }));

    if (live && live.start > 0) {
      const lastClosed = candles[candles.length - 1];
      const lt = Math.floor(live.start / 1000);
      const liveVol = {
        time: lt as any,
        value: live.volume,
        color: live.close >= live.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)',
      };
      if (lastClosed && Math.floor(lastClosed.time / 1000) === lt) {
        volumeData[volumeData.length - 1] = liveVol;
      } else if (!lastClosed || lt > Math.floor(lastClosed.time / 1000)) {
        volumeData.push(liveVol);
      }
    }

    volumeSeries.setData(volumeData);

    // Публикуем серии для «тихого» live-обновления последнего бара без пересоздания графика
    seriesRef.current = { candle: candlestickSeries, volume: volumeSeries };

    // Зоны S/R остаются в аналитических данных и отдельных панелях страницы.
    // На ценовом графике их линии и подписи намеренно не рисуются: даже
    // несколько кластеров на мобильном экране перекрывают свечи и стрелки.

    // ── Гэпы Нисона (гл. 7): разрыв ДИАПАЗОНОВ предыдущей и текущей свечи
    // (low(i) > high(i-1) либо high(i) < low(i-1)) — только для акций
    // (на крипте gaps === []).
    // Гэп обозначаем КОРОТКОЙ горизонтальной черточкой прямо ВНУТРИ пустого
    // пространства разрыва (между high предыдущей и low текущей свечи),
    // а НЕ ценовой линией через весь график: полосы захламляли график.
    // Черточка тянется от бара i-1 до бара i (ровно на ширину разрыва) —
    // видно ТОЛЬКО место гэпа. Зелёная — гэп вверх, красная — вниз;
    // незаполненный — сплошная яркая + подпись «ГЭП X.X%», заполненный
    // (заполнен по фактическому диапазону) — тусклая пунктирная без подписи.
    // Перерисовка — при панорамировании и зуме
    // (subscribeVisibleLogicalRangeChange), очистка — при unmount.
    const gapOverlays: HTMLDivElement[] = [];
    {
      const ts = chart.timeScale();
      const renderGapOverlays = () => {
        for (const el of gapOverlays) el.remove();
        gapOverlays.length = 0;
        if (gaps.length === 0) return;
        const cont = chartContainerRef.current;
        if (!cont) return;
        for (const g of gaps) {
          const xPrev = ts.timeToCoordinate((Math.floor(g.time / 1000) - 86400) as any);
          const xCur = ts.timeToCoordinate(Math.floor(g.time / 1000) as any);
          if (xPrev == null || xCur == null) continue; // гэп вне видимой области
          const yTop = candlestickSeries.priceToCoordinate(g.top);
          const yBot = candlestickSeries.priceToCoordinate(g.bottom);
          if (yTop == null || yBot == null) continue;
          const up = g.direction === 'up';
          const rgb = up ? '52,211,153' : '251,113,133';
          const midY = (yTop + yBot) / 2;
          const left = Math.min(xPrev, xCur);
          const w = Math.max(4, Math.abs(xCur - xPrev));
          const el = document.createElement('div');
          Object.assign(el.style, {
            position: 'absolute', left: `${left}px`, width: `${w}px`, top: `${midY}px`,
            height: '0', pointerEvents: 'none', zIndex: '20',
            borderTop: `2px ${g.unfilled ? 'solid' : 'dashed'} rgba(${rgb},${g.unfilled ? 0.95 : 0.4})`,
          } as Partial<CSSStyleDeclaration>);
          if (g.unfilled) {
            const tag = document.createElement('span');
            Object.assign(tag.style, {
              position: 'absolute', left: '50%', transform: 'translate(-50%, -140%)',
              fontSize: '9px', lineHeight: '1', whiteSpace: 'nowrap',
              color: `rgba(${rgb},0.95)`, background: 'rgba(15,23,42,0.85)',
              padding: '1px 4px', borderRadius: '4px',
            } as Partial<CSSStyleDeclaration>);
            tag.textContent = t(`ГЭП ${g.pct.toFixed(1)}%`);
            el.appendChild(tag);
          }
          cont.appendChild(el);
          gapOverlays.push(el);
        }
      };
      renderGapOverlays();
      ts.subscribeVisibleLogicalRangeChange(renderGapOverlays);
      (chartRef.current as any).__gapCleanup = () => {
        ts.unsubscribeVisibleLogicalRangeChange(renderGapOverlays);
        for (const el of gapOverlays) el.remove();
        gapOverlays.length = 0;
      };
    }

    // ── Только модели: компактные стрелки БЕЗ текста, название — в tooltip ──
    // Торговые входы, стопы и цели намеренно не отображаются на графике.
    // Маркеры всех моделей регистрируются одним вызовом createSeriesMarkers.
    const chartMarkers: any[] = [];

    // При наведении мыши (или касании на мобильных) рядом с маркером
    // всплывает тёмная плашка только с книжными названиями моделей.
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    const warningMarkers = buildBookWarningMarkers(patterns, candles, markerFromIndex, markerDisplayMode);
    if (warningMarkers.length > 0) {
      const container = chartContainerRef.current!;
      const tipEl = document.createElement('div');
      Object.assign(tipEl.style, {
        position: 'absolute', display: 'none', zIndex: '30', pointerEvents: 'none',
        padding: '4px 8px', borderRadius: '6px', fontSize: '11px', lineHeight: '1.3',
        background: 'rgba(15,23,42,0.95)', border: '1px solid rgba(148,163,184,0.35)',
        color: '#e2e8f0', boxShadow: '0 2px 10px rgba(0,0,0,0.5)', whiteSpace: 'nowrap',
        transform: 'translate(-50%, -100%)', transition: 'opacity .1s',
      } as Partial<CSSStyleDeclaration>);
      container.style.position = 'relative';
      container.appendChild(tipEl);

      const scheduleHide = () => {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { tipEl.style.display = 'none'; }, 120);
      };

      // Цвета слоя A отличаются от торговых команд: cyan/amber, буква A и явный
      // tooltip. Входы, стопы и цели слоя C на график не добавляются.
      const markers = warningMarkers.map(marker => ({
        ...marker,
        time: marker.time as any,
        position: marker.direction === 'bullish' ? 'belowBar' as const : 'aboveBar' as const,
        color: marker.direction === 'bullish' ? '#22d3ee' : '#fbbf24',
        shape: marker.direction === 'bearish' ? 'arrowDown' as const : 'arrowUp' as const,
        text: 'A',
        size: 0.75,
      }));
      chartMarkers.push(...markers);

      const onMove = (ev: MouseEvent) => {
        const rect = container.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        let bestIdx = -1;
        let bestDist = 14;
        for (let i = 0; i < markers.length; i++) {
          const px = chart.timeScale().timeToCoordinate(markers[i].time as any);
          if (px === null) continue;
          const dist = Math.abs(px - x);
          if (dist < bestDist) { bestDist = dist; bestIdx = i; }
        }
        if (bestIdx >= 0) {
          const marker = markers[bestIdx];
          const names = marker.names.map(name => t(name)).join(' | ');
          const label = `${t('Слой A · книжное предупреждение, не вход')}: ${names}`;
          const cx = chart.timeScale().timeToCoordinate(marker.time as any) ?? x;
          const cy = candlestickSeries.priceToCoordinate(
            marker.direction === 'bullish' ? candles[marker.candleIndex].low : candles[marker.candleIndex].high,
          ) ?? y;
          tipEl.textContent = label;
          tipEl.style.left = `${cx}px`;
          tipEl.style.top = marker.direction === 'bullish' ? `${cy + 36}px` : `${Math.max(4, cy - 10)}px`;
          if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
          tipEl.style.display = 'block';
        } else {
          scheduleHide();
        }
      };
      container.addEventListener('mousemove', onMove);
      (chartRef.current as any).__cleanupMarkerHover = () => container.removeEventListener('mousemove', onMove);
    }

    if (chartMarkers.length > 0) {
      chartMarkers.sort((a, b) => Number(a.time) - Number(b.time));
      createSeriesMarkers(candlestickSeries, chartMarkers);
    }

    chart.timeScale().fitContent();

    // ResizeObserver: корректная перестройка при повороте экрана и смене размера контейнера
    const container = chartContainerRef.current;
    const ro = new ResizeObserver(() => {
      if (container) {
        chart.applyOptions({ width: container.clientWidth });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      if (hideTimer) clearTimeout(hideTimer);
      const gapCleanup = (chartRef.current as any)?.__gapCleanup;
      if (typeof gapCleanup === 'function') gapCleanup();
      const cleanup = (chartRef.current as any)?.__cleanupMarkerHover;
      if (typeof cleanup === 'function') cleanup();
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, [candles, patterns, gaps, height, t, markerFromIndex, markerDisplayMode]);

  // ── Тихое live-обновление последнего бара (WebSocket) ─────────────────────
  // Не пересоздаём график: обновляем только OHLCV текущего незакрытого бара
  // через series.update(). Вызывается на каждый тик дельты цены (~200–1000 мс).
  useEffect(() => {
    const s = seriesRef.current;
    if (!s || !live || live.start <= 0) return;
    const t = Math.floor(live.start / 1000);
    try {
      s.candle.update({ time: t as any, open: live.open, high: live.high, low: live.low, close: live.close });
      s.volume.update({
        time: t as any,
        value: live.volume,
        color: live.close >= live.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)',
      });
    } catch {
      // бар ещё не в данных серии — ignore (полный setData перестроится при реанализе)
    }
  }, [live]);

  return <div ref={chartContainerRef} className="w-full" style={{ touchAction: 'pan-y' }} />;
}
