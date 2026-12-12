// Zone Voter — книжные ориентиры S/R плюс явно числовые эвристики проекта.
// Свинги, полярность, длинные тела и окна связаны с книгами; допуски, ATR-ширина,
// круглые числа, лимиты и баллы являются настройками реализации, а не цитатами.
// Ключевые принципы:
// 1. Уровни - это ЗОНЫ, а не точные цены
// 2. Количество касаний определяет силу
// 3. Объём подтверждает значимость
// 4. Полярность: пробитое сопротивление становится поддержкой
// 5. Кластеризация близких уровней
// 6. Уровни Фибоначчи (гл. 12)

import { Candle } from './candle';
import { sma } from './indicators';
import {
  findSwings, addLevelToMap, dedupeZones, firstOwnBreakIndex,
  type BookBandGeom, type BookBandRole, type ZoneClusterData, type ZoneSource,
} from './levels';
import { detectGaps } from './gaps';
import { getPatternId, type PatternId } from './pattern_ids';
import type { PatternCandidate } from './pattern_scanner';

export type ZoneMarket = 'stock' | 'crypto';

/**
 * Геометрия книжных зон: [lo … hi] вокруг level=середина, halfWidth=половина ширины.
 * Используется источниками с явной книжной геометрией (long-body, window).
 */
type BookBand = BookBandGeom;

/** Полоса зоны как [level ± halfWidth] с ролью по умолчанию 'support'. */
function bandOf(b: { level: number; halfWidth: number; role?: BookBandRole }): BookBand {
  return { lo: b.level - b.halfWidth, hi: b.level + b.halfWidth, role: b.role ?? 'support' };
}

/**
 * Источники с ЯВНОЙ книжной геометрией полосы (ЗГ гл. 2 — длинные тела,
 * ЗГ гл. 3 / ЯС гл. 7 — окна). Для них halfWidth НЕ расширяется ATR-полосой
 * проекта (см. mapToZones) и применяется инвалидация по закрытию за дальней
 * границей (см. closedBeyondFarEdge).
 */
const BOOK_GEOMETRY_SOURCES: ReadonlySet<ZoneSource> = new Set(['long-body', 'window', 'doji', 'pattern']);

const PATTERN_ZONE_IDS: ReadonlySet<PatternId> = new Set([
  'HAMMER', 'IMPERFECT_HAMMER', 'INVERTED_HAMMER', 'HANGING_MAN', 'SHOOTING_STAR',
  'BULLISH_ENGULFING', 'BEARISH_ENGULFING', 'DARK_CLOUD_COVER', 'PIERCING_PATTERN',
  'BULL_HARAMI', 'BEAR_HARAMI', 'BULL_HARAMI_CROSS', 'BEAR_HARAMI_CROSS',
  'MORNING_STAR', 'EVENING_STAR', 'MORNING_DOJI_STAR', 'EVENING_DOJI_STAR',
]);

/** Есть ли у кластера источник с книжной геометрией. */
function hasBookGeometry(data: ZoneClusterData): boolean {
  return (data.sources ?? []).some((s) => BOOK_GEOMETRY_SOURCES.has(s));
}

/**
 * Бинарная отметка strong — операционализация проекта, а не порог Нисона.
 * Учитываются все названные им факторы: время существования, повторные неуспешные
 * проверки и объём на них. Средний относительный объём касания >= 1 означает,
 * что проверки проходили не на пониженном относительно lookback объёме.
 */
function strongByBookFactors(
  zone: { touches: number; formedAt: number; touchVolume?: number },
  lastTime: number,
): boolean {
  const repeatedTests = zone.touches >= 2;
  const hasDuration = lastTime > zone.formedAt;
  const volumeConfirmed = repeatedTests && (zone.touchVolume ?? 0) >= zone.touches;
  return hasDuration && repeatedTests && volumeConfirmed;
}

/** Относительная длина тела к предшествующим свечам, а не обязательные 3×. */
function isLongBodyAt(candles: Candle[], index: number): boolean {
  const candle = candles[index];
  if (!candle || candle.body <= 0 || candle.totalRange <= 0) return false;
  if (candle.body <= candle.totalRange * 0.45) return false;
  const bodies = candles
    .slice(Math.max(0, index - 20), index)
    .map(c => c.body)
    .filter(body => body > 0)
    .sort((a, b) => a - b);
  if (bodies.length < 3) return true;
  const median = bodies[Math.floor(bodies.length / 2)];
  return candle.body >= median * 1.5;
}

/**
 * Инвалидация книжной зоны по ЗАКРЫТИЮ (ЗГ гл. 2): «прорывы этих зон поддержки
 * могут происходить неоднократно в течение сессии, но пока цены закрытия
 * держатся выше поддержки, она остается в силе». То есть зона жива, пока нет
 * закрытия за ДАЛЬНЕЙ границей полосы: поддержка пробивается закрытием ниже
 * нижней границы, сопротивление — закрытием выше верхней.
 * Настройка проекта: порог breakPct (книга числового порога не задаёт).
 */
function closedBeyondFarEdge(
  candles: Candle[],
  fromIdx: number,
  band: BookBand,
  role: 'support' | 'resistance',
  breakPct: number,
): boolean {
  for (let i = Math.max(0, fromIdx); i < candles.length; i++) {
    const c = candles[i];
    if (role === 'support' && c.close < band.lo * (1 - breakPct)) return true;
    if (role === 'resistance' && c.close > band.hi * (1 + breakPct)) return true;
  }
  return false;
}

