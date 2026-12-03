// levels.ts — единый (канонический) источник логики уровней поддержки/сопротивления.
// П.7: дедупликация — и SupportResistance, и ZoneVoter используют один и тот же
// детектор свингов и одну и ту же кластеризацию зон, чтобы аналитика не расходилась.
// Методология Нисона: уровни — это ЗОНЫ; экстремум должен быть строго минимальным/
// максимальным в окне ±2 свечи; близкие уровни (<= tolerance) сливаются в одну зону.

import { Candle } from './candle';

export interface SwingPoint {
  level: number;
  type: 'high' | 'low';
  time: number;
  index: number;
}

/**
 * Детектор свинг-экстремумов (окно ±span свечей, строгие сравнения).
 * Единая реализация для всех модулей анализа (SupportResistance, ZoneVoter).
 *
 * FIX ТФ-аудита: раньше окно было жёстко ±2 свечи — на младших ТФ такой критерий
 * ловил рыночный шум. Теперь глубина окна задаётся параметром `span` и подбирается
 * под временнóй масштаб (см. ZONE_PARAMS в zone_voter.ts): чем грубее ТФ, тем
 * крупнее локальные экстремумы считаются значимыми.
 */
export function findSwings(candles: Candle[], lookback: number = 50, span: number = 2): SwingPoint[] {
  const recent = candles.slice(-lookback);
  const offset = candles.length - recent.length;
  const swings: SwingPoint[] = [];

  for (let i = span; i < recent.length - span; i++) {
    const c = recent[i];

    let isLow = true;
    let isHigh = true;
    for (let k = 1; k <= span && (isLow || isHigh); k++) {
      if (isLow && !(c.low < recent[i - k].low && c.low < recent[i + k].low)) isLow = false;
      if (isHigh && !(c.high > recent[i - k].high && c.high > recent[i + k].high)) isHigh = false;
    }

    if (isLow) swings.push({ level: c.low, type: 'low', time: c.time, index: offset + i });
    if (isHigh) swings.push({ level: c.high, type: 'high', time: c.time, index: offset + i });
  }

  return swings;
}

export type ZoneSource =
  | 'swing' | 'polarity' | 'ma' | 'volume' | 'long-body'
  | 'round-number' | 'fibonacci' | 'window' | 'doji';

/** Роль книжной полосы (закрытая граница, за которой зона инвалидируется). */
export type BookBandRole = 'support' | 'resistance';

/**
 * Явная книжная геометрия полосы [lo … hi] (ЗГ гл. 2 — длинные тела,
 * ЗГ гл. 3 / ЯС гл. 7 — окна). level=середина, halfWidth=полуширина.
 * role задаётся источником (белое тело → поддержка), а не позицией цены
 * (см. задачу 3); при пробое по закрытию за ДАЛЬНЕЙ границей роль меняется
 * на полярную (ЯС гл. 11), а не «зона удаляется» (см. задачу 2).
 */
export interface BookBandGeom {
  lo: number;
  hi: number;
  role: BookBandRole;
  /**
   * F2/N4 (настройка проекта): глобальный индекс бара, СЛЕДУЮЩЕГО за
   * сформировавшим полосу баром (в конвенции массива candles, передаваемого в
   * ZoneVoter.collect). Обязателен для полос, построенных по окну lookback:
   * без него routeBookZones читал локальный индекс окна как глобальный и
   * терял фазы «пробой → возврат → удержание» (падающий тест задачи 2).
   */
  startCheckIndex?: number;
}

/**
 * Индекс ПЕРВОГО собственного закрытия полосы за её дальней границей.
 * Используется при слиянии перекрывающихся книжных полос (dedupeZones):
 * для связанного пробоя считается собственное закрытие каждой полосы, а не
 * позиция относительно объединённой (расширенной) границы. Возвращает -1,
 * если ни одна полоса не пробита.
 */
