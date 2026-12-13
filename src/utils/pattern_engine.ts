import {
  Candle,
  hasLongShadowPairRelative,
  isLongBodyRelative,
  isSmallBodyRelative,
} from './candle';

export type PatternMarket = 'crypto' | 'stocks';
export interface PatternContext {
  timeframe?: string;
  market?: PatternMarket;
}
export interface PatternDetection {
  found: boolean;
  name: string;
  /** Фактическое число свечей именно этой завершённой формации. */
  formationSize?: number;
  /** Бар фактического завершения/подтверждения, если он предшествует текущему сканированию. */
  endIndex?: number;
}
const DEFAULT_PATTERN_CONTEXT: Required<PatternContext> = { timeframe: 'D', market: 'crypto' };
function patternContext(context?: PatternContext): Required<PatternContext> {
  return { ...DEFAULT_PATTERN_CONTEXT, ...context };
}

export class PatternDetector {
  /** Границы строятся по фактическому размеру, а не по типовому размеру ID. */
  static getFormationBounds(
    patternName: string,
    candles: Candle[],
    endIdx: number,
    formationSize?: number,
  ) {
    const n = candles.length;
    if (n === 0) {
      return { patternCandlesCount: 0, patternStartIdx: -1, patternEndIdx: -1, patternLow: 0, patternHigh: 0 };
    }
    const idx = Math.min(Math.max(endIdx, 0), n - 1);
    if (!Number.isInteger(formationSize) || (formationSize ?? 0) < 1) {
      throw new RangeError(`Не задан фактический размер формации: ${patternName}`);
    }
    const count = Math.min(formationSize!, idx + 1);
    const startIdx = idx - count + 1;
    const formation = candles.slice(startIdx, idx + 1);
    return {
      patternCandlesCount: count,
      patternStartIdx: startIdx,
      patternEndIdx: idx,
      patternLow: Math.min(...formation.map(c => c.low)),
      patternHigh: Math.max(...formation.map(c => c.high)),
    };
  }

  /**
   * Текущий ценовой участок начинается у ближайшего разворота close. Если
   * разворота нет, используется всё доступное монотонное движение. Поэтому
   * книжный контекст не обрывается на произвольном числе баров: короткий отскок
   * и длительное снижение получают разные по длине окна без lookahead.
   */
  private static currentPriceLeg(prevCandles: Candle[]): Candle[] {
    if (prevCandles.length < 2) return prevCandles;
    const last = prevCandles.length - 1;
    const direction = Math.sign(prevCandles[last].close - prevCandles[last - 1].close);
    if (direction === 0) return [prevCandles[last]];
    let start = last;
    while (start > 0 && Math.sign(prevCandles[start].close - prevCandles[start - 1].close) === direction) start--;
    return prevCandles.slice(start);
  }

  /** Модель должна фактически достичь экстремума текущего ценового участка. */
  private static reachesPriceLegExtreme(candle: Candle, prevCandles: Candle[], isLow: boolean): boolean {
    const leg = this.currentPriceLeg(prevCandles);
    if (leg.length === 0) return false;
    const reference = isLow
      ? Math.min(...leg.map(c => c.low))
      : Math.max(...leg.map(c => c.high));
    return isLow ? candle.low <= reference : candle.high >= reference;
  }

  private static atLocalLow(candle: Candle, prevCandles: Candle[]): boolean {
    if (prevCandles.length < 2) return true;
    return this.reachesPriceLegExtreme(candle, prevCandles, true);
  }

  private static atLocalHigh(candle: Candle, prevCandles: Candle[]): boolean {
    if (prevCandles.length < 2) return true;
    return this.reachesPriceLegExtreme(candle, prevCandles, false);
  }

  /** Повешенный: экстремум как у падающей звезды, но тело в верхней половине. */
  private static atLocalHighBodyUp(candle: Candle, prevCandles: Candle[]): boolean {
    if (prevCandles.length < 2) return true;
    return this.reachesPriceLegExtreme(candle, prevCandles, false);
  }

  /**
   * Книжный тренд определяется по закрытым ценовым плечам: при росте повышаются
   * и вершины, и основания, при спаде оба понижаются. Одно монотонное движение
   * использует весь доступный участок. Поэтому коррекция не подменяет основной
   * тренд, а чередование одинаковых экстремумов остаётся боковиком. Это
   * качественная формализация без MA, фиксированного окна и порога прибыли.
   */
  private static recentDirection(prev: Candle[]): 'up' | 'down' | 'flat' {
    if (prev.length < 2) return 'flat';
    const legs: Array<{ direction: 1 | -1; start: number; end: number }> = [];
    for (let i = 1; i < prev.length; i++) {
      const difference = prev[i].close - prev[i - 1].close;
      if (difference === 0) continue;
      const direction = difference > 0 ? 1 : -1;
      const last = legs[legs.length - 1];
      if (last && last.direction === direction) last.end = prev[i].close;
      else legs.push({ direction, start: prev[i - 1].close, end: prev[i].close });
    }
    if (legs.length === 0) return 'flat';

    const peaks = legs.filter(leg => leg.direction === 1).map(leg => leg.end);
    const troughs = legs.filter(leg => leg.direction === -1).map(leg => leg.end);
    if (peaks.length >= 2 && troughs.length >= 2) {
      const rising = peaks[peaks.length - 1] > peaks[peaks.length - 2] &&
        troughs[troughs.length - 1] > troughs[troughs.length - 2];
      const falling = peaks[peaks.length - 1] < peaks[peaks.length - 2] &&
        troughs[troughs.length - 1] < troughs[troughs.length - 2];
      return rising ? 'up' : falling ? 'down' : 'flat';
    }

    const move = prev[prev.length - 1].close - prev[0].close;
    return move > 0 ? 'up' : move < 0 ? 'down' : 'flat';
  }

  private static precededByDecline(prev: Candle[]): boolean {
    return this.recentDirection(prev) === 'down';
  }

  private static precededByReversalDecline(prev: Candle[]): boolean {
    return this.precededByDecline(prev);
  }

  private static precededByRally(prev: Candle[]): boolean {
    return this.recentDirection(prev) === 'up';
  }

  private static precededByReversalRally(prev: Candle[]): boolean {
    return this.precededByRally(prev);
  }

  /**
   * Направление отдельной стрелки дожи — отображение медвежьего предупреждения,
   * а не смена нейтрального книжного типа и не фактический вход.
   * Одиночный дожи после снижения бычьей стрелки не получает: в главе 8 Нисон
   * прямо указывает, что в основании ему нужно более сильное подтверждение от
   * других технических индикаторов. Такое подтверждение может дать отдельная
   * бычья модель, но не сам факт пробоя максимума дожи.
   */
  static getDojiContextDirection(prev: Candle[]): 'short' | null {
    return this.precededByRally(prev) ? 'short' : null;
  }

  /** Направленное предупреждение задаёт контекст вершины, а не частотный фильтр. */
  static isDojiContextSignificant(candles: Candle[], index: number, _timeframe = 'D'): boolean {
    return this.getDojiContextDirection(candles.slice(0, index)) === 'short';
  }

  private static makesNewExtreme(value: number, window: Candle[], isLow: boolean): boolean {
    if (window.length === 0) return true;
    const ref = isLow ? Math.min(...window.map(c => c.low)) : Math.max(...window.map(c => c.high));
    return isLow ? value <= ref : value >= ref;
  }

  /** Единая геометрия с зонами: вся доступная закрытая предыстория. */
  private static isLongRelative(candle: Candle, previous: Candle[]): boolean {
    return isLongBodyRelative(candle, previous);
  }

  private static relWindow(candles: Candle[], beforeIdx: number): Candle[] {
    return candles.slice(0, Math.max(0, beforeIdx));
  }

  private static isSmallRelative(candle: Candle, previous: Candle[]): boolean {
    return isSmallBodyRelative(candle, previous);
  }

  // ─── гл. 4 ЯС: МОЛОТ / ПОВЕШЕННЫЙ / ПАДАЮЩАЯ ЗВЕЗДА ────────────────

  static isHammer(candle: Candle, prevCandles: Candle[], _context?: PatternContext): PatternDetection {
    if (candle.totalRange <= 0 || candle.body <= 0) return { found: false, name: '' };
    if (!this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.upperWick >= candle.body || candle.lowerWick < candle.body * 2) return { found: false, name: '' };
    if (!this.atLocalLow(candle, prevCandles) || !this.precededByReversalDecline(prevCandles)) return { found: false, name: '' };
    return { found: true, name: 'МОЛОТ', formationSize: 1 };
  }

