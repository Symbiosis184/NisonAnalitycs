import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Seo from '../components/ui/Seo';
import { dashboardMeta } from '../utils/seo';
import { TrendingUp, TrendingDown, Activity, BarChart2, AlertCircle, RefreshCw, Target, Shield, Search, X, BookOpen } from 'lucide-react';
import { api } from '../api/client';
import type { MarketOverviewItem as MarketOverview } from '../api/types';
import { formatPrice, formatVolume } from '../utils/format';
import { useBinanceWebSocket } from '../hooks/useBinanceWebSocket';
import { describeNetworkError } from '../utils/http';
import type { MarketKind } from '../api/market';
import { marketLabel, STOCK_SUFFIX } from '../api/market';
import { useI18n } from '../i18n';
import UpdateBanner from '../components/UpdateBanner';
import { useBuildUpdate } from '../hooks/useBuildUpdate';
import { useAutoJournalSignals } from '../hooks/useAutoJournalSignals';


/** Переключатель рынков Crypto / TradFi (акции США). */
function MarketTabs({ value, onChange }: { value: MarketKind; onChange: (m: MarketKind) => void }) {
  const { t } = useI18n();
  const tab = (m: MarketKind, label: string) => (
    <button
      onClick={() => onChange(m)}
      aria-pressed={value === m}
      className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
        value === m
          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
          : 'text-gray-400 hover:text-gray-200 border border-transparent'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-gray-900/60 border border-gray-800/60">
      {tab('crypto', t('Крипто'))}
      {tab('stock', t('TradFi · Акции США'))}
    </div>
  );
}

