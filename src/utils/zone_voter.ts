// Книжные поддержка и сопротивление без голосования, ATR-полос и баллов силы.
// Источники не смешиваются: каждая запись сохраняет собственную геометрию,
// время доступности, первый пробой закрытием и смену полярности.

import { isLongBodyRelative, type Candle } from './candle';
import type { ZoneDTO } from '../api/types';
import { detectGaps } from './gaps';
import { getPatternId, type PatternId } from './pattern_ids';
import type { PatternCandidate } from './pattern_scanner';

export type ZoneMarket = 'stock' | 'crypto';
export type Zone = ZoneDTO;

export interface CompletedPatternForZone {
  name: string;
  candleIndex: number;
  confirmed: boolean;
  confirmationIndex?: number | null;
}

interface ZoneSeed {
  low: number;
  high: number;
  role: 'support' | 'resistance';
  source: ZoneDTO['source'];
  sourceLabel: string;
  formedAt: number;
  availableAt: number;
  startCheckIndex: number;
}

const PATTERN_ZONE_IDS: ReadonlySet<PatternId> = new Set([
  'HAMMER', 'IMPERFECT_HAMMER', 'INVERTED_HAMMER', 'HANGING_MAN', 'SHOOTING_STAR',
  'BULLISH_ENGULFING', 'BEARISH_ENGULFING', 'DARK_CLOUD_COVER', 'PIERCING_PATTERN',
  'BULL_HARAMI', 'BEAR_HARAMI', 'BULL_HARAMI_CROSS', 'BEAR_HARAMI_CROSS',
  'MORNING_STAR', 'EVENING_STAR', 'MORNING_DOJI_STAR', 'EVENING_DOJI_STAR',
]);

function materialize(candles: Candle[], seed: ZoneSeed): Zone {
  let brokenAt: number | null = null;
  let touches = 0;
  let lastTouch: number | undefined;

  for (let i = Math.max(0, seed.startCheckIndex); i < candles.length; i++) {
    const candle = candles[i];
    const broken = seed.role === 'support'
      ? candle.close < seed.low
      : candle.close > seed.high;
    if (broken) {
      brokenAt = candle.time;
      break;
    }
    const intersects = candle.low <= seed.high && candle.high >= seed.low;
    if (intersects) {
      touches += 1;
      lastTouch = candle.time;
    }
  }

  const role = brokenAt === null
    ? seed.role
    : seed.role === 'support' ? 'resistance' : 'support';
  return {
    level: (seed.low + seed.high) / 2,
    low: seed.low,
    high: seed.high,
    source: brokenAt !== null && seed.source === 'swing' ? 'polarity' : seed.source,
    sourceLabel: brokenAt === null
      ? seed.sourceLabel
      : `${seed.sourceLabel}; закрытие за дальней границей изменило полярность`,
    initialRole: seed.role,
    role,
    formedAt: seed.formedAt,
    availableAt: seed.availableAt,
    brokenAt,
    touches,
    ...(lastTouch !== undefined ? { lastTouch } : {}),
  };
}

