export class Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;

  constructor(data: { time: number; open: number; high: number; low: number; close: number; volume: number }) {
    this.time = data.time;
    this.open = data.open;
    this.high = data.high;
    this.low = data.low;
    this.close = data.close;
    this.volume = data.volume;
  }

  get body(): number {
    return Math.abs(this.close - this.open);
  }

  get bodyTop(): number {
    return Math.max(this.open, this.close);
  }

  get bodyBottom(): number {
    return Math.min(this.open, this.close);
  }

  get bodyMid(): number {
    return (this.open + this.close) / 2;
  }

  get totalRange(): number {
    return this.high - this.low;
  }

  get upperWick(): number {
    return this.high - this.bodyTop;
  }

  get lowerWick(): number {
    return this.bodyBottom - this.low;
  }

  get isBullish(): boolean {
    return this.close > this.open;
  }

  get isBearish(): boolean {
    return this.close < this.open;
  }

  // Дожи — точное совпадение открытия и закрытия. Свеча без диапазона не
  // классифицируется как модель нерешительности.
  get isDoji(): boolean {
    return this.totalRange > 0 && this.open === this.close;
  }

  /**
   * Поглощение тел. По умолчанию используются строгие границы. Для акций Нисон
   * допускает open второй свечи = close первой (ЗГ, рис. 3.31): в этом случае
   * общая граница open/close может быть нестрогой, противоположная остаётся строгой.
   */
  isEngulfing(other: Candle, allowSameOpenClose: boolean = false): boolean {
    const sharedOpenClose = allowSameOpenClose && this.open === other.close;
    const topEngulfs = this.bodyTop > other.bodyTop ||
      (sharedOpenClose && this.isBearish && this.bodyTop === other.bodyTop);
    const bottomEngulfs = this.bodyBottom < other.bodyBottom ||
      (sharedOpenClose && this.isBullish && this.bodyBottom === other.bodyBottom);
    return topEngulfs && bottomEngulfs;
  }

  isInside(other: Candle): boolean {
    return this.high < other.high && this.low > other.low;
  }

  // ЯС, глава «Окна»: гэп — разрыв диапазонов свечей, а не open-vs-close.
  gapDownFrom(other: Candle): boolean {
    return this.high < other.low;
  }

  gapUpFrom(other: Candle): boolean {
    return this.low > other.high;
  }
}

function average(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Операционная форма книжного «длинного тела»: тело больше среднего тела уже
 * закрытой предыстории и превышает сумму собственных теней. Окна и множители
 * отсутствуют; это не числовая цитата Нисона.
 */
export function isLongBodyRelative(candle: Candle, previous: readonly Candle[]): boolean {
  const averageBody = average(previous.map(item => item.body));
  return averageBody !== null && candle.body > averageBody &&
    candle.body > candle.upperWick + candle.lowerWick;
}

/** Зеркальное относительное определение малого тела по закрытой предыстории. */
export function isSmallBodyRelative(candle: Candle, previous: readonly Candle[]): boolean {
  if (candle.isDoji) return true;
  const averageBody = average(previous.map(item => item.body));
  return averageBody !== null && candle.body < averageBody &&
    candle.body < candle.upperWick + candle.lowerWick;
}

/** Обе тени необычно длинны относительно соответствующих теней предыстории. */
export function hasLongShadowPairRelative(candle: Candle, previous: readonly Candle[]): boolean {
  const averageUpper = average(previous.map(item => item.upperWick));
  const averageLower = average(previous.map(item => item.lowerWick));
  return averageUpper !== null && averageLower !== null &&
    candle.upperWick > averageUpper && candle.lowerWick > averageLower;
}