export function firstOwnBreakIndex(
  candles: Array<{ close: number }>,
  bands: BookBandGeom[],
  fromIdx: number,
  breakPct: number,
): number {
  let best = -1;
  for (const band of bands) {
    for (let i = Math.max(0, fromIdx); i < candles.length; i++) {
      const c = candles[i];
      const broken = band.role === 'support'
        ? c.close < band.lo * (1 - breakPct)
        : c.close > band.hi * (1 + breakPct);
      if (broken) {
        if (best < 0 || i < best) best = i;
        break;
      }
    }
  }
  return best;
}

export interface ZoneClusterData {
  reasons: string[];
  touches: number;
  lastTouch: number;
  /** Независимые категории источников: сила не считается по текстам причин. */
  sources?: ZoneSource[];
  /** Фактическая полуширина источника, например половина диапазона окна. */
  halfWidth?: number;
  /** Время первоначального формирования, а не последнего касания. */
  formedAt?: number;
  /** Индекс бара, СЛЕДУЮЩИЙ за сформировавшим зону (для проверки пробоя). */
  startCheckIndex?: number;
  /** Книжная геометрия полосы (long-body/window) + изначальная роль. */
  bookBand?: BookBandGeom;
  /**
   * Индекс бара ПЕРВОГО СОБСТВЕННОГО закрытия одной из исходных полос за её
   * дальней границей (вычисляется в dedupeZones при слиянии перекрывающихся
   * книжных полос). Нужен, чтобы для связанного пробоя не использовался
   * startCheckIndex=os+1 более поздней полосы и не проверялась расширенная
   * объединённая граница вместо собственной границы каждой полосы.
   */
  bandBreakIndex?: number;
  /**
   * ЗАДАЧА 9 (ЯС гл. 11): «значимость … зависит от того, сколько раз рынок
   * безуспешно пытается ее пробить и каковы объемы торгов во время этих
   * попыток». Суммарный относительный объём баров-касаний (v/avgVolume lookback).
   * Принцип книжный; КОНКРЕТНАЯ ФОРМУЛА накопления — настройка проекта, не из книг.
   */
  touchVolumeSum?: number;
  /**
   * Флаг «только для себя»: источник задал точную книжную геометрию и НЕ хочет
   * сливаться с другими уровнями (защита от поглощения длинного тела свинг-кластером).
   * Проектное решение: при кластеризации такой уровень образует отдельный кластер.
   */
  keepSeparate?: boolean;
}

export interface ZoneClusterOptions {
  source?: ZoneSource;
  halfWidth?: number;
  formedAt?: number;
  /** Индекс бара начала проверки пробоя (для книжных зон, задачи 2/4). */
  startCheckIndex?: number;
  /** Явная книжная полоса [lo … hi] с ролью (long-body/window). */
  bookBand?: BookBandGeom;
  /** Индекс первого СОБСТВЕННОГО закрытия полосы за её дальней границей. */
  bandBreakIndex?: number;
  /** Не сливать с другими уровнями (см. ZoneClusterData.keepSeparate). */
  keepSeparate?: boolean;
  /** ЗАДАЧА 9: суммарный относительный объём касаний (формула — проектная). */
  touchVolumeSum?: number;
}

/**
 * F2/N3 (настройка проекта, не из книг): проверка, можно ли вносить уровень
 * `level` в существующий кластер `existing`. Запрещено слияние двух зон с
 * явной книжной геометрией (bookBand), если их полосы ПЕРЕКРЫВАЮТСЯ по
 * диапазону, но имеют РАЗНЫЕ роли: это разные книжные факты (например,
 * дожи-сопротивление [99.5…100.8] и long-body поддержка [99.5…101.5]), и при
 * объединении теряется полярность одной из них (ЯС гл. 11 — «прежняя
 * поддержка становится новым сопротивлением» работает только при сохранении
 * исходной роли каждой полосы). Совместимость сохраняется, если хотя бы у
 * одной стороны нет bookBand или роли совпадают.
 */
