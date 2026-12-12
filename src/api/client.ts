import { fetchKlines, fetch24hTicker, fetchInstrumentInfo, fetchMarketOverviewBatch } from './bybit';
import { Candle } from '../utils/candle';
import { ema, rsi, macd } from '../utils/indicators';
import { detectPatterns, patternStory } from '../utils/patterns';
import { scanPatternCandidates } from '../utils/pattern_scanner';
import { detectGaps, MAX_DISPLAY_GAPS } from '../utils/gaps';
import { requiresPriceConfirmation } from '../utils/pattern_ids';
import { signalGenerator, SignalGenerator } from '../utils/signal_generator';
import { ZoneVoter, timeframeKey } from '../utils/zone_voter';
import { detectTrendStart, getTrendContext, getTrendMacro, getTrendCascade, type TrendContext, type TrendCascadeResult } from '../utils/trend_detection';
import { detectRegime } from '../utils/regime';
import { splitLiveBar } from '../utils/live_bar';
import { planPosition, toPlanDTO } from '../utils/position_sizing';
import { loadRiskSettings } from '../utils/risk_settings';
import { detectPhase } from '../utils/wyckoff';
import { buildVolumeProfile, summarizeDelta } from '../utils/volume_profile';
import type { FormationBounds } from '../utils/backtest';
import { aggregateConsensus } from '../utils/consensus';
import { parseMarket } from './market';
import type {
  AnalysisReport,
  MultiTFZonesDTO,
  CandleDTO,
  ConsensusDTO,
  EdgeReportDTO,
  BacktestSummaryDTO,
  MarketOverviewItem,
  PatternDTO,
  PatternDirection,
  PositionPlanDTO,
  Regime,
  RiskSettings,
  SignalDTO,
} from './types';

export type {
  AnalysisReport,
  SignalDTO,
  PatternDTO,
  ZoneDTO,
  MultiTFZonesDTO,
  RiskSettings,
} from './types';

const toPatternDirection = (type: 'бычий' | 'медвежий' | 'нейтральный'): PatternDirection =>
  type === 'бычий' ? 'bullish' : type === 'медвежий' ? 'bearish' : 'neutral';

interface BtEvent {
  i: number;
  key: string;
  pattern: string;
  direction: 'long' | 'short';
  bounds: FormationBounds;
}

/**
 * Единый сбор подтверждённых срабатываний генератора по ЗАКРЫТЫМ свечам
 * (без lookahead). Раньше edge-отчёт и бэктест-сводка считались двумя
 * независимыми прогонами с разной выборкой событий (пункт №3 аудита: цифры
 * расходились; пункт №2: удвоенная стоимость вычислений). Теперь события
 * собираются ОДИН раз и оба отчёта строятся поверх одной выборки.
 *
 * Выборка = ПОДТВЕРЖДЁННЫЕ сигналы (status === 'confirmed') — ровно методология
 * страницы «Бэктест» (src/pages/Backtest.tsx):
 *  • событие привязано к бару входа — close подтверждающего бара
 *    (patternEndIdx + 1), а не к бару первого появления формации;
 *  • границы несут управление живой стратегии: стоп = граница формации,
 *    цель = структурный уровень Нисона, gross RR >= 2, net RR >= 2, costR <= 0.15;
 *  • одна формация = одна сделка (дедуп по паттерн|направление|бар входа);
 *  • неподтверждённые («черновые») срабатывания в выборку НЕ попадают —
 *    раньше edge-когорты торговали их по bar первого появления с механикой
 *    2R, из-за чего цифры edge и бэктеста систематически расходились.
 *
 * Стоимость прогона ограничена по ВРЕМЕНИ (последние ~2 года истории), а не
 * обрывом по индексу массива: раньше `break` при >400 событий молча терял весь
 * хвост истории на длинных окнах.
 */
function collectBacktestEvents(
  generator: SignalGenerator,
  candles: Candle[],
  timeframe: string,
  market: 'crypto' | 'stocks',
): BtEvent[] {
  const events: BtEvent[] = [];
  const cutoffTime = candles[candles.length - 1].time - 730 * 24 * 3600 * 1000; // ~2 года
  // Полный генератор чист относительно каждого входа: lifecycle находит первый
  // бар подтверждения, а стоп/цель рассчитываются по history до entryIndex.
  // Поэтому подтверждённые события можно собрать одним прогоном вместо повторного
  // сканирования всей истории на каждом префиксе; выборка событий не меняется.
  const sigs = generator.findSignals(candles, timeframe, { market });
  for (const s of sigs) {
    if (!s.confirmed || s.status !== 'confirmed') continue;
    const entryIndex = s.meta.entryIndex;
    if (entryIndex === null || entryIndex < 60 || entryIndex >= candles.length) continue;
    if (candles[entryIndex].time < cutoffTime) continue;
    events.push({
      i: entryIndex,
      key: `${s.pattern}|${s.direction}|${s.meta.patternEndIdx}`,
      pattern: s.pattern,
      direction: s.direction,
      bounds: {
        patternLow: s.meta.patternLow,
        patternHigh: s.meta.patternHigh,
        target: { targetPrice: s.target, minRR: 2, minNetRR: 2, maxCostR: 0.15 },
      },
    });
  }
  return events;
}

/** Индекс-карта событий по бару входа — O(1) вместо O(n)-поиска в detect (#6). */
function buildEventsByBar(events: BtEvent[]): Map<number, BtEvent[]> {
  const byBar = new Map<number, BtEvent[]>();
  for (const e of events) {
    const arr = byBar.get(e.i);
    if (arr) arr.push(e);
    else byBar.set(e.i, [e]);
  }
  return byBar;
}

