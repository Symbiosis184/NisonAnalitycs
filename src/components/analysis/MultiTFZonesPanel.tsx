import { Shield } from 'lucide-react';
import type { MultiTFZonesDTO, ZoneDTO } from '../../api/types';
import { formatPrice } from '../../utils/format';
import { Collapsible } from '../Collapsible';
import { useI18n } from '../../i18n';
import { tfCanonical } from '../../api/client';

const TF_LABEL: Record<string, [ru: string, en: string]> = {
  '15': ['15м', '15m'], '30': ['30м', '30m'], '60': ['1ч', '1h'], '1H': ['1ч', '1h'],
  '2H': ['2ч', '2h'], '4H': ['4ч', '4h'], D: ['1Д', '1D'], W: ['1Н', '1W'],
};
const sameTf = (a: string, b: string) => tfCanonical(a) === tfCanonical(b);

function ZoneBadges({ zones, side }: { zones: ZoneDTO[]; side: 'support' | 'resistance' }) {
  const { t } = useI18n();
  const color = side === 'support' ? 'border-green-500/30 text-green-400' : 'border-red-500/30 text-red-400';
  return (
    <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
      {zones.map(zone => (
        <span key={`${zone.source}-${zone.formedAt}-${zone.low}-${zone.high}`}
          title={`${t(zone.sourceLabel)} · ${zone.touches} ${t('касаний')}`}
          className={`rounded border bg-gray-800/40 px-1.5 py-0.5 font-mono ${color}`}>
          {formatPrice(zone.low)}–{formatPrice(zone.high)}
        </span>
      ))}
      {!zones.length && <span className="text-gray-600">—</span>}
    </div>
  );
}

export function MultiTFZonesPanel({ rows, activeTf }: { rows: MultiTFZonesDTO[]; activeTf: string }) {
  const { t, lang } = useI18n();
  if (!rows.length) return null;
  return (
    <Collapsible storageKey="multitf" icon={<Shield className="h-5 w-5 text-purple-400" />}
      title={t('Независимые книжные уровни по таймфреймам')}
      badge={<><span className="text-xs text-gray-400">{rows.length} {t('ТФ')}</span><span className="hidden text-[11px] text-gray-600 sm:inline">{t('без каскадного голосования')}</span></>}>
      <div className="rounded-lg border border-gray-700/50 bg-gray-800/40 p-3">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-gray-700/50 text-left text-gray-400">
              <th className="py-1 pr-3 font-medium">{t('ТФ')}</th>
              <th className="py-1 pr-3 font-medium">{t('Сопротивления ↑')}</th><th className="py-1 font-medium">{t('Поддержки ↓')}</th>
            </tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.timeframe} className="border-b border-gray-800/60 align-top">
                <td className="whitespace-nowrap py-2 pr-3">
                  <span className={`font-mono ${sameTf(r.timeframe, activeTf) ? 'font-bold text-amber-400' : 'text-gray-300'}`}>{(TF_LABEL[r.timeframe] ?? [r.timeframe, r.timeframe])[lang === 'en' ? 1 : 0]}</span>
                  {sameTf(r.timeframe, activeTf) && <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[11px] text-amber-400">{t('активный')}</span>}
                </td>
                <td className="py-2 pr-3"><ZoneBadges zones={r.resistance} side="resistance" /></td>
                <td className="py-2"><ZoneBadges zones={r.support} side="support" /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-gray-600">{t('Каждая граница взята из собственного книжного источника; таймфреймы не объединяются в оценку или торговое решение.')}</p>
      </div>
    </Collapsible>
  );
}