export function canMergeClusters(
  existing: ZoneClusterData,
  incoming: { level: number; bookBand?: BookBandGeom },
): boolean {
  const eb = existing.bookBand;
  const ib = incoming.bookBand;
  if (!eb || !ib) return true;
  if (eb.role === ib.role) return true;
  // Пересечение полос (строгое): разноролевые пересекающиеся книжные зоны
  // не сливаем — каждая несёт свою хронологию пробоя/флипа.
  return !(eb.lo < ib.hi && ib.lo < eb.hi);
}

/**
 * Кластеризация уровней: если новый уровень попадает в зону уже существующего
 * (|Δ| / existing <= tolerance), он не создаёт новый уровень, а усиливает старый.
 * Изменяет map на месте. Возвращает true, если уровень был слит с существующим.
 */
export function addLevelToMap(
  map: Map<number, ZoneClusterData>,
  level: number,
  reason: string,
  touchTime: number,
  tolerance: number,
  // Число касаний, вносимое этим источником. Для свинг-зон передаётся реальное
  // количество касаний всей зоны (иначе при слиянии источников в одну зону
  // счётчик касаний терялся и становился равен «1 голос»).
  touchesCount?: number,
  options: ZoneClusterOptions = {},
): boolean {
  // F6: входящий уровень с keepSeparate (книжная полоса длинного тела / окно)
  // НЕ должен сливаться В уже существующий кластер — иначе центр смещается и
  // halfWidth разбухает до покрывающей, а книжная геометрия полосы искажается.
  // findClusterZone ниже пропускает кластеры-ЦЕЛИ с keepSeparate (шаг защиты со
  // стороны существующих), но не защищал сам книжный уровень от поглощения.
  // Настройка проекта (точная книжная геометрия важнее confluence-голосования;
  // правило множества приёмов ЯС ч. II численных порогов не задаёт).
  const hit = options.keepSeparate ? undefined : findClusterZone(map, level, tolerance);
  if (hit !== undefined && !canMergeClusters(map.get(hit)!, { level, bookBand: options.bookBand })) {
    // F2/N3: разноролевые пересекающиеся книжные полосы не сливаем — каждая
    // несёт свою хронологию пробоя/флипа (см. canMergeClusters). Уровень
    // создаётся отдельным кластером; возврат false согласован с концом функции.
    map.set(level, {
      reasons: [reason],
      touches: touchesCount ?? 1,
      lastTouch: touchTime,
      sources: options.source ? [options.source] : [],
      halfWidth: options.halfWidth,
      formedAt: options.formedAt ?? touchTime,
      startCheckIndex: options.startCheckIndex,
      bookBand: options.bookBand,
      bandBreakIndex: options.bandBreakIndex,
      keepSeparate: options.keepSeparate,
      touchVolumeSum: options.touchVolumeSum,
    });
    return false;
  }
  if (hit !== undefined) {
    const data = map.get(hit)!;
    data.reasons.push(reason);
    data.touches += touchesCount ?? 1;
    data.lastTouch = Math.max(data.lastTouch, touchTime);
    if (options.source && !data.sources?.includes(options.source)) {
      data.sources = [...(data.sources ?? []), options.source];
    }
    if (options.halfWidth !== undefined) {
      data.halfWidth = Math.max(
        data.halfWidth ?? 0,
        Math.abs(level - hit) + options.halfWidth,
      );
    }
    if (options.formedAt !== undefined) {
      data.formedAt = Math.min(data.formedAt ?? options.formedAt, options.formedAt);
    }
    if (options.startCheckIndex !== undefined) {
      data.startCheckIndex = Math.min(data.startCheckIndex ?? options.startCheckIndex, options.startCheckIndex);
    }
    // bookBand НЕ объединяется при слиянии кластеров: геометрия принадлежит
    // конкретному источнику; при слиянии разных книжных полос сохраняем первую
    // (проектное решение: смешивать геометрические полосы разных свечей нельзя).
    if (options.bookBand !== undefined && data.bookBand === undefined) {
      data.bookBand = options.bookBand;
    }
    // Индекс первого СОБСТВЕННОГО закрытия полосы за её дальней границей —
    // принадлежит той же полосе, что и bookBand: сохраняем вместе с ним.
    if (options.bandBreakIndex !== undefined && data.bandBreakIndex === undefined) {
      data.bandBreakIndex = options.bandBreakIndex;
    }
    // F2 (приведение комментария в соответствие с кодом): bandBreakIndex
    // ДОЛЖЕН соответствовать сохранённой bookBand. Если bookBand уже занята
    // другой полосой, а новая опция приносит собственный bandBreakIndex для
    // ЧУЖОЙ полосы — не перезаписывать: чужой индекс относительно нашей полосы
    // дал бы фазы «пробой → возврат» вразнобой (маршрутизация потеряла бы
    // легитимный полярный флип). Настройка проекта.
    // ЗАДАЧА 9: накопление относительного объёма касаний (формула — проектная).
    if (options.touchVolumeSum !== undefined) {
      data.touchVolumeSum = (data.touchVolumeSum ?? 0) + options.touchVolumeSum;
    }
    if (options.keepSeparate) data.keepSeparate = true;
    return true;
  }
  map.set(level, {
    reasons: [reason],
    touches: touchesCount ?? 1,
    lastTouch: touchTime,
    sources: options.source ? [options.source] : [],
    halfWidth: options.halfWidth,
    formedAt: options.formedAt ?? touchTime,
    startCheckIndex: options.startCheckIndex,
    bookBand: options.bookBand,
    bandBreakIndex: options.bandBreakIndex,
    keepSeparate: options.keepSeparate,
    touchVolumeSum: options.touchVolumeSum,
  });
  return false;
}

