import { fetchKlines, fetch24hTicker, fetchInstrumentInfo, fetchMarketOverviewBatch } from './bybit';
import { Candle } from '../utils/candle';
import { sma } from '../utils/indicators';
import { detectPatterns, patternStory } from '../utils/patterns';
import { scanPatternCandidates } from '../utils/pattern_scanner';
import { detectGaps } from '../utils/gaps';
import { BookZones } from '../utils/zone_voter';
import { splitLiveBar } from '../utils/live_bar';
import { parseMarket } from './market';
import { generateTradingScenarios } from '../utils/signal_generator';
import { getPatternPresentation } from '../utils/pattern_presentation';
import type {
  AnalysisReport,
  MultiTFZonesDTO,
  CandleDTO,
  MarketOverviewItem,
  PatternDTO,
  PatternDirection,
} from './types';

export type {
  AnalysisReport,
  PatternDTO,
  ZoneDTO,
  MultiTFZonesDTO,
} from './types';

const toPatternDirection = (type: 'бычий' | 'медвежий' | 'нейтральный'): PatternDirection =>
  type === 'бычий' ? 'bullish' : type === 'медвежий' ? 'bearish' : 'neutral';

function toCandles(klines: Awaited<ReturnType<typeof fetchKlines>>): Candle[] {
  return klines.map(k => new Candle({
    time: k.openTime,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
  }));
}

function lastSma(candles: Candle[], period: number): number | null {
  if (candles.length < period) return null;
  const values = sma(candles.map(c => c.close), period);
  const value = values[values.length - 1];
  return Number.isFinite(value) ? value : null;
}

export function tfCanonical(tf: string): string {
  const t = tf.trim();
  const byKey: Record<string, string> = {
    '30m': '30', '30M': '30', '30': '30',
    '1h': '1H', '60m': '1H', '60': '1H', '1H': '1H',
    '2h': '2H', '120m': '2H', '120': '2H', '2H': '2H',
    '4h': '4H', '240': '4H', '4H': '4H',
    '1d': 'D', 'D': 'D', '1D': 'D',
    '1w': 'W', 'W': 'W', '1W': 'W',
  };
  return byKey[t] ?? byKey[t.toUpperCase()] ?? t;
}

export class ApiClient {
  async getAnalysis(symbol: string, timeframe: string = 'D', opts: { force?: boolean } = {}): Promise<AnalysisReport> {
    const market = parseMarket(symbol).market;
    const patternMarket = market === 'stock' ? 'stocks' as const : 'crypto' as const;
    const [klines, ticker] = await Promise.all([
      fetchKlines(symbol, timeframe, 250, opts),
      fetch24hTicker(symbol).catch(() => null),
    ]);
    const candles = toCandles(klines);
    if (candles.length === 0) throw new Error(`Нет данных по ${symbol}`);

    const { closed } = splitLiveBar(candles);
    const currentPrice = candles[candles.length - 1].close;
    const candidates = scanPatternCandidates(closed, { context: { timeframe, market: patternMarket } });
    const detectedPatterns = detectPatterns(closed, timeframe, { market: patternMarket }, candidates);
    const zones = BookZones.collect(closed, market, candidates, detectedPatterns);
    const patterns: PatternDTO[] = detectedPatterns.map(pattern => {
      const presentation = getPatternPresentation(pattern.name);
      return {
        name: pattern.name,
        patternId: presentation?.id,
        origin: presentation?.origin,
        verification: presentation?.classification.verification,
        ruleOrigin: presentation?.ruleOrigin,
        type: toPatternDirection(pattern.type),
        candleIndex: pattern.candleIndex,
        confirmed: pattern.confirmed,
        status: pattern.status,
        priceConfirmed: pattern.priceConfirmed,
        priceDirection: pattern.priceDirection,
        story: patternStory(pattern.name),
        confirmedTime: pattern.confirmedTime,
        confirmationIndex: pattern.confirmationIndex,
      };
    });
    const scenarios = generateTradingScenarios(closed, timeframe, {
      market: patternMarket,
      candidates,
    });
    const gaps = detectGaps(closed, market);
    const sma10 = lastSma(closed, 10);
    const sma65 = lastSma(closed, 65);
    const lastClosedVolume = closed.length > 0 ? closed[closed.length - 1].volume : null;

    const previousClose = candles.length >= 2 ? candles[candles.length - 2].close : currentPrice;
    const priceChange = ticker ? ticker.priceChange : currentPrice - previousClose;
    let changePercent = ticker
      ? ticker.priceChangePercent
      : previousClose > 0 ? priceChange / previousClose * 100 : 0;
    if (market === 'stock' && previousClose > 0) {
      changePercent = (currentPrice - previousClose) / previousClose * 100;
    }

    return {
      symbol,
      timeframe,
      price: currentPrice,
      change_24h: changePercent,
      candles: candles.map((candle): CandleDTO => ({
        time: candle.time,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: candle.volume,
      })),
      patterns,
      support: zones.support,
      resistance: zones.resistance,
      gaps,
      sma10,
      sma65,
      layers: {
        A: { layer: 'A', patterns, support: zones.support, resistance: zones.resistance, gaps },
        B: { layer: 'B', sma10, sma65, lastClosedVolume },
        C: {
          layer: 'C',
          scenarios,
          costs: { feeRate: 0, slippageRate: 0 },
          entryAssumption: 'CONFIRMATION_CLOSE_RESEARCH',
        },
      },
      generated: Date.now(),
    };
  }