/**
 * Бэктест-сводка по паттернам (поле AnalysisReport.backtest) + верификация
 * преимущества (поле edge) — из ОДНОГО сбора событий и одного набора прогонов
 * движка utils/backtest.ts (пункты №2/№3 аудита). Возвращает null-компоненты,
 * если наблюдений мало; ошибки прогона не роняют основной отчёт.
 */
async function computeBacktestReports(
  generator: SignalGenerator,
  candles: Candle[],
  timeframe: string,
  market: 'crypto' | 'stocks',
): Promise<{
  edge: EdgeReportDTO | null;
  backtest: BacktestSummaryDTO[] | null;
}> {
  const MIN_EVENTS = 5;  // минимум срабатываний для edge-вердикта
  const MIN_TRADES = 3;  // минимум сделок для показа сводки по паре
  try {
    // Историческая статистика нужна только на странице полного анализа.
    // Динамический импорт не загружает движок бэктеста вместе с дашбордом.
    const [{ runBacktest }, { tagTradesByRegime, detectDegradation, statsByRegime, edgeVerdict }] =
      await Promise.all([
        import('../utils/backtest'),
        import('../utils/edge_verification'),
      ]);
    const events = collectBacktestEvents(generator, candles, timeframe, market);
    if (events.length < MIN_EVENTS) return { edge: null, backtest: null };

    // ── Edge: один общий прогон (прежняя методология когорт), но поверх
    // общего сбора событий. Подтверждённые события несут сигнальные границы
    // (структурная цель) — runBacktest их честно использует (signalManagement).
    let edge: EdgeReportDTO | null = null;
    {
      const byBar = buildEventsByBar(events);
      const detect = (_hist: Candle[], idx: number): FormationBounds | null => {
        const hit = byBar.get(idx);
        return hit && hit.length ? hit[0].bounds : null;
      };
      const res = runBacktest(candles, { detect, direction: 'long', maxHoldingBars: 60, signalManagement: true });
      if (res.trades.length >= MIN_EVENTS) {
        // Режим рынка на момент входа каждой сделки (только история ДО входа).
        const tagged = tagTradesByRegime(candles, res.trades);
        const cohorts = statsByRegime(tagged);
        // entryTime в бэктесте наследует candle.time — в миллисекундах (bybit openTime), isMs=true
        const degradation = detectDegradation(res.trades.map((t) => ({ entryTime: t.entryTime, netR: t.netR })), Date.now(), true);
        const verdict = edgeVerdict(cohorts, degradation);
        edge = {
          verdict: verdict.verdict,
          summary: verdict.summary,
          best_cohort: verdict.bestCohort ? verdict.bestCohort.label : null,
          cohorts: cohorts.map((c) => ({
            cohort: c.cohort,
            label: c.label,
            trades: c.trades,
            wins: c.wins,
            win_rate: c.winRate,
            ci_low: c.ciLow,
            ci_high: c.ciHigh,
            avg_net_r: c.avgNetR,
            total_net_r: c.totalNetR,
            exp_ci_low: c.expectancy.ciLow,
            exp_ci_high: c.expectancy.ciHigh,
            has_edge: c.hasEdge,
          })),
          degradation: {
            window_days: degradation.windowDays,
            recent_trades: degradation.recentTrades,
            history_trades: degradation.historyTrades,
            recent_expectancy: degradation.recentExpectancy,
            history_expectancy: degradation.historyExpectancy,
            delta: degradation.delta,
            z_score: degradation.zScore,
            p_value: degradation.pValue,
            degraded: degradation.degraded,
            insufficient_data: degradation.insufficientData,
            note: degradation.note,
          },
          source: 'backtest',
          sample_trades: res.trades.length,
        };
      }
    }

    // ── Сводка по паттернам: ТОЛЬКО подтверждённые сигналы (методология
    // страницы «Бэктест»: вход по close подтверждающего бара, управление
    // живой стратегии, одна формация = одна сделка).
    let backtest: BacktestSummaryDTO[] | null = null;
    {
      const confirmed = events.filter((e) => e.bounds.target);
      const unique = new Map<string, BtEvent>();
      for (const e of confirmed) {
        if (!unique.has(e.key)) unique.set(e.key, e);
      }
      const deduped = [...unique.values()];
      if (deduped.length >= MIN_TRADES) {
        // Группировка по паре (паттерн, направление) — O(n), без повторных find.
        const groups = new Map<string, BtEvent[]>();
        for (const e of deduped) {
          const k = `${e.pattern}|${e.direction}`;
          const arr = groups.get(k);
          if (arr) arr.push(e);
          else groups.set(k, [e]);
        }
        const out: BacktestSummaryDTO[] = [];
        for (const [k, list] of groups) {
          if (list.length < MIN_TRADES) continue; // слишком мало наблюдений — не показываем
          const [pattern, dirRaw] = k.split('|');
          const direction = dirRaw as 'long' | 'short';
          const byBar = buildEventsByBar(list);
          const detect = (_hist: Candle[], idx: number): FormationBounds | null => {
            const hit = byBar.get(idx);
            return hit && hit.length ? hit[0].bounds : null;
          };
          const res = runBacktest(candles, { detect, direction, maxHoldingBars: 60, signalManagement: true });
          if (res.trades.length < MIN_TRADES) continue;
          const st = res.stats;
          out.push({
            pattern,
            direction,
            total_trades: st.totalTrades,
            win_rate_net: st.winRate,
            win_rate_gross: st.winRateGross,
            expectancy_r: st.avgNetR,
            profit_factor: Number.isFinite(st.profitFactor) ? st.profitFactor : -1, // Infinity → -1 (маркер «без убытков»)
            total_net_r: st.totalNetR,
            max_drawdown_r: st.maxDrawdownR,
            costs_drag_r: st.costsDragR,
          });
        }
        if (out.length > 0) backtest = out.sort((a, b) => b.expectancy_r - a.expectancy_r);
      }
    }

    return { edge, backtest };
  } catch {
    // статистика не должна ронять основной отчёт
    return { edge: null, backtest: null };
  }
}

