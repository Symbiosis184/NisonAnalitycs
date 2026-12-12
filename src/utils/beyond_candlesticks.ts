// Методы из книги Стива Нисона «За гранью японских свечей».
// Все построения используют только переданные закрытые значения и не содержат
// торговых обещаний: это преобразования ценового ряда, а не сигналы сами по себе.

export interface ClosePoint {
  time: number;
  close: number;
}

export interface DisparityPoint extends ClosePoint {
  movingAverage: number;
  /** ((close - SMA) / SMA) * 100; NaN до накопления полного окна SMA. */
  disparity: number;
}

export function disparityIndex(
  points: ClosePoint[],
  period: number = 13,
): DisparityPoint[] {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError('Период индекса разницы должен быть положительным целым числом');
  }
  let rollingSum = 0;
  return points.map((point, i) => {
    rollingSum += point.close;
    if (i >= period) rollingSum -= points[i - period].close;
    const movingAverage = i >= period - 1 ? rollingSum / period : NaN;
    const disparity = Number.isFinite(movingAverage) && movingAverage !== 0
      ? ((point.close - movingAverage) / movingAverage) * 100
      : NaN;
    return { ...point, movingAverage, disparity };
  });
}

export type ChartDirection = 'up' | 'down';

export interface ThreeLineBreakLine {
  startTime: number;
  endTime: number;
  startPrice: number;
  endPrice: number;
  direction: ChartDirection;
  reversal: boolean;
}

/**
 * Three-line break по закрытиям. Касания недостаточны: продолжение требует
 * превышения экстремума последней линии, разворот — выхода за диапазон одной,
 * двух или трёх предыдущих линий в зависимости от уже построенной серии.
 */
export function threeLineBreak(points: ClosePoint[]): ThreeLineBreakLine[] {
  const clean = points.filter(p => Number.isFinite(p.close));
  if (clean.length === 0) return [];
  const base = clean[0];
  const lines: ThreeLineBreakLine[] = [];

  const pushLine = (
    point: ClosePoint,
    startPrice: number,
    direction: ChartDirection,
    reversal: boolean,
  ) => {
    lines.push({
      startTime: lines.length === 0 ? base.time : lines[lines.length - 1].endTime,
      endTime: point.time,
      startPrice,
      endPrice: point.close,
      direction,
      reversal,
    });
  };

  for (const point of clean.slice(1)) {
    const last = lines[lines.length - 1];
    if (!last) {
      if (point.close > base.close) pushLine(point, base.close, 'up', false);
      else if (point.close < base.close) pushLine(point, base.close, 'down', false);
      continue;
    }

    if (last.direction === 'up' && point.close > last.endPrice) {
      pushLine(point, last.endPrice, 'up', false);
      continue;
    }
    if (last.direction === 'down' && point.close < last.endPrice) {
      pushLine(point, last.endPrice, 'down', false);
      continue;
    }

    const relevant = lines.slice(-3);
    if (last.direction === 'up') {
      const reversalBelow = Math.min(
        ...relevant.flatMap(line => [line.startPrice, line.endPrice]),
      );
      // ЗГ, правила построения three-line break: чёрная разворотная линия
      // начинается от ОСНОВАНИЯ самой высокой белой линии, а не от её вершины.
      if (point.close < reversalBelow) pushLine(point, last.startPrice, 'down', true);
    } else {
      const reversalAbove = Math.max(
        ...relevant.flatMap(line => [line.startPrice, line.endPrice]),
      );
      // Зеркально: белая разворотная линия начинается от ВЕРШИНЫ самой
      // низкой чёрной линии, то есть от last.startPrice в текущем представлении.
      if (point.close > reversalAbove) pushLine(point, last.startPrice, 'up', true);
    }
  }
  return lines;
}

export interface RenkoBrick {
  startTime: number;
  endTime: number;
  open: number;
  close: number;
  direction: ChartDirection;
  reversal: boolean;
}