/**
 * Ищет в карте уже существующую зону, к которой относится уровень `level`
 * (двусторонний допуск: |Δ| <= tol ОТ ОБОИХ кандидатов — раньше сравнивали
 * только с существующей зоной, из-за чего уровни на границе допуска могли
 * не сливаться). Возвращает цену ближайшей подходящей зоны либо undefined.
 */
export function findClusterZone(
  map: Map<number, ZoneClusterData>,
  level: number,
  tolerance: number
): number | undefined {
  let best: number | undefined;
  let bestDist = Infinity;
  for (const [existing, data] of map.entries()) {
    // Проектное решение: уровни с keepSeparate (книжные long-body-полосы) не
    // притягивают к себе другие уровни и сами не сливаются инкрементально.
    if (data.keepSeparate) continue;
    const dist = Math.abs(level - existing);
    if (dist / existing <= tolerance || dist / level <= tolerance) {
      if (dist < bestDist) {
        bestDist = dist;
        best = existing;
      }
    }
  }
  return best;
}

/**
 * ФИНАЛЬНАЯ дедупликация карты зон (FIX аудита №1 — «единый источник S/R»).
 * Инкрементальная кластеризация не транзитивна: A≈B, B≈C, но |A−C| > допуску —
 * и в результате одна реальная зона остаётся разрезанной на несколько
 * близких уровней. Здесь оставшиеся уровни сливаются по принципу
 * «транзитивного замыкания» (соседние по отсортированному списку), берётся
 * средняя цена кластера, суммируются касания, причины объединяются без дублей.
 * Изменяет map на месте.
 */