/** Тело карточки инструмента — переиспользуется для топ-8 и произвольного тикера. */
function MarketCardBody({ item }: { item: MarketOverview }) {
  const { t } = useI18n();
  // Сигналы с дашборда автоматически попадают в журнал (без захода в карточку
  // анализа). Дедупликация по bar_time — см. useAutoJournalSignals; обзор
  // строится только по дневным закрытым барам ('D').
  useAutoJournalSignals(item.signals, item.symbol, 'D');
  const isPositive = item.change_24h >= 0;
  // Крипта: 'BTCUSDT' -> 'BTC'; акции: 'AAPL:STOCK' -> 'AAPL'.
  const baseAsset = item.symbol.endsWith(STOCK_SUFFIX)
    ? item.symbol.slice(0, -STOCK_SUFFIX.length)
    : item.symbol.replace('USDT', '');
  const confirmedPatterns = item.patterns.filter(p => p.confirmed);
  const volumeRatio = item.avgVolume > 0 ? item.volume / item.avgVolume : 1;
  // В карточке показываем РАЗНОНАПРАВЛЕННЫЕ сценарии: раньше брался просто
  // signals.slice(0, 2), а движок ранжирует список по статусу/качеству, и оба
  // первых слота почти всегда оказывались однотипными бычьими разворотами
  // («всегда long»). Берём самый свежий long и самый свежий short.
  const cardSignals = (() => {
    const firstLong = item.signals.find(s => s.direction === 'long');
    const firstShort = item.signals.find(s => s.direction === 'short');
    const both = [firstLong, firstShort].filter((s): s is NonNullable<typeof s> => Boolean(s));
    // Порядок — как в исходном рейтинге движка (свежесть/статус/качество).
    return both.length > 0 ? both : item.signals.slice(0, 2);
  })();
  const getTrendIcon = (trend: string) => {
    if (trend === 'ВОСХОДЯЩИЙ') return <TrendingUp className="w-4 h-4 text-green-400" />;
    if (trend === 'НИСХОДЯЩИЙ') return <TrendingDown className="w-4 h-4 text-red-400" />;
    return <Activity className="w-4 h-4 text-yellow-400" />;
  };
  const getTrendColor = (trend: string) => {
    if (trend === 'ВОСХОДЯЩИЙ') return 'text-green-400';
    if (trend === 'НИСХОДЯЩИЙ') return 'text-red-400';
    return 'text-yellow-400';
  };
  const getConsensusColor = (score: number) => {
    if (score >= 4) return 'text-green-400 bg-green-500/10 border-green-500/20';
    if (score >= 2) return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20';
    return 'text-red-400 bg-red-500/10 border-red-500/20';
  };
  return (
    <>
      {/* Заголовок: Контекст рынка */}
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base sm:text-lg font-bold text-white group-hover:text-amber-400 transition-colors">
          {baseAsset}
        </h3>
        {getTrendIcon(item.trend)}
      </div>

      {/* Цена и изменение */}
      <div className="mb-3">
        <div className="text-xl sm:text-2xl font-bold text-white break-all">
          ${formatPrice(item.price)}
        </div>
        <div className={`flex items-center gap-1 text-sm font-medium ${
          isPositive ? 'text-green-400' : 'text-red-400'
        }`}>
          {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {isPositive ? '+' : ''}{item.change_24h.toFixed(2)}%
        </div>
      </div>

      {/* Режим рынка */}
      <div className="mb-3 p-2 rounded-lg bg-gray-800/30">
        <div className="text-xs text-gray-400 mb-1">{t('Режим рынка')}</div>
        <div className={`text-sm font-medium ${getTrendColor(item.regime)}`}>
          {t(item.regime)}
        </div>
      </div>

      {/* Consensus Score */}
      <div className={`mb-3 p-2 rounded-lg border ${getConsensusColor(item.consensus.score)}`}>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs text-gray-400">Consensus</div>
            <div className="text-lg font-bold">
              {item.consensus.score.toFixed(1)}/5
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-gray-400" title={t('Эвристическая широта согласия, не вероятность')}>{t('Широта согласия')}</div>
            <div className="text-lg font-bold">
              {item.consensus.confidence.toFixed(0)}/95
            </div>
          </div>
        </div>
      </div>

      {/* Только подтверждённые паттерны (по Нисону) */}
      {confirmedPatterns.length > 0 && (
        <div className="mb-3">
          <div className="text-xs text-gray-400 mb-2 flex items-center gap-1">
            <Target className="w-3 h-3" />
            {`${t('Подтверждённые паттерны')} (${confirmedPatterns.length})`}
          </div>
          <div className="space-y-1">
            {confirmedPatterns.slice(0, 2).map((pattern, idx) => (
              <div key={idx} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1">
                  <span className={`font-medium ${
                    pattern.type === 'bullish' ? 'text-green-400' :
                    pattern.type === 'bearish' ? 'text-red-400' : 'text-gray-400'
                  }`}>
                    {pattern.type === 'bullish' ? '▲' : pattern.type === 'bearish' ? '▼' : '◆'} {t(pattern.name)}
                  </span>
                  <span className="text-green-400 text-[11px]">✓</span>
                </div>
                <span className="text-gray-400" title={t('Эвристический балл')}>{pattern.confidence}/100</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Сценарии */}
      {item.signals && item.signals.length > 0 && (
        <div className="mb-3">
          <div className="text-xs text-gray-400 mb-2 flex items-center gap-1">
            <BarChart2 className="w-3 h-3" />
            {`${t('Сценарии')} (${item.signals.length})`}
          </div>
          <div className="space-y-1">
            {cardSignals.map((signal, idx) => (
              <div key={idx} className={`p-2 rounded text-xs ${
                signal.direction === 'long' ? 'bg-green-500/5 border border-green-500/20' : 'bg-red-500/5 border border-red-500/20'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1">
                    {signal.direction === 'long' ? (
                      <TrendingUp className="w-3 h-3 text-green-400" />
                    ) : (
                      <TrendingDown className="w-3 h-3 text-red-400" />
                    )}
                    <span className={`font-medium ${
                      signal.direction === 'long' ? 'text-green-400' : 'text-red-400'
                    }`}>
                      {signal.direction === 'long' ? 'LONG' : 'SHORT'}
                    </span>
                  </div>
                  <span className="text-green-400 text-[11px]">✓</span>
                </div>
                <div className="text-gray-400 text-[11px]">{t(signal.pattern)}</div>
                <div className="flex items-center justify-between mt-1 text-[11px]">
                  <span className="text-gray-400">R:R 1:{signal.rr.toFixed(2)}</span>
                  <span className="text-gray-400" title={t('Эвристический балл')}>{(signal.quality * 100).toFixed(0)}/100</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Уровни S/R */}
      <div className="mb-3">
        <div className="text-xs text-gray-400 mb-2 flex items-center gap-1">
          <Shield className="w-3 h-3" />
          {t('Ключевые уровни')}
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <div className="text-green-400 mb-1">{t('Поддержка')}</div>
            {item.support.slice(0, 2).map((level, idx) => (
              <div key={idx} className="font-mono text-gray-300">
                ${formatPrice(level)}
              </div>
            ))}
          </div>
          <div>
            <div className="text-red-400 mb-1">{t('Сопротивление')}</div>
            {item.resistance.slice(0, 2).map((level, idx) => (
              <div key={idx} className="font-mono text-gray-300">
                ${formatPrice(level)}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Объём */}
      <div className="pt-2 border-t border-gray-800/50">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-400">{t('Объём')}</span>
          <span className={`font-mono ${
            volumeRatio > 1.5 ? 'text-green-400' :
            volumeRatio < 0.5 ? 'text-red-400' : 'text-gray-300'
          }`}>
            {formatVolume(item.volume)}
            {volumeRatio > 1.5 && ' ↑'}
            {volumeRatio < 0.5 && ' ↓'}
          </span>
        </div>
      </div>
    </>
  );
}


export default function Dashboard() {
  const { t, locale } = useI18n();
  // Баннер «сайт обновлён»: BUILD_ID сборки отличается от просмотренного (см. utils/buildUpdate).
  const buildUpdate = useBuildUpdate();
  // Карточки всегда относятся только к активному рынку: при переключении
  // Crypto ⇄ TradFi чужие карточки мгновенно исчезают (без «смеси» рынков).
  const [marketData, setMarketData] = useState<MarketOverview[]>([]);
  // Кэш последнего состояния каждого рынка — для возврата без мигания пустотой
  // после загрузки (данные подставляются из кэша, затем обновляются REST/WS).
  const marketCache = useRef<Record<MarketKind, MarketOverview[]>>({ crypto: [], stock: [] });
  const [marketKind, setMarketKind] = useState<MarketKind>('crypto');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // Поиск произвольной крипты
  const [query, setQuery] = useState('');
  const [customCard, setCustomCard] = useState<MarketOverview | null>(null);
  const [customLoading, setCustomLoading] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const handleAnalyze = async () => {
    const base = query.trim().toUpperCase().replace(marketKind === 'stock' ? /[^A-Z0-9.]/g : /[^A-Z0-9]/g, '').replace(/\.+$/, '');
    if (!base) return;
    setCustomLoading(true);
    setCustomError(null);
    try {
      const item = await api.analyzeCustomSymbol(base, marketKind);
      setCustomCard(item);
    } catch (err) {
      setCustomCard(null);
      setCustomError(err instanceof Error ? err.message : 'Ошибка анализа');
    } finally {
      setCustomLoading(false);
    }
  };

  // WebSocket для real-time цен
  // WS real-time — только крипто-тикеры (Binance); акции приходят из REST-прокси.
  const symbols = marketData.filter(m => !m.symbol.endsWith(STOCK_SUFFIX)).map(m => m.symbol);
  const realTimePrices = useBinanceWebSocket(symbols);

  // Обновляем цены в market данными из WebSocket (только активного рынка —
  // иначе запоздавший крипто-тик обновил бы уже скрытые карточки).
  useEffect(() => {
    if (Object.keys(realTimePrices).length === 0) return;
    const mk = activeMarketRef.current;
    setMarketData(prev => {
      const next = prev.map(item => {
        const rtPrice = realTimePrices[item.symbol];
        if (rtPrice) {
          return {
            ...item,
            price: rtPrice.price,
            change_24h: rtPrice.priceChangePercent,
          };
        }
        return item;
      });
      marketCache.current[mk] = next;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realTimePrices]);

  // Активный рынок держим в ref: асинхронные continuation'ы (setMarketData и
  // т.п.) сравнивают свой рынок с ФАКТИЧЕСКИ текущим на момент ответа —
  // иначе запоздалый ответ/тик чужого рынка перетирает уже скрытые карточки.
  const activeMarketRef = useRef<MarketKind>(marketKind);
  activeMarketRef.current = marketKind;
  const loadRequestRef = useRef(0);

  const loadData = async (mk: MarketKind = marketKind) => {
    const requestId = ++loadRequestRef.current;
    const isActiveRequest = () => activeMarketRef.current === mk && loadRequestRef.current === requestId;
    try {
      setLoading(true);
      setError(null);

      const data = await api.getMarketOverview(mk, (item) => {
        if (!isActiveRequest()) return;
        setMarketData(prev => {
          const next = prev.some(existing => existing.symbol === item.symbol)
            ? prev.map(existing => existing.symbol === item.symbol ? item : existing)
            : [...prev, item];
          marketCache.current[mk] = next;
          return next;
        });
        setLastUpdate(new Date());
      });

      if (data.length === 0) {
        throw new Error(mk === 'stock'
          ? 'Не удалось получить данные по акциям. Основной и резервный источники недоступны — попробуйте позже.'
          : 'Не удалось получить данные с Bybit API');
      }

      // Пользователь мог переключить рынок или запустить новое обновление, пока
      // запрос шёл — устаревший пакет не перезаписывает более свежее состояние.
      if (!isActiveRequest()) return;
      marketCache.current[mk] = data;
      setMarketData(data);
      setLastUpdate(new Date());
    } catch (err) {
      console.error('Ошибка загрузки:', err);
      if (isActiveRequest()) setError(describeNetworkError(err));
    } finally {
      if (isActiveRequest()) setLoading(false);
    }
  };

  /** Переключение Crypto ⇄ TradFi: карточки прошлого рынка скрываем сразу. */
  const handleMarketChange = (mk: MarketKind) => {
    if (mk === marketKind) return;
    activeMarketRef.current = mk;  // синхронно: запоздалые ответы старого рынка больше не пишутся в UI
    setMarketKind(mk);
    setCustomCard(null);   // карточка «Ваш запрос» тоже относится к старому рынку
    setError(null);
    const cached = marketCache.current[mk];
    if (cached.length > 0) {
      // Уже загружали этот рынок — показываем кэш без мигания скелетоном,
      // автообновление ниже освежит цены.
      setMarketData(cached);
      setLoading(false);
    } else {
      setMarketData([]);   // карточки другого рынка исчезают немедленно
      setLoading(true);
    }
  };

  // Загрузка/автообновление — при каждой смене рынка (интервал пересоздаётся)
  useEffect(() => {
    loadData(marketKind);
    const interval = setInterval(() => loadData(marketKind), 60000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketKind]);

  // Данные каждого рынка относятся только к нему: если пользователь переключился,
  // пока запрос шёл, карточки чужого рынка НЕ показываем (см. guard в loadData).

  return (
    <div className="space-y-6">
      <Seo meta={dashboardMeta()} />
      <UpdateBanner visible={buildUpdate.hasUpdate} onDismiss={buildUpdate.dismiss} />
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-3xl font-bold text-white leading-tight">{t('Обзор рынка')}<span className="hidden sm:inline">{t(' по методологии Нисона')}</span></h1>
          <p className="text-sm text-gray-400 mt-1">
            {t('Контекст → Паттерны → Подтверждение → Объём')}
          </p>
          <div className="flex items-center gap-3 mt-1">
            <p className="text-xs text-gray-400">
              {lastUpdate && `${t('Обновлено:')} ${lastUpdate.toLocaleTimeString(locale)}`}
            </p>
            {Object.keys(realTimePrices).length > 0 && (
              <span className="flex items-center gap-1 text-xs text-green-400">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse"></span>
                Real-time
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <MarketTabs value={marketKind} onChange={handleMarketChange} />
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {t('Обновить')}
          </button>
        </div>
      </div>

      {/* Поиск произвольной криптовалюты */}
      <div className="p-4 rounded-xl border border-gray-800/60 bg-surface-panel/50">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAnalyze(); }}
              placeholder={marketKind === 'stock' ? t('Введите тикер акции, например AAPL, MSFT…') : t('Введите тикер, например TAO, ARB, PEPE…')}
              maxLength={20}
              className="w-full pl-9 pr-9 py-2.5 rounded-lg bg-gray-900/60 border border-gray-700/60 text-white placeholder-gray-400 text-sm focus:outline-none focus:border-amber-500/50"
            />
            {query && (
              <button
                onClick={() => { setQuery(''); setCustomCard(null); setCustomError(null); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-300"
                aria-label={t('Очистить')}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            onClick={handleAnalyze}
            disabled={customLoading || !query.trim()}
            className="px-5 py-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-medium text-sm transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {customLoading ? t('Анализируем…') : t('Анализировать')}
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-2">
          {t(`${marketLabel(marketKind)} — анализ по методологии Нисона. Нажмите Enter или «Анализировать», затем кликните по карточке для полного анализа.`)}
        </p>
        {customError && (
          <div className="mt-3 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-red-400">{t(customError)}</p>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-400">{t('Ошибка загрузки')}</p>
            <p className="text-xs text-gray-400 mt-1">{t(error)}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xs:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
        {loading && marketData.length === 0 ? (
          Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="p-4 rounded-xl border border-gray-800/60 bg-surface-panel/50 animate-pulse">
              <div className="h-6 w-20 bg-gray-700 rounded mb-3" />
              <div className="h-8 w-32 bg-gray-700 rounded mb-2" />
              <div className="h-4 w-24 bg-gray-700 rounded" />
            </div>
          ))
        ) : (
          [
            ...(customCard ? [{ ...customCard, __custom: true }] : []),
            ...marketData,
          ].map((item) => {
            return (
              <Link
                key={item.symbol}
                to={`/analysis/${item.symbol}`}
                className={`block p-3 sm:p-4 rounded-xl border bg-gradient-to-b from-[#131a2b] to-[#0f1524] hover:border-amber-500/30 transition-all group ${
                  '__custom' in item && item.__custom ? 'border-amber-500/40 ring-1 ring-amber-500/20' : 'border-gray-800/60'
                }`}
              >
                {'__custom' in item && item.__custom && (
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] uppercase tracking-wide text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5">
                      {t('Ваш запрос')}
                    </span>
                    <button
                      onClick={(e) => { e.preventDefault(); setCustomCard(null); }}
                      className="p-0.5 text-gray-400 hover:text-gray-300"
                      aria-label={t('Убрать карточку')}
                      title={t('Убрать')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <MarketCardBody item={item} />
              </Link>
            );
          })
        )}
      </div>

      {!loading && marketData.length === 0 && !error && (
        <div className="text-center py-12">
          <Activity className="w-12 h-12 text-gray-600 mx-auto mb-4" />
          <p className="text-gray-400">{t('Нет данных для отображения')}</p>
        </div>
      )}
      {/* Легенда методологии */}
      <div className="p-4 rounded-xl border border-gray-800/60 bg-surface-panel/50">
        <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2"><BookOpen className="w-4 h-4 text-gray-400" aria-hidden="true" /> {t('Методология Стива Нисона')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-amber-400 font-semibold mb-1">{t('1. Контекст')}</div>
            <div className="text-gray-400">{t('Сначала оцениваем тренд и режим рынка; разворотные модели требуют предшествующего движения.')}</div>
          </div>
          <div>
            <div className="text-amber-400 font-semibold mb-1">{t('2. Паттерны')}</div>
            <div className="text-gray-400">{t('Геометрия свечной формации оценивается вместе с предшествующим движением и уровнями.')}</div>
          </div>
          <div>
            <div className="text-amber-400 font-semibold mb-1">{t('3. Подтверждение')}</div>
            <div className="text-gray-400">{t('Для формаций, которым нужно подтверждение, ждём закрытой свечи; остальные завершаются последним баром модели.')}</div>
          </div>
          <div>
            <div className="text-amber-400 font-semibold mb-1">{t('4. Правило множества')}</div>
            <div className="text-gray-400">{t('Несколько независимых методов могут усиливать вывод; числовой Consensus — эвристика проекта.')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