/** Renko с фиксированным кирпичом; одно закрытие может создать несколько кирпичей. */
export function renko(points: ClosePoint[], brickSize: number): RenkoBrick[] {
  if (!Number.isFinite(brickSize) || brickSize <= 0) {
    throw new RangeError('Размер кирпича Renko должен быть положительным числом');
  }
  const clean = points.filter(p => Number.isFinite(p.close));
  if (clean.length === 0) return [];
  const base = clean[0];
  const bricks: RenkoBrick[] = [];
  let anchorTime = base.time;
  let anchorPrice = base.close;
  let direction: ChartDirection | null = null;

  for (const point of clean.slice(1)) {
    const delta = point.close - anchorPrice;
    const continuation: boolean = direction === null
      ? Math.abs(delta) >= brickSize
      : direction === 'up'
        ? delta >= brickSize
        : delta <= -brickSize;
    const reversal = direction !== null && !continuation && (
      direction === 'up' ? delta <= -2 * brickSize : delta >= 2 * brickSize
    );
    if (!continuation && !reversal) continue;

    const nextDirection: ChartDirection = continuation
      ? direction ?? (delta > 0 ? 'up' : 'down')
      : direction === 'up' ? 'down' : 'up';
    // ЗГ гл.7 правила 4–5: новый кирпич начинается от вершины (для белого) или
    // основания (для чёрного) предыдущего кирпича — независимо от его цвета.
    // При развороте это противоположная граница последнего кирпича.
    let start = anchorPrice;
    if (reversal) start = direction === 'up' ? anchorPrice - brickSize : anchorPrice + brickSize;
    const count = Math.floor(Math.abs(point.close - start) / brickSize);
    if (count < 1) continue;

    const step = nextDirection === 'up' ? brickSize : -brickSize;
    for (let j = 0; j < count; j++) {
      const open = start + step * j;
      bricks.push({
        // P2-3 (ЗГ, раздел Renko): кирпич относится к бару point.time — именно его
        // закрытие его построило. Нулевая длительность (startTime === endTime) не
        // допускается даже когда время бара совпадает с якорем стартового закрытия.
        startTime: Math.min(anchorTime, point.time),
        endTime: point.time,
        open,
        close: open + step,
        direction: nextDirection,
        reversal: j === 0 && reversal,
      });
    }
    anchorPrice = start + step * count;
    anchorTime = point.time;
    direction = nextDirection;
  }
  return bricks;
}

export interface KagiReversalSetting {
  type: 'fixed' | 'percent';
  value: number;
}

export interface KagiSegment {
  startTime: number;
  endTime: number;
  startPrice: number;
  endPrice: number;
  direction: ChartDirection;
  reversal: boolean;
  /** Тонкая инь или толстая ян по превышению предыдущего плеча/талии. */
  style: 'yin' | 'yang';
}