export class BookZones {
  static collect(
    candles: Candle[],
    market: ZoneMarket,
    patternCandidates: readonly PatternCandidate[] = [],
    completedPatterns: readonly CompletedPatternForZone[] = [],
  ): { support: Zone[]; resistance: Zone[] } {
    const seeds: ZoneSeed[] = [];

    // Прежние локальные вершины и основания. Минимальное определение экстремума —
    // строгое сравнение с двумя соседями; уровень доступен после закрытия справа.
    for (let i = 1; i < candles.length - 1; i++) {
      const previous = candles[i - 1];
      const candle = candles[i];
      const next = candles[i + 1];
      if (candle.high > previous.high && candle.high > next.high) {
        seeds.push({
          low: candle.high, high: candle.high, role: 'resistance', source: 'swing',
          sourceLabel: 'прежняя локальная вершина (ЯС, гл. 11)',
          formedAt: candle.time, availableAt: next.time, startCheckIndex: i + 2,
        });
      }
      if (candle.low < previous.low && candle.low < next.low) {
        seeds.push({
          low: candle.low, high: candle.low, role: 'support', source: 'swing',
          sourceLabel: 'прежнее локальное основание (ЯС, гл. 11)',
          formedAt: candle.time, availableAt: next.time, startCheckIndex: i + 2,
        });
      }
    }

    // Длинные тела: белое — [минимум … середина тела], чёрное — зеркально.
    for (let i = 1; i < candles.length; i++) {
      const candle = candles[i];
      if (!isLongBodyRelative(candle, candles.slice(0, i))) continue;
      const bullish = candle.isBullish;
      seeds.push({
        low: bullish ? candle.low : candle.bodyMid,
        high: bullish ? candle.bodyMid : candle.high,
        role: bullish ? 'support' : 'resistance',
        source: 'long-body',
        sourceLabel: bullish
          ? 'длинное белое тело: от середины тела до основания свечи (ЗГ, гл. 2)'
          : 'длинное чёрное тело: от середины тела до вершины свечи (ЗГ, гл. 2)',
        formedAt: candle.time, availableAt: candle.time, startCheckIndex: i + 1,
      });
    }

    // Дожи на локальном экстремуме: дальняя граница — конец соответствующей тени.
    for (let i = 1; i < candles.length - 1; i++) {
      const candle = candles[i];
      if (!candle.isDoji) continue;
      const previous = candles[i - 1];
      const next = candles[i + 1];
      if (candle.high > previous.high && candle.high > next.high) {
        seeds.push({
          low: candle.bodyMid, high: candle.high, role: 'resistance', source: 'doji',
          sourceLabel: 'дожи на вершине: от тела до максимума (ЯС, гл. 8; ЗГ, гл. 2)',
          formedAt: candle.time, availableAt: next.time, startCheckIndex: i + 2,
        });
      }
      if (candle.low < previous.low && candle.low < next.low) {
        seeds.push({
          low: candle.low, high: candle.bodyMid, role: 'support', source: 'doji',
          sourceLabel: 'дожи в основании: от минимума до тела (ЯС, гл. 8)',
          formedAt: candle.time, availableAt: next.time, startCheckIndex: i + 2,
        });
      }
    }

    // Окна — только фактический разрыв диапазонов на рынке с торговыми сессиями.
    for (const gap of detectGaps(candles, market)) {
      const gapIndex = candles.findIndex(candle => candle.time === gap.time);
      if (gapIndex < 0) continue;
      const up = gap.direction === 'up';
      seeds.push({
        low: gap.bottom, high: gap.top, role: up ? 'support' : 'resistance', source: 'window',
        sourceLabel: up ? 'окно вверх → поддержка (ЯС, гл. 7)' : 'окно вниз → сопротивление (ЯС, гл. 7)',
        formedAt: gap.time, availableAt: gap.time, startCheckIndex: gapIndex + 1,
      });
    }

    // Диапазон направленной модели доступен только после её книжного
    // завершения; ожидающая обязательного подтверждения формация зону не создаёт.
    for (const candidate of patternCandidates) {
      const id = getPatternId(candidate.name);
      if (!id || !PATTERN_ZONE_IDS.has(id) || candidate.direction === 'neutral') continue;
      const completion = completedPatterns.find(pattern =>
        pattern.confirmed && pattern.candleIndex === candidate.patternEndIdx &&
        getPatternId(pattern.name) === id);
      if (!completion) continue;
      const formedAt = candles[candidate.patternEndIdx]?.time;
      const availableIndex = completion.confirmationIndex ?? candidate.patternEndIdx;
      const availableAt = candles[availableIndex]?.time;
      if (formedAt === undefined || availableAt === undefined || availableIndex < candidate.patternEndIdx ||
        !(candidate.patternHigh > candidate.patternLow)) continue;
      const support = candidate.direction === 'long';
      seeds.push({
        low: candidate.patternLow, high: candidate.patternHigh,
        role: support ? 'support' : 'resistance', source: 'pattern',
        sourceLabel: `диапазон модели ${candidate.name} (ЗГ, гл. 3)`,
        formedAt, availableAt, startCheckIndex: availableIndex + 1,
      });
    }

    const unique = new Map<string, Zone>();
    for (const seed of seeds) {
      if (!(Number.isFinite(seed.low) && Number.isFinite(seed.high) && seed.high >= seed.low)) continue;
      const key = [seed.source, seed.formedAt, seed.low, seed.high, seed.role].join(':');
      if (!unique.has(key)) unique.set(key, materialize(candles, seed));
    }
    const zones = [...unique.values()].sort((a, b) =>
      b.formedAt - a.formedAt || a.low - b.low || a.source.localeCompare(b.source));
    return {
      support: zones.filter(zone => zone.role === 'support'),
      resistance: zones.filter(zone => zone.role === 'resistance'),
    };
  }
}
