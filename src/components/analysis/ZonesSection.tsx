import { Shield } from 'lucide-react';
import type { ZoneDTO } from '../../api/types';
import { formatConfirmedTime, formatPrice } from '../../utils/format';
import { useI18n } from '../../i18n';

const SIDE_STYLES = {
  support: { panel: 'border-green-500/20 bg-green-500/5', title: 'text-green-400', price: 'text-green-400', labelRu: 'поддержки', labelEn: 'support' },
  resistance: { panel: 'border-red-500/20 bg-red-500/5', title: 'text-red-400', price: 'text-red-400', labelRu: 'сопротивления', labelEn: 'resistance' },
} as const;

function ZoneList({ zones, side }: { zones: ZoneDTO[]; side: keyof typeof SIDE_STYLES }) {
  const { t, lang } = useI18n();
  const s = SIDE_STYLES[side];
  return (
    <div className={`rounded-xl border p-4 ${s.panel}`}>
      <h3 className={`mb-3 flex items-center gap-2 text-sm font-semibold ${s.title}`}>
        <Shield className="h-4 w-4" />
        {lang === 'en' ? `Book ${s.labelEn} zones (${zones.length})` : `Книжные зоны ${s.labelRu} (${zones.length})`}
      </h3>
      <div className="max-h-[36rem] space-y-3 overflow-y-auto pr-1">
        {zones.map((zone) => (
          <div key={`${zone.source}-${zone.formedAt}-${zone.low}-${zone.high}`} className="rounded-lg border border-gray-700/30 bg-gray-800/20 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className={`${s.price} font-mono text-base`}>
                {formatPrice(zone.low)}–{formatPrice(zone.high)}
              </span>
              <span className="text-xs text-gray-400">{zone.touches} {t('касаний')}</span>
            </div>
            <div className="space-y-1 text-xs text-gray-400">
              <div>{t('Источник')}: {t(zone.sourceLabel)}</div>
              <div>{t('Образована')}: {formatConfirmedTime(zone.formedAt, 'D')} · {t('доступна')}: {formatConfirmedTime(zone.availableAt, 'D')}</div>
              <div>
                {zone.brokenAt !== null
                  ? <>{t('Пробита закрытием')}: {formatConfirmedTime(zone.brokenAt, 'D')} · {t('полярность изменена')}</>
                  : t('Пробоя закрытием на доступной истории нет')}
              </div>
            </div>
          </div>
        ))}
        {!zones.length && <p className="text-sm text-gray-500">{t('Книжные источники уровней не обнаружены.')}</p>}
      </div>
    </div>
  );
}

export function ZonesGrid({ report }: { report: { support: ZoneDTO[]; resistance: ZoneDTO[] } }) {
  return <div className="grid grid-cols-1 gap-4 md:grid-cols-2"><ZoneList zones={report.support} side="support" /><ZoneList zones={report.resistance} side="resistance" /></div>;
}