// Иерархия таймфреймов — настройка приложения: старший масштаб задаёт контекст,
// младший используется для сценария. Минимум 30m и список ступеней являются
// проектным ограничением шума и числа запросов, а не книжным запретом.
const TF_ALLOWED_ORDER = ['30', '1H', '4H', 'D', 'W'];

/** Приведение произвольной формы ТФ ('30m', '60', '240'...) к канону ORDER. Экспортируется для UI-компонентов. */
export function tfCanonical(tf: string): string {
  const t = tf.trim();
  const byKey: Record<string, string> = {
    '30m': '30', '30M': '30', '30': '30',
    '1h': '1H', '60m': '1H', '60': '1H', '1H': '1H',
    // '2H'/'120' — легитимные формы Bybit (см. bybit.ts TF_MAP); без маппинга
    // sameTf('2H','120') давал ложные сравнения в мульти-ТФ панели.
    // Канонизация НЕ меняет метку ТФ (TF_LABEL/rows.key берут исходную строку),
    // поэтому канон = собственное значение '2H'; при этом higherTimeframe/cascade
    // получают корректную ступень ('4H'), а не [].
    '2h': '2H', '120m': '2H', '120': '2H', '2H': '2H',
    '4h': '4H', '240': '4H', '4H': '4H',
    '1d': 'D', 'D': 'D', '1D': 'D',
    '1w': 'W', 'W': 'W', '1W': 'W',
  };
  return byKey[t] ?? byKey[t.toUpperCase()] ?? t;
}

/** Старший ТАКЖЕ разрешённый ТФ для контекста (аудит №9). Неизвестные/шумовые (<30m) → null (без HTF-слоя). */
export function higherTimeframe(tf: string): string | null {
  const idx = TF_ALLOWED_ORDER.indexOf(tfCanonical(tf));
  if (idx === -1 || idx === TF_ALLOWED_ORDER.length - 1) return null;
  return TF_ALLOWED_ORDER[idx + 1];
}

/**
 * Проектный каскад старших таймфреймов для дополнительного контекста.
 * Возвращает цепочку строго старше текущего — от самого старшего к самому
 * младшему из старших (например, для 1H: ['W', 'D', '4H']). Каждый ТФ
 * анализируется независимо; каскад не является дословным правилом Нисона и
 * не заменяет тренд текущего графика. Глубина ограничена тремя ступенями,
 * чтобы не раздувать число сетевых запросов.
 */
export function timeframeCascade(tf: string): string[] {
  const ORDER = TF_ALLOWED_ORDER;
  const idx = ORDER.indexOf(tfCanonical(tf));
  if (idx === -1 || idx === ORDER.length - 1) return [];
  // Все вышестоящие ТФ, от старшего к младшему; максимум 3 ступени вверх
  // (глубина каскада), чтобы не раздувать число сетевых запросов.
  const higher = ORDER.slice(idx + 1);
  const MAX_STEPS = 3;
  const picked = higher.slice(Math.max(0, higher.length - MAX_STEPS));
  return [...picked].reverse(); // W -> D -> 4H (от старшего к младшему)
}