  /** Независимый книжный расчёт каждого ТФ, без каскадного голосования. */
  async getMultiTimeframeZones(
    symbol: string,
    timeframes: string[] = ['30', '1H', '4H', 'D', 'W'],
  ): Promise<MultiTFZonesDTO[]> {
    const market = parseMarket(symbol).market;
    const patternMarket = market === 'stock' ? 'stocks' as const : 'crypto' as const;
    const results = await Promise.all(timeframes.map(async (tf): Promise<MultiTFZonesDTO | null> => {
      try {
        const candles = toCandles(await fetchKlines(symbol, tf, 250));
        if (candles.length === 0) return null;
        const { closed } = splitLiveBar(candles);
        const candidates = scanPatternCandidates(closed, { context: { timeframe: tf, market: patternMarket } });
        const detected = detectPatterns(closed, tf, { market: patternMarket }, candidates);
        const zones = BookZones.collect(closed, market, candidates, detected);
        return {
          timeframe: tf,
          price: candles[candles.length - 1].close,
          support: zones.support,
          resistance: zones.resistance,
        };
      } catch (error) {
        console.error(`Ошибка расчёта книжных зон для ${symbol} ${tf}:`, error);
        return null;
      }
    }));
    return results.filter((result): result is MultiTFZonesDTO => result !== null);
  }

  async analyzeCustomSymbol(rawSymbol: string, market: 'crypto' | 'stock' = 'crypto'): Promise<MarketOverviewItem> {
    const base = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9.]/g, '').replace(/\.+$/, '');
    if (!base) throw new Error(market === 'stock'
      ? 'Введите тикер акции, например AAPL или MSFT'
      : 'Введите название криптовалюты, например TAO или ARB');
    const symbol = market === 'stock' ? `${base}:STOCK` : base.endsWith('USDT') ? base : `${base}USDT`;
    const info = await fetchInstrumentInfo(symbol);
    if (!info || !info.is_trading) {
      throw new Error(market === 'stock'
        ? `Акция ${base} не найдена. Проверьте тикер — доступны только котировки США.`
        : `Инструмент ${symbol} не найден среди спотовых USDT-пар Bybit`);
    }
    try {
      return await this.buildOverviewItem(symbol);
    } catch {
      throw new Error(`Не удалось получить данные по ${symbol}. Попробуйте ещё раз.`);
    }
  }

  private async buildOverviewItem(symbol: string): Promise<MarketOverviewItem> {
    const [klines, ticker] = await Promise.all([
      fetchKlines(symbol, 'D', 250),
      fetch24hTicker(symbol).catch(() => null),
    ]);
    const candles = toCandles(klines);
    if (candles.length === 0) throw new Error(`Нет дневных данных по ${symbol}`);

    const market = parseMarket(symbol).market;
    const patternMarket = market === 'stock' ? 'stocks' as const : 'crypto' as const;
    const { closed } = splitLiveBar(candles);
    const candidates = scanPatternCandidates(closed, { context: { timeframe: 'D', market: patternMarket } });
    const detected = detectPatterns(closed, 'D', { market: patternMarket }, candidates);
    const zones = BookZones.collect(closed, market, candidates, detected);
    const currentPrice = candles[candles.length - 1].close;
    const previousClose = candles.length >= 2 ? candles[candles.length - 2].close : currentPrice;
    const fallbackChange = currentPrice - previousClose;
    const change = ticker
      ? ticker.priceChangePercent
      : previousClose > 0 ? fallbackChange / previousClose * 100 : 0;

    return {
      symbol,
      price: currentPrice,
      change_24h: market === 'stock' && previousClose > 0
        ? fallbackChange / previousClose * 100
        : change,
      patterns: detected.map(pattern => ({
        name: pattern.name,
        type: toPatternDirection(pattern.type),
        confirmed: pattern.confirmed,
        confirmedTime: pattern.confirmedTime,
        priceDirection: pattern.priceDirection,
      })),
      support: zones.support,
      resistance: zones.resistance,
      volume: candles[candles.length - 1].volume,
    };
  }

  static readonly DEFAULT_CRYPTO_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'AVAXUSDT'];
  static readonly DEFAULT_STOCK_SYMBOLS = ['AAPL:STOCK', 'MSFT:STOCK', 'NVDA:STOCK', 'AMZN:STOCK', 'META:STOCK', 'TSLA:STOCK', 'GOOGL:STOCK', 'AMD:STOCK'];

  async getMarketOverview(
    market: 'crypto' | 'stock' = 'crypto',
    onItem?: (item: MarketOverviewItem) => void,
  ): Promise<MarketOverviewItem[]> {
    const symbols = market === 'stock' ? ApiClient.DEFAULT_STOCK_SYMBOLS : ApiClient.DEFAULT_CRYPTO_SYMBOLS;
    const jobs = symbols.map(symbol => async (): Promise<MarketOverviewItem> => {
      try {
        return await this.buildOverviewItem(symbol);
      } catch (error) {
        console.error(`Ошибка получения данных для ${symbol}:`, error);
        throw error;
      }
    });
    return fetchMarketOverviewBatch<MarketOverviewItem>(jobs, undefined, onItem);
  }
}

export const api = new ApiClient();

let analysisProvider: ApiClient | { getAnalysis(symbol: string, timeframe?: string): Promise<AnalysisReport> } = api;
export function __setAnalysisProvider(provider: typeof analysisProvider) {
  const previous = analysisProvider;
  analysisProvider = provider;
  return () => { analysisProvider = previous; };
}

class ApiClientFacade {
  getAnalysis(symbol: string, timeframe: string = 'D') {
    return analysisProvider.getAnalysis(symbol, timeframe);
  }
  getMarketOverview(market: 'crypto' | 'stock' = 'crypto') {
    return api.getMarketOverview(market);
  }
}

export const apiProxy = new ApiClientFacade();