/** Kagi по закрытиям с фиксированным или процентным порогом разворота. */
// По ЗГ (раздел Kagi) толщина меняется ВНУТРИ вертикальной линии при переходе
// через предыдущее плечо/талию. Такой переход представлен двумя смежными
// атомарными отрезками: до уровня — прежний стиль, после него — новый.
export function kagi(
  points: ClosePoint[],
  reversal: KagiReversalSetting,
): KagiSegment[] {
  if (!Number.isFinite(reversal.value) || reversal.value <= 0) {
    throw new RangeError('Порог разворота Kagi должен быть положительным числом');
  }
  const clean = points.filter(p => Number.isFinite(p.close));
  if (clean.length === 0) return [];
  const base = clean[0];
  const segments: KagiSegment[] = [];
  let anchorTime = base.time;
  let anchorPrice = base.close;
  let direction: ChartDirection | null = null;
  let style: 'yin' | 'yang' = 'yin';
  let previousShoulder: number | null = null;
  let previousWaist: number | null = null;

  const thresholdAt = (price: number) => reversal.type === 'percent'
    ? Math.abs(price) * reversal.value / 100
    : reversal.value;
  const updateStyle = (price: number) => {
    if (previousShoulder !== null && price > previousShoulder) style = 'yang';
    if (previousWaist !== null && price < previousWaist) style = 'yin';
  };
  const pushSegment = (
    point: ClosePoint,
    startPrice: number,
    direction: ChartDirection,
    isReversal: boolean,
  ) => {
    const crossesShoulder = direction === 'up' && style === 'yin' &&
      previousShoulder !== null && startPrice <= previousShoulder && point.close > previousShoulder;
    const crossesWaist = direction === 'down' && style === 'yang' &&
      previousWaist !== null && startPrice >= previousWaist && point.close < previousWaist;
    const crossingPrice = crossesShoulder ? previousShoulder : crossesWaist ? previousWaist : null;

    if (crossingPrice !== null && crossingPrice !== startPrice) {
      segments.push({
        startTime: anchorTime, endTime: point.time,
        startPrice, endPrice: crossingPrice,
        direction, reversal: isReversal, style,
      });
      style = crossesShoulder ? 'yang' : 'yin';
      segments.push({
        startTime: point.time, endTime: point.time,
        startPrice: crossingPrice, endPrice: point.close,
        direction, reversal: false, style,
      });
      return;
    }

    updateStyle(point.close);
    segments.push({
      startTime: anchorTime, endTime: point.time,
      startPrice, endPrice: point.close,
      direction, reversal: isReversal, style,
    });
  };

  for (const point of clean.slice(1)) {
    if (direction === null) {
      if (Math.abs(point.close - anchorPrice) < thresholdAt(anchorPrice)) continue;
      direction = point.close > anchorPrice ? 'up' : 'down';
      // ЗГ, правила 1–2: первая восходящая линия — толстая «янь»,
      // первая нисходящая — тонкая «инь».
      style = direction === 'up' ? 'yang' : 'yin';
      pushSegment(point, anchorPrice, direction, false);
      anchorTime = point.time;
      anchorPrice = point.close;
      continue;
    }

    const currentDirection: ChartDirection = direction;
    const extendsLine: boolean = currentDirection === 'up'
      ? point.close > anchorPrice
      : point.close < anchorPrice;
    const reverse: boolean = currentDirection === 'up'
      ? anchorPrice - point.close >= thresholdAt(anchorPrice)
      : point.close - anchorPrice >= thresholdAt(anchorPrice);
    if (!extendsLine && !reverse) continue;

    const nextDirection: ChartDirection = extendsLine
      ? currentDirection
      : currentDirection === 'up' ? 'down' : 'up';
    if (!extendsLine) {
      if (currentDirection === 'up') previousShoulder = anchorPrice;
      else previousWaist = anchorPrice;
    }
    direction = nextDirection;
    pushSegment(point, anchorPrice, direction, !extendsLine);
    anchorTime = point.time;
    anchorPrice = point.close;
  }
  return segments;
}

export interface KagiPivot {
  /** Время закрытия, на котором экстремум действительно был сформирован. */
  time: number;
  price: number;
  kind: 'shoulder' | 'waist';
  segmentIndex: number;
}

/**
 * Плечи и талии становятся известны на развороте, но относятся ко времени
 * начала разворотного отрезка — к закрытию, сформировавшему сам экстремум.
 */
export function kagiPivots(segments: readonly KagiSegment[]): KagiPivot[] {
  return segments.flatMap((segment, segmentIndex) => segment.reversal
    ? [{
        time: segment.startTime,
        price: segment.startPrice,
        kind: segment.direction === 'down' ? 'shoulder' as const : 'waist' as const,
        segmentIndex,
      }]
    : []);
}

export interface KagiLevelBreak {
  time: number;
  direction: ChartDirection;
  levels: number;
  /** Крайний из пробитых уровней; пересечение происходит внутри отрезка. */
  price: number;
  close: number;
  segmentIndex: number;
}