  /**
   * ЯС, рис. 4.9: нижняя тень может не достигать двух тел. Книга не задаёт
   * искусственную нижнюю границу в одно тело, но заметная нижняя тень нужна.
   */
  static isImperfectHammer(candle: Candle, prevCandles: Candle[], _context?: PatternContext): PatternDetection {
    if (candle.totalRange <= 0 || candle.body <= 0 || !this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.upperWick >= candle.body || candle.lowerWick <= 0 || candle.lowerWick >= candle.body * 2) return { found: false, name: '' };
    if (!this.atLocalLow(candle, prevCandles) || !this.precededByReversalDecline(prevCandles)) return { found: false, name: '' };
    return { found: true, name: 'МОЛОТ (НЕСОВЕРШЕННЫЙ)', formationSize: 1 };
  }

  /**
   * тело в НИЖНЕЙ части диапазона — сравнение с серединой
   * ДИАПАЗОНА, а не тела (цвет не важен, гл. 5 ЯС).
   */
  static isInvertedHammer(candle: Candle, prevCandles: Candle[], _context?: PatternContext): PatternDetection {
    if (candle.totalRange <= 0 || candle.body <= 0 || !this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.lowerWick >= candle.body || candle.upperWick < candle.body * 2) return { found: false, name: '' };
    if (!this.atLocalLow(candle, prevCandles) || !this.precededByReversalDecline(prevCandles)) return { found: false, name: '' };
    return { found: true, name: 'ПЕРЕВЁРНУТЫЙ МОЛОТ', formationSize: 1 };
  }

  /**
   * тело у ВЕРХНЕЙ границы диапазона — сравнение с серединой
   * ДИАПАЗОНА (цвет не важен, гл. 4 ЯС).
   */
  static isHangingMan(candle: Candle, prevCandles: Candle[], _context?: PatternContext): PatternDetection {
    if (candle.totalRange <= 0 || candle.body <= 0 || !this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.upperWick >= candle.body || candle.lowerWick < candle.body * 2) return { found: false, name: '' };
    if (!this.atLocalHighBodyUp(candle, prevCandles) || !this.precededByReversalRally(prevCandles)) return { found: false, name: '' };
    return { found: true, name: candle.isBearish ? 'ПОВЕШЕННЫЙ (ЧЁРНОЕ ТЕЛО)' : 'ПОВЕШЕННЫЙ', formationSize: 1 };
  }

  static isShootingStar(candle: Candle, prevCandles: Candle[], _context?: PatternContext): PatternDetection {
    if (candle.totalRange <= 0 || candle.body <= 0 || !this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.lowerWick >= candle.body || candle.upperWick < candle.body * 2) return { found: false, name: '' };
    if (!this.atLocalHigh(candle, prevCandles) || !this.precededByReversalRally(prevCandles)) return { found: false, name: '' };
    return { found: true, name: 'ПАДАЮЩАЯ ЗВЕЗДА', formationSize: 1 };
  }

  // ─── гл. 8 ЯС: ДОДЖИ И ВЫСОКАЯ ВОЛНА ────────────────────────────────

  /** Дожи и её точные варианты (гл. 8 ЯС); две любые тени ещё не делают её длинноногой. */
  static classifyDoji(candle: Candle, prevCandles: Candle[] = []): PatternDetection {
    if (!candle.isDoji) return { found: false, name: '' };
    if (candle.upperWick === 0 && candle.lowerWick > 0) return { found: true, name: 'ДОДЖИ-СТРЕКОЗА', formationSize: 1 };
    if (candle.lowerWick === 0 && candle.upperWick > 0) return { found: true, name: 'НАДГРОБИЕ', formationSize: 1 };
    if (candle.upperWick > 0 && candle.lowerWick > 0 && hasLongShadowPairRelative(candle, prevCandles)) {
      const centered = candle.close === (candle.high + candle.low) / 2;
      return { found: true, name: centered ? 'ДЛИННОНОГАЯ ДОДЖИ (РИКША)' : 'ДЛИННОНОГАЯ ДОДЖИ', formationSize: 1 };
    }
    return { found: true, name: 'ДОДЖИ', formationSize: 1 };
  }

  /** Высокая волна — малое тело и относительно длинные обе тени (гл. 2 ЯС). */
  static isHighWave(candle: Candle, prevCandles: Candle[]): PatternDetection {
    if (candle.totalRange <= 0 || candle.isDoji || !this.isSmallRelative(candle, prevCandles)) return { found: false, name: '' };
    if (candle.upperWick <= candle.body || candle.lowerWick <= candle.body) return { found: false, name: '' };
    return hasLongShadowPairRelative(candle, prevCandles)
      ? { found: true, name: 'ВЫСОКАЯ ВОЛНА', formationSize: 1 } : { found: false, name: '' };
  }

  // ─── гл. 4 ЯС: ПОГЛОЩЕНИЕ, ЗАВЕСА, ПРОСВЕТ ──────────────────────────

