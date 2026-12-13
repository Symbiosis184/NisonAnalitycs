import { useMemo, useState } from 'react';
import type { TradingDecisionLayerDTO } from '../../api/types';
import { useI18n } from '../../i18n';
import { formatConfirmedTime, formatPrice } from '../../utils/format';

const PAGE_SIZE = 12;
type Filter = 'all' | 'eligible' | 'pending' | 'notOpened';

function statusLabel(status: string, t: (value: string) => string): string {
  if (status === 'confirmed') return t('Подтверждён');
  if (status === 'pending') return t('Ожидает');
  if (status === 'invalidated') return t('Отменён');
  return t('Истёк');
}

export function TradingDecisionPanel({ decision }: { decision: TradingDecisionLayerDTO }) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const [showAll, setShowAll] = useState(false);
  const scenarios = decision.scenarios;
  const eligibleCount = scenarios.filter(item => item.eligible).length;
  const pendingCount = scenarios.filter(item => item.status === 'pending').length;

  const filtered = useMemo(() => {
    const rows = scenarios.filter(item => {
      if (filter === 'eligible') return item.eligible;
      if (filter === 'pending') return item.status === 'pending';
      if (filter === 'notOpened') return item.status !== 'pending' && !item.eligible;
      return true;
    });
    return [...rows].sort((a, b) =>
      (b.entryIndex ?? b.formationIndex) - (a.entryIndex ?? a.formationIndex) || a.id.localeCompare(b.id));
  }, [filter, scenarios]);
  const visible = showAll ? filtered : filtered.slice(0, PAGE_SIZE);
  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'all', label: `${t('Все')} (${scenarios.length})` },
    { id: 'eligible', label: `${t('Допущены')} (${eligibleCount})` },
    { id: 'pending', label: `${t('Ожидают')} (${pendingCount})` },
    { id: 'notOpened', label: t('Без входа') },
  ];

  return (
    <section className="panel p-4 sm:p-6" aria-labelledby="trading-decision-title">
      <div className="flex flex-col gap-3 border-b border-gray-800 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold tracking-wide text-sky-300">C · TRADING DECISION</span>
            <span className="rounded border border-amber-500/30 px-2 py-0.5 text-[11px] font-medium text-amber-300">EXPERIMENTAL</span>
          </div>
          <h3 id="trading-decision-title" className="text-lg font-semibold text-white">{t('Журнал торговых сценариев')}</h3>
        </div>
        <p className="max-w-xl text-xs leading-relaxed text-gray-400">
          {t('Направление наследуется от модели слоя A. Индикаторы не меняют его. Допущенный сценарий — исследовательский план, а не команда покупать или продавать.')}
        </p>
      </div>

      <div className="mt-4 grid gap-2 text-xs text-gray-400 sm:grid-cols-3">
        <p><span className="text-gray-500">{t('Вход')}:</span> {t('close фактического подтверждения')}</p>
        <p><span className="text-gray-500">{t('Стоп')}:</span> {t('фактическая граница формации')}</p>
        <p><span className="text-gray-500">{t('Издержки')}:</span> {(decision.costs.feeRate * 100).toLocaleString(locale)}% + {(decision.costs.slippageRate * 100).toLocaleString(locale)}%</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('Фильтр торговых сценариев')}>
        {filters.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => { setFilter(item.id); setShowAll(false); }}
            className={`min-h-11 rounded-md border px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              filter === item.id
                ? 'border-sky-400/50 bg-sky-500/10 text-sky-200'
                : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-sm text-gray-500">{t('В выбранном представлении нет сценариев. Полная история сканирования не изменена.')}</p>
      ) : (
        <div className="mt-4 divide-y divide-gray-800 border-y border-gray-800">
          {visible.map(item => (
            <article key={item.id} className="py-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-sm font-semibold ${item.direction === 'long' ? 'text-sky-300' : 'text-amber-300'}`}>
                      {item.direction === 'long' ? t('Лонг-сценарий') : t('Шорт-сценарий')}
                    </span>
                    <span className="text-sm text-gray-200">{t(item.pattern)}</span>
                    <span className="rounded border border-gray-700 px-1.5 py-0.5 text-[11px] text-gray-400">
                      {statusLabel(item.status, t)}
                    </span>
                    {item.eligible && <span className="text-[11px] font-medium text-sky-300">{t('ДОПУЩЕН ПОЛИТИКОЙ C')}</span>}
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {t('Формирование')}: {formatConfirmedTime(item.formationTime, undefined)}
                    {item.entryTime !== null && ` · ${t('Вход')}: ${formatConfirmedTime(item.entryTime, undefined)}`}
                  </p>
                </div>
                {item.entryPrice !== null && (
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-xs sm:grid-cols-4 lg:text-right">
                    <div><dt className="text-gray-500">{t('Вход')}</dt><dd className="text-gray-200">{formatPrice(item.entryPrice)}</dd></div>
                    <div><dt className="text-gray-500">{t('Стоп')}</dt><dd className="text-gray-200">{item.stopLoss === null ? '—' : formatPrice(item.stopLoss)}</dd></div>
                    <div><dt className="text-gray-500">{t('Цель')}</dt><dd className="text-gray-200">{item.target === null ? '—' : formatPrice(item.target)}</dd></div>
                    <div><dt className="text-gray-500">Net R:R</dt><dd className="text-gray-200">{item.netRr === null ? '—' : item.netRr.toFixed(2)}</dd></div>
                  </dl>
                )}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-gray-400">{t(item.reason)}</p>
            </article>
          ))}
        </div>
      )}

      {filtered.length > PAGE_SIZE && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-gray-500">
            {showAll
              ? `${t('Показана вся выборка')}: ${filtered.length}`
              : `${t('Показаны последние')} ${visible.length} ${t('из')} ${filtered.length}; ${t('это не ограничение генератора')}.`}
          </p>
          <button
            type="button"
            onClick={() => setShowAll(value => !value)}
            className="min-h-11 self-start rounded-md border border-gray-700 px-3 text-xs text-gray-300 hover:border-sky-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:self-auto"
          >
            {showAll ? t('Свернуть до последних 12') : t('Показать всю выборку')}
          </button>
        </div>
      )}
    </section>
  );
}
