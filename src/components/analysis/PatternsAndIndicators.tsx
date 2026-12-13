import type { PatternDTO } from '../../api/types';
import { Icon } from '../ui/Icon';
import { formatConfirmedTime } from '../../utils/format';
import { useI18n } from '../../i18n';
import { getPatternPresentation } from '../../utils/pattern_presentation';

/** Полный книжный список: и завершённые формации, и ожидание ценового подтверждения. */
export function ConfirmedPatternsList({ patterns, total, timeframe }: {
  patterns: PatternDTO[];
  total: number;
  timeframe?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="panel p-4 sm:p-6">
      <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white">
        <Icon name="candle" className="text-gray-400" /> {t('Книжные модели')}
        <span className="ml-2 text-xs font-normal text-gray-400">({total})</span>
      </h3>
      <p className="mb-4 text-xs leading-relaxed text-gray-400">
        {t('Слой A фиксирует книжную геометрию и подтверждение. Это журнал наблюдений, а не список команд на вход. Статус PARTIAL/UNVERIFIED относится к проверке спецификации, а не к вероятности прибыли.')}
      </p>
      <div className="space-y-3">
        {patterns.map((pattern, i) => {
          const directional = pattern.priceDirection ?? (pattern.type === 'neutral' ? null : pattern.type);
          const color = directional === 'bullish' ? 'cyan' : directional === 'bearish' ? 'amber' : 'gray';
          const presentation = getPatternPresentation(pattern.name);
          const ruleOrigin = pattern.ruleOrigin ?? presentation?.ruleOrigin ?? 'EXPERIMENTAL';
          const verification = pattern.verification ?? presentation?.classification.verification ?? 'UNVERIFIED';
          const confirmedAt = formatConfirmedTime(pattern.confirmedTime, timeframe);
          return (
            <div key={`${pattern.name}-${pattern.candleIndex}-${i}`}
              className={`rounded-lg border p-4 ${color === 'cyan' ? 'border-cyan-500/20 bg-cyan-500/5' : color === 'amber' ? 'border-amber-500/20 bg-amber-500/5' : 'border-gray-700/40 bg-gray-800/20'}`}>
              <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-2">
                  <span className={`text-lg ${color === 'cyan' ? 'text-cyan-300' : color === 'amber' ? 'text-amber-300' : 'text-gray-400'}`}>
                    {directional === 'bullish' ? '▲' : directional === 'bearish' ? '▼' : '◆'}
                  </span>
                  <div className="min-w-0">
                    <div className={`text-sm font-semibold ${color === 'cyan' ? 'text-cyan-300' : color === 'amber' ? 'text-amber-300' : 'text-gray-300'}`}>
                      {t(pattern.name)}
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      {confirmedAt ? <span className="inline-flex items-center gap-1"><Icon name="clock" /> {t('Подтверждён')}: {confirmedAt}</span> : t('Формация зафиксирована на закрытии своей последней свечи')}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 sm:justify-end">
                  <span
                    title={presentation?.classification.source}
                    className={`whitespace-nowrap rounded border px-2 py-1 text-[11px] ${ruleOrigin === 'BOOK_RULE' ? 'border-sky-500/25 text-sky-300' : ruleOrigin === 'PROJECT_HEURISTIC' ? 'border-amber-500/25 text-amber-300' : 'border-gray-600 text-gray-300'}`}
                  >
                    {ruleOrigin === 'BOOK_RULE' ? 'BOOK RULE' : ruleOrigin === 'PROJECT_HEURISTIC' ? 'PROJECT HEURISTIC' : 'EXPERIMENTAL'}
                  </span>
                  <span className="whitespace-nowrap rounded border border-gray-700 px-2 py-1 text-[11px] text-gray-400">
                    {verification}
                  </span>
                  <span className={`whitespace-nowrap rounded border px-2 py-1 text-xs ${pattern.confirmed ? 'border-green-500/20 bg-green-500/10 text-green-400' : 'border-amber-500/20 bg-amber-500/10 text-amber-400'}`}>
                    {pattern.confirmed ? t('✓ Формация завершена') : t('Ожидает подтверждения')}
                  </span>
                  {pattern.priceDirection && pattern.priceConfirmed === true && (
                    <span className={`whitespace-nowrap rounded border px-2 py-1 text-xs ${pattern.priceDirection === 'bullish' ? 'border-cyan-500/20 bg-cyan-500/10 text-cyan-300' : 'border-amber-500/20 bg-amber-500/10 text-amber-300'}`}>
                      {pattern.priceDirection === 'bullish' ? t('Бычье предупреждение') : t('Медвежье предупреждение')}
                    </span>
                  )}
                </div>
              </div>
              {pattern.story && (
                <div className="mt-2 flex items-start gap-1.5 border-t border-gray-800/50 pt-2 text-xs text-gray-400">
                  <Icon name="story" className="mt-0.5 text-gray-500" />
                  <span>{t(pattern.story)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
