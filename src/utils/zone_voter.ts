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
  findSwings, addLevelToMap, dedupeZones, firstOwnBreakIndex, canMergeClusters,
  type BookBandGeom, type BookBandRole, type ZoneClusterData, type ZoneSource,
} from './levels';
import { detectGaps } from './gaps';

export type ZoneMarket = 'stock' | 'crypto';

/**
 * Геометрия книжных зон: [lo … hi] вокруг level=середина, halfWidth=половина ширины.
 * Используется источниками с явной книжной геометрией (long-body, window).
 */
type BookBand = BookBandGeom;

// МЕЛОЧИ (аудит): удалён мёртвый код — bandOf, BOOK_GEOMETRY_SOURCES,
// hasBookGeometry, closedBeyondFarEdge. Фактическая книжная геометрия полосы
// хранится в поле bookBand (Zone / ZoneClusterData), а инвалидация по закрытию
// выполняется в routeBookZones/firstOwnBreakIndex. Это чистка реализации,
// не из книг.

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
  /** Время формирования зоны (для учёта "свежести"). */
  formedAt: number;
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
   * ЗАДАЧА 8 (опционально, по умолчанию ВЫКЛЮЧЕН): дожи как книжный источник зон.
   * Книга (ЯС гл. 8): «Дожи иногда задают зоны поддержки и сопротивления,
   * особенно если образуются в районе значимых вершин и оснований»
   * (рис. 8.17–8.18); ЗГ гл. 2, рис. 2.37: максимум дожи (конец верхней тени)
   * нередко становится сопротивлением. Включается флагом среды
   * NISON_DOJI_ZONES=1 — проектное решение о способе активации, не из книг.
   */
  dojiZones?: boolean;
}

const ZONE_PARAMS: Record<TimeframeKey, ZoneParams> = {
  scalp:    { tolerance: 0.002, breakPct: 0.002, lookback: 200, swingSpan: 2 },
  intraday: { tolerance: 0.003, breakPct: 0.003, lookback: 180, swingSpan: 3 },
  swing:    { tolerance: 0.005, breakPct: 0.003, lookback: 150, swingSpan: 3 },
  position: { tolerance: 0.008, breakPct: 0.004, lookback: 150, swingSpan: 4 },
};

export class ZoneVoter {
  // Толеранс по умолчанию (дневной ТФ, историческая совместимость)
  private static readonly CLUSTER_TOLERANCE = 0.005;