export function dedupeZones<T extends ZoneClusterData>(
  map: Map<number, T>,
  tolerance: number,
  candles?: Array<{ close: number }>,
  breakPct = 0,
): void {
  if (map.size < 2) return;
  const sorted = [...map.entries()].sort((a, b) => a[0] - b[0]);
  const clusters: Array<{
    levels: number[];
    data: T;
    widths: Array<{ level: number; halfWidth?: number }>;
    // N4: вместе с полосой храним её собственный индекс начала проверки
    // (startCheckIndex), чтобы firstOwnBreakIndex не сканировал бары ДО
    // формации полосы (латентный look-ahead при fromIdx=0).
    bands: Array<{ level: number; band: BookBandGeom; fromIdx: number }>;
  }> = [];
  for (const [level, data] of sorted) {
    const last = clusters[clusters.length - 1];
    // Проектное решение: книжная long-body-полоса (keepSeparate) не сливается с
    // соседними кластерами — иначе её точная геометрия и роль теряются при
    // поглощении свинг-кластером (см. задачу 1: «одна зона, а не две точки»).
    if (data.keepSeparate || last?.data.keepSeparate) {
      clusters.push({
        levels: [level],
        widths: [{ level, halfWidth: data.halfWidth }],
        bands: data.bookBand ? [{ level, band: data.bookBand, fromIdx: data.startCheckIndex ?? 0 }] : [],
        data: {
          ...data,
          reasons: [...data.reasons],
          sources: [...(data.sources ?? [])],
        },
      });
      continue;
    }
    // При кластеризации сравниваем ПОЛНЫЕ ДИАПАЗОНЫ зон: книжная полоса
    // (long-body/window) может быть шире tolerance-окрестности её центра, и
    // соседний уровень обязан перекрываться с зоной, а не только лежать в
    // допуске от средней линии (ЯС гл. 11: уровень — это зона, а не линия).
    const reachOf = (lv: number, d: T): number =>
      Math.max(d.halfWidth ?? 0, d.bookBand ? Math.max(lv - d.bookBand.lo, d.bookBand.hi - lv) : 0);
    const overlapsPrevCluster = (cluster: NonNullable<typeof last>, lv: number, d: T): boolean => {
      const loNew = lv - reachOf(lv, d);
      const hiNew = lv + reachOf(lv, d);
      return cluster.levels.some((l) => {
        const r = reachOf(l, cluster.data);
        return l - r <= hiNew && loNew <= l + r;
      });
    };
    // Проектное решение (настройка проекта, не из книг): проверка совместимости
    // ролей книжных полос. Полоса с ролью 'support' не должна сливаться с
    // предыдущим кластером, несущим полосу 'resistance' (и наоборот) — иначе
    // в объединённой полосе теряется полярность и артефактно подавляются
    // легитимные флипы (см. задачу F2/N4). Совместимость: роли равны либо
    // хотя бы у одной из сторон книжная полоса отсутствует.
    const clusterBandRole = (c: NonNullable<typeof last>): string | undefined =>
      c.bands[0]?.band.role ?? (c.data.keepSeparate ? undefined : undefined);
    const roleCompatible = (prevCluster: NonNullable<typeof last>): boolean => {
      const prevRole = clusterBandRole(prevCluster);
      const curRole = data.bookBand?.role;
      return prevRole === undefined || curRole === undefined || prevRole === curRole;
    };
    const anchor = last ? last.levels[last.levels.length - 1] : undefined;
    if (anchor !== undefined && roleCompatible(last!) &&
        (Math.abs(level - anchor) / anchor <= tolerance || overlapsPrevCluster(last!, level, data))) {
      last!.levels.push(level);
      last!.widths.push({ level, halfWidth: data.halfWidth });
      last!.data.reasons.push(...data.reasons);
      last!.data.touches += data.touches;
      last!.data.lastTouch = Math.max(last!.data.lastTouch, data.lastTouch);
      last!.data.sources = Array.from(new Set([
        ...(last!.data.sources ?? []),
        ...(data.sources ?? []),
      ]));
      if (data.halfWidth !== undefined) {
        last!.data.halfWidth = Math.max(last!.data.halfWidth ?? 0, data.halfWidth);
      }
      if (data.formedAt !== undefined) {
        last!.data.formedAt = Math.min(last!.data.formedAt ?? data.formedAt, data.formedAt);
      }
      if (data.startCheckIndex !== undefined) {
        last!.data.startCheckIndex = Math.min(
          last!.data.startCheckIndex ?? data.startCheckIndex, data.startCheckIndex);
      }
      // F2/N4 (настройка проекта): при слиянии кластеров data.startCheckIndex
      // берётся MIN по полосам; если у полосы есть собственный
      // startCheckIndex, он обязан сохраниться в bookBand — иначе для более
      // поздней полосы читался бы чужой ранний индекс и фаза «пробой → возврат
      // → удержание» терялась (падающий тест задачи 2).
      if (data.bookBand) {
        const ownSci = data.bookBand.startCheckIndex ?? data.startCheckIndex ?? 0;
        last!.data.bookBand = { ...last!.data.bookBand!, startCheckIndex: Math.min(last!.data.bookBand?.startCheckIndex ?? ownSci, ownSci) };
        last!.bands.push({ level, band: data.bookBand, fromIdx: ownSci });
      }
      // ЗАДАЧА 9: суммарный относительный объём касаний при слиянии кластеров.
      if (data.touchVolumeSum !== undefined) {
        last!.data.touchVolumeSum =
          (last!.data.touchVolumeSum ?? 0) + data.touchVolumeSum;
      }
    } else {
      clusters.push({
        levels: [level],
        widths: [{ level, halfWidth: data.halfWidth }],
        bands: data.bookBand ? [{ level, band: data.bookBand, fromIdx: data.startCheckIndex ?? 0 }] : [],
        data: {
          ...data,
          reasons: [...data.reasons],
          sources: [...(data.sources ?? [])],
        },
      });
    }
  }
  map.clear();
  for (const cluster of clusters) {
    const avg = cluster.levels.reduce((s, lv) => s + lv, 0) / cluster.levels.length;
    // После смещения центра зона обязана по-прежнему покрывать исходные
    // диапазоны (особенно фактические границы окна), а не только max(width).
    const coveringHalfWidth = Math.max(
      cluster.data.halfWidth ?? 0,
      ...cluster.widths.map((item) =>
        Math.abs(item.level - avg) + (item.halfWidth ?? 0)),
    );
    // Объединённая книжная полоса кластера: покрытие всех исходных полос.
    let mergedBand: BookBandGeom | undefined;
    if (cluster.bands.length > 0) {
      const lo = Math.min(...cluster.bands.map((b) => b.band.lo));
      const hi = Math.max(...cluster.bands.map((b) => b.band.hi));
      const roles = new Set(cluster.bands.map((b) => b.band.role));
      // Проектное решение: при конфликте ролей разных полос в одном кластере
      // роль выбирается по ближайшей к центру кластера исходной полосе.
      const role = roles.size === 1
        ? cluster.bands[0].band.role
        : cluster.bands.sort((a, b) =>
            Math.abs((a.band.lo + a.band.hi) / 2 - avg) - Math.abs((b.band.lo + b.band.hi) / 2 - avg),
          )[0].band.role;
      mergedBand = { lo, hi, role };
    }
    // Связанный пробой для объединённой полосы: индекс ПЕРВОГО СОБСТВЕННОГО
    // закрытия каждой исходной полосы за ЕЁ дальней границей (а не os+1 и не
    // позиция относительно расширенной границы кластера). Полоса более ранней
    // свечи может быть пробита раньше, чем начинается проверка более поздней
    // перекрывающейся полосы, — этот факт теряется при min(startCheckIndex).
    let bandBreakIndex: number | undefined = cluster.data.bandBreakIndex;
    if (candles && cluster.bands.length > 0 && bandBreakIndex === undefined) {
      // N4: каждая полоса проверяется СО СВОЕГО startCheckIndex (индекс бара,
      // следующего за сформировавшим полосу). Раньше сюда передавался fromIdx=0
      // для всех полос, и закрытие ДО формации полосы засчитывалось как пробой
      // (латентный look-ahead). Берём минимум по собственным пробоям полос.
      let best = -1;
      for (const b of cluster.bands) {
        const idx = firstOwnBreakIndex(candles, [b.band], b.fromIdx, breakPct);
        if (idx >= 0 && (best < 0 || idx < best)) best = idx;
      }
      if (best >= 0) bandBreakIndex = best;
    }
    map.set(Math.round(avg * 1e8) / 1e8, {
      ...cluster.data,
      halfWidth: cluster.data.halfWidth === undefined && coveringHalfWidth === 0
        ? undefined
        : coveringHalfWidth,
      bookBand: mergedBand,
      bandBreakIndex,
      reasons: Array.from(new Set(cluster.data.reasons)),
    });
  }
}