  static isBullishEngulfing(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    if (!(c1.isBearish || c1.isDoji)) return { found: false, name: '' };
    const allowStockSharedBoundary = patternContext(context).market === 'stocks';
    if (!c2.isBullish || !c2.isEngulfing(c1, allowStockSharedBoundary)) return { found: false, name: '' };
    if (!this.precededByReversalDecline(prev)) return { found: false, name: '' };

    return { found: true, name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', formationSize: 2 };
  }

  static isBearishEngulfing(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    if (!(c1.isBullish || c1.isDoji)) return { found: false, name: '' };
    const allowStockSharedBoundary = patternContext(context).market === 'stocks';
    if (!c2.isBearish || !c2.isEngulfing(c1, allowStockSharedBoundary)) return { found: false, name: '' };
    if (!this.precededByReversalRally(prev)) return { found: false, name: '' };

    return { found: true, name: 'МЕДВЕЖЬЕ ПОГЛОЩЕНИЕ', formationSize: 2 };
  }

  /** Гл. 4 ЯС: открытие второй свечи строго за закрытием первой. */
  static isDarkCloudCover(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    // Длина тела определяется относительно доступной закрытой предыстории.
    const winDCC = this.relWindow([...prev, c1, c2], prev.length);
    if (!(c1.isBullish && (this.isLongRelative(c1, winDCC)))) return { found: false, name: '' };
    if (!(c2.isBearish && (this.isLongRelative(c2, [...winDCC.slice(1), c1])))) return { found: false, name: '' };
    if (!this.precededByReversalRally(prev)) return { found: false, name: '' };
    if (c2.close >= c1.bodyMid || c2.close <= c1.open) return { found: false, name: '' };

    // ЗГ, рис. 3.19: на акциях достаточно открытия выше предыдущего close;
    // открытие выше high — более сильный, но необязательный вариант. На крипте
    // используется непрерывный вариант без окна; это не книжная цитата.
    const market = patternContext(context).market;
    const openIsValid = market === 'stocks' ? c2.open > c1.close : c2.open >= c1.close;
    if (!openIsValid) return { found: false, name: '' };

    let name = 'ЗАВЕСА ИЗ ТЁМНЫХ ОБЛАКОВ';
    const realGapUp = c2.low > c1.high || c2.open > c1.high;
    if (realGapUp && c2.open > c1.high) name += ' (ГЭП ВЫШЕ МАКСИМУМА)';
    else if (realGapUp) name += ' (ГЭП)';
    return { found: true, name, formationSize: 2 };
  }

  static isPiercingPattern(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    // Зеркально завесе: длина тела относительна доступной предыстории.
    const winPP = this.relWindow([...prev, c1, c2], prev.length);
    if (!(c1.isBearish && (this.isLongRelative(c1, winPP)))) return { found: false, name: '' };
    if (!(c2.isBullish && (this.isLongRelative(c2, [...winPP.slice(1), c1])))) return { found: false, name: '' };
    if (!this.precededByReversalDecline(prev)) return { found: false, name: '' };
    if (c2.close <= c1.bodyMid || c2.close >= c1.open) return { found: false, name: '' };

    // ЯС гл. 4: на акциях вторая свеча открывается ниже минимума предыдущей
    // сессии. Для крипты сохраняется непрерывный аналог у предыдущего закрытия.
    const market = patternContext(context).market;
    const openIsValid = market === 'stocks' ? c2.open < c1.low : c2.open <= c1.close;
    if (!openIsValid) return { found: false, name: '' };

    let name = 'ПРОСВЕТ В ОБЛАКАХ';
    const realGapDown = c2.high < c1.low || c2.open < c1.low;
    if (realGapDown && c2.open < c1.low) name += ' (ГЭП НИЖЕ МИНИМУМА)';
    else if (realGapDown) name += ' (ГЭП)';
    return { found: true, name, formationSize: 2 };
  }

  /**
   * (ЗГ гл. 3): основание «последнее поглощение» — крупная ЧЁРНАЯ
   * поглощает малое БЕЛОЕ во время СПАДА; вершина — зеркально.
   */
  static isLastEngulfing(c1: Candle, c2: Candle, prev: Candle[]): PatternDetection {
    const eng = c2.bodyTop >= c1.bodyTop && c2.bodyBottom <= c1.bodyBottom && c2.body > c1.body;
    if (!eng) return { found: false, name: '' };

    if (c1.isBullish && c2.isBearish && this.precededByReversalDecline(prev)) {
      return { found: true, name: 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ОСНОВАНИЕ)', formationSize: 2 };
    }
    if (c1.isBearish && c2.isBullish && this.precededByReversalRally(prev)) {
      return { found: true, name: 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ВЕРШИНА)', formationSize: 2 };
    }
    return { found: false, name: '' };
  }

  // ─── гл. 5 ЯС: ЗВЁЗДЫ ────────────────────────────────────────────────

  /**
   * (гл. 5 ЯС): гэп третьей свечи не обязателен — «второй гэп
   * возникает редко и не влияет на силу сигнала». Оставлен как усилитель.
   */
  static isGappingDoji(c1: Candle, c2: Candle, prev: Candle[], context: PatternContext = {}): PatternDetection {
    if (!c2.isDoji) return { found: false, name: '' };
    const market = context.market ?? 'crypto';
    if (this.precededByDecline(prev)) {
      const separated = market === 'stocks' ? c2.high < c1.low : c2.bodyTop <= c1.bodyBottom;
      if (separated) return {
        found: true,
        name: market === 'crypto' ? 'РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ',
        formationSize: 2,
      };
    }
    // ЗГ: бычий аналог на растущем рынке Нисон допускает как собственное обобщение.
    if (this.precededByRally(prev)) {
      const separated = market === 'stocks' ? c2.low > c1.high : c2.bodyBottom >= c1.bodyTop;
      if (separated) return {
        found: true,
        name: market === 'crypto' ? 'РАЗРЫВАЮЩИЙ ДОЖИ ВВЕРХ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'РАЗРЫВАЮЩИЙ ДОЖИ ВВЕРХ',
        formationSize: 2,
      };
    }
    return { found: false, name: '' };
  }

  static isTwoBlackGapping(candles: Candle[], context: PatternContext = {}): PatternDetection {
    if (candles.length < 6) return { found: false, name: '' };
    const [c0, c1, c2] = candles.slice(-3);
    const prev = candles.slice(0, -3);
    // ЯС гл. 7: модель продолжения возникает на ПАДАЮЩЕМ рынке после окна;
    // вторая чёрная свеча закрывается ниже первой. Криптоаналог без гэпа
    // ослабляет только разрыв диапазонов, но не направление рынка и тел.
    if (!this.precededByDecline(prev) || !c1.isBearish || !c2.isBearish || c2.close >= c1.close) {
      return { found: false, name: '' };
    }
    const brokenDown = (context.market ?? 'crypto') === 'stocks'
      ? c1.high < c0.low
      : c1.close < c0.low;
    return brokenDown
      ? {
          found: true,
          name: (context.market ?? 'crypto') === 'crypto'
            ? 'ДВЕ ЧЁРНЫЕ РАЗРЫВАЮЩИЕ СВЕЧИ (НЕПРЕРЫВНЫЙ АНАЛОГ)'
            : 'ДВЕ ЧЁРНЫЕ РАЗРЫВАЮЩИЕ СВЕЧИ',
          formationSize: 3,
        }
      : { found: false, name: '' };
  }

  static isCollapsingDojiStar(candles: Candle[], context: PatternContext = {}): PatternDetection {
    if (candles.length < 6) return { found: false, name: '' };
    const [c1, c2, c3] = candles.slice(-3);
    const prev = candles.slice(0, -3);
    if (!this.precededByRally(prev) || !c1.isBullish || !c2.isDoji || !c3.isBearish) {
      return { found: false, name: '' };
    }
    const market = context.market ?? 'crypto';
    const firstDrop = market === 'stocks' ? c2.high < c1.low : c2.bodyTop <= c1.bodyBottom;
    const secondDrop = market === 'stocks' ? c3.high < c2.low : c3.bodyTop <= c2.bodyBottom;
    return firstDrop && secondDrop
      ? {
          found: true,
          name: market === 'crypto' ? 'СКАТИВШАЯСЯ ЗВЕЗДА ДОЖИ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'СКАТИВШАЯСЯ ЗВЕЗДА ДОЖИ',
          formationSize: 3,
        }
      : { found: false, name: '' };
  }

  static isThreeWindows(candles: Candle[], context: PatternContext = {}): PatternDetection {
    if ((context.market ?? 'crypto') !== 'stocks' || candles.length < 4) return { found: false, name: '' };
    const gaps: Array<{ index: number; direction: 'up' | 'down' }> = [];
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].low > candles[i - 1].high) gaps.push({ index: i, direction: 'up' });
      else if (candles[i].high < candles[i - 1].low) gaps.push({ index: i, direction: 'down' });
    }
    const last = gaps[gaps.length - 1];
    if (!last || last.index !== candles.length - 1) return { found: false, name: '' };
    const chain = gaps.slice(-3);
    if (chain.length < 3 || !chain.every(gap => gap.direction === last.direction)) {
      return { found: false, name: '' };
    }
    return {
      found: true,
      name: last.direction === 'up' ? 'ТРИ ОКНА ВВЕРХ' : 'ТРИ ОКНА ВНИЗ',
      formationSize: last.index - chain[0].index + 2,
    };
  }

  static isRecordSessions(candles: Candle[]): PatternDetection {
    if (candles.length < 2) return { found: false, name: '' };
    let highs = 0; let lows = 0; let firstHigh = -1; let firstLow = -1;
    let highPauses = 0; let lowPauses = 0;
    let recordHigh = candles[0].high; let recordLow = candles[0].low;
    for (let i = 1; i < candles.length; i++) {
      const candle = candles[i];
      if (candle.high > recordHigh) {
        if (highs === 0) firstHigh = i;
        highs++;
        highPauses = 0;
        recordHigh = candle.high;
      } else if (highs > 0 && ++highPauses > 3) {
        // ЯС гл. 7: «почти подряд» допускает паузы на две–три сессии;
        // более длительный перерыв начинает новую серию, а не снижает рекорд.
        highs = 0; firstHigh = -1; highPauses = 0;
      }
      if (candle.low < recordLow) {
        if (lows === 0) firstLow = i;
        lows++;
        lowPauses = 0;
        recordLow = candle.low;
      } else if (lows > 0 && ++lowPauses > 3) {
        lows = 0; firstLow = -1; lowPauses = 0;
      }
    }
    if (highs >= 8) return { found: true, name: `РЕКОРДНЫЕ МАКСИМУМЫ: ${highs}`, formationSize: candles.length - firstHigh };
    if (lows >= 8) return { found: true, name: `РЕКОРДНЫЕ МИНИМУМЫ: ${lows}`, formationSize: candles.length - firstLow };
    return { found: false, name: '' };
  }

  /** Отдельная звезда дожи: формация завершена, но разворот ждёт 1–2 сессии. */
  static isDojiStar(c1: Candle, c2: Candle, prev: Candle[], context: PatternContext = {}): PatternDetection {
    const market = context.market ?? 'crypto';
    const win = prev;
    if (!c2.isDoji || !this.isLongRelative(c1, win)) return { found: false, name: '' };
    if (c1.isBullish && this.precededByRally(prev)) {
      const separated = market === 'stocks'
        ? c2.bodyBottom > c1.bodyTop
        : c2.bodyBottom >= c1.bodyTop;
      if (separated) return {
        found: true,
        name: market === 'crypto' ? 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ',
        formationSize: 2,
      };
    }
    if (c1.isBearish && this.precededByDecline(prev)) {
      const separated = market === 'stocks'
        ? c2.bodyTop < c1.bodyBottom
        : c2.bodyTop <= c1.bodyBottom;
      if (separated) return {
        found: true,
        name: market === 'crypto' ? 'ЗВЕЗДА ДОЖИ В ОСНОВАНИИ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ЗВЕЗДА ДОЖИ В ОСНОВАНИИ',
        formationSize: 2,
      };
    }
    return { found: false, name: '' };
  }

  /** Три дожи, средняя из которых — звезда; направленное предупреждение, не вход. */
  static isTriStar(candles: Candle[], context: PatternContext = {}): PatternDetection {
    if (candles.length < 6) return { found: false, name: '' };
    const [c1, c2, c3] = candles.slice(-3);
    const prev = candles.slice(0, -3);
    if (![c1, c2, c3].every(c => c.isDoji)) return { found: false, name: '' };
    const market = context.market ?? 'crypto';
    if (this.precededByRally(prev)) {
      const star = market === 'stocks'
        ? c2.bodyBottom > c1.bodyTop && c2.bodyBottom > c3.bodyTop
        : c2.bodyBottom >= Math.max(c1.bodyTop, c3.bodyTop);
      if (star) return { found: true, name: market === 'crypto' ? 'ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ', formationSize: 3 };
    }
    if (this.precededByDecline(prev)) {
      const star = market === 'stocks'
        ? c2.bodyTop < c1.bodyBottom && c2.bodyTop < c3.bodyBottom
        : c2.bodyTop <= Math.min(c1.bodyBottom, c3.bodyBottom);
      if (star) return { found: true, name: market === 'crypto' ? 'ТРИ ЗВЕЗДЫ В ОСНОВАНИИ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ТРИ ЗВЕЗДЫ В ОСНОВАНИИ', formationSize: 3 };
    }
    return { found: false, name: '' };
  }

  static isUniqueThreeRiverBottom(candles: Candle[]): PatternDetection {
    if (candles.length < 6) return { found: false, name: '' };
    const [c1, c2, c3] = candles.slice(-3);
    const prev = candles.slice(0, -3);
    if (!this.precededByDecline(prev)) return { found: false, name: '' };
    if (!(c1.isBearish && this.isLongRelative(c1, prev))) return { found: false, name: '' };
    // Вторая чёрная молотообразная свеча обновляет минимум, но закрывается выше первой.
    if (!(c2.isBearish && c2.low < c1.low && c2.close > c1.close && c2.lowerWick > c2.body)) {
      return { found: false, name: '' };
    }
    // Третья — очень маленькая белая; книжного обязательного окна здесь нет.
    if (!(c3.isBullish && this.isSmallRelative(c3, candles.slice(0, -1)))) {
      return { found: false, name: '' };
    }
    return { found: true, name: 'ОСОБОЕ ОСНОВАНИЕ ТРИ РЕКИ', formationSize: 3 };
  }

  static isMorningStar(candles: Candle[], context?: PatternContext): PatternDetection {
    if (candles.length < 3) return { found: false, name: '' };
    const c3 = candles[candles.length - 1];
    const market = patternContext(context).market;
    // ЯС гл. 5: звёздная часть может состоять из нескольких маленьких свечей.
    for (let smallCount = candles.length - 2; smallCount >= 1; smallCount--) {
      const firstIndex = candles.length - smallCount - 2;
      const c1 = candles[firstIndex];
      const stars = candles.slice(firstIndex + 1, -1);
      const prior = candles.slice(0, firstIndex);
      const winMS = this.relWindow(candles, firstIndex);
      if (!this.precededByDecline(prior)) continue;
      if (!(c1.isBearish && this.isLongRelative(c1, winMS))) continue;
      if (!stars.every(star => this.isSmallRelative(star, winMS))) continue;
      if (!(c3.isBullish && this.isLongRelative(c3, winMS)) || c3.close <= c1.bodyMid) continue;
      // На акциях звёздная часть отделена от первого тела. Непрерывный
      // криптоаналог сохраняет переход к малому телу у предыдущего закрытия,
      // но не требует невозможного на непрерывном рынке книжного окна.
      const separated = market === 'stocks'
        ? stars[0].bodyTop < c1.bodyBottom
        : stars[0].bodyBottom <= c1.bodyBottom;
      if (!separated) continue;

      let name = smallCount === 1 && stars[0].isDoji ? 'УТРЕННЯЯ ДОДЖИ-ЗВЕЗДА' : 'УТРЕННЯЯ ЗВЕЗДА';
      if (stars[0].high < c1.bodyBottom) name += ' (ГЭП ВНИЗ)';
      if (c3.open > stars[stars.length - 1].bodyTop) name += ' (ГЭП ВВЕРХ)';
      if (market === 'crypto') name += ' (НЕПРЕРЫВНЫЙ АНАЛОГ)';
      return { found: true, name, formationSize: smallCount + 2 };
    }
    return { found: false, name: '' };
  }

  static isEveningStar(candles: Candle[], context?: PatternContext): PatternDetection {
    if (candles.length < 3) return { found: false, name: '' };
    const c3 = candles[candles.length - 1];
    const market = patternContext(context).market;
    for (let smallCount = candles.length - 2; smallCount >= 1; smallCount--) {
      const firstIndex = candles.length - smallCount - 2;
      const c1 = candles[firstIndex];
      const stars = candles.slice(firstIndex + 1, -1);
      const prior = candles.slice(0, firstIndex);
      const winES = this.relWindow(candles, firstIndex);
      if (!this.precededByRally(prior)) continue;
      if (!(c1.isBullish && this.isLongRelative(c1, winES))) continue;
      if (!stars.every(star => this.isSmallRelative(star, winES))) continue;
      // ЗГ, рис. 3.67: маленькое третье тело допустимо при глубоком проникновении.
      if (!c3.isBearish || c3.close >= c1.bodyMid) continue;
      // На акциях звёздная часть отделена от первого тела. На крипте первое
      // малое тело начинается у предыдущего закрытия, без обязательного окна.
      const separated = market === 'stocks'
        ? stars[0].bodyBottom > c1.bodyTop
        : stars[0].bodyTop >= c1.bodyTop;
      if (!separated) continue;

      let name = smallCount === 1 && stars[0].isDoji ? 'ВЕЧЕРНЯЯ ДОДЖИ-ЗВЕЗДА' : 'ВЕЧЕРНЯЯ ЗВЕЗДА';
      if (stars[0].low > c1.bodyTop) name += ' (ГЭП ВВЕРХ)';
      if (c3.open < stars[stars.length - 1].bodyBottom) name += ' (ГЭП ВНИЗ)';
      if (market === 'crypto') name += ' (НЕПРЕРЫВНЫЙ АНАЛОГ)';
      return { found: true, name, formationSize: smallCount + 2 };
    }
    return { found: false, name: '' };
  }

  // ─── гл. 6–7 ЯС: ТРИ СОЛДАТА / ВОРОНЫ / ОСЛАБЛЕННЫЕ ФОРМЫ ────────────

  /**
   * (гл. 7 ЯС): добавлена проверка последовательно повышающихся
   * цен закрытия — ключевой критерий «трёх наступающих белых солдат».
   */
  static isThreeWhiteSoldiers(candles: Candle[]): PatternDetection {
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];
    const winSW = this.relWindow(candles, candles.length - 3);

    if (!([c1, c2, c3].every(c => c.isBullish && (this.isLongRelative(c, winSW))))) {
      return { found: false, name: '' };
    }
    // последовательно повышающиеся закрытия.
    if (!(c2.close > c1.close && c3.close > c2.close)) return { found: false, name: '' };
    // ЯС гл. 7: закрытие на максимуме или вблизи него. Короткая тень меньше
    // собственного тела; строгий ноль и процентный допуск книга не задаёт.
    if ([c1, c2, c3].some(c => c.upperWick >= c.body)) return { found: false, name: '' };
    // Открытия внутри предыдущих тел.
    if (!(c2.open >= c1.bodyBottom && c2.open <= c1.bodyTop)) return { found: false, name: '' };
    if (!(c3.open >= c2.bodyBottom && c3.open <= c2.bodyTop)) return { found: false, name: '' };
    const prior = candles.slice(0, -3);
    // (гл. 7 ЯС «Три наступающих белых солдата»): модель формируется
    // «на рынке, прошедшем длительный спад или находящемся в затяжной консолидации»
    // в зоне низких цен. Требуется спад ИЛИ база/консолидация; боковик-основание
    // валиден по книге. Противостоящий подтверждённый рост блокирует сигнал.
    if (!this.precededByDecline(prior)) {
      return { found: false, name: '' };
    }

    return { found: true, name: 'ТРИ БЕЛЫХ СОЛДАТА', formationSize: 3 };
  }

  /**
   * (гл. 6 ЯС): добавлен контекст предшествующего роста и
   * выделение «трёх одинаковых ворон» (глоссарий ЯС).
   */
  static isThreeBlackCrows(candles: Candle[]): PatternDetection {
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];
    const winBC = this.relWindow(candles, candles.length - 3);

    if (!([c1, c2, c3].every(c => c.isBearish && (this.isLongRelative(c, winBC))))) {
      return { found: false, name: '' };
    }
    if (!(c2.close < c1.close && c3.close < c2.close)) return { found: false, name: '' };
    if ([c1, c2, c3].some(c => c.lowerWick >= c.body)) return { found: false, name: '' };
    if (!(c2.open >= c1.bodyBottom && c2.open <= c1.bodyTop)) return { found: false, name: '' };
    if (!(c3.open >= c2.bodyBottom && c3.open <= c2.bodyTop)) return { found: false, name: '' };
    // вороны — разворот после РОСТА (гл. 6 ЯС).
    if (!this.precededByRally(candles.slice(0, -3))) return { found: false, name: '' };

    if (c2.open === c1.close && c3.open === c2.close) {
      return { found: true, name: 'ТРИ ОДИНАКОВЫЕ ВОРОНЫ', formationSize: 3 };
    }
    return { found: true, name: 'ТРИ ЧЁРНЫХ ВОРОНЫ', formationSize: 3 };
  }

  /**
   * Гл. 7 ЯС: «отбитое наступление» — ослабление быков.
   * Канон: три последовательно повышающиеся закрытия белых свечей при
   * сокращающихся телах ЛИБО длинных верхних тенях у двух последних свечей.
   */
  static isAdvanceBlock(candles: Candle[]): PatternDetection {
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];

    if (!([c1, c2, c3].every(c => c.isBullish))) return { found: false, name: '' };
    if (!(c2.close > c1.close && c3.close > c2.close)) return { found: false, name: '' };
    if (!this.precededByRally(candles.slice(0, -3))) return { found: false, name: '' };

    // ЯС гл. 7: ослабление выражается ЛИБО последовательным уменьшением белых
    // тел, ЛИБО относительно длинными верхними тенями у двух последних свечей.
    // Сравнение со средней предысторией формализует качественное «длинные».
    const shrinkingBodies = c3.body < c2.body && c2.body < c1.body;
    const averageUpper = (index: number) => {
      const previous = candles.slice(0, index);
      return previous.length === 0 ? Infinity : previous.reduce((sum, c) => sum + c.upperWick, 0) / previous.length;
    };
    const longUpperShadows = [c2, c3].every(c => c.upperWick > averageUpper(candles.indexOf(c)));
    if (!shrinkingBodies && !longUpperShadows) return { found: false, name: '' };

    return { found: true, name: 'ОТБИТОЕ НАСТУПЛЕНИЕ', formationSize: 3 };
  }

  /** Гл. 7 ЯС: «торможение» — малая свеча на плече длинной белой. */
  static isStalled(candles: Candle[]): PatternDetection {
    if (candles.length < 2) return { found: false, name: '' };
    const c1 = candles[candles.length - 2];
    const c2 = candles[candles.length - 1];

    if (!(c1.isBullish && c2.isBullish)) return { found: false, name: '' };
    if (!this.isLongRelative(c1, this.relWindow(candles, candles.length - 2))) return { found: false, name: '' };
    if (!this.isSmallRelative(c2, this.relWindow(candles, candles.length - 2))) return { found: false, name: '' };
    // Малая свеча «едет на плече»: в верхней половине тела длинной.
    if (c2.bodyBottom < c1.bodyMid || c2.bodyTop > c1.bodyTop) return { found: false, name: '' };
    if (!this.precededByRally(candles.slice(0, -2))) return { found: false, name: '' };

    return { found: true, name: 'ТОРМОЖЕНИЕ', formationSize: 2 };
  }

  // ─── гл. 11 ЯС: СПРУЖИНИВАНИЯ ────────────────────────────────────────

  /** Ложный пробой уже подтверждённого локального основания (ЯС, гл. 11). */
  static isSpring(candles: Candle[]): PatternDetection {
    const last = candles[candles.length - 1];
    const prior = candles.slice(0, -1);
    if (!last || prior.length < 3) return { found: false, name: '' };
    for (let i = prior.length - 2; i >= 1; i--) {
      const support = prior[i].low;
      if (!(support < prior[i - 1].low && support < prior[i + 1].low)) continue;
      return last.low < support && last.close > support
        ? { found: true, name: 'СПРУЖИНИВАНИЕ (ЛОЖНЫЙ ПРОБОЙ ДНА)', formationSize: 1 }
        : { found: false, name: '' };
    }
    return { found: false, name: '' };
  }

  /** Зеркальный ложный пробой уже подтверждённой локальной вершины. */
  static isUpthrust(candles: Candle[]): PatternDetection {
    const last = candles[candles.length - 1];
    const prior = candles.slice(0, -1);
    if (!last || prior.length < 3) return { found: false, name: '' };
    for (let i = prior.length - 2; i >= 1; i--) {
      const resistance = prior[i].high;
      if (!(resistance > prior[i - 1].high && resistance > prior[i + 1].high)) continue;
      return last.high > resistance && last.close < resistance
        ? { found: true, name: 'ВЕРХНЕЕ СПРУЖИНИВАНИЕ (ЛОЖНЫЙ ПРОБОЙ ВЕРШИНЫ)', formationSize: 1 }
        : { found: false, name: '' };
    }
    return { found: false, name: '' };
  }

  // ─── гл. 6 ЯС: ХАРАМИ, ПИНЦЕТ, ПОЯС, КОНТРАТАКА, РАЗДЕЛЕНИЕ, ШЕЯ ─────

  static isHarami(c1: Candle, c2: Candle, prev: Candle[]): PatternDetection {
    if (!this.isLongRelative(c1, this.relWindow([...prev, c1], prev.length + 1))) return { found: false, name: '' };
    if (!this.isSmallRelative(c2, [...prev, c1])) return { found: false, name: '' };
    if (!(c2.bodyTop <= c1.bodyTop && c2.bodyBottom >= c1.bodyBottom)) return { found: false, name: '' };

    if (c1.isBearish && this.precededByReversalDecline(prev)) return { found: true, name: 'БЫЧИЙ ХАРАМИ', formationSize: 2 };
    if (c1.isBullish && this.precededByReversalRally(prev)) return { found: true, name: 'МЕДВЕЖИЙ ХАРАМИ', formationSize: 2 };
    return { found: false, name: '' };
  }

  static isHaramiCross(c1: Candle, c2: Candle, prev: Candle[]): PatternDetection {
    if (!this.isLongRelative(c1, this.relWindow([...prev, c1], prev.length + 1))) return { found: false, name: '' };
    if (!c2.isDoji) return { found: false, name: '' };
    if (!(c2.bodyTop <= c1.bodyTop && c2.bodyBottom >= c1.bodyBottom)) return { found: false, name: '' };

    if (c1.isBearish && this.precededByReversalDecline(prev)) return { found: true, name: 'БЫЧИЙ ХАРАМИ-КРЕСТ', formationSize: 2 };
    if (c1.isBullish && this.precededByReversalRally(prev)) return { found: true, name: 'МЕДВЕЖИЙ ХАРАМИ-КРЕСТ', formationSize: 2 };
    return { found: false, name: '' };
  }

  static isTweezerBottom(
    c1: Candle,
    c2: Candle,
    prev: Candle[],
    context?: PatternContext,
    intermediate: Candle[] = [],
  ): PatternDetection {
    // Пинцет определяется повторным экстремумом; цвета и типы тел могут различаться.
    if (c1.low !== c2.low) return { found: false, name: '' };
    // ЯС гл. 6: повторный тест минимума, а не возврат к нему после уже
    // состоявшегося пробоя. Между зубцами не должно быть более низкой свечи.
    if (intermediate.some(candle => candle.low < c1.low)) return { found: false, name: '' };
    if (!this.precededByReversalDecline(prev)) return { found: false, name: '' };
    return { found: true, name: 'ПИНЦЕТ (НИЗ)', formationSize: intermediate.length + 2 };
  }

  static isTweezerTop(
    c1: Candle,
    c2: Candle,
    prev: Candle[],
    context?: PatternContext,
    intermediate: Candle[] = [],
  ): PatternDetection {
    if (c1.high !== c2.high) return { found: false, name: '' };
    if (intermediate.some(candle => candle.high > c1.high)) return { found: false, name: '' };
    if (!this.precededByReversalRally(prev)) return { found: false, name: '' };
    return { found: true, name: 'ПИНЦЕТ (ВЕРХ)', formationSize: intermediate.length + 2 };
  }

  /**
   * (гл. 6 ЯС): убрано выдуманное условие `c2.open >= c1.close`.
   * Захват за пояс — длинная свеча с открытием на экстремуме сессии.
   */
  static isBullishBelt(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    // ЯС гл. 6: длинное тело и открытие на минимуме сессии.
    if (!(c2.isBullish && (this.isLongRelative(c2, this.relWindow([...prev, c1, c2], prev.length + 1))))) return { found: false, name: '' };
    if (c2.lowerWick !== 0) return { found: false, name: '' };
    if (!this.precededByReversalDecline(prev)) return { found: false, name: '' };

    return { found: true, name: 'ЛИНИЯ ПОЯСА (БЫЧЬЯ)', formationSize: 1 };
  }

  static isBearishBelt(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    // Зеркально: длинное чёрное тело и открытие на максимуме сессии.
    if (!(c2.isBearish && (this.isLongRelative(c2, this.relWindow([...prev, c1, c2], prev.length + 1))))) return { found: false, name: '' };
    if (c2.upperWick !== 0) return { found: false, name: '' };
    if (!this.precededByReversalRally(prev)) return { found: false, name: '' };

    return { found: true, name: 'ЛИНИЯ ПОЯСА (МЕДВЕЖЬЯ)', formationSize: 1 };
  }

  static isCounterattack(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    if (c1.close !== c2.close) return { found: false, name: '' };
    const winCA1 = this.relWindow(prev, prev.length - 1);
    const winCA2 = this.relWindow([...prev, c1], prev.length);
    const firstLong = this.isLongRelative(c1, winCA1);
    const secondLong = this.isLongRelative(c2, winCA2);
    // На непрерывном рынке встречная свеча может открыться по close предыдущей;
    // тогда одинаковое закрытие уже не позволяет обоим телам быть длинными.
    if (!firstLong || !secondLong) return { found: false, name: '' };
    const gap = c2.open - c1.close;
    const bullishOpen = market === 'stocks' ? gap < 0 : c2.open <= c1.close;
    const bearishOpen = market === 'stocks' ? gap > 0 : c2.open >= c1.close;

    if (c1.isBearish && c2.isBullish && bullishOpen && this.precededByReversalDecline(prev)) {
      return { found: true, name: 'КОНТРАТАКА (БЫЧЬЯ)', formationSize: 2 };
    }
    if (c1.isBullish && c2.isBearish && bearishOpen && this.precededByReversalRally(prev)) {
      return { found: true, name: 'КОНТРАТАКА (МЕДВЕЖЬЯ)', formationSize: 2 };
    }
    return { found: false, name: '' };
  }

  /**
   * (гл. 7 ЯС): разделение — две КОНТРАСТНЫЕ свечи с одинаковыми
   * ценами открытия; бычье — продолжение РОСТА, медвежье — продолжение СПАДА.
   */
  static isSeparatingLines(c1: Candle, c2: Candle, prev: Candle[]): PatternDetection {
    if (c1.open !== c2.open) return { found: false, name: '' };
    const winSL = this.relWindow(prev, prev.length - 1);
    if (!(this.isLongRelative(c1, winSL) && this.isLongRelative(c2, [...winSL.slice(1), c1]))) {
      return { found: false, name: '' };
    }

    // Бычье разделение: чёрная → белая (контраст), продолжение РОСТА.
    if (c1.isBearish && c2.isBullish && c2.open === c2.low && this.precededByRally(prev)) {
      return { found: true, name: 'РАЗДЕЛЕНИЕ (БЫЧЬЕ)', formationSize: 2 };
    }
    // Медвежье разделение: белая → чёрная (контраст), продолжение СПАДА.
    if (c1.isBullish && c2.isBearish && c2.open === c2.high && this.precededByDecline(prev)) {
      return { found: true, name: 'РАЗДЕЛЕНИЕ (МЕДВЕЖЬЕ)', formationSize: 2 };
    }
    return { found: false, name: '' };
  }

  /**
   * ЯС гл. 4: на спаде все три модели медвежьи. Та же геометрия толчка на
   * растущем рынке бычья; это прямое книжное правило, а не проектный вариант.
   * «Вблизи минимума» формализовано диапазоном нижней тени чёрной свечи,
   * «чуть выше закрытия» — малым белым телом выше close, но ниже середины.
   */
  static isNeckFamily(c1: Candle, c2: Candle, prev: Candle[], context?: PatternContext): PatternDetection {
    const declining = this.precededByDecline(prev);
    const rally = this.precededByRally(prev);
    if ((!declining && !rally) || !c1.isBearish || !this.isLongRelative(c1, prev) || !c2.isBullish) {
      return { found: false, name: '' };
    }
    const market = patternContext(context).market;
    const openIsValid = market === 'stocks'
      ? c2.open < c1.close && c2.open >= c1.low
      : c2.open <= c1.close && c2.open >= c1.low;
    if (!openIsValid) return { found: false, name: '' };

    const smallWhite = this.isSmallRelative(c2, [...prev, c1]);
    if (declining && smallWhite && c2.close >= c1.low && c2.close <= c1.close) {
      return { found: true, name: 'НИЖЕ ШЕИ', formationSize: 2 };
    }
    if (declining && smallWhite && c2.close > c1.close && c2.close < c1.bodyMid) {
      return { found: true, name: 'НА ШЕЕ', formationSize: 2 };
    }
    const thrust = c1.close < c2.close && c2.close < c1.bodyMid;
    if (thrust) return { found: true, name: rally ? 'ТОЛЧОК (БЫЧИЙ)' : 'ТОЛЧОК', formationSize: 2 };
    return { found: false, name: '' };
  }

  /**
   * Консервативная форма книжного «дважды в течение нескольких дней»: две
   * соседние непересекающиеся пары толчка. Более широкое окно не выбирается,
   * потому что книга не задаёт его точной числовой границы.
   */
  static isDoubleThrusting(candles: Candle[], context?: PatternContext): PatternDetection {
    if (candles.length < 4) return { found: false, name: '' };
    const first = this.isNeckFamily(
      candles[candles.length - 4], candles[candles.length - 3], candles.slice(0, -4), context,
    );
    const second = this.isNeckFamily(
      candles[candles.length - 2], candles[candles.length - 1], candles.slice(0, -2), context,
    );
    const isThrust = (result: PatternDetection) => result.found &&
      (result.name === 'ТОЛЧОК' || result.name === 'ТОЛЧОК (БЫЧИЙ)');
    return isThrust(first) && isThrust(second)
      ? { found: true, name: 'ДВОЙНОЙ ТОЛЧОК (БЫЧИЙ)', formationSize: 4 }
      : { found: false, name: '' };
  }

  // ─── гл. 6–7 ЯС: МНОГОСВЕЧНЫЕ ФОРМАЦИИ ───────────────────────────────

  static isTowerTop(candles: Candle[]): PatternDetection {
    return this.isTowerFormation(candles, true);
  }

  static isTowerBottom(candles: Candle[]): PatternDetection {
    return this.isTowerFormation(candles, false);
  }

  /** Длинная свеча(и) → переменная консолидация → длинная свеча(и) другого цвета. */
  private static isTowerFormation(candles: Candle[], top: boolean): PatternDetection {
    const n = candles.length;
    if (n < 4) return { found: false, name: '' };
    const end = n - 1;
    const longAt = (index: number, bullish: boolean) => {
      const candle = candles[index];
      return candle.isBullish === bullish &&
        (this.isLongRelative(candle, this.relWindow(candles, index)));
    };
    if (!longAt(end, !top)) return { found: false, name: '' };

    let rightStart = end;
    while (rightStart > 0 && longAt(rightStart - 1, !top)) {
      rightStart--;
    }
    for (let leftEnd = rightStart - 2; leftEnd >= 0; leftEnd--) {
      if (!longAt(leftEnd, top)) continue;
      const consolidation = candles.slice(leftEnd + 1, rightStart);
      if (consolidation.length === 0) continue;
      if (consolidation.some(c => !this.isSmallRelative(c, candles.slice(0, leftEnd + 1)))) continue;

      let leftStart = leftEnd;
      while (leftStart > 0 && longAt(leftStart - 1, top)) {
        leftStart--;
      }
      const prior = candles.slice(0, leftStart);
      if (top ? !this.precededByRally(prior) : !this.precededByDecline(prior)) continue;
      return {
        found: true,
        name: top ? 'БАШЕННАЯ ВЕРШИНА' : 'БАШЕННОЕ ДНО',
        formationSize: n - leftStart,
      };
    }
    return { found: false, name: '' };
  }

  /**
   * (гл. 7 ЯС): объём — усилитель, не обязательное условие.
   * «Значимость моделей „три ступени" ПОВЫШАЕТСЯ, если объём выше».
   */
  static isRisingThree(candles: Candle[]): PatternDetection {
    // ЯС гл. 7: идеальны три малые свечи, но допускаются две и больше трёх.
    // Перебор от более длинной паузы сохраняет фактические границы формации.
    for (let smallCount = candles.length - 2; smallCount >= 2; smallCount--) {
      const size = smallCount + 2;
      const firstIndex = candles.length - size;
      const f = candles[firstIndex];
      const small = candles.slice(firstIndex + 1, -1);
      const l = candles[candles.length - 1];
      const winRT = this.relWindow(candles, firstIndex);
      const winRL = this.relWindow(candles, candles.length - 1);
      if (!(f.isBullish && (this.isLongRelative(f, winRT)) &&
            l.isBullish && (this.isLongRelative(l, winRL)))) continue;
      if (l.close <= f.close || l.open <= small[small.length - 1].bodyBottom) continue;
      // Вся пауза, включая тени, остаётся внутри диапазона первой свечи.
      if (small.some(s => s.high > f.high || s.low < f.low || !this.isSmallRelative(s, winRT))) continue;
      // ЯС гл. 7: пауза бычьих «трёх ступеней» — несколько понижающихся
      // коротких свечей. Цвет отдельных тел может различаться, но суммарный
      // дрейф паузы вверх не является коррекцией и модель не подтверждает.
      if (small[small.length - 1].close > small[0].close) continue;
      if (!this.precededByRally(candles.slice(0, firstIndex))) continue;

      let name = 'ВОСХОДЯЩИЕ ТРИ МЕТОДА';
      return { found: true, name, formationSize: size };
    }
    return { found: false, name: '' };
  }

  static isFallingThree(candles: Candle[]): PatternDetection {
    for (let smallCount = candles.length - 2; smallCount >= 2; smallCount--) {
      const size = smallCount + 2;
      const firstIndex = candles.length - size;
      const f = candles[firstIndex];
      const small = candles.slice(firstIndex + 1, -1);
      const l = candles[candles.length - 1];
      const winFT = this.relWindow(candles, firstIndex);
      const winFL = this.relWindow(candles, candles.length - 1);
      if (!(f.isBearish && (this.isLongRelative(f, winFT)) &&
            l.isBearish && (this.isLongRelative(l, winFL)))) continue;
      if (l.close >= f.close || l.open >= small[small.length - 1].bodyTop) continue;
      if (small.some(s => s.high > f.high || s.low < f.low || !this.isSmallRelative(s, winFT))) continue;
      // Зеркально: медвежьи «три ступени» требуют коррекционной паузы вверх,
      // а не продолжения снижения малых свечей внутри первого диапазона.
      if (small[small.length - 1].close < small[0].close) continue;
      if (!this.precededByDecline(candles.slice(0, firstIndex))) continue;

      let name = 'НИСХОДЯЩИЕ ТРИ МЕТОДА';
      return { found: true, name, formationSize: size };
    }
    return { found: false, name: '' };
  }

  /**
   * (гл. 6 ЯС): малые свечи — в пределах ДИАПАЗОНА первой свечи,
   * первая малая может быть выше тела (гэп вверх по глоссарию).
   */
  static isMatHold(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    // В книге допускаются две, три или четыре маленькие ЧЁРНЫЕ свечи.
    for (const smallCount of [4, 3, 2]) {
      const size = smallCount + 2;
      if (candles.length < size) continue;
      const c0 = candles[candles.length - size];
      const small = candles.slice(candles.length - size + 1, candles.length - 1);
      const last = candles[candles.length - 1];
      const winMH0 = this.relWindow(candles, candles.length - size);
      if (!(c0.isBullish && (this.isLongRelative(c0, winMH0)))) continue;
      if (!small.every(s => s.isBearish && this.isSmallRelative(s, winMH0))) continue;

      const initialBodyGap = small[0].bodyBottom > c0.bodyTop;
      // ЯС, рис. 6.34: на акциях первая чёрная свеча возникает с гэпом вверх.
      // Для крипты это отдельный непрерывный аналог без обязательного разрыва.
      if (market === 'stocks' && !initialBodyGap) continue;

      const lastSmallHigh = small[small.length - 1].high;
      // ЯС гл. 6: белая свеча либо открывается выше верхней тени последней
      // чёрной, либо закрывается выше её максимума. Дополнительного фильтра
      // длины последнего тела книга не задаёт.
      if (!(last.isBullish && (last.open > lastSmallHigh || last.close > lastSmallHigh))) continue;
      if (!this.precededByRally(candles.slice(0, -size))) continue;
      let name = 'УДЕРЖАНИЕ НА ТАТАМИ';
      if (market === 'stocks' && initialBodyGap) name += ' (ГЭП ВВЕРХ)';
      if (market === 'crypto') name += ' (НЕПРЕРЫВНЫЙ АНАЛОГ)';
      return { found: true, name, formationSize: size };
    }
    return { found: false, name: '' };
  }

  /** Две вороны: книжные гэпы на акциях и непрерывный аналог на крипте. */
  static isTwoCrows(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];

    if (!(c1.isBullish && (this.isLongRelative(c1, this.relWindow(candles, candles.length - 3))))) return { found: false, name: '' };
    if (!(c2.isBearish && this.isSmallRelative(c2, candles.slice(0, -2)) && c3.isBearish)) {
      return { found: false, name: '' };
    }
    const stockGeometry = c2.open > c1.close && c2.close > c1.close &&
      c3.open > c2.open && c3.close < c2.close && c3.close > c1.close;
    const cryptoGeometry = c2.open >= c1.close && c2.close > c1.bodyMid &&
      c3.open <= c2.open && c3.open >= c2.close &&
      c3.close < c2.close && c3.close > c1.bodyMid;
    if (!(market === 'stocks' ? stockGeometry : cryptoGeometry)) return { found: false, name: '' };
    if (!this.precededByRally(candles.slice(0, -3))) return { found: false, name: '' };

    return {
      found: true,
      name: market === 'crypto' ? 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
      formationSize: 3,
    };
  }

  static isAbandonedBaby(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];
    if (!c2.isDoji) return { found: false, name: '' };

    const stockBottom = c2.high < c1.low && c3.low > c2.high;
    const stockTop = c2.low > c1.high && c3.high < c2.low;
    // Без разрывов дожи должна обновить экстремум, а третья свеча —
    // перекрыть весь диапазон дожи противоположным закрытием.
    const cryptoBottom = c2.low <= c1.low && c3.close > c2.high;
    const cryptoTop = c2.high >= c1.high && c3.close < c2.low;
    const prior = candles.slice(0, -3);
    if (c1.isBearish && c3.isBullish &&
      (market === 'stocks' ? stockBottom : cryptoBottom) && this.precededByDecline(prior)) {
      return { found: true, name: market === 'crypto' ? 'ПОКИНУТЫЙ МЛАДЕНЕЦ (НИЗ) (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ПОКИНУТЫЙ МЛАДЕНЕЦ (НИЗ)', formationSize: 3 };
    }
    if (c1.isBullish && c3.isBearish &&
      (market === 'stocks' ? stockTop : cryptoTop) && this.precededByRally(prior)) {
      return { found: true, name: market === 'crypto' ? 'ПОКИНУТЫЙ МЛАДЕНЕЦ (ВЕРХ) (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ПОКИНУТЫЙ МЛАДЕНЕЦ (ВЕРХ)', formationSize: 3 };
    }
    return { found: false, name: '' };
  }

  /** Книжное «примерно одинаковые тела»: тела содержат середины друг друга. */
  private static haveSimilarBodies(a: Candle, b: Candle): boolean {
    return a.bodyBottom <= b.bodyMid && b.bodyMid <= a.bodyTop &&
      b.bodyBottom <= a.bodyMid && a.bodyMid <= b.bodyTop;
  }

  /** «Примерно одинаковые открытия»: каждое открытие лежит в теле соседней свечи. */
  private static haveSimilarOpens(a: Candle, b: Candle): boolean {
    return a.open >= b.bodyBottom && a.open <= b.bodyTop &&
      b.open >= a.bodyBottom && b.open <= a.bodyTop;
  }

  static isTasuki(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    if (candles.length < 3) return { found: false, name: '' };
    const c1 = candles[candles.length - 3];
    const c2 = candles[candles.length - 2];
    const c3 = candles[candles.length - 1];
    const similarBodies = this.haveSimilarBodies(c2, c3);
    const opensInsideSecond = c3.open >= c2.bodyBottom && c3.open <= c2.bodyTop;
    if (!similarBodies || !opensInsideSecond) return { found: false, name: '' };

    const stockUp = c2.low > c1.high && c3.close >= c1.high && c3.close < c2.low;
    const stockDown = c2.high < c1.low && c3.close > c2.high && c3.close <= c1.low;
    // На крипте окно заменяется продолжением close, а третья свеча
    // возвращается в пределы движения, не закрывая его полностью.
    const cryptoUp = c2.close > c1.close && c3.close < c2.close && c3.close > c1.close;
    const cryptoDown = c2.close < c1.close && c3.close > c2.close && c3.close < c1.close;
    if (c1.isBullish && c2.isBullish && c3.isBearish &&
      (market === 'stocks' ? stockUp : cryptoUp) &&
      this.precededByRally(candles.slice(0, -3))) {
      return { found: true, name: market === 'crypto' ? 'ТАСУКИ ВОСХОДЯЩЕГО ГЭПА (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ТАСУКИ ВОСХОДЯЩЕГО ГЭПА', formationSize: 3 };
    }
    if (c1.isBearish && c2.isBearish && c3.isBullish &&
      (market === 'stocks' ? stockDown : cryptoDown) &&
      this.precededByDecline(candles.slice(0, -3))) {
      return { found: true, name: market === 'crypto' ? 'ТАСУКИ НИСХОДЯЩЕГО ГЭПА (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ТАСУКИ НИСХОДЯЩЕГО ГЭПА', formationSize: 3 };
    }
    return { found: false, name: '' };
  }

  static isGappingSideBySide(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    if (candles.length < 3) return { found: false, name: '' };
    const c0 = candles[candles.length - 3];
    const c1 = candles[candles.length - 2];
    const c2 = candles[candles.length - 1];
    if (!c1.isBullish || !c2.isBullish) return { found: false, name: '' };
    const similarBodies = this.haveSimilarBodies(c1, c2);
    const similarOpens = this.haveSimilarOpens(c1, c2);
    if (!similarBodies || !similarOpens) {
      return { found: false, name: '' };
    }

    const stockUp = c1.low > c0.high;
    const stockDown = c1.high < c0.low;
    const cryptoUp = c1.close > c0.close;
    const cryptoDown = c1.close < c0.close;
    if (c0.isBullish && (market === 'stocks' ? stockUp : cryptoUp) &&
      this.precededByRally(candles.slice(0, -3))) {
      return { found: true, name: market === 'crypto' ? 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ', formationSize: 3 };
    }
    if (c0.isBearish && (market === 'stocks' ? stockDown : cryptoDown) &&
      this.precededByDecline(candles.slice(0, -3))) {
      return { found: true, name: market === 'crypto' ? 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (ВНИЗ) (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (ВНИЗ)', formationSize: 3 };
    }
    return { found: false, name: '' };
  }

  static isGappingPlay(candles: Candle[], context?: PatternContext): PatternDetection {
    const market = patternContext(context).market;
    const last = candles[candles.length - 1];
    if (!last) return { found: false, name: '' };

    // ЯС гл. 7: консолидация после движения за одну–две сессии длится не
    // более 11 торговых сессий; это книжная граница, а не фильтр прибыльности.
    for (let count = Math.min(11, candles.length - 3); count >= 2; count--) {
      const consStart = candles.length - count - 1;
      const cons = candles.slice(consStart, -1);
      if (!cons.every(c => c.totalRange > 0 && this.isSmallRelative(c, candles.slice(0, consStart)))) continue;
      const consTop = Math.max(...cons.map((c) => c.high));
      const consBot = Math.min(...cons.map((c) => c.low));
      const prior = candles.slice(0, consStart);
      const impulse = prior.slice(-2);
      const impulseCandle = impulse[impulse.length - 1];
      if (!impulseCandle) continue;
      const move = impulseCandle.close - impulse[0].open;
      const beforeImpulse = candles.slice(0, consStart - 1);
      const bullishImpulse = impulseCandle.isBullish && this.isLongRelative(impulseCandle, beforeImpulse);
      const bearishImpulse = impulseCandle.isBearish && this.isLongRelative(impulseCandle, beforeImpulse);
      // Импульс непосредственно перед паузой не даёт отбросить первую из 12
      // консолидационных свечей и признать оставшиеся 11 отдельной формацией.
      if (!bullishImpulse && !bearishImpulse) continue;
      // На крипте вместо разрыва всего диапазона достаточно закрытия
      // за границей консолидации: это непрерывный аналог того же пробоя.
      const breaksUp = market === 'stocks' ? last.low > consTop : last.close > consTop;
      const breaksDown = market === 'stocks' ? last.high < consBot : last.close < consBot;

      if (last.isBullish && breaksUp && move > 0 && bullishImpulse && this.precededByRally(prior)) {
        return {
          found: true,
          name: market === 'crypto' ? 'ГЭП НА МАКСИМУМАХ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ГЭП НА МАКСИМУМАХ',
          formationSize: count + 2,
        };
      }
      if (last.isBearish && breaksDown && move < 0 && bearishImpulse && this.precededByDecline(prior)) {
        return {
          found: true,
          name: market === 'crypto' ? 'ГЭП НА МИНИМУМАХ (НЕПРЕРЫВНЫЙ АНАЛОГ)' : 'ГЭП НА МИНИМУМАХ',
          formationSize: count + 2,
        };
      }
    }
    return { found: false, name: '' };
  }

  /**
   * (глоссарий ЯС): ключевой разворот — закрытие выше/ниже
   * предыдущей ЦЕНЫ ЗАКРЫТИЯ, а не максимума/минимума.
   */
  static isKeyReversal(candles: Candle[]): PatternDetection {
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2];
    const prior = candles.slice(0, -2);
    if (!last || !prev || prior.length === 0) return { found: false, name: '' };
    if (last.isBullish && this.atLocalLow(last, candles.slice(0, -1)) &&
      last.close > prev.close && this.precededByDecline(candles.slice(0, -1))) {
      return { found: true, name: last.close > prev.high ? 'КЛЮЧЕВОЙ РАЗВОРОТ (БЫЧИЙ) (ВНЕШНИЙ ДЕНЬ)' : 'КЛЮЧЕВОЙ РАЗВОРОТ (БЫЧИЙ)', formationSize: 2 };
    }
    if (last.isBearish && this.atLocalHigh(last, candles.slice(0, -1)) &&
      last.close < prev.close && this.precededByRally(candles.slice(0, -1))) {
      return { found: true, name: last.close < prev.low ? 'КЛЮЧЕВОЙ РАЗВОРОТ (МЕДВЕЖИЙ) (ВНЕШНИЙ ДЕНЬ)' : 'КЛЮЧЕВОЙ РАЗВОРОТ (МЕДВЕЖИЙ)', formationSize: 2 };
    }
    return { found: false, name: '' };
  }
}
