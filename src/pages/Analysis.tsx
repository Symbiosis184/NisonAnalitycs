import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import {
  ArrowLeft, TrendingUp, TrendingDown, AlertTriangle,
  RefreshCw, Shield, BarChart2, Activity,
} from 'lucide-react';
import CandlestickChart from '../components/CandlestickChart';
import { Skeleton } from '../components/ui/primitives';
import { formatPrice, formatPercent, formatConfirmedTime, formatVolume } from '../utils/format';
import { Collapsible } from '../components/Collapsible';
import { ConfirmedPatternsList } from '../components/analysis/PatternsAndIndicators';
import { ZonesGrid } from '../components/analysis/ZonesSection';
import { MultiTFZonesPanel } from '../components/analysis/MultiTFZonesPanel';
import { BeyondCandlesticksPanel } from '../components/analysis/BeyondCandlesticksPanel';
import { TradingDecisionPanel } from '../components/analysis/TradingDecisionPanel';
import { buildBookWarningMarkers, type WarningDisplayMode } from '../utils/chart_markers';
import { tfCanonical } from '../api/client';
import { useAnalysisData } from '../hooks/useAnalysisData';

const DEFAULT_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];

export function Analysis() {
  const { t } = useI18n();
  const { symbol } = useParams<{ symbol: string }>();
  const currentSymbol = symbol?.toUpperCase() || 'BTCUSDT';
  const isStock = currentSymbol.endsWith(':STOCK') || currentSymbol.endsWith('.US');
  const isMetal = currentSymbol === 'XAUUSD';
  const showStockFeatures = isStock;
  const [timeframe, setTimeframe] = useState('D');
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const [warningDisplayMode, setWarningDisplayMode] = useState<WarningDisplayMode>('reversal');
  const { report, loading, error, multiZones, loadAnalysis } = useAnalysisData(currentSymbol, timeframe);

  const timeframes = ['15', '30', '1H', '2H', '4H', 'D', 'W'];
  const layerA = report ? report.layers?.A ?? {
    layer: 'A' as const,
    patterns: report.patterns,
    support: report.support,
    resistance: report.resistance,
    gaps: report.gaps,
  } : null;
  const recentMarkerFromIndex = Math.max(0, (report?.candles.length ?? 1) - 1 - 40);
  const allWarningMarkers = report && layerA
    ? buildBookWarningMarkers(layerA.patterns, report.candles, 0, warningDisplayMode)
    : [];
  const recentWarningMarkers = report && layerA
    ? buildBookWarningMarkers(layerA.patterns, report.candles, recentMarkerFromIndex, warningDisplayMode)
    : [];

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <Skeleton className="h-8 w-64 mb-6" />
        <Skeleton className="h-[500px] w-full" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
          <Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-40" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/" className="shrink-0 p-2 rounded-lg hover:bg-gray-800 transition-colors">
            <ArrowLeft className="w-5 h-5 text-gray-400" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="break-all text-xl font-bold text-white sm:text-2xl">{currentSymbol}</h1>
              {isStock && <span className="shrink-0 rounded bg-blue-500/20 px-2 py-0.5 text-xs text-blue-400">{t('Акция')}</span>}
              {isMetal && <span className="shrink-0 rounded bg-amber-500/20 px-2 py-0.5 text-xs text-amber-400">{t('Металл')}</span>}
            </div>
            {report && (
              <div className="text-sm text-gray-400">
                {t('Свечной анализ по С. Нисону')} · {t('только закрытые свечи')}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg bg-gray-900/60 p-1">
            {timeframes.map(tf => <button key={tf} type="button" onClick={() => setTimeframe(tf)} className={`rounded px-2 py-1 text-xs ${timeframe === tf ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400'}`}>{tf}</button>)}
          </div>
          <button onClick={() => void loadAnalysis({ force: true })}
            className="p-2 rounded-lg hover:bg-gray-800 transition-colors" title={t('Обновить')}>
            <RefreshCw className="w-4 h-4 text-gray-400" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {DEFAULT_SYMBOLS.map(s => (
          <Link key={s} to={`/analysis/${s}`}
            className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
              currentSymbol === s ? 'bg-amber-500/20 text-amber-400' : 'bg-gray-800/50 text-gray-400 hover:text-white'
            }`}>
            {s.replace('USDT', '')}
          </Link>
        ))}
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error} <button className="ml-2 underline" onClick={() => void loadAnalysis()}>{t('Повторить')}</button></div>}

      {report && (
        <>
          <div className="panel p-4 mb-4 flex flex-wrap items-center gap-6">
            <div>
              <div className="text-xs text-gray-400 mb-1">{t('Последняя цена')}</div>
              <div className="text-2xl font-bold font-mono text-white">${formatPrice(report.price)}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 mb-1">24h</div>
              <div className={`text-lg font-semibold flex items-center gap-1 ${report.change_24h >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {report.change_24h >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                {formatPercent(report.change_24h)}
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-400 mb-1">{t('Свечных формаций')}</div>
              <div className="text-lg font-semibold text-white">{layerA?.patterns.length ?? 0}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 mb-1">{t('Закрытых свечей')}</div>
              <div className="text-lg font-semibold text-white">{report.candles.length - 1}</div>
            </div>
            <div className="ml-auto text-xs text-gray-500">
              {t('Обновлено')}: {formatConfirmedTime(report.generated, timeframe)}
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-3 flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <span className="text-xs font-semibold tracking-wide text-sky-300">A · NISON CORE</span>
                <p className="mt-1 text-xs text-gray-500">{t('Геометрия, контекст, подтверждения, уровни и окна. Не торговые команды.')}</p>
              </div>
              <div className="flex flex-col gap-2 sm:items-end">
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('Тип книжных предупреждений')}>
                  <button
                    type="button"
                    aria-pressed={warningDisplayMode === 'reversal'}
                    onClick={() => setWarningDisplayMode('reversal')}
                    className={`min-h-11 rounded-md border px-3 text-xs ${warningDisplayMode === 'reversal' ? 'border-sky-400/50 bg-sky-500/10 text-sky-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                  >
                    {t('Только развороты')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={warningDisplayMode === 'all'}
                    onClick={() => setWarningDisplayMode('all')}
                    className={`min-h-11 rounded-md border px-3 text-xs ${warningDisplayMode === 'all' ? 'border-sky-400/50 bg-sky-500/10 text-sky-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                  >
                    {t('Все направленные')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('Область отображения книжных предупреждений')}>
                  <button
                    type="button"
                    aria-pressed={!showAllWarnings}
                    onClick={() => setShowAllWarnings(false)}
                    className={`min-h-11 rounded-md border px-3 text-xs ${!showAllWarnings ? 'border-sky-400/50 bg-sky-500/10 text-sky-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                  >
                    {t('Последние 40 баров')} ({recentWarningMarkers.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={showAllWarnings}
                    onClick={() => setShowAllWarnings(true)}
                    className={`min-h-11 rounded-md border px-3 text-xs ${showAllWarnings ? 'border-sky-400/50 bg-sky-500/10 text-sky-200' : 'border-gray-700 text-gray-400 hover:text-white'}`}
                  >
                    {t('Вся история')} ({allWarningMarkers.length})
                  </button>
                </div>
              </div>
            </div>
            <CandlestickChart
              candles={report.candles}
              patterns={layerA?.patterns ?? []}
              gaps={layerA?.gaps ?? []}
              markerFromIndex={showAllWarnings ? 0 : recentMarkerFromIndex}
              markerDisplayMode={warningDisplayMode}
            />
            <p className="mt-2 text-xs text-gray-500">
              {t('На графике')}: {showAllWarnings ? allWarningMarkers.length : recentWarningMarkers.length} {t('групп предупреждений')}; {t('в журнале сохранены все')} {layerA?.patterns.length ?? 0} {t('формирований')}.
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {t('Режим «Только развороты» скрывает модели продолжения и нейтральные наблюдения только на графике. Их подтверждения и полная история остаются в журнале ниже.')}
            </p>
            {!showStockFeatures && (layerA?.gaps.length ?? 0) > 0 && (
              <p className="mt-2 text-[11px] text-amber-400/80">
                {t('На непрерывном крипторынке фактических биржевых окон нет. Показанные формации с окном используют явно обозначенную адаптацию без гэпа.')}
              </p>
            )}
          </div>

          <div className="mb-4 rounded-lg border border-gray-800 bg-gray-900/30 p-3 text-xs leading-relaxed text-gray-400">
            <div className="mb-1 flex items-center gap-2 font-medium text-gray-300">
              <Shield className="h-4 w-4 text-amber-400" /> {t('Как читать график')}
            </div>
            <p>{t('Стрелка с буквой A — направленное книжное предупреждение после завершения или специфического подтверждения модели, а не вход в сделку. Cyan — бычий контекст, amber — медвежий. Однонаправленные модели одного бара объединяются; противоположные предупреждения не смешиваются. Торговые сценарии находятся только в отдельной панели слоя C.')}</p>
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="md:col-span-3">
              <span className="text-xs font-semibold tracking-wide text-sky-300">B · MARKET ANALYSIS</span>
              <p className="mt-1 text-xs text-gray-500">{t('SMA и объём — контекстные наблюдения. Они не меняют направление, статус или историю книжной модели.')}</p>
            </div>
            <div className="panel p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-400"><Activity className="h-4 w-4" /> SMA 10</h3>
              <div className="font-mono text-2xl text-white">{report.layers?.B.sma10 === null ? '—' : formatPrice(report.layers?.B.sma10 ?? report.sma10 ?? 0)}</div>
              <p className="mt-1 text-xs text-gray-500">{t('Краткосрочная средняя из главы о свечах и техническом анализе.')}</p>
            </div>
            <div className="panel p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-400"><Activity className="h-4 w-4" /> SMA 65</h3>
              <div className="font-mono text-2xl text-white">{report.layers?.B.sma65 === null ? '—' : formatPrice(report.layers?.B.sma65 ?? report.sma65 ?? 0)}</div>
              <p className="mt-1 text-xs text-gray-500">{t('Долгосрочный книжный ориентир; пересечение само по себе не является входом.')}</p>
            </div>
            <div className="panel p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-400"><BarChart2 className="h-4 w-4" /> {t('Объём последней закрытой свечи')}</h3>
              <div className="font-mono text-2xl text-white">{formatVolume(report.layers?.B.lastClosedVolume ?? report.candles[report.candles.length - 2]?.volume ?? 0)}</div>
              <p className="mt-1 text-xs text-gray-500">{t('Фактический контекст без проектного балла или универсального фильтра.')}</p>
            </div>
          </div>

          {report.layers?.C && <div className="mb-4"><TradingDecisionPanel decision={report.layers.C} /></div>}

          <div className="mb-4">
            <Collapsible
              storageKey={`patterns-layers-v2-${tfCanonical(timeframe)}-${currentSymbol}`}
              defaultOpen={false}
              icon={<BarChart2 className="w-5 h-5 text-amber-400" />}
              title={t('Свечные модели и подтверждения')}
              badge={<span className="text-xs text-gray-400">{layerA?.patterns.length ?? 0} · {t('вся доступная история')}</span>}
            >
              {(layerA?.patterns.length ?? 0) > 0
                ? <ConfirmedPatternsList patterns={layerA?.patterns ?? []} total={layerA?.patterns.length ?? 0} timeframe={timeframe} />
                : <p className="text-sm text-gray-500">{t('На доступной закрытой истории книжные модели не обнаружены.')}</p>}
            </Collapsible>
          </div>

          <div className="mb-4">
            <Collapsible
              storageKey={`zones-${tfCanonical(timeframe)}-${currentSymbol}`}
              defaultOpen={(layerA?.support.length ?? 0) + (layerA?.resistance.length ?? 0) > 0}
              icon={<Shield className="w-5 h-5 text-purple-400" />}
              title={t('Зоны поддержки и сопротивления')}
              badge={<span className="text-xs text-gray-400">{(layerA?.support.length ?? 0) + (layerA?.resistance.length ?? 0)}</span>}
            >
              <ZonesGrid report={report} />
            </Collapsible>
          </div>

          <div className="mb-4"><MultiTFZonesPanel rows={multiZones} activeTf={timeframe} /></div>
          <div className="mb-4"><BeyondCandlesticksPanel candles={report.candles.slice(0, -1)} /></div>

          <div className="rounded-lg border border-gray-800 bg-gray-900/30 p-3 text-xs leading-relaxed text-gray-500">
            <div className="mb-1 flex items-center gap-2 font-medium text-gray-400"><AlertTriangle className="h-4 w-4" /> {t('Границы формализации')}</div>
            <p>{t('Качественные книжные понятия не преобразуются в вероятность, рейтинг или торговую рекомендацию. Параметры Renko, Kagi и индекса разницы — настройки построения, а не универсальные числа Нисона. Анализ не учитывает будущие свечи и не заменяет самостоятельное торговое решение.')}</p>
          </div>
        </>
      )}
    </div>
  );
}

export default Analysis;