  // Минимум голосов для сильной зоны
  private static readonly STRONG_ZONE_MIN_VOTES = 3;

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
  ): { support: Zone[]; resistance: Zone[] } {
    const lastCandle = candles[candles.length - 1];
    const cacheKey = [
      price,
      tfKey,
      market,
      candles.length,
      JSON.stringify(overrides ?? {}),
      this.historyFingerprint(candles),
    ].join('_');
    const cached = this.collectCache.get(cacheKey);
    if (cached) return cached;

    const params = { ...ZONE_PARAMS[tfKey], ...(overrides ?? {}) };
    // ЗАДАЧА 8: дожи как источник зон — по умолчанию ВЫКЛЮЧЕН; включается
    // только явным флагом (проектный способ активации, не из книг).
    // МЕЛОЧЬ: process.env не работает в браузерной сборке Vite — читаем и
    // import.meta.env (VITE_NISON_DOJI_ZONES), и overrides.dojiZones (уже
    // объединены выше), и process.env для Node/тестов.
    const dojiEnvFlag =
      (typeof process !== 'undefined' && process.env?.NISON_DOJI_ZONES === '1') ||
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((import.meta as any)?.env?.VITE_NISON_DOJI_ZONES === '1');
    if (dojiEnvFlag) {
      params.dojiZones = true;
    }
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
    // N2: подавление свинг-зон книжными полосами выполняется пост-фильтром ПОСЛЕ
    // маршрутизации книжных зон (см. bookIssuedSuppression ниже) — здесь
    // предикат не передаётся, чтобы полосы, скрытые при маршрутизации (пробой
    // без возврата), не «съедали» свинг-уровень из обеих корзин.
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

    // 9. ЗАДАЧА 8 (по умолчанию выключена): дожи как зоны S/R вблизи значимых
    // вершин/оснований (ЯС гл. 8, рис. 8.17–8.18; ЗГ гл. 2, рис. 2.37).
    if (params.dojiZones) {
      this.addDojiLevels(candles, supMap, resMap, params, atrVal);
    }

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

    // Порог значимости адаптивен к ТФ
    const minTouches = tfKey === 'intraday' || tfKey === 'scalp' ? 2 : 1;
    // F3: книжные зоны (bookBand: длинное тело ЗГ гл. 2, окно ЯС гл. 7/ЗГ гл. 3,
    // дожи ЯС гл. 8) валидны С МОМЕНТА ФОРМИРОВАНИЯ — порог minTouches к ним не
    // применяется (раньше одиночная long-body/doji-зона глушилась на младших ТФ).
    const significant = (z: Zone) =>
      z.bookBand !== undefined || z.sources.includes('window') ||
      z.touches >= minTouches || z.votes >= this.STRONG_ZONE_MIN_VOTES;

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
    // F2/N4-конвенция (настройка проекта, не из книг): дедупликация книжных
    // карт выполняется НЕ levels.dedupeZones (кластеризация по центрам
    // смещает геометрию — против F6), а единым предикатом coveredByEarlierBand
    // (см. ниже): он сравнивает СОБСТВЕННЫЕ связанные пробои полос и оставляет
    // одну «несущую» зону. Раньше здесь вызывался dedupeZones(supMapBook, 0, …)
    // с tol=0: он сливал только кластеры с идентичным центром, две пересекающиеся
    // полосы одной роли оставались раздельно, и маршрутизация рождала ложный
    // флип более поздней полосы (дубль уровня в противоположной корзине).
    // Дублирующий маршрут отсекается на этапе mapToZones → routeBookZones через
    // dedupeLinked/issuedSet (единый связанный пробой несёт более ранняя
    // широкая полоса; ЗГ гл. 2 — хронология одна на уровень).
    const supMapBook = new Map<number, ZoneClusterData>();
    for (const [k, v] of supMap.entries()) {
      supMapBook.set(k, { ...v, reasons: [...v.reasons], sources: [...(v.sources ?? [])] });
    }
    const resMapBook = new Map<number, ZoneClusterData>();
    for (const [k, v] of resMap.entries()) {
      resMapBook.set(k, { ...v, reasons: [...v.reasons], sources: [...(v.sources ?? [])] });
    }

    // F2 (настройка проекта, не из книг): если исходная книжная полоса z ЖИВА
    // в своей роли (не пробита либо пробита без удержания новой роли), то
    // полярный флип ДРУГОЙ, перекрывающей её полосы o того же направления —
    // артефакт дублирования уровня: тот же ценовой диапазон уже выдаётся как
    // z, а флип добавлял бы его ещё и в противоположную корзину (ЯС гл. 11
    // описывает превращение УРОВНЯ, а не одновременное присутствие уровня в
    // обеих корзинах). Предикат использует финальные корзины маршрутизации.
    const flipDupSuppressed = (z: Zone): boolean => {
      if (!z.bookBand) return false;
      const roleAlive = z.bookBand.role === 'support' ? bookSupportAlive : bookResistanceAlive;
      return roleAlive.some((a) =>
        a !== z && a.bookBand !== undefined &&
        a.bookBand.lo < z.bookBand!.hi && z.bookBand!.lo < a.bookBand.hi);
    };

    // Финальная транзитивная дедупликация (только некнижные зоны — см. выше).
    // candles/breakPct передаются, чтобы при слиянии перекрывающихся книжных
    // полос вычислялся bandBreakIndex — индекс ПЕРВОГО СОБСТВЕННОГО закрытия
    // одной из исходных полос за её дальней границей (а не os+1 относительно
    // расширенной границы кластера).
    dedupeZones(supMap, params.tolerance, candles, params.breakPct);
    dedupeZones(resMap, params.tolerance, candles, params.breakPct);

    // F2/N4 (диагностика падающего теста задачи 2): nonBookSup/nonBookRes
    // (результат dedupeZones над исходными картами) содержат КНИЖНЫЕ зоны в
    // слитом виде — например, long-body полоса [99.5…101.5] сливается с MA-
    // кластером, уровень смещается (100.29), halfWidth разбухает и bandBand
    // теряется. Если эти слитые копии попадают в выдачу рядом с маршрутизированной
    // книжной зоной, flipDupSuppressed воспринимает их как «живую исходную полосу»
    // (пересечение диапазонов) и глушит легитимный полярный флип. Некнижные
    // корзины фильтруются строго: в них не должно быть ни одного следа книжных
    // источников (long-body/window/doji) — все они уже выданы через book*-карты
    // (настройка маршрутизации, не из книг; геометрия книги сохранена F6).
    const BOOK_SRC = new Set(['long-body', 'window', 'doji']);
    const pureNonBook = (zs: Zone[]): Zone[] =>
      zs.filter((z) => !z.bookBand && !z.sources.some((s) => BOOK_SRC.has(s)));
    const bookSupRaw = this.mapToZones(supMapBook, zoneHalfWidth, candles, true);
    const bookResRaw = this.mapToZones(resMapBook, zoneHalfWidth, candles, true);
    const nonBookSup = this.mapToZones(supMap, zoneHalfWidth, candles, false);
    const nonBookRes = this.mapToZones(resMap, zoneHalfWidth, candles, false);

    // F2/N2: массивы маршрутизации объявляются ДО coveredByEarlierBand — этот
    // предикат (настройка проекта) читает их содержимое на момент вызова
    // dedupeLinked. Заполняются в routeBookZones ниже; к моменту вызова
    // dedupeLinked они пусты, и тогда issuedSet остаётся пустым → подавление
    // не срабатывает превентивно (консервативно). Чтобы сохранить семантику
    // «подавлять только реально выдаваемыми полосами», предварительная
    // маршрутизация выполняется над сырыми списками (см. ниже), а dedupeLinked
    // вызывается уже после неё.

    // Связанный пробой (задача 2): если одна книжная полоса накрывает дальнюю
    // границу другой и её СОБСТВЕННОЕ подтверждённое закрытие за границу
    // случилось раньше — это один и тот же пробой уровня, а не независимые
    // зоны. Поздняя полоса (например, короткая long-body-полоса баров 51–52,
    // чей bandBreakIndex лежит ПОСЛЕ раннего связанного закрытия bar 46) не
    // должна появляться отдельной зоной ни в одной корзине: иначе в
    // сопротивлении возникают дубли (уровни 100.15 и 100.29 вместо одного).
    // Индекс берётся из bandBreakIndex (первое СОБСТВЕННОЕ закрытие за своей
    // дальней границей, bar 46), а не из os+1 более поздней полосы.
    // Множество реально выдаваемых книжных зон (заполняется после фазы 1
    // маршрутизации, см. ниже). До заполнения — пусто → подавление не
    // срабатывает (консервативно). Настройка проекта, не из книг.
    let issuedSet = new Set<Zone>();
    // F2/N4-артефакт (задача 2, тест «возврат снизу и удержание»): полосы,
    // ушедшие во ФЛИП в фазе 1 маршрутизации (полярность ЯС гл. 11). Флипнутая
    // полоса перестаёт быть живым уровнем в своей исходной роли — она больше
    // НЕ может подавлять другие полосы той же исходной роли через «связанный
    // более ранний пробой». Иначе единственная легитимная флипнутая зона
    // удаляется из корзины после маршрутизации (полоса скрыта И зона подавлена
    // → уровень пропадает из обеих корзин — тот же дефект, что N2 описывал для
    // свингов). Заполняется перед dedupeLinked (фаза 2). Настройка проекта, не
    // из книг.
    const flippedRawSet = new Set<Zone>();
    // F2/N4 (настройка проекта, не из книг): единый детерминированный индекс
    // ПЕРВОГО СОБСТВЕННОГО закрытия полосы за её дальней границей.
    // Используется ВЕЗДЕ (coveredByEarlierBand, routeBookZones) — иначе две
    // функции получали разные индексы одной и той же хронологии:
    //  - bandBreakIndex из levels.dedupeZones вычисляется по объединённой
    //    границе слитого кластера (для полосы [99.5…101.5] — close<99.35, т.е.
    //    bar 46), тогда как собственный скан по своей границе даёт bar 40;
    //  - при расхождении тай-брейк coveredByEarlierBand выбирал «несущую»
    //    полосу не согласно реальной хронологии, и легитимный полярный флип
    //    терялся (падающий тест задачи 2).
    // Приоритет — собственный пересчёт от startCheckIndex (только закрытия
    // ПОСЛЕ формации, ЗГ гл. 2); bandBreakIndex — резерв, если пересчёт ничего
    // не нашёл, и только если он не раньше формации (иначе look-ahead).
    const ownBreakIdx = (z: Zone): number => {
      if (!z.bookBand) return -1;
      const sci = z.bookBand.startCheckIndex ?? 0;
      const { startCheckIndex, ...band } = z.bookBand;
      const scan = firstOwnBreakIndex(candles, [band], sci, params.breakPct);
      if (scan >= 0) return scan;
      if (z.bandBreakIndex !== undefined && z.bandBreakIndex >= 0 && z.bandBreakIndex >= sci) {
        return z.bandBreakIndex;
      }
      return -1;
    };
    const coveredByEarlierBand = (z: Zone): boolean => {
      if (!z.bookBand) return false;
      // Индекс первого СОБСТВЕННОГО закрытия z за её дальней границей. Для
      // слитых кластеров это bandBreakIndex — индекс ПЕРВОГО собственного
      // закрытия одной из исходных полос за СВОЕЙ дальней границей (bar 46),
      // а не os+1 более поздней полосы и не расширенная граница кластера.
      // N4/look-ahead (настройка проекта): если z сформирована ПОЗЖЕ пробивающего
      // события (startCheckIndex позже индекса o), «более ранний связанный пробой»
      // для неё не является собственным фактом — зона живёт со момента
      // формирования (ЗГ гл. 2), подавление запрещено.
      const zSci = z.bookBand.startCheckIndex ?? 0;
      // F2/N4: единый индекс собственного закрытия (см. ownBreakIdx) — тот же,
      // что использует routeBookZones, иначе тай-брейк расходится с флипом.
      const zi = ownBreakIdx(z);
      if (zi < 0 || zi < zSci) return false;
      // Подавление допускается только внутри ОДНОЙ корзины (support/role).
      // Настройка проекта, не из книг.
      // Полоса противоположной роли с более ранним собственным закрытием —
      // это ДРУГОЙ факт пробоя (например, окно вниз [100.5…102] пробито
      // вверх bar'ом 23, а long-body полоса поддержки пробита вниз позже):
      // живая зона окна не должна удаляться из своей корзины из-за чужой
      // полосы противоположного направления.
      // Роль-ориентированное множество: сравниваются только полосы с ОДНОЙ И
      // ТОЙ ЖЕ книжной ролью (настройка проекта, не из книг). Разнородные
      // полосы (например, дожи-сопротивление [99.5…100.8] и long-body
      // поддержка [99.5…101.5]) — это разные факты, подавлять их друг другом
      // нельзя.
      const sameRole = (o: Zone): boolean =>
        o.bookBand !== undefined && o.bookBand.role === z.bookBand!.role;
      const allBook = (z.bookBand.role === 'support' ? bookSupRaw : bookResRaw)
        .filter(sameRole);

      // N2/F2-согласование: подавление «связанным более ранним пробоем» допустимо
      // только если ранняя полоса действительно ЖИВАЯ в своей исходной роли.
      // Если она была пробита и ушла во флип (полярность ЯС гл. 11), её старый
      // индекс закрытия не является актуальным фактом — иначе легитимный
      // полярный флип терялся бы вместе с зоной (полоса скрыта И зона
      // подавлена → уровень пропадал из обеих корзин). Настройка проекта.
      // issuedSet — фактический список выданных зон (фаза 1 маршрутизации).
      let dominated = false;
      allBook.forEach((o) => {
        // Подавление допускается только полосой, реально присутствующей в
        // выдаче (живая или флипнутая) — см. комментарий N2/F2 выше.
        if (!issuedSet.has(o)) return;
        if (o === z || !o.bookBand) return;
        // Флипнутая в фазе 1 полоса не подавляет другие полосы своей исходной
        // роли — она уже не живой уровень в этой роли (полярность ЯС гл. 11;
        // см. комментарий flippedRawSet). Настройка проекта, не из книг.
        if (flippedRawSet.has(o)) return;
        // Подавлять можно только ПОЛНОСТЬЮ накрытую полосу: если дальняя
        // граница z лежит ВНЕ чужой полосы, закрытие за неё — самостоятельный
        // факт пробоя именно z (ЗГ гл. 2), а не связанное событие. Иначе
        // живая зона (например, окно [100…102] с close=98 над его lo)
        // ошибочно удалялась бы из корзины.
        // epsilon 1e-9 и критерий «полного накрытия» — настройка проекта, не из книг.
        const covers =
          o.bookBand.lo <= z.bookBand!.lo + 1e-9 && o.bookBand.hi >= z.bookBand!.hi - 1e-9;
        if (!covers) return;
        // F2/N4 (настройка проекта, не из книг): полоса z с СОБСТВЕННЫМ
        // подтверждённым закрытием за своей дальней границей (после своей
        // формации) несёт свою хронологию «пробой → возврат → удержание»
        // (ЗГ гл. 2) и не подавляется «связанным более ранним пробоем».
        // Легитимный полярный флип не должен теряться вместе с зоной — тот
        // же дефект класса N2 (полоса скрыта И зона подавлена → уровень
        // исчезает из обеих корзин). Для полос БЕЗ собственного пробоя
        // (bbi отсутствует / раньше формации) прежняя семантика подавления
        // дубликатов сохранена полностью.
        if (ownConfirmedBreak(z) >= 0) return;
        const oi = ownBreakIdx(o);
        if (oi < 0 || oi > zi) return;
        if (oi < zi) dominated = true;
        // Тай-брейк при ОДНОМ связанном закрытии (один и тот же пробой уровня,
        // напр. обе long-body полосы bar 46): остаётся более ранняя/широкая
        // полоса — именно она несёт полярность, дубликаты подавляются.
        // Сам тай-брейк по formedAt/ширине — настройка проекта, не из книг.
        else if (
          o.formedAt < z.formedAt ||
          (o.formedAt === z.formedAt &&
            (o.bookBand.hi - o.bookBand.lo) > (z.bookBand!.hi - z.bookBand!.lo))
        ) dominated = true;
      });
      return dominated;
    };
    /**
     * F2 (полное решение): re-break — ЗАКРЫТИЕ за дальней границей полосы
     * ПОСЛЕ бара возврата/удержания (скан строго от returnIdx+1 — бар возврата
     * сам содержит это закрытие и не может считаться его аннулированием;
     * look-ahead нет: все проверки после формации и после возврата). Если
     * re-break есть, обратный флип аннулирует полярность (ЯС гл. 11 —
     * полярность симметрична). lastClose-фильтр (минимум по приёмке F2):
     * последнее закрытие обязано оставаться на стороне новой роли, в той же
     * конвенции дальней границы, что и скан пробоя:
     *   поддержка → lastClose >= band.lo*(1-breakPct);
     *   сопротивление → lastClose <= band.hi*(1+breakPct).
     */
    const polarityStatus = (
      band: BookBand, breakIdx: number, polRole: 'support' | 'resistance',
    ): { held: boolean; reBreak: boolean; revertToOriginal: boolean } => {
      if (lastCandle === undefined) return { held: false, reBreak: false, revertToOriginal: false };
      const lastHolds = polRole === 'support'
        ? lastCandle.close >= band.lo * (1 - params.breakPct)
        : lastCandle.close <= band.hi * (1 + params.breakPct);
      // F2 (настройка проекта): бар возврата = КАСАНИЕ полосы (high >= lo &&
      // low <= hi) И ЗАКРЫТИЕ за полосой (для polRole='resistance' — close <
      // lo: цена вернулась к пробитой поддержке снизу и отвергнута — ЯС гл. 11
      // «прежняя поддержка становится новым сопротивлением»; зеркально для
      // polRole='support'). Требование закрытия обязательно: без него любой
      // бар, просто проткнувший полосу тенью при удержании цены по ту сторону,
      // ошибочно считался бы возвратом. Финальная проверка удержания —
      // lastHolds по последнему закрытию (ЗГ гл. 2 — «пока цены закрытия
      // держатся выше поддержки, она остается в силе»).
      let returnIdx = -1;
      for (let i = breakIdx + 1; i < candles.length; i++) {
        const c = candles[i];
        if (c.high >= band.lo && c.low <= band.hi) {
          // F2 (ЯС гл. 11 — «прежняя поддержка становится новым сопротивлением,
          // прежнее сопротивление — новой поддержкой»): бар возврата касается
          // полосы и закрывается на её границе со стороны новой роли:
          //  - polRole='resistance' (бывшая поддержка): возврат СНИЗУ — close
          //    внутри полосы (>= lo, <= hi); дальнейшее удержание над зоной
          //    проверяется separately через lastHolds (ЗГ гл. 2);
          //  - polRole='support' (бывшее сопротивление): возврат СВЕРХУ — close
          //    строго ниже полосы (< lo), зеркально свинговому addPolarityLevels.
          // Раньше для polRole='support' требовалось close > hi — это описывало
          // пробой полосы вверх, а не возврат к ней снизу; полярный флип
          // поддержки в сопротивление никогда не возникал (падающий тест
          // задачи 2). Настройка конвенции, книжный смысл сохранён.
          if (polRole === 'resistance'
                ? c.close >= band.lo && c.close <= band.hi
                : c.close < band.lo) {
            returnIdx = i; break;
          }
        }
      }
      if (returnIdx < 0) return { held: false, reBreak: false, revertToOriginal: false };
      // F2 (минимум по приёмке): последнее закрытие обязано удерживать новую
      // роль. Если это НЕ так, но возврат был — разрешаем ОБРАТНЫЙ флип
      // (полное решение F2, ЯС гл. 11 — «полярность симметрична», ЗГ гл. 2 —
      // валидность в настоящем времени): зона возвращается в ИСХОДНУЮ роль.
      // Пример приёмки: поддержка [99…100.6] пробита закрытием 98.5, возврат
      // снизу удержан (флип в сопротивление), затем close=101.5 → зона НЕ
      // выдаётся как сопротивление; как поддержка она жива снова (цена над
      // полосой). Отдельный флаг для вызывающей стороны:
      if (!lastHolds) return { held: false, reBreak: false, revertToOriginal: true };
      // re-break = ЗАКРЫТИЕ за дальней границей полосы ПОСЛЕ бара возврата,
      // но НЕ само последнее закрытие графика. Если последнее закрытие и есть
      // возврат (цена ушла от полосы и новых баров нет), то «в настоящем
      // времени» зона держится — флип валиден (ЗГ гл. 2). Требовать от последнего
      // бара одновременно быть возвратом и его аннулированием логически
      // невозможно: close > hi исключает close < lo*(1-breakPct).
      const lastIdx = candles.length - 1;
      let reBreak = false;
      for (let i = returnIdx + 1; i < candles.length; i++) {
        // Единственный бар после возврата, если он же последний: новое
        // закрытие ещё не появилось — «в настоящем времени» зона держится
        // (ЗГ гл. 2), аннулировать флип нечем.
        if (i === lastIdx) continue;
        const c = candles[i];
        if (polRole === 'resistance' && c.close > band.hi * (1 + params.breakPct)) { reBreak = true; break; }
        // F2 (приведение комментария в соответствие с кодом): для polRole='support'
        // (бывшее сопротивление, ставшее поддержкой) аннулированием флипа является
        // ЗАКРЫТИЕ НИЖЕ дальней границы ИСХОДНОЙ полосы — т.е. тот же уровень, за
        // который цена изначально закрылась при пробое вверх (ЗГ гл. 2: зона жива,
        // «пока цены закрытия держатся выше поддержки»). Раньше здесь стояло
        // `c.close < band.lo * (1 - breakPct)` — сравнение с БЛИЖНЕЙ границей
        // полосы: оно не являлось зеркалом ветки сопротивления и никогда не
        // срабатывало для реальных возвратов (условие слабее удержания).
        if (polRole === 'support' && c.close < band.hi * (1 - params.breakPct)) { reBreak = true; break; }
      }
      return { held: lastHolds, reBreak, revertToOriginal: false };
    };

    // F2/N4 (настройка проекта, не из книг): собственный подтверждённый пробой
    // полосы делегируется ЕДИНОМУ ownBreakIdx (см. выше) — та же функция для
    // coveredByEarlierBand и routeBookZones. Приоритет — пересчёт по собственной
    // полосе строго от startCheckIndex (look-ahead исключён, ЗГ гл. 2 «только
    // закрытия после формации»); bandBreakIndex из levels.dedupeZones — только
    // резерв (вычисляется по объединённой границе кластера и может расходиться
    // с собственным сканом; без унификации тай-брейк подавления выбирал не ту
    // «несущую» полосу, и легитимный полярный флип терялся — падающий тест
    // задачи 2 «возврат снизу и удержание»).
    const ownConfirmedBreak = (z: Zone): number => ownBreakIdx(z);

    const dedupeLinked = (zones: Zone[]): Zone[] => zones.filter((z) => !coveredByEarlierBand(z));

    const routeBookZones = (
      raw: Zone[], origRole: 'support' | 'resistance',
      alive: Zone[], flipped: Zone[], issued: Zone[],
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
        // F2/N4: приоритет — собственный пересчёт от startCheckIndex полосы
        // (см. ownConfirmedBreak); чужой ранний bandBreakIndex кластера больше
        // не подменяет фазу «пробой → возврат → удержание» этой полосы.
        breakIdx = ownConfirmedBreak(z);
        if (breakIdx < 0) { alive.push(z); issued.push(z); continue; }
        const polRole: 'support' | 'resistance' = origRole === 'support' ? 'resistance' : 'support';
        // F2 (ЗГ гл. 2 — «пока цены закрытия держатся выше поддержки, она
        // остается в силе»; ЯС гл. 11 — полярность симметрична): полное
        // решение — повторная хронология с обратным флипом. polarityStatus:
        //  - held: возврат к полосе + удержание ПОСЛЕДНЕГО закрытия на стороне
        //    новой роли (минимум по приёмке F2: close=101.5 над [99…100.6] →
        //    зона НЕ выдаётся как сопротивление);
        //  - reBreak: после бара возврата цена ЗАКРЫТИЕМ снова прошла дальнюю
        //    границу полосы — исходный флип аннулируется.
        const st = polarityStatus(band, breakIdx, polRole);
        if (st.held && !st.reBreak) {
          const fz = {
            ...z,
            reasons: [...z.reasons, `полярность: книжная полоса ${origRole === 'support' ? 'поддержки' : 'сопротивления'} пробита по закрытию → ${polRole === 'support' ? 'поддержка' : 'сопротивление'} (ЯС гл. 11)`],
          };
          flipped.push(fz);
          issued.push(fz);
          // Флип несёт исходная полоса z: помечаем её в flippedRawSet, чтобы в
          // фазе 2 она не подавляла другие полосы своей исходной роли
          // (настройка проекта, см. комментарий flippedRawSet).
          flippedRawSet.add(z);
        } else if (st.revertToOriginal) {
          // F2 полное решение (ЯС гл. 11 — «полярность симметрична»): возврат
          // к полосе был, но последнее закрытие ушло на сторону ИСХОДНОЙ роли
          // (пример приёмки: поддержка [99…100.6] пробита close=98.5, возврат
          // снизу удержан, затем close=101.5 → как сопротивление зона НЕ
          // выдаётся; как поддержка она жива снова). Зона возвращается в
          // исходную корзину без полярной метки.
          alive.push(z);
          issued.push(z);
        }
        // Иначе: пробита без подтверждённого удержания новой роли последним
        // закрытием — зона не выдаётся ни в одной роли. ЗГ гл. 2 говорит о
        // валидности зоны в НАСТОЯЩЕМ ВРЕМЕНИ («пока цены закрытия держатся
        // выше поддержки, она остается в силе»): если последнее закрытие не на
        // стороне роли, зону нельзя показывать ни как поддержку, ни как
        // сопротивление. Раньше здесь был «обратный флип» в исходную корзину —
        // он противоречил и тексту ЗГ гл. 2, и первому тесту задачи 2 (пробитая
        // поддержка не должна возвращаться как поддержка). Удалён (комментарий
        // приведён в соответствие с кодом).
      }
    };


    const bookSupportAlive: Zone[] = [];
    const bookResistanceAlive: Zone[] = [];
    // Флипнутые зоны финальной маршрутизации (для N2-пост-фильтра свингов).
    const bookFlippedSup: Zone[] = [];
    const bookFlippedRes: Zone[] = [];
    // Двухфазная маршрутизация (N2/F2-согласование, настройка проекта):
    //  фаза 1 — предварительная маршрутизация СЫРЫХ книжных полос, чтобы
    //    получить фактический список «выданных» (alive + flipped + revert).
    //    Именно он используется как issuedSet в coveredByEarlierBand:
    //    подавление «связанным более ранним пробоем» допустимо только полосой,
    //    реально присутствующей в выдаче (иначе легитимный полярный флип
    //    терялся бы вместе с зоной — см. комментарий N2 ниже).
    //  фаза 2 — dedupeLinked по этому множеству, затем финальная маршрутизация
    //    отфильтрованных списков в итоговые корзины.
    // Фаза 1: сырые полосы → временные корзины alive/flipped. В issued попадают
    // только реально выдаваемые зоны (живые в своей роли, флипнутые и вернувшиеся
    // к исходной роли — см. polarityStatus/revertToOriginal).
    const preSupAlive: Zone[] = []; const preResAlive: Zone[] = [];
    const preSupFlip: Zone[] = []; const preResFlip: Zone[] = [];
    const issued: Zone[] = [];
    // Ключевая тонкость: flipped.push кладёт флипнутую зону в корзину
    // ПРОТИВОПОЛОЖНОЙ исходной роли (support-полоса → flipped=сопротивление),
    // поэтому вызов routeBookZones(bookSupRaw, 'support', …) должен передавать
    // корзины так: alive = поддержка, flipped = сопротивление.
    routeBookZones(bookSupRaw, 'support', preSupAlive, preResFlip, issued);
    routeBookZones(bookResRaw, 'resistance', preResAlive, preSupFlip, issued);
    issuedSet = new Set<Zone>([...preSupAlive, ...preResAlive, ...preSupFlip, ...preResFlip]);
    // Фаза 2: подавление связанным более ранним пробоем — только полосами из
    // фактической выдачи (issuedSet), затем финальная маршрутизация.
    const bookSup = dedupeLinked(bookSupRaw);
    const bookRes = dedupeLinked(bookResRaw);
    flippedRawSet.clear(); // в финальной маршрутировке флаг не используется
    routeBookZones(bookSup, 'support', bookSupportAlive, bookFlippedRes, issued);
    routeBookZones(bookRes, 'resistance', bookResistanceAlive, bookFlippedSup, issued);

    // N2 (настройка проекта, не из книг): пост-фильтр подавления свинг-зон —
    // только по ФАКТИЧЕСКИ ВЫДАННЫМ книжным полосам (alive + flipped).
    // Раньше подавление шло по факту пробоя полосы ещё до маршрутизации;
    // если полоса была пробита без возврата (книжная зона скрыта), уровень
    // пропадал из обеих корзин. КНИГА (ЯС гл. 11): прежний экстремум остаётся
    // ориентиром сам по себе — в этом случае свинг сохраняется.
    // Флипнутые зоны включаются: они тоже реально выданы (в корзине новой роли).
    const issuedBookBands: Array<{ lo: number; hi: number }> = [
      ...bookSupportAlive, ...bookResistanceAlive,
      ...bookFlippedSup, ...bookFlippedRes,
    ].filter((z) => z.bookBand !== undefined).map((z) => ({
      lo: z.bookBand!.lo, hi: z.bookBand!.hi,
    }));
    const swingSuppressedByIssuedBook = (zone: Zone): boolean => {
      if (zone.bookBand || !zone.sources.includes('swing')) return false;
      const zoneLo = zone.level - zone.halfWidth;
      const zoneHi = zone.level + zone.halfWidth;
      return issuedBookBands.some((b) =>
        b.lo <= zoneHi && zoneLo <= b.hi && (b.lo >= zoneLo || b.hi <= zoneHi));
    };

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

    // F2 (полярность, ЯС гл. 11 — «прежняя поддержка становится новым
    // сопротивлением»): флипнутые книжные зоны добавляются в корзину НОВОЙ
    // роли ОТДЕЛЬНЫМ списком. Раньше они попадали только в bookSupportAlive /
    // bookResistanceAlive через revertToOriginal (без полярной метки), а сами
    // флипы (bookFlippedRes / bookFlippedSup) терялись на этом шаге сборки —
    // легитимный полярный флип не доходил до выдачи (падающий тест задачи 2
    // «возврат снизу и удержание»). Настройка маршрутизации, не из книг;
    // книжное правило — ЯС гл. 11, ЗГ гл. 2 (валидность по последнему
    // закрытию обеспечена polarityStatus/lastHolds).
    const allSupport = [
      ...bookSupportAlive,
      ...bookFlippedSup,
      ...pureNonBook(nonBookSup).filter((z) => inOwnRole(z, 'support')),
    ];
    const allResistance = [
      ...bookResistanceAlive,
      ...bookFlippedRes,
      ...pureNonBook(nonBookRes).filter((z) => inOwnRole(z, 'resistance')),
    ];

    const support = allSupport
      .filter(significant)
      .filter((z) => !swingSuppressedByIssuedBook(z)) // N2 (настройка проекта)
      .filter((z) => !flipDupSuppressed(z)) // F2 (настройка проекта, см. выше)
      .sort(significance)
      .slice(0, this.MAX_ZONES_PER_SIDE)
      .sort((a, b) => b.level - a.level);

    const resistance = allResistance
      .filter(significant)
      .filter((z) => !swingSuppressedByIssuedBook(z)) // N2 (настройка проекта)
      .filter((z) => !flipDupSuppressed(z)) // F2 (настройка проекта, см. выше)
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
    // N2 (настройка проекта, не из книг): предикат подавления свинг-зоны по
    // фактически ВЫДАННЫМ книжным полосам; передаётся из collect() после
    // маршрутизации routeBookZones.
    suppressionPredicate?: (zoneLo: number, zoneHi: number) => boolean,
  ) {
    const lookback = Math.min(params.lookback, candles.length);
    const tol = params.tolerance;
    const windowCandles = candles.slice(candles.length - lookback);

    // Группируем свинги в зоны (кластеризация)
    const zoneDefs: Array<{ level: number; firstIndex: number; members: number[]; formedAt: number }> = [];
    for (const swing of findSwings(candles, lookback, params.swingSpan)) {
      const hit = zoneDefs.find((z) =>
        z.members.some((m) => Math.abs(swing.level - m) / m <= tol));
      if (hit) {
        hit.firstIndex = Math.min(hit.firstIndex, swing.index);
        hit.formedAt = Math.min(hit.formedAt, candles[swing.index]?.time ?? 0);
        if (!hit.members.includes(swing.level)) hit.members.push(swing.level);
      } else {
        zoneDefs.push({ 
          level: swing.level, 
          firstIndex: swing.index, 
          members: [swing.level],
          formedAt: candles[swing.index]?.time ?? 0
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

    // N1: единый список книжных полос длинных тел (bookLongBodyBands) — тот же,
    // из которого addLongBodyLevels формирует зоны; дублирующий гейт удалён.
    // N2: само подавление перенесено в collect() (пост-фильтр по фактически
    // выданным книжным зонам), поэтому здесь полосы не сканируются на пробой.
    const coveredByBookBreak = (level: number, halfWidth: number): boolean => {
      if (!suppressionPredicate) return false;
      const zoneLo = level - halfWidth;
      const zoneHi = level + halfWidth;
      return suppressionPredicate(zoneLo, zoneHi);
    };

    for (const zone of zoneDefs) {
      const hwCenter = zoneHalfWidth(zone.level);
      const spread = Math.max(...zone.members.map((m) => Math.abs(m - zone.level)));
      const halfWidth = hwCenter + spread;
      // Связанный пробой (N2): свинг-зона подавляется только если перекрывается
      // с книжной полосой, ФАКТИЧЕСКИ ВЫДАННОЙ зоной после маршрутизации
      // (см. suppressionPredicate в collect()). КНИГА (ЯС гл. 11): прежний
      // экстремум остаётся ориентиром сам по себе — если полоса пробита, но
      // возврата/удержания не было и книжная зона скрыта, свинг НЕ подавляется.
      if (coveredByBookBreak(zone.level, halfWidth)) continue;
      let supTouches = 0;
      let resTouches = 0;
      let lastSupTime = 0;
      let lastResTime = 0;
      let supVolSum = 0;
      let resVolSum = 0;

      for (let j = zone.firstIndex + 1; j < candles.length; j++) {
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

      // МЕЛОЧЬ (приведение к lastClose): классификация источника по ПОСЛЕДНЕМУ
      // ЗАКРЫТИЮ, а не по live-цене — финальная классификация в collect() тоже
      // идёт по lastClose; только закрытые бары (без look-ahead).
      const lastCloseSrc = candles.length > 0 ? candles[candles.length - 1].close : price;
      const asSupport = supTouches > 0 && zone.level <= lastCloseSrc;
      const asResistance = resTouches > 0 && zone.level >= lastCloseSrc;

      if (asSupport) {
        addLevelToMap(
          supMap, zone.level, `свинг-зона: ${supTouches} касание(й) поддержки`,
          lastSupTime, tol, supTouches,
          // ЗАДАЧА 9: touchVolumeSum — проектная формула относительного объёма
          // касаний (принцип ЯС гл. 11 книжный, числа — проекта).
          { source: 'swing', halfWidth, formedAt: zone.formedAt, touchVolumeSum: supVolSum },
        );
      }
      if (asResistance) {
        addLevelToMap(
          resMap, zone.level, `свинг-зона: ${resTouches} касание(й) сопротивления`,
          lastResTime, tol, resTouches,
          { source: 'swing', halfWidth, formedAt: zone.formedAt, touchVolumeSum: resVolSum },
        );
      }
    }
  }

  /**
   * 2. Полярность: пробитые уровни меняют роль
   * FIX: добавлена проверка возврата к пробитому уровню (гл. 11).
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
      const fromIdx = Math.max(swing.index + 1, candles.length - 40);
      const formedAt = candles[swing.index]?.time ?? swing.time;
      if (swing.type === 'high') {
        // Строгая хронология Нисона: сначала закрытие выше сопротивления,
        // затем (не раньше) возврат и удержание его как поддержки.
        const breakIndex = candles.findIndex((c, index) =>
          index >= fromIdx && c.close > swing.level * (1 + BREAK_PCT));
        if (breakIndex < 0) continue;
        const returnIndex = candles.findIndex((c, index) =>
          index > breakIndex &&
          c.high >= swing.level * (1 - BREAK_PCT) &&
          c.low <= swing.level * (1 + BREAK_PCT) &&
          c.close > swing.level);
        if (returnIndex >= 0 && last.close > swing.level) {
          addLevelToMap(
            supMap, swing.level, 'полярность: пробитое сопротивление → поддержка',
            candles[returnIndex].time, params.tolerance, 1,
            { source: 'polarity', formedAt },
          );
        }
      } else {
        const breakIndex = candles.findIndex((c, index) =>
          index >= fromIdx && c.close < swing.level * (1 - BREAK_PCT));
        if (breakIndex < 0) continue;
        const returnIndex = candles.findIndex((c, index) =>
          index > breakIndex &&
          c.low <= swing.level * (1 + BREAK_PCT) &&
          c.high >= swing.level * (1 - BREAK_PCT) &&
          c.close < swing.level);
        if (returnIndex >= 0 && last.close < swing.level) {
          addLevelToMap(
            resMap, swing.level, 'полярность: пробитая поддержка → сопротивление',
            candles[returnIndex].time, params.tolerance, 1,
            { source: 'polarity', formedAt },
          );
        }
      }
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

        // МЕЛОЧЬ: классификация MA по последнему ЗАКРЫТИЮ, а не live-price
        // (финал в collect() тоже по lastClose). Настройка проекта.
        const lastCloseMa = candles[candles.length - 1]?.close ?? price;
        if (maVal <= lastCloseMa) {
          addLevelToMap(supMap, maVal, `MA${period}`, lastTime, tolerance, 1, { source: 'ma' });
        } else {
          addLevelToMap(resMap, maVal, `MA${period}`, lastTime, tolerance, 1, { source: 'ma' });
        }
      }
    }
  }

  /**
   * 4. Объёмные климасы — только ПОСЛЕ предшествующего движения (ЗАДАЧА 7).
   * Книга (ЯС гл. 15, глоссарий): «кульминация продаж — резкое падение цены на
   * фоне большого объема торгов ПОСЛЕ периода длительного снижения»;
   * «выпуск пара — разворот... после сильного и быстрого движения цены».
   * Поэтому бычий сигнал (большой объём + белая свеча после спада) — это
   * «кульминация продаж» (selling climax, ЯС Глоссарий Б); медвежий (большой
   * объём + чёрная свеча после ралли) — «выпуск пара» (blow-off). F5: термины
   * по Глоссарию Б (раньше были перепутаны местами в текстах причин).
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

      const prevClose = candles[globalIdx - CONTEXT].close;
      const movePct = (c.close - prevClose) / prevClose;
      // Проектный минимальный размер предшествующего движения (0.5%).
      const MIN_MOVE = 0.005;

      if (c.isBullish && movePct <= -MIN_MOVE) {
        // F5 (ЯС Глоссарий Б): «Кульминация продаж (Selling Climax) — резкое
        // падение цены на фоне большого объема торгов после периода длительного
        // снижения, сменяющееся разворотом вверх». Раньше термин был подписан
        // как «климакс покупок» — перепутан с зеркальным случаем; логика
        // детекции не менялась, исправлен только текст (терминология).
        addLevelToMap(
          supMap, c.low,
          'кульминация продаж (selling climax) после спада → бычий контекст → поддержка (ЯС гл. 15, Глоссарий Б; экстремум как зона и порог 2×avg — проектная операционализация, не из книг)',
          c.time, tolerance, 1, { source: 'volume', formedAt: c.time },
        );
      } else if (!c.isBullish && movePct >= MIN_MOVE) {
        // F5 (ЯС Глоссарий Б): «Выпуск пара (Blow-Off) — разворот на вершине…
        // после сильного и быстрого движения цены в направлении наблюдавшегося
        // ранее тренда. Выпуск пара обычно сопровождается необычно высоким
        // объемом торгов». Термин «климакс продаж» здесь был ошибочен.
        addLevelToMap(
          resMap, c.high,
          'выпуск пара (blow-off) после ралли → медвежий контекст → сопротивление (ЯС гл. 15, Глоссарий Б; экстремум как зона и порог 2×avg — проектная операционализация, не из книг)',
          c.time, tolerance, 1, { source: 'volume', formedAt: c.time },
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
          c.time, params.tolerance, 1,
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
          c.time, params.tolerance, 1,
          {
            source: 'doji', halfWidth: (hi - lo) / 2, formedAt: c.time,
            startCheckIndex: i + 1, bookBand: { lo, hi, role: 'resistance' },
          },
        );
      }
    }
  }

  /**
   * N1: ЕДИНЫЙ источник истины для книжных полос длинных тел (ЗГ гл. 2).
   * Список используется и как зоны (addLongBodyLevels), и как подавляющие
   * полосы (coveredBreakBands в addTouchBasedLevels) — раньше гейты расходились
   * (в одном был доп. фильтр isLongCandle/avgBody), из-за чего полоса могла
   * подавлять свинг-зоны, не будучи выданной как зона.
   * Книжный критерий (ЗГ гл. 2, глоссарий): «Длина тела должна, как минимум,
   * втрое превосходить длину предыдущих тел» — только это. Книга прямо
   * включает в зону нижнюю/верхнюю тень, поэтому проектный фильтр
   * isLongCandle (body > 0.6*диапазона) из гейта УБРАН: он отсекал ровно те
   * свечи с большой тенью, для которых глава и написана.
   * Инженерная защита (не из книг): без предыдущей свечи или при нулевом её
   * теле отношение к «телу предыдущей» не определено — полосу не формируем.
   */
  static bookLongBodyBands(
    candles: Candle[],
    params: ZoneParams,
  ): Array<{ index: number; lo: number; hi: number; role: BookBandRole; shadowOnly: boolean }> {
    const bands: Array<{ index: number; lo: number; hi: number; role: BookBandRole; shadowOnly: boolean }> = [];
    for (let i = 1; i < candles.length; i++) {
      const c = candles[i];
      const prev = candles[i - 1];
      if (!prev || !(prev.body > 0)) continue; // инженерная защита (не из книг)
      if (!(c.body >= 3 * prev.body)) continue; // книжный критерий ЗГ гл. 2
      const mid = (c.open + c.close) / 2;
      if (c.isBullish) {
        // shadowOnly (НЕ из книг): нижняя тень длиннее тела — полоса [low…mid]
        // целиком уходит в тень бара-предшественника/импульса (настройка проекта).
        bands.push({ index: i, lo: c.low, hi: mid, role: 'support', shadowOnly: (mid - c.low) > c.body });
      } else {
        bands.push({ index: i, lo: mid, hi: c.high, role: 'resistance', shadowOnly: (c.high - mid) > c.body });
      }
    }
    // F2/N4 (настройка проекта, не из книг): проекция полос на карту уровней.
    // Если две полосы пересекаются по диапазону и имеют ОДНУ роль, более
    // поздняя полоса не может быть выдана как отдельный уровень: при
    // маршрутизации она неизбежно подавляется более ранней связанной полосой
    // (coveredByEarlierBand), и её собственный пробой/флип теряется. Чтобы
    // хронология «пробой → возврат → удержание» (ЗГ гл. 2) считалась по
    // единой объединённой полосе, пересекающиеся одно-ролевые полосы
    // сливаются здесь же — в ЕДИНОМ источнике (N1): зоны и подавление всегда
    // используют один и тот же список. Это же слияние обеспечивает инвариант
    // N3 («в выдаче нет двух книжных зон ближе 0.5%») для long-body полос.
    //
    // F2/N4 (уточнение): слияние ГЕОМЕТРИИ (lo/hi) выполняется, но индекс
    // формации остаётся У РАННЕЙШЕГО бара-образователя. Иначе маршрут
    // routeBookZones сканировал бы закрытия только ПОСЛЕ позднего бара и
    // терял фазы «пробой → возврат → удержание», начатые сразу после раннего
    // (падающий тест задачи 2). Тай-брейк coveredByEarlierBand согласован:
    // несущая полоса — та, что раньше пробила свою ДАЛЬНЮЮ границу; здесь это
    // ранняя полоса, её sci и сохраняется.
    const merged: typeof bands = [];
    for (const b of bands) {
      let joined = false;
      for (let k = merged.length - 1; k >= 0; k--) {
        const m = merged[k]!;
        if (m.role !== b.role) continue;
        // Пересечение диапазонов полос (строгое: касание границ не сливаем).
        if (m.lo < b.hi && b.lo < m.hi) {
          m.lo = Math.min(m.lo, b.lo);
          m.hi = Math.max(m.hi, b.hi);
          // Индекс формации — минимальный (ранняя полоса несёт хронологию).
          m.index = Math.min(m.index, b.index);
          joined = true;
          break;
        }
      }
      if (!joined) merged.push({ ...b });
    }
    return merged;
  }

  /**
   * 5. Длинное тело — ОДНА зона, а не две точки (ЗГ гл. 2, рис. 2.11).
   * Полосы берутся из ЕДИНОГО источника bookLongBodyBands (N1); гейт — только
   * книжный критерий «тело >= 3x тела предыдущей свечи» (ЗГ гл. 2, глоссарий).
   * Проектные фильтры isLongCandle и body > 1.5*avgBody(60) из гейта УБРАНЫ
   * (F1): avgBody в книгах нет, а isLongCandle отсекал свечи с большой тенью,
   * которые книга прямо включает в зону («включая и минимум нижней тени»).
   * Цитата: «Откат цен должен встретить поддержку либо на уровне середины
   * длинного белого тела, либо в основании всей белой свечи, включая и нижнюю
   * тень». Глоссарий ЗГ: поддержка «от середины до основания белой свечи
   * (включая и минимум нижней тени)»; для чёрной — сопротивление «от середины
   * до вершины свечи (включая верхнюю тень)».
   * Поэтому белая свеча даёт одну зону [c.low … mid], чёрная — [mid … c.high]
   * (по образцу addWindowLevels: level=середина полосы, halfWidth=её полуширина).
   * Книжный критерий «длинного тела» (ЗГ гл. 2): тело >= 3x тела ПРЕДЫДУЩЕЙ свечи.
   */
  private static addLongBodyLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: ZoneParams
  ) {
    // F2/N1 (конвенция индексов): полосы строятся по ОКНУ lookback (как в
    // addPolarityLevels/addTouchBasedLevels), но индексы startCheckIndex/
    // bandBreakIndex — ГЛОБАЛЬНЫЕ для массива candles: все сканеры маршрутизации
    // (ownBreakIdx, coveredByEarlierBand, routeBookZones/polarityStatus)
    // работают по ПОЛНОМУ массиву candles. Если хранить локальные индексы окна,
    // они читаются как глобальные и фазы «пробой → возврат → удержание»
    // сдвигаются на startIdx баров вперёд — легитимный полярный флип теряется.
    // Конвенция согласована с addWindowLevels (gi()-сдвиг). Настройка проекта,
    // книжная геометрия полос не менялась.
    // F2 (приведение к конвенции остальных источников): полосы строятся по ОКНУ
    // lookback (как в addPolarityLevels/addTouchBasedLevels), индексы
    // startCheckIndex/bandBreakIndex — ГЛОБАЛЬНЫЕ для массива candles: все
    // сканы (ownBreakIdx, coveredByEarlierBand, routeBookZones) работают по
    // полному массиву; локальные индексы окна читались бы как глобальные и
    // сдвигали фазы «пробой → возврат → удержание» (потеря легитимного
    // полярного флипа, ЗГ гл. 2 / ЯС гл. 11). Настройка проекта (конвенция
    // окон), книжная геометрия не менялась.
    const lookback = Math.min(params.lookback, candles.length);
    const startIdx = candles.length - lookback;
    const win = candles.slice(startIdx);

    for (const b of ZoneVoter.bookLongBodyBands(win, params)) {
      // F1 (ЗГ гл. 2): полоса строится ТОЛЬКО по книжному гейту (тело >= 3x
      // тела предыдущей свечи). Дополнительные проектные фильтры «книжную»
      // свечу не просеивают: ЗГ гл. 4 — «стандартные параметры свечных моделей
      // должны служить лишь общим ориентиром».
      // Исключение (НЕ из книг, настройка проекта): полосы, целиком уходящие в
      // нижнюю/верхнюю тень (shadowOnly), зоной НЕ выдаются — они также
      // исключаются из списка подавления (N1: единый источник для зон и для
      // suppression). См. bookLongBodyBands.

      // b.index — ЛОКАЛЬНЫЙ индекс окна win; gi(b.index) переводит его в
      // глобальный индекс candles (конвенция addWindowLevels). Все поля
      // startCheckIndex/bandBreakIndex ниже хранятся ГЛОБАЛЬНЫМИ индексами.

      if (b.shadowOnly) continue;
      const c = win[b.index]!;
      {
        // Полоса берётся из ЕДИНОГО источника (N1): lo/hi уже книжные
        // ([c.low … mid] для белой, [mid … c.high] для чёрной, ЗГ гл. 2).

        // Индекс бара, СЛЕДУЮЩЕГО за длинной свечой: с него считается пробой
        // по закрытию (задача 2, ЗГ гл. 2 — «пока цены закрытия держатся выше
        // поддержки, она остается в силе»).
        const startCheckIndex = b.index + 1;
        // F2/N4 (настройка проекта, согласование конвенции индексов): поле
        // bookBand.startCheckIndex хранится ОТНОСИТЕЛЬНО массива candles,
        // передаваемого в collect() — как bandBreakIndex и как gi()-конвенция
        // addWindowLevels. Раньше сюда писался ЛОКАЛЬНЫЙ индекс окна win:
        // routeBookZones сканирует полный массив, и для полос из начала окна
        // локальный индекс читался как глобальный — фазы «пробой → возврат →
        // удержание» терялись, легитимный полярный флип не возникал
        // (падающий тест задачи 2). Собственный bandBreakIndex ниже при этом
        // вычислялся корректно — именно из-за рассинхрона двух полей одна и
        // та же полоса давала разные ответы в разных местах.
        // F6 / N4-конвенция: bandBreakIndex хранится ОТНОСИТЕЛЬНО массива
        // candles, передаваемого в collect() (как в addWindowLevels), а не
        // локально для окна win. Иначе после сдвига окна индексы фаз
        // «пробой → возврат → удержание» в routeBookZones/polarityStatus
        // (сканирующих полный массив) рассинхронизируются и легитимный
        // полярный флип теряется. Настройка конвенции, не из книг.
        const gi = (li: number): number => startIdx + li;
        if (c.isBullish) {
          // Книжная полоса [c.low … mid] с ролью «поддержка» — задаётся ИСТОЧНИКОМ,
          // а не позицией цены (задача 3). Метка исправлена: раньше было
          // «основание длинного белого тела», но код (и книга) используют c.low —
          // ВЕСЬ диапазон свечи с нижней тенью.
          const lo = b.lo, hi = b.hi;
          addLevelToMap(
            supMap, (lo + hi) / 2,
            'зона длинного белого тела: от середины до основания свечи, включая нижнюю тень (ЗГ гл. 2, рис. 2.11)',
            c.time, params.tolerance, 1,
            {
              source: 'long-body', halfWidth: (hi - lo) / 2, formedAt: c.time,
              startCheckIndex: gi(startCheckIndex), bookBand: { lo, hi, role: 'support', startCheckIndex: gi(startCheckIndex) },
              // Собственный подтверждённый пробой: индекс ПЕРВОГО закрытия за
              // дальней границей СВОЕЙ полосы, а не os+1 кластера. N4: скан идёт
              // по ПОЛНОМУ массиву candles в конвенции gi()-индексов (как у окон),
              // но НЕ раньше конца бара-предшественника (prevEnd) — закрытие ДО
              // формации полосы пробоем не считается (look-ahead устранён).
              bandBreakIndex: (() => {
                const prevEnd = Math.max(0, gi(b.index)); // close бара i>=b.index+1 — первый кандидат
                const from = Math.max(gi(startCheckIndex), prevEnd + 1);
                const bi = firstOwnBreakIndex(candles, [{ lo, hi, role: 'support' as const }], from, params.breakPct);
                return bi >= 0 ? bi : undefined;
              })(),
              // Проектное решение: книжная полоса длинного тела не сливается со
              // свинг-кластерами — иначе её геометрия [low…mid] теряется.
              keepSeparate: true,
            },
          );
        } else {
          // Аналогично: «вершина длинного чёрного тела» → вершина свечи с верхней тенью.
          const lo = b.lo, hi = b.hi;
          addLevelToMap(
            resMap, (lo + hi) / 2,
            'зона длинного чёрного тела: от середины до вершины свечи, включая верхнюю тень (ЗГ гл. 2, рис. 2.11)',
            c.time, params.tolerance, 1,
            {
              source: 'long-body', halfWidth: (hi - lo) / 2, formedAt: c.time,
              startCheckIndex: gi(startCheckIndex), bookBand: { lo, hi, role: 'resistance', startCheckIndex: gi(startCheckIndex) },
              bandBreakIndex: (() => {
                // N4: см. ветку поддержки — скан по полному массиву, не раньше
                // конца бара-предшественника (нет look-ahead).
                const prevEnd = Math.max(0, gi(b.index));
                const from = Math.max(gi(startCheckIndex), prevEnd + 1);
                const bi = firstOwnBreakIndex(candles, [{ lo, hi, role: 'resistance' as const }], from, params.breakPct);
                return bi >= 0 ? bi : undefined;
              })(),
              keepSeparate: true,
            },
          );
        }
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
      addLevelToMap(supMap, lower, 'психологический уровень (круглое число)', formedAt, tolerance, 1, { source: 'round-number', formedAt });
    }
    if (upper - price <= proximityThreshold && upper > 0) {
      addLevelToMap(resMap, upper, 'психологический уровень (круглое число)', formedAt, tolerance, 1, { source: 'round-number', formedAt });
    }
  }

  /**
   * 7. Уровни Фибоначчи — строго ЯС гл. 12 (задача 6).
   * Книга: «Наиболее распространенными уровнями таких коррекций являются
   * 50%-ный, а также 38%-ный и 62%-ный»; коррекция измеряется от КОНКРЕТНОГО
   * движения A→B (рис. 12.1–12.7), а не от безымянного min/max окна.
   * Подъём low→high → коррекция вниз = поддержка на high − ratio×range
   * (отсчёт от КОНЕЧНОЙ точки импульса, ЯС гл. 12: $22,15 − 0,5×3,57 = $20,36);
   * спад high→low → отскок вверх = сопротивление на low + ratio×range
   * (прибавление к цене в точке B — основанию спада; раньше формула «отсчёт от
   * основания» была ошибочна для подъёма: метки 38/62 менялись местами).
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

    // Операционализация (не из книг): последние два экстремума свинг-детектора.
    const swings = findSwings(candles, Math.min(params.lookback, candles.length), params.swingSpan);
    if (swings.length < 2) return;
    const a = swings[swings.length - 2];
    const b = swings[swings.length - 1];
    if (a.type === b.type) return; // нужен направленный импульс low→high или high→low

    const isUpImpulse = a.type === 'low' && b.type === 'high';
    this.addFibonacciLevelsFromImpulse(
      {
        impulseLow: Math.min(a.level, b.level),
        impulseHigh: Math.max(a.level, b.level),
        isUpImpulse,
        lastTime: candles[candles.length - 1]?.time ?? 0,
      },
      supMap,
      resMap,
      params,
    );
  }

  /**
   * F4 (ЯС гл. 12): уровни коррекции от КОНЕЧНОЙ точки импульса.
   * Вынесено в отдельный метод — единая формула для продакшена и приёмочных
   * книжных фикстур (тесты сверяют пару «уровень ↔ метка» на 38/62).
   */
  private static addFibonacciLevelsFromImpulse(
    impulse: { impulseLow: number; impulseHigh: number; isUpImpulse: boolean; lastTime?: number },
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    params: Pick<ZoneParams, 'tolerance'>,
  ) {
    // Книжные уровни коррекции: только 38/50/62% (округления 38.2/61.8 допустимы).
    const fibRatios = [0.382, 0.5, 0.618];
    const { impulseLow, impulseHigh, isUpImpulse } = impulse;
    const range = impulseHigh - impulseLow;
    if (!(range > 0)) return;

    const lastTime = impulse.lastTime ?? 0;
    const dirTag = isUpImpulse ? 'подъём' : 'спад';

    for (const ratio of fibRatios) {
      const pctLabel = `${Math.round(ratio * 100)}%`;
      // F4 (ЯС гл. 12): глубина коррекции отсчитывается от КОНЕЧНОЙ точки
      // импульса, а не от основания. Фикстуры книги: подъём A=$18,58 → B=$22,15
      // (range 3,57): 50% = $20,36 = 22,15 − 0,5×3,57; спаде (разность $76,
      // основание $357): «При 50%-ной коррекции после спада … сопротивление
      // должно было проходить примерно на $464 — эта цифра получена путем
      // прибавления к цене в точке В половины разности между ценами в точках
      // А и В» → уровень = низ + ratio×range. Подписи рис. 12.1–12.2:
      // «38%-ная коррекция после подъема от A к B» / «после спада от A к B».
      const level = isUpImpulse
        ? impulseHigh - range * ratio   // подъём: коррекция вниз → поддержка
        : impulseLow + range * ratio;   // спад: отскок вверх → сопротивление
      const reason = `Фибо ${pctLabel} коррекции импульса ${dirTag} ${impulseLow.toFixed(2)}\u2192${impulseHigh.toFixed(2)} (ЯС гл. 12)`;
      if (isUpImpulse) {
        // Подъём A→B: коррекция вниз встречает поддержку на уровнях ретрейса.
        addLevelToMap(supMap, level, reason, lastTime, params.tolerance, 1, { source: 'fibonacci', formedAt: lastTime });
      } else {
        // Спад A→B: отскок вверх встречает сопротивление на уровнях ретрейса.
        addLevelToMap(resMap, level, reason, lastTime, params.tolerance, 1, { source: 'fibonacci', formedAt: lastTime });
      }
    }
  }

  /** Активные окна: вверх — поддержка, вниз — сопротивление (гл. 7 ЯС). */
  private static addWindowLevels(
    candles: Candle[],
    supMap: Map<number, ZoneClusterData>,
    resMap: Map<number, ZoneClusterData>,
    tolerance: number,
    market: ZoneMarket,
    breakPct: number,
  ): void {
    for (const gap of detectGaps(candles, market)) {
      if (gap.broken) continue;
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
      // открытия). Пример из прошлой версии комментария был неверным: для окна
      // ВНИЗ дальняя граница — hi (верх), пробой = close > hi, поэтому
      // «close=99 уже ниже lo=100.5» пробоем вниз-окна не является (исправление
      // текста; поведение безвредно, не из книг).
      const gapBarIdx = candles.findIndex((c) => c.time === gap.time);
      // Собственный подтверждённый пробой полосы (для связанных пробоев и
      // маршрутизации полярности используется индекс ПЕРВОГО закрытия за
      // СВОЕЙ дальней границей, а не os+1 / расширенная граница кластера).
      const ownBand: BookBandGeom = { lo: gap.bottom, hi: gap.top, role: isUp ? 'support' : 'resistance' };
      // Индекс начала проверки — бар, СЛЕДУЮЩИЙ за открывшим гэп (само закрытие
      // бара-открывателя формирует окно и не может быть его пробоем; ЗГ гл. 3 —
      // прорыв только по ЗАКРЫТИЮ после формирования окна). Раньше скан
      // начинался с gapBarIdx и первое же закрытие (самый бар гэпа) ложно
      // засчитывалось как «подтверждённый пробой», из-за чего живое окно
      // ошибочно уходило в инвалидацию/полярность. Настройка конвенции
      // (согласована с addLongBodyLevels: startCheckIndex = b.index + 1).
      const checkFrom = Math.max(0, gapBarIdx + 1);
      const bandBreakIndex = firstOwnBreakIndex(candles, [ownBand], checkFrom, breakPct);
      addLevelToMap(
        target,
        level,
        `окно ${isUp ? 'вверх → поддержка' : 'вниз → сопротивление'}${gap.filled ? ' (заполнено, не пробито)' : ''}`,
        gap.time,
        tolerance,
        1,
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
        strong: votes >= this.STRONG_ZONE_MIN_VOTES,
        reasons: uniqueReasons,
        sources,
        touches: data.touches,
        lastTouch: data.lastTouch,
        halfWidth,
        formedAt: data.formedAt ?? data.lastTouch ?? lastTime,
        // ЗАДАЧА 9: относительный объём касаний (принцип ЯС гл. 11 книжный,
        // накопленная формула — проектная эвристика).
        touchVolume: data.touchVolumeSum,
        bookBand: data.bookBand
          ? {
              ...data.bookBand,
              // F2/N4 (настройка проекта): собственное поле полосы имеет
              // приоритет — при слиянии кластеров data.startCheckIndex берётся
              // MIN по полосам и для более поздней полосы читался бы как
              // событие ДО её формации (потеря фаз «пробой → возврат →
              // удержание», падающий тест задачи 2).
              startCheckIndex: data.bookBand.startCheckIndex ?? data.startCheckIndex,
            }
          : undefined,
        // F2/N4: bandBreakIndex из levels.dedupeZones может относиться к ДРУГОЙ
        // полосе слитого кластера; если он раньше собственной формации полосы —
        // это look-ahead, отбрасываем (routeBookZones/ownBreakIdx пересчитают).
        bandBreakIndex: (() => {
          const bbi = data.bandBreakIndex;
          if (bbi === undefined) return undefined;
          const sci = data.bookBand?.startCheckIndex ?? data.startCheckIndex ?? 0;
          return bbi >= sci ? bbi : undefined;
        })(),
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
  ): boolean {
    const { support } = this.collect(price, candles, tfKey, market);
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
  ): boolean {
    const { resistance } = this.collect(price, candles, tfKey, market);
    return resistance.some(zone =>
      this.inBand(price, zone) ||
      (wickHigh !== undefined &&
        wickHigh >= zone.level - zone.halfWidth &&
        price <= zone.level + zone.halfWidth)
    );
  }
}