export class ApiClient {
  async getAnalysis(symbol: string, timeframe: string = 'D', opts: { force?: boolean } = {}): Promise<AnalysisReport> {
    // Рынок передаётся явно в каждый чистый расчёт, без глобального состояния.
    const patternMarket = parseMarket(symbol).market === 'stock' ? 'stocks' as const : 'crypto' as const;
    const [klines, ticker] = await Promise.all([
      fetchKlines(symbol, timeframe, 250, opts),
      fetch24hTicker(symbol).catch(() => null),
    ]);

    const candles = klines.map((k) => new Candle({
      time: k.openTime,
      open: k.open,
      high: k.high,
      low: k.low,
      close: k.close,
      volume: k.volume,
    }));

    // Фикс аномалий live-анализа: последний бар в истории Bybit НЕЗАКРЫТЫЙ.
    // Структурные алгоритмы (режим рынка, свинги Нисона, голоса зон, паттерны,
    // HTF-тренд) обязаны видеть только закрытые бары — иначе режим «мерцает»
    // на каждом WS-тикке, а зоны/сигналы дёргаются. Индикаторы (EMA/RSI/MACD),
    // цена и тикер-фолбэк считаются по полной истории (включая живой бар).
    const { closed: closedCandles } = splitLiveBar(candles);
    const closes = candles.map((c: Candle) => c.close);
    const currentPrice = closes[closes.length - 1];
    
    const ema20Arr = ema(closes, 20);
    const ema50Arr = ema(closes, 50);
    const ema200Arr = ema(closes, Math.min(200, closes.length - 1));
    const rsiArr = rsi(closes, 14);
    const macdData = macd(closes);
    
    const ema20 = ema20Arr[ema20Arr.length - 1];
    const ema50 = ema50Arr[ema50Arr.length - 1];
    const ema200 = ema200Arr[ema200Arr.length - 1];
    const rsiVal = rsiArr[rsiArr.length - 1];
    const macdLast = macdData.macd[macdData.macd.length - 1];
    const signalLast = macdData.signal[macdData.signal.length - 1];
    const histLast = macdData.histogram[macdData.histogram.length - 1];
    
    // По канону Нисона сигнальная логика НЕ строится на индикаторах
    // (EMA/RSI/MACD — только визуальный контекст). Consensus считается ниже
    // по подтверждённым сценариям (свечи + объём + уровни S/R).
    // Режим рынка/тренд — структурный: свинги HH/HL vs LH/LL (гл. 13), MA — вторичны.
    const trend = getTrendContext(closedCandles);
    // Сила направленного движения — проектная структурная метрика:
    // импульс относительно шума. Считается по последним 20 барам: суммарное
    // перемещение цены (net move) против суммарных внутрибарных диапазонов.
    // Направленный тренд => близко к 100%; флэт/шум => близко к 0%.
    // Раньше использовалась дивергенция EMA20/EMA50 с коэффициентом ×4: при
    // spread <0.05% округление до целого давало вечные «0%» даже в тренде.
    const dirWindow = closedCandles.slice(-21);
    let netMove = 0;
    let pathLength = 0;
    for (let i = 1; i < dirWindow.length; i++) {
      netMove += Math.abs(dirWindow[i].close - dirWindow[i - 1].close);
      pathLength += dirWindow[i].high - dirWindow[i].low;
    }
    const efficiency = pathLength > 0 ? Math.abs(dirWindow[dirWindow.length - 1].close - dirWindow[0].close) / netMove : 0;
    const directionalShare = pathLength > 0 ? netMove / pathLength : 0;
    const rawStrength = Math.min(100, Math.max(0, ((efficiency + directionalShare) / 2) * 100));
    // Сила тренда — без floor-подмены: в боковике она действительно ~0,
    // и UI обязан это честно показывать (десятичный формат), а не рисовать
    // искусственные «1%». Раньше из-за округления до целого все значения
    // <0.5 превращались в 0, а захардкоженный floor=1 маскировал реальные данные.
    const trendStrengthPct = Math.min(100, Math.max(0, rawStrength));
    
    // Детекция паттернов по Нисону — только по закрытым барам. Один канонический
    // список используется и для формаций, и для уровней, заданных их диапазонами.
    const patternCandidates = scanPatternCandidates(closedCandles, {
      context: { timeframe, market: patternMarket },
    });
    const detectedPatterns = detectPatterns(
      closedCandles, timeframe, { market: patternMarket }, patternCandidates,
    );

    // Определение зон поддержки/сопротивления по методологии Нисона.
    const zones = ZoneVoter.collect(
      currentPrice,
      closedCandles,
      timeframeKey(timeframe),
      parseMarket(symbol).market,
      undefined,
      patternCandidates,
    );
    const apiPatterns: PatternDTO[] = detectedPatterns.map(p => ({
      name: p.name,
      type: toPatternDirection(p.type),
      candleIndex: p.candleIndex,
      confidence: p.confidence,
      confirmed: p.confirmed,
      priceConfirmed: p.priceConfirmed,
      priceDirection: p.priceDirection,
      hasVolume: p.hasVolume,
      atLevel: p.atLevel,
      story: patternStory(p.name),
      // Дата/время подтверждения — закрытие подтверждающего бара (см. utils/patterns.ts)
      confirmedTime: p.confirmedTime ?? null,
      confirmationIndex: p.confirmationIndex,
    }));
    
    // Многомерный объём + фазовый контекст (запрос пользователя): профиль объёма
    // (POC/VA/HVN/LVN), proxy-дельта агрессии и фаза Вайкоффа. Считаются по ЗАКРЫТЫМ
    // свечам — без lookahead и без мерцания незакрытого бара.
    const vprofile = buildVolumeProfile(closedCandles, 120);
    const deltaSummary = summarizeDelta(closedCandles, 60);

    // Верификация преимущества (edge) + бэктест-сводка по паттернам — из ОДНОГО
    // сбора событий и одного набора прогонов движка utils/backtest.ts (пункты
    // №2/№3 аудита: раньше считались два независимых прогона с разной выборкой).
    // На закрытых барах, без lookahead; при нехватке наблюдений — null-компоненты.
    // Исторический прогон использует отдельный генератор. Каждый вход и его
    // структурная цель рассчитываются только по истории до фактического entryIndex.
    const { edge: edgeReport, backtest: backtestSummaries } = await computeBacktestReports(
      new SignalGenerator(), closedCandles, timeframe, patternMarket,
    );

    // Генерация торговых сигналов через SignalGenerator (только закрытые бары:
    // сигнал формируется фактом ЗАКРЫТИЯ бара — живой незакрытый бар не должен
    // порождать «черновики», которые исчезают к концу интервала).
    // Свежесть события вычисляется по последнему закрытому бару без скрытого состояния.
    // opts.context включает дополнительные эвристики «пути цены» и фаз Вайкоффа.
    const marketPhase = detectPhase(closedCandles);
    const detectedSignals = signalGenerator.findSignals(closedCandles, timeframe, {
      context: { zones, volumeBands: vprofile.bands },
      market: patternMarket,
      maxResults: 0,
    });

    // Аудит №10: план размера позиции по правилу фиксированного риска.
    // Настройки (капитал/риск) берутся из localStorage; риск-расчёт учитывает издержки цикла.
    const riskSettings = loadRiskSettings();
    // Проектный каскад: независимо опрашиваются до трёх старших ступеней.
    // Он добавляет сравнительный контекст, но не «разрешает» и не отменяет
    // сигналы текущего ТФ — такого универсального правила в книгах нет.
    const cascadeTfs = timeframeCascade(timeframe);
    const higherSeries: Array<[string, Candle[]]> = [];
    await Promise.all(
      cascadeTfs.map(async (tf) => {
        try {
          const klines = await fetchKlines(symbol, tf, 250);
          const closed = splitLiveBar(klines.map((k) => new Candle({
            time: k.openTime, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume,
          }))).closed; // незакрытый бар старшего ТФ не участвует (без lookahead)
          higherSeries.push([tf, closed]);
        } catch {
          /* нет данных ТФ — пропускаем ступень, каскад деградирует корректно */
        }
      }),
    );
    // Сортировка ступеней от старшего к младшему по таблице ORDER (higherSeries
    // может прийти из Promise.all в любом порядке).
    const tfRank = (t: string) => TF_ALLOWED_ORDER.indexOf(tfCanonical(t));
    higherSeries.sort((a, b) => tfRank(b[0]) - tfRank(a[0]));
    const cascadeEntries: Array<[string, Candle[]]> = [
      ...higherSeries,
      [timeframe, closedCandles], // текущий ТФ — последняя (младшая) ступень
    ];
    const trendCascade: TrendCascadeResult = getTrendCascade(cascadeEntries, trend);
    // Обратная совместимость: одиночный HTF = ближайшая старшая ступень.
    const htfTf = higherTimeframe(timeframe);
    const htfCandles = higherSeries.find(([tf]) => tf === htfTf)?.[1] ?? null;

    const apiSignals: SignalDTO[] = detectedSignals.map(s => {
      const plan = toPlanDTO(planPosition({
        capitalUsd: riskSettings.capitalUsd,
        riskPct: riskSettings.riskPct,
        entryPrice: s.entryPrice,
        stopPrice: s.stopLoss,
      }));
      // HTF-контекст исторического сценария рассчитывается на момент его входа,
      // а не по текущему хвосту старшего ТФ. Это сохраняет no-lookahead для всего
      // исторического списка, а не только для цены входа и структурной цели.
      const htfHistory = htfCandles?.filter(c => c.time <= s.timestamp) ?? [];
      const htfTrend: TrendContext | null = htfHistory.length > 0
        ? getTrendMacro(htfHistory, htfHistory[htfHistory.length - 1].close)
        : null;
      const htf = (htfTrend && htfTf) ? {
        timeframe: htfTf,
        trend: htfTrend,
        aligned: htfTrend === 'БОКОВИК'
          || (s.direction === 'long' && htfTrend === 'ВОСХОДЯЩИЙ')
          || (s.direction === 'short' && htfTrend === 'НИСХОДЯЩИЙ'),
      } : undefined;
      return {
        direction: s.direction,
        pattern: s.pattern,
        entry_price: s.entryPrice,
        stop_loss: s.stopLoss,
        target: s.target,
        risk: s.risk,
        rr: s.rr,
        cost_r: s.costR,
        net_rr: s.netRr,
        quality: s.quality,
        timestamp: s.timestamp,
        is_fresh_event: Boolean(s.isFreshEvent),
        // У подтверждённого сигнала маркер стоит на фактическом баре входа;
        // у pending — на последнем баре формации, а цена остаётся оценочной.
        bar_time: closedCandles[s.meta.entryIndex ?? s.meta.patternEndIdx]?.time ?? s.timestamp,
        confirmation_index: s.meta.confirmationIndex,
        entry_index: s.meta.entryIndex,
        entry_time: s.meta.entryTime,
        entry_estimated: s.meta.entryEstimated,
        confirmed: s.confirmed,
        lifecycle_status: s.status,
        // Legacy-ключ 'next_candle' сохранён для DTO, но обозначает любое отдельное
        // книжное ценовое подтверждение, не обязательно ровно одну следующую свечу.
        confirmation_class: requiresPriceConfirmation(s.pattern) ? 'next_candle' as const : 'model' as const,
        story: s.story,
        ...(htf ? { htf } : {}),
        ...(plan ? { position_plan: plan } : {}),
        ...(s.path ? {
          path: {
            distance_pct: s.path.distancePct,
            path_quality: s.path.pathQuality,
            adjusted_rr: s.path.adjustedRR,
            obstacles: s.path.obstacles.map((o) => ({ level: o.level, kind: o.kind, strength: o.strength, detail: o.detail })),
            first_obstacle_pct: s.path.toFirstObstaclePct,
            description: s.path.description,
          },
        } : {}),
        ...(s.phase ? {
          phase: {
            phase: s.phase.phase,
            confidence: s.phase.confidence,
            position_in_range: s.phase.positionInRange,
            range_low: s.phase.rangeLow,
            range_high: s.phase.rangeHigh,
            description: s.phase.description,
          },
        } : {}),
      };
    });
    
    // priceChange/priceChangePercent в fetch24hTicker уже числа (не строки).
    // Фолбэк по предпоследнему бару защищён: при короткой истории (<2 баров)
    // candles[len-2] — undefined, и обращение к .close роняло весь анализ.
    const prevClose = candles.length >= 2 ? candles[candles.length - 2].close : currentPrice;
    const change24h = ticker ? ticker.priceChange : currentPrice - prevClose;
    const changePercent = ticker ? ticker.priceChangePercent : (prevClose > 0 ? (change24h / prevClose) * 100 : 0);

    // Режим рынка: структурный тренд (свинги HH/HL, гл. 13) + волатильность ATR.
    // БОКОВИК классифицируется как 'range'; при высокой относительной волатильности —
    // 'volatile-breakout' (шум, риск ложных пробоев).
    // Тип Regime в DTO = TrendContext (русские метки): UI (Analysis/Dashboard) и
    // getTrendColor сравнивают именно их; английские значения detectRegime —
    // внутренний слой (edge_verification когорты), в DTO попадать не должны.
    const regimeInfo = detectRegime(closedCandles);
    // Основной режим относится к ТФ текущего графика. Каскад остаётся отдельным
    // проектным контекстом: старший ТФ не должен переименовывать локальный
    // восходящий тренд в нисходящий (и наоборот).
    const regime: Regime = trend;
    const regimeLabel =
      regime === 'БОКОВИК' ? 'Боковик (флэт)' : regime === 'ВОСХОДЯЩИЙ' ? 'Восходящий тренд' : 'Нисходящий тренд';
    const regimeDescription =
      regime === 'БОКОВИК'
        ? `Текущий ТФ: ${regimeLabel}. Структура вершин/впадин не сформирована — разворотные модели оцениваются вместе с границами диапазона и другими техническими факторами.`
        : `Текущий ТФ: ${regimeLabel}. Подтверждённые свинги ${regime === 'ВОСХОДЯЩИЙ' ? 'HH/HL' : 'LH/LL'}${
            regimeInfo.regime === 'volatile-breakout' ? '; повышенная волатильность (ATR выше среднего) — риск шумовых ложных пробоев' : ''
          }.`;

    // Consensus — проектная оценка согласия сценариев на книжных факторах:
    // свечные модели, объём и уровни S/R. Числовые веса не взяты из книг.
    // Агрегируем ПОДТВЁЖДЁННЫЕ разворотные сценарии последних 20 баров.
    // Консенсус = СОГЛАСИЕ факторов в одну сторону, а не сумма голосов
    // (см. src/utils/consensus.ts): противоречивые long+short гасят друг друга
    // и дают низкий балл — раньше «много шума» давало 5/5 («с ума сошёл»).
    const freshCut = closedCandles.length - 20;
    const freshConfirmed = detectedSignals.filter((s) => {
      if (s.status !== 'confirmed') return false;
      const endIdx = s.meta?.patternEndIdx ?? -1;
      return endIdx >= 0 ? endIdx >= freshCut : true;
    });
    const consensus = aggregateConsensus(
      freshConfirmed.map((s) => ({ direction: s.direction, quality: s.quality, pattern: s.pattern })),
    );
    const consensusScore = consensus.score;
    const consensusDirection = consensus.direction;
    const consensusConfidence = consensus.confidence;

    return {
      symbol,
      timeframe,
      price: currentPrice,
      change_24h: changePercent,
      trend: regime,
      trend_strength: trendStrengthPct / 100,
      rsi: isNaN(rsiVal) ? 50 : rsiVal,
      macd: {
        value: macdLast,
        signal: signalLast,
        histogram: histLast,
      },
      ema20,
      ema50,
      ema200,
      candles: candles.map((c): CandleDTO => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
      patterns: apiPatterns,
      signals: apiSignals,
      support: zones.support,
      resistance: zones.resistance,
      regime,
      regime_description: regimeDescription,
      // Гэпы Нисона (гл. 7): анализ использует все книжные окна; компактный
      // лимит применяется только к списку для графика. На крипте [] (24/7 рынок).
      gaps: detectGaps(
        closedCandles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close })),
        parseMarket(symbol).market,
      ).slice(-MAX_DISPLAY_GAPS),
      wyckoff: {
        phase: marketPhase.phase,
        confidence: marketPhase.confidence,
        position_in_range: marketPhase.positionInRange,
        range_low: marketPhase.rangeLow,
        range_high: marketPhase.rangeHigh,
        range_width_atr: marketPhase.rangeWidthAtr,
        vol_skew_high_low: marketPhase.volSkewHighLow,
        description: marketPhase.description,
      },
      volume_profile: {
        poc: vprofile.poc,
        vah: vprofile.vah,
        val: vprofile.val,
        hvn: vprofile.hvn.map((b) => ({ low: b.low, high: b.high, volume: b.volume })),
        lvn: vprofile.lvn.map((b) => ({ low: b.low, high: b.high, volume: b.volume })),
        bins: vprofile.bins.map((b) => ({ low: b.low, high: b.high, volume: b.volume, share: b.share })),
      },
      delta_summary: {
        cumulative_delta: deltaSummary.cumulativeDelta,
        buy_pressure_share: deltaSummary.buyPressureShare,
        avg_clv: deltaSummary.avgClv,
        delta_trend: deltaSummary.deltaTrend,
        points: deltaSummary.points.map((p) => ({ time: p.time, delta: p.delta, clv: p.clv, imbalance: p.imbalance })),
      },
      consensus: {
        score: consensusScore,
        direction: consensusDirection,
        confidence: consensusConfidence,
      },
      trend_analysis: {
        // Реальная детекция старта тренда (движок trend_detection)
        trendStart: detectTrendStart(closedCandles, currentPrice, patternMarket),
        bookTrend: trend,
        // Проектная бета-агрегация: текущий ТФ + до 3 старших, без переноса
        // свечной модели с одного ТФ на другой.
        cascade: {
          context: trendCascade.context,
          higherConfirmed: trendCascade.higherConfirmed,
          decidedByTimeframe: trendCascade.decidedByTimeframe,
          votes: trendCascade.votes.map((v) => ({ timeframe: v.timeframe, trend: v.trend })),
        },
      },
      // Журнал сигналов и эмпирический бэктест — бета (статистика накапливается)
      beta: { journal: 'beta', backtest: 'beta' },
      ...(edgeReport ? { edge: edgeReport } : {}),
      ...(backtestSummaries ? { backtest: backtestSummaries } : {}),
      generated: Date.now(),
    };
  }
  
  /**
   * Зоны S/R на нескольких ТФ одновременно (запрос пользователя: «зоны поддержки/
   * сопротивления на каждом ТФ»). Для каждого интервала зоны собираются своими
   * параметрами (толеранс, окно свингов, порог пробоя — см. ZONE_PARAMS), поэтому
   * список уровней различается между ТФ, а не копируется с дневного графика.
   */
  async getMultiTimeframeZones(
    symbol: string,
    timeframes: string[] = ['30', '1H', '4H', 'D', 'W']
  ): Promise<MultiTFZonesDTO[]> {
    const results = await Promise.all(
      timeframes.map(async (tf): Promise<MultiTFZonesDTO | null> => {
        try {
          const klines = await fetchKlines(symbol, tf, 250);
          const candles = klines.map((k) => new Candle({
            time: k.openTime, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume,
          }));
          if (candles.length < 30) return null;
          const price = candles[candles.length - 1].close;
          // Зоны — по закрытым барам: незакрытый хвостовой бар смещал свинги и
          // зоны «дёргались» между обновлениями мульти-ТФ.
          const zones = ZoneVoter.collect(
            price,
            splitLiveBar(candles).closed,
            timeframeKey(tf),
            parseMarket(symbol).market,
          );
          return {
            timeframe: tf,
            scale: timeframeKey(tf),
            price,
            support: zones.support,
            resistance: zones.resistance,
          };
        } catch (err) {
          console.error(`Ошибка расчёта зон для ${symbol} ${tf}:`, err);
          return null;
        }
      })
    );
    return results.filter((r): r is MultiTFZonesDTO => r !== null);
  }

  /**
   * Анализ произвольного инструмента с дашборда: проверяем существование
   * тикера (Bybit спот USDT-пара для крипты; Cboe/Twelve Data — для акций США),
   * нормализуем символ (TAO -> TAOUSDT, AAPL + рынок stock -> AAPL:STOCK)
   * и возвращаем карточку в формате MarketOverviewItem.
   */
  async analyzeCustomSymbol(rawSymbol: string, market: 'crypto' | 'stock' = 'crypto'): Promise<MarketOverviewItem> {
    const base = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9.]/g, '').replace(/\.+$/, '');
    if (!base) throw new Error(market === 'stock' ? 'Введите тикер акции, например AAPL или MSFT' : 'Введите название криптовалюты, например TAO или ARB');
    const symbol = market === 'stock' ? `${base}:STOCK` : (base.endsWith('USDT') ? base : `${base}USDT`);

    // Проверяем наличие инструмента (крипто — instruments-info Bybit; акции —
    // живой ответ через прокси; кэш/троттлинг общие)
    const info = await fetchInstrumentInfo(symbol);
    if (!info || !info.is_trading) {
      throw new Error(market === 'stock'
        ? `Акция ${base} не найдена. Проверьте тикер — доступны только котировки США.`
        : `Инструмент ${symbol} не найден среди спотовых USDT-пар Bybit`);
    }

    let overview: MarketOverviewItem;
    try {
      overview = await this.buildOverviewItem(symbol);
    } catch {
      throw new Error(`Не удалось получить данные по ${symbol}. Попробуйте ещё раз.`);
    }
    return overview;
  }

  /** Одна карточка обзора рынка для конкретного символа (переиспользуется дашбордом). */
  private async buildOverviewItem(symbol: string): Promise<MarketOverviewItem> {
    // Обзору нужны только текущий дневной контекст, модели, сценарии и S/R.
    // Старшие ТФ, индикаторы полного отчёта и исторический бэктест здесь не
    // отображаются, поэтому не запрашиваем и не рассчитываем их для каждой карточки.
    const [klines, ticker] = await Promise.all([
      fetchKlines(symbol, 'D', 250),
      fetch24hTicker(symbol).catch(() => null),
    ]);
    const candles = klines.map((k) => new Candle({
      time: k.openTime,
      open: k.open,
      high: k.high,
      low: k.low,
      close: k.close,
      volume: k.volume,
    }));
    if (candles.length === 0) throw new Error(`Нет дневных данных по ${symbol}`);

    const { closed: closedCandles } = splitLiveBar(candles);
    const currentPrice = candles[candles.length - 1].close;
    const patternMarket = parseMarket(symbol).market === 'stock' ? 'stocks' as const : 'crypto' as const;
    const trend = getTrendContext(closedCandles);
    const zones = ZoneVoter.collect(
      currentPrice,
      closedCandles,
      timeframeKey('D'),
      parseMarket(symbol).market,
    );
    const detectedPatterns = detectPatterns(closedCandles, 'D', { market: patternMarket });
    const vprofile = buildVolumeProfile(closedCandles, 120);
    const detectedSignals = signalGenerator.findSignals(closedCandles, 'D', {
      context: { zones, volumeBands: vprofile.bands },
      market: patternMarket,
      maxResults: 0,
    });

    const volumes = candles.map((c) => c.volume);
    const avgVolume = volumes.reduce((sum, v) => sum + v, 0) / volumes.length;
    const prevClose = candles.length >= 2 ? candles[candles.length - 2].close : currentPrice;
    const fallbackChange = currentPrice - prevClose;
    let change = ticker
      ? ticker.priceChangePercent
      : (prevClose > 0 ? (fallbackChange / prevClose) * 100 : 0);

    // Для акций карточка показывает изменение последнего дневного бара, а не
    // криптовалютную семантику «24 часа» вне торговой сессии.
    if (parseMarket(symbol).market === 'stock') {
      const lastClosed = candles[candles.length - 1];
      const prevClosed = candles[candles.length - 2];
      if (lastClosed && prevClosed && prevClosed.close > 0) {
        change = ((lastClosed.close - prevClosed.close) / prevClosed.close) * 100;
      }
    }

    const freshCut = closedCandles.length - 20;
    const freshConfirmed = detectedSignals.filter((s) => {
      if (s.status !== 'confirmed') return false;
      const endIdx = s.meta?.patternEndIdx ?? -1;
      return endIdx >= 0 ? endIdx >= freshCut : true;
    });

    return {
      symbol,
      price: currentPrice,
      change_24h: change,
      trend,
      regime: trend,
      patterns: detectedPatterns
        .filter((p) => p.confirmed)
        .map((p) => ({
          name: p.name,
          type: toPatternDirection(p.type),
          confirmed: p.confirmed,
          confidence: p.confidence,
        })),
      signals: detectedSignals
        .filter((s) => s.confirmed)
        .map((s) => ({
          direction: s.direction,
          pattern: s.pattern,
          entry_price: s.entryPrice,
          stop_loss: s.stopLoss,
          target: s.target,
          risk: s.risk,
          rr: s.rr,
          quality: s.quality,
          confirmed: s.confirmed,
          is_fresh_event: Boolean(s.isFreshEvent),
          // Ключ дедупликации автозаписи в журнал с дашборда: бар формации.
          bar_time: closedCandles[s.meta.entryIndex ?? s.meta.patternEndIdx]?.time ?? s.timestamp,
        })),
      support: zones.support.map((s) => s.level),
      resistance: zones.resistance.map((r) => r.level),
      volume: candles[candles.length - 1]?.volume || 0,
      avgVolume,
      consensus: aggregateConsensus(
        freshConfirmed.map((s) => ({ direction: s.direction, quality: s.quality, pattern: s.pattern })),
      ),
    };
  }

  /** Дефолтный топ-8 крипто (Bybit спот) и топ-8 акций США (Cboe + резерв). */
  static readonly DEFAULT_CRYPTO_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'AVAXUSDT'];
  static readonly DEFAULT_STOCK_SYMBOLS = ['AAPL:STOCK', 'MSFT:STOCK', 'NVDA:STOCK', 'AMZN:STOCK', 'META:STOCK', 'TSLA:STOCK', 'GOOGL:STOCK', 'AMD:STOCK'];

  async getMarketOverview(
    market: 'crypto' | 'stock' = 'crypto',
    onItem?: (item: MarketOverviewItem) => void,
  ): Promise<MarketOverviewItem[]> {
    const symbols = market === 'stock' ? ApiClient.DEFAULT_STOCK_SYMBOLS : ApiClient.DEFAULT_CRYPTO_SYMBOLS;

    // Тикеры обрабатываются последовательно: это ограничивает нагрузку на оба
    // источника. Внутри одной карточки история и тикер используют общий запрос,
    // onItem отдаёт готовый результат дашборду до завершения остальных задач.
    const jobs = symbols.map((symbol) => async (): Promise<MarketOverviewItem> => {
      try {
        return await this.buildOverviewItem(symbol);
      } catch (err) {
        console.error(`Ошибка получения данных для ${symbol}:`, err);
        throw err; // пакет пропустит этот тикер и продолжит с остальными
      }
    });

    return fetchMarketOverviewBatch<MarketOverviewItem>(jobs, undefined, onItem);
  }

  /** Аудит №10: пересчёт плана позиции под конкретный капитал/риск (для UI-калькулятора). */
  planForSignal(signal: SignalDTO, settings: RiskSettings): PositionPlanDTO | undefined {
    return toPlanDTO(planPosition({
      capitalUsd: settings.capitalUsd,
      riskPct: settings.riskPct,
      entryPrice: signal.entry_price,
      stopPrice: signal.stop_loss,
    }));
  }
}

export const api = new ApiClient();

// Тестовый хук: подмена источника данных анализа (по умолчанию — реальный ApiClient).
let analysisProvider: ApiClient | { getAnalysis(symbol: string, timeframe?: string): Promise<AnalysisReport> } = api;
export function __setAnalysisProvider(p: typeof analysisProvider) {
  const prev = analysisProvider;
  analysisProvider = p;
  return () => { analysisProvider = prev; };
}

class ApiClientFacade {
  getAnalysis(symbol: string, timeframe: string = 'D') {
    return analysisProvider.getAnalysis(symbol, timeframe);
  }
  getMarketOverview(market: 'crypto' | 'stock' = 'crypto') {
    return api.getMarketOverview(market);
  }
  planForSignal(signal: SignalDTO, settings: RiskSettings) {
    return api.planForSignal(signal, settings);
  }
}

export const apiProxy = new ApiClientFacade();