/** Wilder ATR (последнее значение) по закрытым свечам; 0 при нехватке данных. */
function atrWilder(candles: Candle[], period = 14): number {
  if (candles.length <= period) return 0;
  let atr = 0;
  for (let i = 1; i <= period; i++) {
    const c = candles[i], p = candles[i - 1];
    atr += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  atr /= period;
  for (let i = period + 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
    atr = (atr * (period - 1) + tr) / period;
  }
  return atr;
}

export interface Zone {
  level: number;
  votes: number;
  strong: boolean;
  reasons: string[];
  /** Независимые книжные/проектные источники; один источник даёт один голос. */
  sources: ZoneSource[];
  touches: number;
  lastTouch?: number;
  /**
   * Ширина ЗОНЫ (по Нисону уровень — это зона, а не линия): ±halfWidth вокруг level.
   * Для источников с явной книжной геометрией (long-body, window) halfWidth равна
   * половине высоты книги-полосы и НЕ расширяется ATR-допуском проекта (см. задачу 5).
   * Для остальных источников halfWidth = max(толеранс ТФ × level, 0.25×ATR(14))
   * с потолком 2×ATR — это проектная эвристика, в книгах такого числа нет.
   */
  halfWidth: number;
  /** Время исходного экстремума/свечи, образовавшей зону. */
  formedAt: number;
  /** Время подтверждения, после которого зона доступна для ретестов. */
  availableAt?: number;
  /**
   * ЗАДАЧА 9 (ЯС гл. 11): суммарный относительный объём баров-касаний
   * (v/avgVolume lookback, потолок 5×). Принцип книжный («объемы торгов во
   * время попыток пробоя» влияют на значимость), КОНКРЕТНАЯ ФОРМУЛА —
   * настройка проекта, не из книг. Используется в тай-брейке significance.
   */
  touchVolume?: number;
  /**
   * Внутреннее поле: явная книжная полоса [lo … hi] с ролью (long-body/window).
   * Используется для маршрутизации по пробитию/полярности в collect().
   */
  bookBand?: BookBandGeom & { startCheckIndex?: number };
  /**
   * Внутреннее поле: индекс бара ПЕРВОГО СОБСТВЕННОГО закрытия одной из
   * исходных полос за её дальней границей (вычисляется в dedupeZones при
   * слиянии перекрывающихся книжных полос). routeBookZones использует его
   * вместо os+1 более поздней полосы / расширенной границы кластера.
   */
  bandBreakIndex?: number;
}

/** Ключ временнóго масштаба для кэша результатов collect (см. timeframeKey). */
export type TimeframeKey = 'scalp' | 'intraday' | 'swing' | 'position';

/**
 * Группировка интервалов Bybit по временнóму масштабу.
 * ИСПРАВЛЕНО: правильная иерархия проверки — месячные/недельные проверяются ДО минутных,
 * чтобы '1M' (месяц) не попадал в 'scalp'.
 */
export function timeframeKey(tf: string): TimeframeKey {
  const raw = tf.trim();
  const upper = raw.toUpperCase();

  // 1. POSITION: Месячные и Недельные ТФ (Макро-масштаб)
  // Проверяем ДО скальп-логики, чтобы '1M' (месяц) не попал в 'scalp'
  if (/^([123]?MO?|M|W|1W)$/i.test(upper)) return 'position';

  // 2. SWING: Дневные ТФ (Классический масштаб)
  if (/^(D|1D)$/i.test(upper)) return 'swing';

  // 3. INTRADAY: Часовые и 30-минутные ТФ
  if (/^(30|60|120|240)(M|MIN)?$/i.test(upper)) return 'intraday';
  if (/^[124]H$/i.test(upper)) return 'intraday';
  if (['60', '1H', '2H', '4H'].includes(upper)) return 'intraday';

  // 4. SCALP: Минутные ТФ (1м, 3м, 5м, 15м)
  if (/^(1|3|5|15)(M|MIN)?$/i.test(upper)) return 'scalp';
  if (['1', '3', '5', '15'].includes(raw)) return 'scalp';

  // Fallback: безопасное отнесение к макро-масштабу
  console.warn(`[Nison Engine] Неизвестный таймфрейм "${tf}". Применен fallback: position.`);
  return 'position';
}

interface ZoneParams {
  tolerance: number;
  breakPct: number;
  lookback: number;
  /** Глубина окна свинг-детектора (±span свечей): на грубее ТФ — крупнее экстремумы */
  swingSpan: number;
  /**
   * Дожи как книжный источник зон включён по умолчанию (ЯС гл. 8,
   * рис. 8.17–8.18; ЗГ гл. 2, рис. 2.37). Фильтр значимого контекста и
   * операционализация полосы остаются проектными правилами.
   */
  dojiZones?: boolean;
}

// Книжный уровень не истекает по числу баров. Используем всю переданную
// закрытую историю; внешний лимит загрузки остаётся отдельным техническим ограничением.
const FULL_AVAILABLE_HISTORY = Number.MAX_SAFE_INTEGER;

const ZONE_PARAMS: Record<TimeframeKey, ZoneParams> = {
  scalp:    { tolerance: 0.002, breakPct: 0.002, lookback: FULL_AVAILABLE_HISTORY, swingSpan: 2, dojiZones: true },
  intraday: { tolerance: 0.003, breakPct: 0.003, lookback: FULL_AVAILABLE_HISTORY, swingSpan: 3, dojiZones: true },
  swing:    { tolerance: 0.005, breakPct: 0.003, lookback: FULL_AVAILABLE_HISTORY, swingSpan: 3, dojiZones: true },
  position: { tolerance: 0.008, breakPct: 0.004, lookback: FULL_AVAILABLE_HISTORY, swingSpan: 4, dojiZones: true },
};

export class ZoneVoter {
  // Толеранс по умолчанию (дневной ТФ, историческая совместимость)
  private static readonly CLUSTER_TOLERANCE = 0.005;

  // Confluence помогает отобрать зону, но сам по себе не делает её strong.
  private static readonly CONFLUENCE_MIN_VOTES = 3;

  // FIX ТФ-канона: значимых зон не больше MAX_ZONES_PER_SIDE с каждой стороны
  private static readonly MAX_ZONES_PER_SIDE = 8;

  /** Кэш зависит от цены, масштаба и содержимого истории, не только от её длины. */
  private static collectCache = new Map<string, { support: Zone[]; resistance: Zone[] }>();
  private static readonly CACHE_MAX_SIZE = 10;

  private static historyFingerprint(candles: Candle[]): string {
    let hash = 2166136261;
    const mix = (value: number) => {
      hash ^= Math.round((Number.isFinite(value) ? value : 0) * 1e6);
      hash = Math.imul(hash, 16777619);
    };
    for (const candle of candles) {
      mix(candle.time);
      mix(candle.open);
      mix(candle.high);
      mix(candle.low);
      mix(candle.close);
      mix(candle.volume);
    }
    return (hash >>> 0).toString(36);
  }

  /**
   * Сбор всех зон с голосованием.
   * FIX: добавлена мемоизация для производительности.
   */
  static collect(
    price: number,
    candles: Candle[],
    tfKey: TimeframeKey = 'swing',
    market: ZoneMarket = 'crypto',
    overrides?: Partial<ZoneParams>,
    patternCandidates: readonly PatternCandidate[] = [],
  ): { support: Zone[]; resistance: Zone[] } {
    const lastCandle = candles[candles.length - 1];
    const cacheKey = [
      price,
      tfKey,
      market,
      candles.length,
      JSON.stringify(overrides ?? {}),
      patternCandidates.map(p => `${p.name}:${p.patternStartIdx}:${p.patternEndIdx}`).join('|'),
      this.historyFingerprint(candles),
    ].join('_');
    const cached = this.collectCache.get(cacheKey);
    if (cached) return cached;

    const params = { ...ZONE_PARAMS[tfKey], ...(overrides ?? {}) };
    const supMap = new Map<number, ZoneClusterData>();
    const resMap = new Map<number, ZoneClusterData>();

    // Ширина зоны привязана к волатильности ТФ (ATR). Вычисляется ДО источников,
    // чтобы свинг-зоны (addTouchBasedLevels) использовали ту же проекную ATR-полосу,
    // что и финальная карта halfWidth в mapToZones (задача 5).
    const atrWindow = candles.length > 74 ? candles.slice(-60) : candles;
    const atrVal = atrWilder(atrWindow, 14);
    const zoneHalfWidth = (level: number) => {
      const base = Math.max(params.tolerance * level, atrVal * 0.25);
      return atrVal > 0 ? Math.min(base, atrVal * 2) : base;
    };

    // 1. Касательная классификация: уровень + число касаний ценой после его образования
    this.addTouchBasedLevels(price, candles, supMap, resMap, params, zoneHalfWidth);

    // 2. Полярность: пробитые уровни меняют роль
    this.addPolarityLevels(price, candles, supMap, resMap, params);

    // 3. Скользящие средние как динамические уровни
    this.addMALevels(price, candles, supMap, resMap, params.tolerance);

    // 4. Объёмные климасы (главы 15)
    this.addVolumeClimaxLevels(candles, supMap, resMap, params.tolerance);

    // 5. Длинное тело — одна зона [середина … основание/вершина свечи] (ЗГ гл. 2)
    this.addLongBodyLevels(candles, supMap, resMap, params);

    // 6. Психологические круглые числа
    this.addRoundNumbers(price, supMap, resMap, params.tolerance, lastCandle?.time ?? 0);

    // 7. Уровни Фибоначчи (гл. 12)
    this.addFibonacciLevels(candles, supMap, resMap, params);

    // 8. Нисон: окно — будущая зона поддержки/сопротивления. Сохраняем его
    // фактические границы; закрытие за дальней границей отменяет сценарий.
    this.addWindowLevels(candles, supMap, resMap, params.tolerance, market, params.breakPct);

    // 9. Дожи как зоны S/R вблизи значимых вершин/оснований
    // (ЯС гл. 8, рис. 8.17–8.18; ЗГ гл. 2, рис. 2.37).
    if (params.dojiZones) {
      this.addDojiLevels(candles, supMap, resMap, params, atrVal);
    }

    // 10. Зоны, заданные завершёнными свечными моделями (ЗГ гл. 3).
    this.addPatternLevels(candles, supMap, resMap, params, patternCandidates);

    // NOTE: финальная транзитивная дедупликация перенесена ниже — она
    // применяется только к НЕкнижным зонам (книжные маршрутизируются до неё;
    // см. комментарий «ВАЖНО (регрессия окно вниз)»).

    // FIX: значимость определяется в первую очередь votes (независимые источники),
    // затем touches (касания), затем расстояние до цены.
    // По ЯС гл. 11: "Чем больше технических индикаторов сходятся в одной зоне,
    // тем выше вероятность того, что эта зона окажется значимой".
    // ЗАДАЧА 9 (ЯС гл. 11): «значимость … зависит от того, как долго она
    // остается в силе, сколько раз рынок безуспешно пытается ее пробить и
    // каковы объемы торгов во время этих попыток». Принцип книжный; порядок
    // тай-брейков и формулы (touchVolume, возраст зоны) — проектные, не из книг.
    const lastTime = lastCandle?.time ?? 0;
    const significance = (a: Zone, b: Zone) =>
      (b.votes - a.votes) || (b.touches - a.touches) ||
      ((b.touchVolume ?? 0) - (a.touchVolume ?? 0)) ||
      // возраст зоны: старше (меньше formedAt) — значимее (ЯС гл. 11, «как долго
      // она остается в силе»; конкретное место в тай-брейке — проектное решение)
      (a.formedAt - b.formedAt) ||
      Math.abs(a.level - price) - Math.abs(b.level - price);

    // Существование книжной зоны, число реальных ретестов и её сила — разные
    // состояния. На D/W одиночный книжный источник не исчезает лишь потому,
    // что после образования ещё не было касания. Более строгий intraday/scalp
    // отбор сохраняет прежнее требование двух ретестов либо confluence.
    const minTouches = tfKey === 'intraday' || tfKey === 'scalp' ? 2 : 1;
    const hasIndependentBookOrigin = (z: Zone) =>
      z.sources.some(source => source !== 'swing' && source !== 'polarity');
    const significant = (z: Zone) =>
      z.sources.includes('window') || z.sources.includes('swing') ||
      z.touches >= minTouches || z.votes >= this.CONFLUENCE_MIN_VOTES ||
      (minTouches === 1 && hasIndependentBookOrigin(z));

    const lastClose = lastCandle?.close ?? price;

    // ЗАДАЧА 2/3: книжные полосы (long-body/window) маршрутизируются по СВОЕЙ
    // роли и статусу пробоя по закрытию, а не по позиции live-цены относительно
    // средней линии. Не пробитые → в свою корзину; пробитые → НЕ удаляются, а
    // передаются в ПОЛЯРНЫЙ МЕХАНИЗМ (ЯС гл. 11: «прежняя поддержка становится
    // сопротивлением и наоборот») — строго та же хронология «пробой по закрытию
    // → возврат → удержание», что и в addPolarityLevels для свингов (образцовая).
    // ВАЖНО (регрессия «окно вниз — сопротивление»): маршрутизация книжных
    // полос и их связанное подавление выполняются НАД НЕДЕДУПЛИЦИРОВАННЫМИ
    // картами. dedupeZones транзитивно сливает перекрывающиеся по диапазону
    // зоны (даже при несовпадении ролей) и берёт роль первой полосы, из-за
    // чего живое окно вниз [100.5…102] поглощалось более ранней полосой
    // поддержки (bbi=0) и пропадало из сопротивления. Поэтому:
    //  1) сырые книжные карты копируются до dedupeZones;
    //  2) дедупликация источников выполняется в routeBookZones (там же, где
    //     раньше работал пост-фильтр dedupeFlipped) с корректными
    //     bandBreakIndex каждой исходной полосы;
    //  3) финальная транзитивная дедупликация применяется только к
    //     НЕкнижным зонам.
    const supMapBook = new Map<number, ZoneClusterData>();
    for (const [k, v] of supMap.entries()) {
      supMapBook.set(k, { ...v, reasons: [...v.reasons], sources: [...(v.sources ?? [])] });
    }
    const resMapBook = new Map<number, ZoneClusterData>();
    for (const [k, v] of resMap.entries()) {
      resMapBook.set(k, { ...v, reasons: [...v.reasons], sources: [...(v.sources ?? [])] });
    }

    // Финальная транзитивная дедупликация (только некнижные зоны — см. выше).
    // candles/breakPct передаются, чтобы при слиянии перекрывающихся книжных
    // полос вычислялся bandBreakIndex — индекс ПЕРВОГО СОБСТВЕННОГО закрытия
    // одной из исходных полос за её дальней границей (а не os+1 относительно
    // расширенной границы кластера).
    dedupeZones(supMap, params.tolerance, candles, params.breakPct);
    dedupeZones(resMap, params.tolerance, candles, params.breakPct);

    const bookSupRaw = this.mapToZones(supMapBook, zoneHalfWidth, candles, true);
    const bookResRaw = this.mapToZones(resMapBook, zoneHalfWidth, candles, true);
    const nonBookSup = this.mapToZones(supMap, zoneHalfWidth, candles, false);
    const nonBookRes = this.mapToZones(resMap, zoneHalfWidth, candles, false);

    // Связанный пробой (задача 2): если одна книжная полоса накрывает дальнюю
    // границу другой и её СОБСТВЕННОЕ подтверждённое закрытие за границу
    // случилось раньше — это один и тот же пробой уровня, а не независимые
    // зоны. Поздняя полоса (например, короткая long-body-полоса баров 51–52,
    // чей bandBreakIndex лежит ПОСЛЕ раннего связанного закрытия bar 46) не
    // должна появляться отдельной зоной ни в одной корзине: иначе в
    // сопротивлении возникают дубли (уровни 100.15 и 100.29 вместо одного).
    // Индекс берётся из bandBreakIndex (первое СОБСТВЕННОЕ закрытие за своей
    // дальней границей, bar 46), а не из os+1 более поздней полосы.
    const ownBreakIdx = (z: Zone): number => {
      if (!z.bookBand) return -1;
      if (z.bandBreakIndex !== undefined && z.bandBreakIndex >= 0) return z.bandBreakIndex;
      const { startCheckIndex, ...band } = z.bookBand;
      return firstOwnBreakIndex(candles, [band], startCheckIndex ?? 0, params.breakPct);
    };
    const coveredByEarlierBand = (z: Zone): boolean => {
      if (!z.bookBand) return false;
      // Индекс первого СОБСТВЕННОГО закрытия z за её дальней границей. Для
      // слитых кластеров это bandBreakIndex — индекс ПЕРВОГО собственного
      // закрытия одной из исходных полос за СВОЕЙ дальней границей (bar 46),
      // а не os+1 более поздней полосы и не расширенная граница кластера.
      let zi = -1;
      if (z.bandBreakIndex !== undefined && z.bandBreakIndex >= 0) zi = z.bandBreakIndex;
      else {
        const { startCheckIndex, ...band } = z.bookBand;
        zi = firstOwnBreakIndex(candles, [band], startCheckIndex ?? 0, params.breakPct);
      }
      if (zi < 0) return false;
      // Подавление допускается только внутри ОДНОЙ корзины (support/role).
      // Полоса противоположной роли с более ранним собственным закрытием —
      // это ДРУГОЙ факт пробоя (например, окно вниз [100.5…102] пробито
      // вверх bar'ом 23, а long-body полоса поддержки пробита вниз позже):
      // живая зона окна не должна удаляться из своей корзины из-за чужой
      // полосы противоположного направления.
      const allBook = z.bookBand.role === 'support' ? bookSupRaw : bookResRaw;
      let dominated = false;
      allBook.forEach((o) => {
        if (o === z || !o.bookBand) return;
        // Подавлять можно только ПОЛНОСТЬЮ накрытую полосу: если дальняя
        // граница z лежит ВНЕ чужой полосы, закрытие за неё — самостоятельный
        // факт пробоя именно z (ЗГ гл. 2), а не связанное событие. Иначе
        // живая зона (например, окно [100…102] с close=98 над его lo)
        // ошибочно удалялась бы из корзины.
        const covers =
          o.bookBand.lo <= z.bookBand!.lo + 1e-9 && o.bookBand.hi >= z.bookBand!.hi - 1e-9;
        if (!covers) return;
        const oi = ownBreakIdx(o);
        if (oi < 0 || oi > zi) return;
        if (oi < zi) dominated = true;
        // Тай-брейк при ОДНОМ связанном закрытии (один и тот же пробой уровня,
        // напр. обе long-body полосы bar 46): остаётся более ранняя/широкая
        // полоса — именно она несёт полярность, дубликаты подавляются.
        else if (
          o.formedAt < z.formedAt ||
          (o.formedAt === z.formedAt &&
            (o.bookBand.hi - o.bookBand.lo) > (z.bookBand!.hi - z.bookBand!.lo))
        ) dominated = true;
      });
      return dominated;
    };
    const dedupeLinked = (zones: Zone[]): Zone[] => zones.filter((z) => !coveredByEarlierBand(z));

    const bookSup = dedupeLinked(bookSupRaw);
    const bookRes = dedupeLinked(bookResRaw);

    /**
     * Возврат после пробоя — отдельное подтверждение полярности. Сама полярная
     * зона существует уже после пробоя, пока последняя цена остаётся за полосой.
     */
    const polarityReturnIndex = (
      band: BookBand, breakIdx: number, polRole: 'support' | 'resistance',
    ): number => {
      if (lastCandle === undefined) return -1;
      for (let i = breakIdx + 1; i < candles.length; i++) {
        const c = candles[i];
        if (polRole === 'support') {
          if (c.high >= band.lo && c.low <= band.hi && c.close > band.hi) return i;
        } else {
          if (c.high >= band.lo && c.low <= band.hi && c.close < band.lo) return i;
        }
      }
      return -1;
    };

    const routeBookZones = (
      raw: Zone[], origRole: 'support' | 'resistance',
      alive: Zone[], flipped: Zone[],
    ) => {
      for (const z of raw) {
        if (!z.bookBand) continue;
        const { startCheckIndex, ...band } = z.bookBand;
        // Индекс ПЕРВОГО закрытия за дальней границей (чтобы требовать
        // возврата именно ПОСЛЕ пробоя). Если при слиянии перекрывающихся
        // полос dedupeZones уже вычислил bandBreakIndex — индекс первого
        // СОБСТВЕННОГО закрытия одной из исходных полос за её собственной
        // дальней границей — используем его: иначе для связанного пробоя
        // ошибочно брался бы os+1 более поздней полосы и проверялась бы
        // расширенная объединённая граница кластера.
        let breakIdx = -1;
        if (z.bandBreakIndex !== undefined && z.bandBreakIndex >= 0) {
          breakIdx = z.bandBreakIndex;
        } else {
          for (let i = Math.max(0, startCheckIndex ?? 0); i < candles.length; i++) {
            const c = candles[i];
            if (origRole === 'support' && c.close < band.lo * (1 - params.breakPct)) { breakIdx = i; break; }
            if (origRole === 'resistance' && c.close > band.hi * (1 + params.breakPct)) { breakIdx = i; break; }
          }
        }
        if (breakIdx < 0) { alive.push(z); continue; }
        const polRole: 'support' | 'resistance' = origRole === 'support' ? 'resistance' : 'support';
        const returnIdx = polarityReturnIndex(band, breakIdx, polRole);
        const stillBeyond = polRole === 'support'
          ? lastClose > band.hi
          : lastClose < band.lo;
        if (stillBeyond) {
          const touches = z.touches + (returnIdx >= 0 ? 1 : 0);
          const lastTouch = returnIdx >= 0 ? candles[returnIdx].time : z.lastTouch;
          flipped.push({
            ...z,
            touches,
            lastTouch,
            strong: strongByBookFactors({ touches, formedAt: z.formedAt, touchVolume: z.touchVolume }, lastTime),
            reasons: [...z.reasons,
              `полярность: книжная полоса ${origRole === 'support' ? 'поддержки' : 'сопротивления'} пробита по закрытию → ${polRole === 'support' ? 'поддержка' : 'сопротивление'}${returnIdx >= 0 ? ', возврат подтвердил удержание' : ', возврата ещё не было'} (ЯС гл. 11)`],
          });
        }
        // Если после пробоя цена вернулась за дальнюю границу, текущей полярной
        // роли больше нет; исходная роль при этом не восстанавливается задним числом.
      }
    };

    const bookSupportAlive: Zone[] = [];
    const bookResistanceAlive: Zone[] = [];
    routeBookZones(bookSup, 'support', bookSupportAlive, bookResistanceAlive);
    routeBookZones(bookRes, 'resistance', bookResistanceAlive, bookSupportAlive);

    // ЗАДАЧА 3: для НЕкнижных зон роль остаётся корзиной источника + позиция
    // последней ЗАКРЫТОЙ цены относительно полосы (не live-price из аргумента).
    const inOwnRole = (z: Zone, role: BookBandRole): boolean => {
      if (!z.bookBand) {
        // Без явной книги: если средняя линии внутри ATR-полосы, оставляем зону
        // в своей корзине; иначе она должна быть по ту сторону последней закрытой цены.
        const bandLo = z.level - z.halfWidth;
        const bandHi = z.level + z.halfWidth;
        if (lastClose >= bandLo && lastClose <= bandHi) return true;
        return role === 'support' ? z.level <= lastClose : z.level >= lastClose;
      }
      return true;
    };

    const allSupport = [
      ...bookSupportAlive,
      ...nonBookSup.filter((z) => inOwnRole(z, 'support')),
    ];
    const allResistance = [
      ...bookResistanceAlive,
      ...nonBookRes.filter((z) => inOwnRole(z, 'resistance')),
    ];

    const support = allSupport
      .filter(significant)
      .sort(significance)
      .slice(0, this.MAX_ZONES_PER_SIDE)
      .sort((a, b) => b.level - a.level);

    const resistance = allResistance
      .filter(significant)
      .sort(significance)
      .slice(0, this.MAX_ZONES_PER_SIDE)
      .sort((a, b) => a.level - b.level);

    const result = { support, resistance };

    // Сохраняем в кэш
    this.collectCache.set(cacheKey, result);
    // Ограничиваем размер кэша
    if (this.collectCache.size > this.CACHE_MAX_SIZE) {
      const firstKey = this.collectCache.keys().next().value;
      if (firstKey) this.collectCache.delete(firstKey);
    }

    return result;
  }

  /** Очистка кэша (для тестов). */
  static clearCache(): void {
    this.collectCache.clear();
  }

  /**
   * 1. Касательная классификация свинг-уровней
   * FIX: используем halfWidth вместо tolerance для проверки касаний.
   * ЗАДАЧА 4 (ЗГ гл. 2): «прорывы этих зон поддержки могут происходить
   * неоднократно в течение сессии, но пока цены закрытия держатся выше
   * поддержки, она остается в силе» — то есть глубокий внутрисессионный прокол
   * с удержанием закрытием остаётся ТЕСТОМ зоны. Поэтому касание поддержки =
   * нижняя граница диапазона свечи вошла в полосу/проколола её сверху
   * (c.low <= zoneTop) И закрытие осталось не ниже основания полосы
   * (c.close >= zoneBottom); зеркально для сопротивления. Правило «одна
   * закрытая свеча — не более одного касания» сохранено.
   */
  private static addTouchBasedLevels(
    price: number,
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams,
    zoneHalfWidth: (level: number) => number,
  ) {
    const lookback = Math.min(params.lookback, candles.length);
    const tol = params.tolerance;
    const windowCandles = candles.slice(candles.length - lookback);

    // Группируем свинги в зоны. formedAt относится к экстремуму, а
    // availableIndex — к бару, после которого подтверждённый уровень можно тестировать.
    const zoneDefs: Array<{
      level: number;
      availableIndex: number;
      members: number[];
      formedAt: number;
      availableAt: number;
    }> = [];
    for (const swing of findSwings(candles, lookback, params.swingSpan)) {
      const hit = zoneDefs.find((z) =>
        z.members.some((m) => Math.abs(swing.level - m) / m <= tol));
      if (hit) {
        hit.availableIndex = Math.min(hit.availableIndex, swing.confirmedIndex);
        hit.formedAt = Math.min(hit.formedAt, swing.time);
        hit.availableAt = Math.min(hit.availableAt, swing.confirmedTime);
        if (!hit.members.includes(swing.level)) hit.members.push(swing.level);
      } else {
        zoneDefs.push({
          level: swing.level,
          availableIndex: swing.confirmedIndex,
          members: [swing.level],
          formedAt: swing.time,
          availableAt: swing.confirmedTime,
        });
      }
    }

    // Ширина зоны для проверки касаний — та же проекная ATR-полоса, что и в
    // mapToZones (задача 5), но с учётом ширины кластера: раньше использовалось
    // `Math.max(tol * price, atrVal * 0.25)` — глобальная ширина по цене без
    // потолка 2×ATR и без зависимости от ТФ, из-за чего на scalp широкие
    // кластеры давали завышенную halfWidth.
    // Проектное решение: полоса касаний = ATR-полоса центра кластера, расширенная
    // до покрытия всех членов (кластер может быть шире одной ATR-полосы; тест
    // любого члена считается тестом зоны).
    // ЗАДАЧА 9 (ЯС гл. 11): «значимость … зависит от … каковы объемы торгов
    // во время этих попыток». Средний объём за lookback — проектная база;
    // вес касания v/avgVolume и потолок 5× — проектные числа, НЕ из книг.
    const avgVol = (() => {
      const lb = windowCandles.length > 0 ? windowCandles : candles;
      return lb.reduce((s, c) => s + c.volume, 0) / Math.max(1, lb.length);
    })();

    // ЗАДАЧА 2 (полярность книжных полос): индексы ПЕРВЫХ СОБСТВЕННЫХ закрытий
    // длинных тел за их дальней границей. Если свинг-зона перекрывается с такой
    // полосой так, что дальняя граница полосы (закрытие за которую и есть
    // подтверждённый пробой) лежит ВНУТРИ диапазона зоны, — это тот же связанный
    // пробой уровня, а не независимый тест свинга. Такие свинг-зоны подавляются:
    // иначе после возврата снизу и удержания над зоной в сопротивлении
    // появляются дубли — отдельная long-body зона (полярность) + свинг-зона
    // (полярность от addPolarityLevels) той же цены.
    const coveredBreakBands: Array<{ lo: number; hi: number }> = [];
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (!isLongBodyAt(candles, i)) continue;
      const mid = (c.open + c.close) / 2;
      const band: BookBand = c.isBullish
        ? { lo: c.low, hi: mid, role: 'support' }
        : { lo: mid, hi: c.high, role: 'resistance' };
      // Полоса считается «связанно пробитой» только если её собственный
      // подтверждённый пробой по закрытию действительно состоялся.
      const idx = firstOwnBreakIndex(candles, [band], i + 1, params.breakPct);
      if (idx >= 0) coveredBreakBands.push({ lo: band.lo, hi: band.hi });
    }
    const coveredByBookBreak = (level: number, halfWidth: number): boolean => {
      const zoneLo = level - halfWidth;
      const zoneHi = level + halfWidth;
      return coveredBreakBands.some((b) =>
        b.lo <= zoneHi && zoneLo <= b.hi && (b.lo >= zoneLo || b.hi <= zoneHi));
    };

    for (const zone of zoneDefs) {
      const hwCenter = zoneHalfWidth(zone.level);
      const spread = Math.max(...zone.members.map((m) => Math.abs(m - zone.level)));
      const halfWidth = hwCenter + spread;
      // Связанный пробой: свинг-зона, перекрывающая дальнюю границу пробитой
      // книжной полосы, не подаётся отдельным уровнем (см. комментарий выше).
      if (coveredByBookBreak(zone.level, halfWidth)) continue;
      let supTouches = 0;
      let resTouches = 0;
      let lastSupTime = 0;
      let lastResTime = 0;
      let supVolSum = 0;
      let resVolSum = 0;

      // Бары, подтверждающие сам swing, не являются последующими ретестами уровня.
      for (let j = zone.availableIndex + 1; j < candles.length; j++) {
        const c = candles[j];
        // Одна закрытая свеча — не больше одного касания зоны. При нескольких
        // близких членах кластера старый вложенный цикл считал один тест 2–3 раза.
        // ЗАДАЧА 4: тест поддержки — low вошёл в зону или проколол её снизу вверх
        // при закрытии НЕ НИЖЕ основания полосы (глубокий прокол с восстановлением
        // — это тоже тест, ЗГ гл. 2).
        const hitSupport = zone.members.some((m) =>
          c.low <= m + halfWidth && c.close >= m - halfWidth);
        const hitResistance = zone.members.some((m) =>
          c.high >= m - halfWidth && c.close <= m + halfWidth);
        if (hitSupport) {
          supTouches++;
          lastSupTime = c.time;
          supVolSum += avgVol > 0 ? Math.min(c.volume / avgVol, 5) : 0;
        }
        if (hitResistance) {
          resTouches++;
          lastResTime = c.time;
          resVolSum += avgVol > 0 ? Math.min(c.volume / avgVol, 5) : 0;
        }
      }

      // Образование экстремума уже создаёт потенциальный уровень. Ретесты
      // повышают значимость, но не являются условием его существования (ЯС гл. 11).
      const asSupport = zone.level <= price;
      const asResistance = zone.level >= price;

      if (asSupport) {
        addLevelToMap(
          supMap, zone.level, supTouches > 0
            ? `свинг-зона: ${supTouches} касание(й) поддержки`
            : 'свинг-зона: потенциальная поддержка, последующих ретестов ещё не было',
          lastSupTime || zone.formedAt, tol, supTouches,
          // ЗАДАЧА 9: touchVolumeSum — проектная формула относительного объёма
          // касаний (принцип ЯС гл. 11 книжный, числа — проекта).
          {
            source: 'swing', halfWidth, formedAt: zone.formedAt,
            availableAt: zone.availableAt, touchVolumeSum: supVolSum,
          },
        );
      }
      if (asResistance) {
        addLevelToMap(
          resMap, zone.level, resTouches > 0
            ? `свинг-зона: ${resTouches} касание(й) сопротивления`
            : 'свинг-зона: потенциальное сопротивление, последующих ретестов ещё не было',
          lastResTime || zone.formedAt, tol, resTouches,
          {
            source: 'swing', halfWidth, formedAt: zone.formedAt,
            availableAt: zone.availableAt, touchVolumeSum: resVolSum,
          },
        );
      }
    }
  }

  /**
   * 2. Полярность: после пробоя прежний уровень получает противоположную роль.
   * Возврат к уровню — последующее подтверждение, а не условие её существования.
   */
  private static addPolarityLevels(
    price: number,
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams
  ) {
    if (candles.length < 6) return;
    const lookback = Math.min(params.lookback, candles.length);
    const swings = findSwings(candles, lookback, params.swingSpan);
    const last = candles[candles.length - 1];
    const BREAK_PCT = params.breakPct;

    for (const swing of swings) {
      // Пробой ищется только после закрытия, подтвердившего swing. Искусственного
      // ограничения последними 40 барами в книге нет.
      const fromIdx = swing.confirmedIndex + 1;
      const formedAt = swing.time;
      const availableAt = swing.confirmedTime;
      if (swing.type === 'high') {
        const breakIndex = candles.findIndex((c, index) =>
          index >= fromIdx && c.close > swing.level * (1 + BREAK_PCT));
        if (breakIndex < 0 || last.close <= swing.level) continue;
        const returnIndex = candles.findIndex((c, index) =>
          index > breakIndex &&
          c.high >= swing.level * (1 - BREAK_PCT) &&
          c.low <= swing.level * (1 + BREAK_PCT) &&
          c.close > swing.level);
        const retested = returnIndex >= 0;
        addLevelToMap(
          supMap, swing.level,
          retested
            ? 'полярность: пробитое сопротивление → поддержка, возврат подтвердил удержание'
            : 'полярность: пробитое сопротивление → потенциальная поддержка, возврата ещё не было',
          candles[retested ? returnIndex : breakIndex].time, params.tolerance, retested ? 1 : 0,
          { source: 'polarity', formedAt, availableAt },
        );
      } else {
        const breakIndex = candles.findIndex((c, index) =>
          index >= fromIdx && c.close < swing.level * (1 - BREAK_PCT));
        if (breakIndex < 0 || last.close >= swing.level) continue;
        const returnIndex = candles.findIndex((c, index) =>
          index > breakIndex &&
          c.low <= swing.level * (1 + BREAK_PCT) &&
          c.high >= swing.level * (1 - BREAK_PCT) &&
          c.close < swing.level);
        const retested = returnIndex >= 0;
        addLevelToMap(
          resMap, swing.level,
          retested
            ? 'полярность: пробитая поддержка → сопротивление, возврат подтвердил удержание'
            : 'полярность: пробитая поддержка → потенциальное сопротивление, возврата ещё не было',
          candles[retested ? returnIndex : breakIndex].time, params.tolerance, retested ? 1 : 0,
          { source: 'polarity', formedAt, availableAt },
        );
      }
    }
  }

  /** Диапазоны книжных моделей как последующие зоны поддержки/сопротивления. */
  private static addPatternLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams,
    candidates: readonly PatternCandidate[],
  ): void {
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const id = getPatternId(candidate.name);
      if (!id || !PATTERN_ZONE_IDS.has(id) || candidate.direction === 'neutral') continue;
      const role: BookBandRole = candidate.direction === 'long' ? 'support' : 'resistance';
      const key = `${id}:${candidate.patternStartIdx}:${candidate.patternEndIdx}:${role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const lo = candidate.patternLow;
      const hi = candidate.patternHigh;
      const formedAt = candles[candidate.patternEndIdx]?.time;
      if (!(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo && formedAt !== undefined)) continue;
      const startCheckIndex = candidate.patternEndIdx + 1;
      const band: BookBand = { lo, hi, role };
      const bandBreakIndex = firstOwnBreakIndex(candles, [band], startCheckIndex, params.breakPct);
      addLevelToMap(
        role === 'support' ? supMap : resMap,
        (lo + hi) / 2,
        `диапазон модели ${candidate.name} → ${role === 'support' ? 'поддержка' : 'сопротивление'} (ЗГ гл. 3)`,
        formedAt,
        params.tolerance,
        0,
        {
          source: 'pattern', halfWidth: (hi - lo) / 2, formedAt, availableAt: formedAt,
          startCheckIndex, bookBand: band,
          bandBreakIndex: bandBreakIndex >= 0 ? bandBreakIndex : undefined,
          keepSeparate: true,
        },
      );
    }
  }

  /**
   * 3. Скользящие средние как динамические уровни
   */
  private static addMALevels(
    price: number,
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    tolerance: number
  ) {
    const closes = candles.map(c => c.close);
    const periods = [50, 65, 200];
    const lastTime = candles[candles.length - 1]?.time ?? 0;

    for (const period of periods) {
      if (candles.length >= period) {
        const ma = sma(closes, period);
        const maVal = ma[ma.length - 1];
        if (Number.isNaN(maVal)) continue;

        if (maVal <= price) {
          addLevelToMap(supMap, maVal, `MA${period}`, lastTime, tolerance, 0, { source: 'ma' });
        } else {
          addLevelToMap(resMap, maVal, `MA${period}`, lastTime, tolerance, 0, { source: 'ma' });
        }
      }
    }
  }

  /**
   * 4. Объёмные климасы — только ПОСЛЕ предшествующего движения (ЗАДАЧА 7).
   * Книга (ЯС гл. 15, глоссарий): «кульминация продаж — резкое падение цены на
   * фоне большого объема торгов ПОСЛЕ периода длительного снижения»;
   * «выпуск пара — разворот... после сильного и быстрого движения цены».
   * Поэтому сначала фиксируется высокообъёмное движение ПО направлению прежнего
   * тренда, затем отдельная следующая свеча должна показать разворот. Нельзя
   * требовать, чтобы климакс и разворот были одной свечой с большим объёмом.
   * ВАЖНО (проектная операционализация, НЕ из книг):
   *  - правило «экстремум климакса (low/high свечи) = зона S/R» книгами не задаётся;
   *  - порог объёма 2×avg(60) — настройка проекта, в книгах числа нет;
   *  - окно контекста 10 баров и минимальная величина движения — проектные.
   */
  private static addVolumeClimaxLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    tolerance: number
  ) {
    const lookback = Math.min(60, candles.length);
    const startIdx = candles.length - lookback;
    const recent = candles.slice(startIdx);
    const avgVolume = recent.reduce((sum, c) => sum + c.volume, 0) / recent.length;

    // Проектное окно предшествующего движения (не из книг).
    const CONTEXT = 10;

    for (let i = 0; i < recent.length; i++) {
      const c = recent[i];
      const globalIdx = startIdx + i;
      // Нужен предшествующий отрезок истории (только закрытые бары до теста).
      if (globalIdx < CONTEXT) continue;
      if (!(c.volume > avgVolume * 2)) continue; // проектный порог 2×avg(60)

      const next = candles[globalIdx + 1];
      if (!next) continue; // книжный климакс подтверждается последующим разворотом
      const prevClose = candles[globalIdx - CONTEXT].close;
      const movePct = (c.close - prevClose) / prevClose;
      // Проектный минимальный размер предшествующего движения (0.5%).
      const MIN_MOVE = 0.005;

      if (c.isBearish && movePct <= -MIN_MOVE && next.close > c.close) {
        // ЯС глоссарий: резкое падение на большом объёме после длительного
        // снижения, за которым следует разворот вверх. Объём относится к чёрной
        // климаксной свече, а не обязан повторяться на белой свече разворота.
        addLevelToMap(
          supMap, c.low,
          'кульминация продаж (selling climax) после длительного спада → поддержка (ЯС гл. 15; экстремум как зона и порог 2×avg — проектная операционализация, не из книг)',
          c.time, tolerance, 0, { source: 'volume', formedAt: c.time },
        );
      } else if (c.isBullish && movePct >= MIN_MOVE && next.close < c.close) {
        // Blow-off: высокообъёмное завершающее движение вверх после ралли,
        // затем следующая свеча закрывается ниже close климаксной свечи.
        addLevelToMap(
          resMap, c.high,
          'выпуск пара (blow-off) после ралли → сопротивление (ЯС гл. 15; экстремум как зона и порог 2×avg — проектная операционализация, не из книг)',
          c.time, tolerance, 0, { source: 'volume', formedAt: c.time },
        );
      }
    }
  }

  /**
   * 9. Дожи как зоны S/R (ЗАДАЧА 8, по умолчанию выключена флагом dojiZones).
   * Книга (ЯС гл. 8): «Дожи иногда задают зоны поддержки и сопротивления,
   * особенно если образуются в районе значимых вершин и оснований»
   * (рис. 8.17–8.18). ЗГ гл. 2, рис. 2.37: максимум дожи (конец верхней тени)
   * нередко становится сопротивлением.
   * Операционализации (проектные, не из книг):
   *  - «район значимой вершины/основания» = близость к свингу findSwings
   *    (±max(2×ATR, tolerance×level)); конкретная формула — настройка проекта;
   *  - боковик НЕ является «значимой вершиной/основанием»: в flat-рынке
   *    дожи-зоны не формируются (ЗГ гл. 2: в боковике дожи сигнала не даёт);
   *    критерий flat (range < 4×ATR за lookback) — проектная эвристика;
   *  - геометрия: поддержка = [low … close/open] дожи (тело ≈ линия),
   *    сопротивление = [close/open … high] — книжная граница «максимум дожи
   *    (конец верхней тени)» как ДАЛЬНЯЯ граница полосы (ЗГ гл. 2, рис. 2.37).
   */
  private static addDojiLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams,
    atrVal: number,
  ) {
    const lookback = Math.min(params.lookback, candles.length);
    const startIdx = candles.length - lookback;
    const windowCandles = candles.slice(startIdx);

    // Проектный фильтр боковика: без выраженного движения за окно — flat.
    const wHigh = Math.max(...windowCandles.map((c) => c.high));
    const wLow = Math.min(...windowCandles.map((c) => c.low));
    if (atrVal > 0 && wHigh - wLow < 4 * atrVal) return; // боковик: дожи-зон нет (ЗГ гл. 2)

    const swings = findSwings(candles, lookback, params.swingSpan);
    if (swings.length === 0) return;

    for (let i = startIdx; i < candles.length - 1; i++) {
      const c = candles[i];
      if (!c.isDoji) continue;
      const near = swings.find((s) => s.index !== i &&
        Math.abs(s.level - c.bodyMid) <= Math.max(2 * atrVal, params.tolerance * c.bodyMid));
      if (!near) continue; // дожи вне района значимой вершины/основания — не источник (ЯС гл. 8)

      const mid = (c.open + c.close) / 2;
      if (near.type === 'low') {
        // Дожи у значимого основания → зона поддержки [low … mid].
        const lo = c.low, hi = mid;
        addLevelToMap(
          supMap, (lo + hi) / 2,
          `дожи у значимого основания → поддержка (ЯС гл. 8, рис. 8.17–8.18; зона [low…тело] — операционализация)`,
          c.time, params.tolerance, 0,
          {
            source: 'doji', halfWidth: (hi - lo) / 2, formedAt: c.time,
            startCheckIndex: i + 1, bookBand: { lo, hi, role: 'support' },
          },
        );
      } else {
        // Дожи у значимой вершины → зона сопротивления [mid … high]
        // (ЗГ гл. 2, рис. 2.37: максимум дожи нередко становится сопротивлением).
        const lo = mid, hi = c.high;
        addLevelToMap(
          resMap, (lo + hi) / 2,
          `дожи у значимой вершины → сопротивление (ЯС гл. 8; ЗГ гл. 2, рис. 2.37: максимум дожи = дальняя граница)`,
          c.time, params.tolerance, 0,
          {
            source: 'doji', halfWidth: (hi - lo) / 2, formedAt: c.time,
            startCheckIndex: i + 1, bookBand: { lo, hi, role: 'resistance' },
          },
        );
      }
    }
  }

  /**
   * 5. Длинное тело — ОДНА зона, а не две точки (ЗГ гл. 2, рис. 2.11).
   * Цитата: «Откат цен должен встретить поддержку либо на уровне середины
   * длинного белого тела, либо в основании всей белой свечи, включая и нижнюю
   * тень». Глоссарий ЗГ: поддержка «от середины до основания белой свечи
   * (включая и минимум нижней тени)»; для чёрной — сопротивление «от середины
   * до вершины свечи (включая верхнюю тень)».
   * Поэтому белая свеча даёт одну зону [c.low … mid], чёрная — [mid … c.high]
   * (по образцу addWindowLevels: level=середина полосы, halfWidth=её полуширина).
   * Относительная длина тела оценивается по предшествующим свечам. Правило 3×
   * из ЗГ — мнение некоторых японских трейдеров, а не обязательный фильтр;
   * коэффициент 1,5× медианы и доля диапазона 45% — формализация проекта.
   */
  private static addLongBodyLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams
  ) {
    const lookback = Math.min(params.lookback, candles.length);
    const startIdx = candles.length - lookback;
    const recent = candles.slice(startIdx);

    for (let i = 0; i < recent.length; i++) {
      const c = recent[i];
      const globalIdx = startIdx + i;
      if (!isLongBodyAt(candles, globalIdx)) continue;
      const mid = (c.open + c.close) / 2;

        // Индекс бара, СЛЕДУЮЩЕГО за длинной свечой: с него считается пробой
        // по закрытию (задача 2, ЗГ гл. 2 — «пока цены закрытия держатся выше
        // поддержки, она остается в силе»).
        const startCheckIndex = globalIdx + 1;
        if (c.isBullish) {
          // Книжная полоса [c.low … mid] с ролью «поддержка» — задаётся ИСТОЧНИКОМ,
          // а не позицией цены (задача 3). Метка исправлена: раньше было
          // «основание длинного белого тела», но код (и книга) используют c.low —
          // ВЕСЬ диапазон свечи с нижней тенью.
          const lo = c.low, hi = mid;
          addLevelToMap(
            supMap, (lo + hi) / 2,
            'зона длинного белого тела: от середины до основания свечи, включая нижнюю тень (ЗГ гл. 2, рис. 2.11)',
            c.time, params.tolerance, 0,
            {
              source: 'long-body', halfWidth: (hi - lo) / 2, formedAt: c.time,
              startCheckIndex, bookBand: { lo, hi, role: 'support' },
              // Собственный подтверждённый пробой: индекс ПЕРВОГО закрытия за
              // дальней границей СВОЕЙ полосы, а не os+1 кластера.
              bandBreakIndex: (() => {
                const bi = firstOwnBreakIndex(candles, [{ lo, hi, role: 'support' as const }], startCheckIndex, params.breakPct);
                return bi >= 0 ? bi : undefined;
              })(),
              // Проектное решение: книжная полоса длинного тела не сливается со
              // свинг-кластерами — иначе её геометрия [low…mid] теряется.
              keepSeparate: true,
            },
          );
        } else {
          // Аналогично: «вершина длинного чёрного тела» → вершина свечи с верхней тенью.
          const lo = mid, hi = c.high;
          addLevelToMap(
            resMap, (lo + hi) / 2,
            'зона длинного чёрного тела: от середины до вершины свечи, включая верхнюю тень (ЗГ гл. 2, рис. 2.11)',
            c.time, params.tolerance, 0,
            {
              source: 'long-body', halfWidth: (hi - lo) / 2, formedAt: c.time,
              startCheckIndex, bookBand: { lo, hi, role: 'resistance' },
              bandBreakIndex: (() => {
                const bi = firstOwnBreakIndex(candles, [{ lo, hi, role: 'resistance' as const }], startCheckIndex, params.breakPct);
                return bi >= 0 ? bi : undefined;
              })(),
              keepSeparate: true,
            },
          );
        }
    }
  }

  /**
   * 6. Психологические круглые числа
   * FIX: исправлен тавтологический фильтр — теперь проверяем реальную близость.
   */
  private static addRoundNumbers(
    price: number,
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    tolerance: number,
    formedAt: number,
  ) {
    let step: number;
    if (price >= 10000) step = 1000;
    else if (price >= 1000) step = 100;
    else if (price >= 100) step = 10;
    else if (price >= 10) step = 1;
    else if (price >= 1) step = 0.1;
    else step = 0.01;

    const lower = Math.floor(price / step) * step;
    const upper = Math.ceil(price / step) * step;

    // FIX: добавляем только если цена реально близко (в пределах 20% шага)
    // Это отсекает фантомные уровни, которые были бы слишком далеко
    const proximityThreshold = step * 0.2;

    if (price - lower <= proximityThreshold && lower > 0) {
      addLevelToMap(supMap, lower, 'психологический уровень (круглое число)', formedAt, tolerance, 0, { source: 'round-number', formedAt });
    }
    if (upper - price <= proximityThreshold && upper > 0) {
      addLevelToMap(resMap, upper, 'психологический уровень (круглое число)', formedAt, tolerance, 0, { source: 'round-number', formedAt });
    }
  }

  /**
   * 7. Уровни Фибоначчи — строго ЯС гл. 12 (задача 6).
   * Книга: «Наиболее распространенными уровнями таких коррекций являются
   * 50%-ный, а также 38%-ный и 62%-ный»; коррекция измеряется от КОНКРЕТНОГО
   * движения A→B (рис. 12.1–12.7), а не от безымянного min/max окна.
   * Подъём low→high → коррекция вниз = поддержка на high − ratio×range;
   * спад high→low → отскок вверх = сопротивление на low + ratio×range.
   * В обоих случаях глубина коррекции отсчитывается от КОНЕЧНОЙ точки импульса.
   * Операционализация (пометить): пара A/B выбирается по последним двум
   * свингам findSwings за lookback — в книге способ поиска пары не формализован.
   * 23.6% и 78.6% удалены: в ЯС гл. 12 их нет (раньше ошибочно числились
   * книжными). Прежняя псевдоцитата заменена реальной цитатой выше.
   */
  private static addFibonacciLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams,
  ) {
    if (candles.length < 20) return;

    // Книжные уровни коррекции: только 38/50/62% (округления 38.2/61.8 допустимы).
    const fibRatios = [0.382, 0.5, 0.618];

    // Операционализация (не из книг): последние два экстремума свинг-детектора.
    const swings = findSwings(candles, Math.min(params.lookback, candles.length), params.swingSpan);
    if (swings.length < 2) return;
    const a = swings[swings.length - 2];
    const b = swings[swings.length - 1];
    if (a.type === b.type) return; // нужен направленный импульс low→high или high→low

    const isUpImpulse = a.type === 'low' && b.type === 'high';
    const impulseLow = Math.min(a.level, b.level);
    const impulseHigh = Math.max(a.level, b.level);
    const range = impulseHigh - impulseLow;
    if (!(range > 0)) return;

    const lastTime = candles[candles.length - 1]?.time ?? 0;
    const dirTag = isUpImpulse ? 'подъём' : 'спад';

    for (const ratio of fibRatios) {
      const pctLabel = `${Math.round(ratio * 100)}%`;
      // Глубина коррекции измеряется от конечной точки импульса: после
      // подъёма — вниз от максимума, после спада — вверх от минимума.
      const level = isUpImpulse
        ? impulseHigh - range * ratio
        : impulseLow + range * ratio;
      const reason = `Фибо ${pctLabel} коррекции импульса ${dirTag} ${impulseLow.toFixed(2)}\u2192${impulseHigh.toFixed(2)} (ЯС гл. 12)`;
      if (isUpImpulse) {
        // Подъём A→B: коррекция вниз встречает поддержку на уровнях ретрейса.
        addLevelToMap(supMap, level, reason, lastTime, params.tolerance, 0, { source: 'fibonacci', formedAt: lastTime });
      } else {
        // Спад A→B: отскок вверх встречает сопротивление на уровнях ретрейса.
        addLevelToMap(resMap, level, reason, lastTime, params.tolerance, 0, { source: 'fibonacci', formedAt: lastTime });
      }
    }
  }

  /** Окна: исходная роль и последующая полярность после пробоя (гл. 7, 11 ЯС). */
  private static addWindowLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    tolerance: number,
    market: ZoneMarket,
    breakPct: number,
  ): void {
    for (const gap of detectGaps(candles, market)) {
      const level = (gap.bottom + gap.top) / 2;
      const halfWidth = (gap.top - gap.bottom) / 2;
      const isUp = gap.direction === 'up';
      const target = isUp ? supMap : resMap;
      // Задача 2: книжная полоса окна [bottom … top] с ролью по направлению
      // (вверх → поддержка, вниз → сопротивление; ЯС гл. 7). startCheckIndex —
      // бар, следующий за открывшим гэп (candle.time == gap.time), с него
      // считается подтверждённый пробой (закрытие за дальней границей).
      // Индекс бара, ОТКРЫВШЕГО гэп: с него начинается проверка собственного
      // закрытия за дальней границей (старое os+1 ошибочно исключало бар
      // открытия — например, close=99 уже ниже lo=100.5 окна вниз).
      const gapBarIdx = candles.findIndex((c) => c.time === gap.time);
      // Собственный подтверждённый пробой полосы (для связанных пробоев и
      // маршрутизации полярности используется индекс ПЕРВОГО закрытия за
      // СВОЕЙ дальней границей, а не os+1 / расширенная граница кластера).
      const ownBand: BookBandGeom = { lo: gap.bottom, hi: gap.top, role: isUp ? 'support' : 'resistance' };
      const bandBreakIndex = firstOwnBreakIndex(candles, [ownBand], Math.max(0, gapBarIdx), breakPct);
      addLevelToMap(
        target,
        level,
        `окно ${isUp ? 'вверх → поддержка' : 'вниз → сопротивление'}${gap.filled ? ' (заполнено, не пробито)' : ''}`,
        gap.time,
        tolerance,
        0,
        {
          source: 'window', halfWidth, formedAt: gap.time,
          startCheckIndex: gapBarIdx >= 0 ? gapBarIdx : 0,
          bookBand: ownBand,
          bandBreakIndex: bandBreakIndex >= 0 ? bandBreakIndex : undefined,
        },
      );
    }
  }

  /**
   * Преобразование Map в массив Zone
   * FIX: добавлено поле formedAt для учёта времени жизни зоны.
   */
  private static mapToZones(
    map: Map<number, ZoneClusterData>,
    halfWidthOf: (level: number) => number,
    candles: Candle[],
    bookOnly: boolean,
  ): Zone[] {
    const zones: Zone[] = [];
    const lastTime = candles[candles.length - 1]?.time ?? 0;

    for (const [level, data] of map.entries()) {
      const hasBook = data.bookBand !== undefined;
      if (hasBook !== bookOnly) continue;
      const uniqueReasons = Array.from(new Set(data.reasons));
      const sources = Array.from(new Set(data.sources ?? []));
      const votes = sources.length || (uniqueReasons.length > 0 ? 1 : 0);
      // ЗАДАЧА 5: если источник задал книжную геометрию полосы (window/long-body),
      // halfWidth берётся из неё как есть; ATR-пол/потолок применяются только к
      // источникам без явной книги (swing-кластеры, MA, круглые числа, fib).
      const halfWidth = hasBook && data.halfWidth !== undefined
        ? data.halfWidth
        : Math.max(halfWidthOf(level), data.halfWidth ?? 0);
      zones.push({
        level,
        votes,
        strong: strongByBookFactors({
          touches: data.touches,
          formedAt: data.formedAt ?? data.lastTouch ?? lastTime,
          touchVolume: data.touchVolumeSum,
        }, lastTime),
        reasons: uniqueReasons,
        sources,
        touches: data.touches,
        lastTouch: data.lastTouch,
        halfWidth,
        formedAt: data.formedAt ?? data.lastTouch ?? lastTime,
        availableAt: data.availableAt ?? data.formedAt ?? data.lastTouch ?? lastTime,
        // ЗАДАЧА 9: относительный объём касаний (принцип ЯС гл. 11 книжный,
        // накопленная формула — проектная эвристика).
        touchVolume: data.touchVolumeSum,
        bookBand: data.bookBand
          ? { ...data.bookBand, startCheckIndex: data.startCheckIndex }
          : undefined,
        bandBreakIndex: data.bandBreakIndex,
      });
    }

    return zones;
  }

  /**
   * Проверка близости к поддержке.
   */
  static isNearSupport(
    price: number,
    candles: Candle[],
    _tolerance: number = 0.015,
    tfKey: TimeframeKey = 'swing',
    wickLow?: number,
    market: ZoneMarket = 'crypto',
    patternCandidates: readonly PatternCandidate[] = [],
  ): boolean {
    const { support } = this.collect(price, candles, tfKey, market, undefined, patternCandidates);
    return support.some(zone =>
      this.inBand(price, zone) ||
      (wickLow !== undefined &&
        wickLow <= zone.level + zone.halfWidth &&
        price >= zone.level - zone.halfWidth)
    );
  }

  /** Цена внутри ATR-полосы зоны [level ± halfWidth]. */
  private static inBand(price: number, zone: Zone): boolean {
    return price <= zone.level + zone.halfWidth && price >= zone.level - zone.halfWidth;
  }

  /**
   * Проверка близости к сопротивлению.
   */
  static isNearResistance(
    price: number,
    candles: Candle[],
    _tolerance: number = 0.015,
    tfKey: TimeframeKey = 'swing',
    wickHigh?: number,
    market: ZoneMarket = 'crypto',
    patternCandidates: readonly PatternCandidate[] = [],
  ): boolean {
    const { resistance } = this.collect(price, candles, tfKey, market, undefined, patternCandidates);
    return resistance.some(zone =>
      this.inBand(price, zone) ||
      (wickHigh !== undefined &&
        wickHigh >= zone.level - zone.halfWidth &&
        price <= zone.level + zone.halfWidth)
    );
  }
}