/**
 * Подтверждение Нисона прорывом N предыдущих плеч или талий. Это не отдельная
 * торговая стрелка: событие лишь фиксирует фактический многоуровневый прорыв.
 */
export function kagiMultiLevelBreaks(
  segments: readonly KagiSegment[],
  levels: number = 2,
): KagiLevelBreak[] {
  if (!Number.isInteger(levels) || levels < 1) {
    throw new RangeError('Число уровней Kagi должно быть положительным целым числом');
  }
  const events: KagiLevelBreak[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const kind = segment.direction === 'up' ? 'shoulder' : 'waist';
    const previous = kagiPivots(segments.slice(0, i))
      .filter(pivot => pivot.kind === kind)
      .slice(-levels);
    if (previous.length < levels) continue;
    const boundary = segment.direction === 'up'
      ? Math.max(...previous.map(pivot => pivot.price))
      : Math.min(...previous.map(pivot => pivot.price));
    const crossed = segment.direction === 'up'
      ? segment.startPrice <= boundary && segment.endPrice > boundary
      : segment.startPrice >= boundary && segment.endPrice < boundary;
    if (!crossed) continue;
    events.push({
      time: segment.endTime,
      direction: segment.direction,
      levels,
      price: boundary,
      close: segment.endPrice,
      segmentIndex: i,
    });
  }
  return events;
}

export interface KagiLogicalLine {
  startTime: number;
  endTime: number;
  startPrice: number;
  endPrice: number;
  direction: ChartDirection;
  /** Линия завершена только после появления следующего разворотного отрезка. */
  completed: boolean;
  /** Закрытие следующего разворота: не раньше этого момента линия завершена. */
  availableAt: number | null;
}

/** Объединяет продления и части разной толщины в одну вертикальную линию Kagi. */
export function kagiLogicalLines(segments: readonly KagiSegment[]): KagiLogicalLine[] {
  const lines: KagiLogicalLine[] = [];
  for (const segment of segments) {
    const current = lines[lines.length - 1];
    if (!current || segment.reversal) {
      if (current) {
        current.completed = true;
        current.availableAt = segment.endTime;
      }
      lines.push({
        startTime: segment.startTime,
        endTime: segment.endTime,
        startPrice: segment.startPrice,
        endPrice: segment.endPrice,
        direction: segment.direction,
        completed: false,
        availableAt: null,
      });
    } else {
      current.endTime = segment.endTime;
      current.endPrice = segment.endPrice;
    }
  }
  return lines;
}

export interface KagiMidpointLevel {
  /** Время экстремума, завершившего ценовой диапазон линии. */
  formedAt: number;
  /** Время следующего разворота, когда завершение линии стало известно. */
  availableAt: number;
  price: number;
  length: number;
  direction: ChartDirection;
  role: 'support' | 'resistance';
}

/**
 * Середина завершённой длинной линии: после восходящей — потенциальная
 * поддержка, после нисходящей — потенциальное сопротивление. Нисон не задаёт
 * числовой критерий длины, поэтому minLength — явный параметр вызывающего кода.
 */
export function kagiLongLineMidpoints(
  segments: readonly KagiSegment[],
  minLength: number,
): KagiMidpointLevel[] {
  if (!Number.isFinite(minLength) || minLength < 0) {
    throw new RangeError('Минимальная длина линии Kagi не может быть отрицательной');
  }
  return kagiLogicalLines(segments).flatMap(line => {
    const length = Math.abs(line.endPrice - line.startPrice);
    if (!line.completed || line.availableAt === null || length < minLength) return [];
    return [{
      formedAt: line.endTime,
      availableAt: line.availableAt,
      price: (line.startPrice + line.endPrice) / 2,
      length,
      direction: line.direction,
      role: line.direction === 'up' ? 'support' as const : 'resistance' as const,
    }];
  });
}
