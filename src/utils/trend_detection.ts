import { Candle } from './candle';
import { sma, rsi } from './indicators';
import { detectPatterns } from './patterns';
import type { PatternMarket } from './pattern_engine';

export type TrendContext = 'ВОСХОДЯЩИЙ' | 'НИСХОДЯЩИЙ' | 'БОКОВИК';

// MA по канону Нисона (гл. 13): Стив использует простые скользящие —
// 10-дневную SMA и 65-дневную SMA ("The Ten-Day Moving Average", "The Sixty-Five
// Day Moving Average"). EMA даёт иной отклик и раньше «переезжает» цену, поэтому
// там, где Нисон формулирует правило через MA10/MA65, применяется именно SMA.
// SMA[0..period-2] = NaN: до накопления полного окна значения не существует.
// EMA не подставляется — это другой индикатор с другой историей и откликом.
export function nisonSma(values: number[], period: number): number[] {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError('Период SMA должен быть положительным целым числом');
  }
  return sma(values, period);
}

// Воспроизводимая проектная формализация структуры рынка: HH/HL (бычий
// контекст) или LH/LL (медвежий). Параметр k и порядок свингов не заданы
// книгами; MA остаётся отдельным техническим подтверждением (гл. 13).
export function getSwingTrend(candles: Candle[], k: number = 3): TrendContext {
  if (candles.length < 2 * k + 3) return 'БОКОВИК';

  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = k; i < candles.length - k; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }
    if (isHigh) highs.push(candles[i].high);
    if (isLow) lows.push(candles[i].low);
  }

  // Нужно минимум два подтверждённых экстремума каждого типа
  if (highs.length < 2 || lows.length < 2) return 'БОКОВИК';

  const hhPrev = highs[highs.length - 2];
  const hhLast = highs[highs.length - 1];
  const hlPrev = lows[lows.length - 2];
  const hlLast = lows[lows.length - 1];

  if (hhLast > hhPrev && hlLast > hlPrev) return 'ВОСХОДЯЩИЙ';
  if (hhLast < hhPrev && hlLast < hlPrev) return 'НИСХОДЯЩИЙ';
  return 'БОКОВИК';
}

// Строгий боковик: цена внутри диапазона последних lookback баров и MA65
// горизонтальна (наклон за последние ~10 баров меньше порога). Нисон: в
// flat-рынке направление не определяется — торговать продолжение нельзя.
export function isFlatMarket(candles: Candle[]): boolean {
  if (candles.length < 40) return false;
  const closes = candles.map(c => c.close);
  const win = closes.slice(-Math.min(60, closes.length));
  const hi = Math.max(...win);
  const lo = Math.min(...win);
  const mid = (hi + lo) / 2;
  if (mid <= 0) return false;
  const rangePct = (hi - lo) / mid;
  if (rangePct > 0.08) return false; // широкий диапазон — не флэт

  // ИСПРАВЛЕНО (гл. 13 ЯС): SMA65 требует 65 наблюдений; при истории меньше
  // периода sma() возвращает NaN, и прежний guard отбрасывал корректный
  // узкий боковик (40–64 бара). Каноническое окно SMA65 используется только
  // когда данных достаточно; иначе — усечённое окно (min(65, n)), как это
  // уже делает maDirection в pattern_engine.
  const period = Math.min(65, closes.length);
  const meanAt = (end: number): number => {
    const from = Math.max(0, end - period + 1);
    const part = closes.slice(from, end + 1);
    return part.reduce((sum, v) => sum + v, 0) / part.length;
  };
  const lastMa = meanAt(closes.length - 1);
  const prevMa = meanAt(Math.max(0, closes.length - 11));
  if (!Number.isFinite(lastMa) || !Number.isFinite(prevMa) || lastMa <= 0) return false;
  const slopePct = Math.abs((lastMa - prevMa) / lastMa);
  return slopePct < 0.005; // Проектный порог горизонтальности MA65.
}

// Контекст тренда: проектное сочетание структуры свингов и MA-подтверждения.
// Свечи опережают индикаторы, поэтому расхождение со скользящими трактуется
// как ранний признак нового тренда, а не шум; БОКОВИК — при отсутствии обоих.
// В явном флэте (узкий диапазон + горизонтальная MA65) MA-фильтр отключается:
// он даёт случайное направление там, где направления нет.
export function getTrendContext(candles: Candle[]): TrendContext {
  const swing = getSwingTrend(candles, 3);

  if (candles.length < 20) return swing;

  if (isFlatMarket(candles)) return 'БОКОВИК';

  const closes = candles.map(c => c.close);
  // SMA, а не EMA: канон гл. 13 формулируется через простые скользящие
  // (nisonSma даёт валидные значения даже при короткой истории).
  const m10 = nisonSma(closes, 10);
  const m20 = nisonSma(closes, 20);
  const m50 = nisonSma(closes, Math.min(50, closes.length - 1));
  const last = candles[candles.length - 1];
  const v10 = m10[m10.length - 1];
  const v20 = m20[m20.length - 1];
  const v50 = m50[m50.length - 1];

  let ma: TrendContext = 'БОКОВИК';
  if (last.close > v10 && v10 > v20 && v20 > v50) ma = 'ВОСХОДЯЩИЙ';
  else if (last.close < v10 && v10 < v20 && v20 < v50) ma = 'НИСХОДЯЩИЙ';

  if (swing !== 'БОКОВИК') return swing; // структура первична (свечи опережают MA)
  return ma; // нет структуры — лагающий, но подтверждённый контекст MA
}

export function getTrendMacro(candles: Candle[], price: number): TrendContext {
  if (candles.length < 40) return 'БОКОВИК';

  // Первичен структурный признак (свинги HH/HL или LH/LL)
  const swing = getSwingTrend(candles, 4);
  if (swing !== 'БОКОВИК') return swing;

  // Явный флэт: узкий диапазон + горизонтальная MA65 -> БОКОВИК без голоса.
  if (isFlatMarket(candles)) return 'БОКОВИК';

  // Нет выраженной структуры — смотрим на MA65 как на вторичный лагающий фильтр
  const closes = candles.map(c => c.close);
  const ma65 = nisonSma(closes, 65); // Нисон гл. 13: SMA65
  const ma65Val = ma65[ma65.length - 1];

  if (price > ma65Val) {
    return 'ВОСХОДЯЩИЙ';
  } else if (price < ma65Val) {
    return 'НИСХОДЯЩИЙ';
  }

  return 'БОКОВИК';
}

export function detectTrendStart(candles: Candle[], price: number, market: PatternMarket = 'crypto'): {
  detected: boolean;
  trend: 'ВОСХОДЯЩИЙ' | 'НИСХОДЯЩИЙ' | null;
  reasons: string[];
  confidence: number;
} {
  if (candles.length < 40) {
    return { detected: false, trend: null, reasons: [], confidence: 0 };
  }
  
  const bull: string[] = [];
  const bear: string[] = [];
  const closes = candles.map(c => c.close);

  // 1) Свечной разворотный сигнал (Нисон гл. 4–6): подтверждаем свежей
  // ЗАКРЫТЫЕ разворотные формации последних 5 баров (а не подменяем их MA).
  const recentPatterns = detectPatterns(candles, 'D', { market });
  const freshIdx = candles.length - 5;
  const freshBullish = recentPatterns.some(p => p.confirmed && p.type === 'бычий' && p.candleIndex >= freshIdx);
  const freshBearish = recentPatterns.some(p => p.confirmed && p.type === 'медвежий' && p.candleIndex >= freshIdx);
  if (freshBullish) bull.push('подтверждённая бычья разворотная формация (гл. 4–6)');
  if (freshBearish) bear.push('подтверждённая медвежья разворотная формация (гл. 4–6)');


  // PR #8 (BUG FIX): раньше здесь вызывалась ema() — «RSI» фактически был EMA(14)
  // в ценовых единицах, пороги 30/70 срабатывали произвольно (зависели от цены
  // инструмента). Вместо подмены RSI-сигналом добавляем подтверждение по канону
  // Нисона (гл. 13): пересечение ценой 10-дневной SMA.
  const smaValues = sma(closes, 10);
  const lastSma = smaValues[smaValues.length - 1];
  const prevSma = smaValues[smaValues.length - 2];
  const prevClose = closes[closes.length - 2];
  if (!Number.isNaN(lastSma) && !Number.isNaN(prevSma)) {
    if (prevClose <= prevSma && candles[candles.length - 1].close > lastSma) {
      bull.push('цена пересекла 10-дневную SMA снизу вверх (гл. 13)');
    } else if (prevClose >= prevSma && candles[candles.length - 1].close < lastSma) {
      bear.push('цена пересекла 10-дневную SMA сверху вниз (гл. 13)');
    }
  }

  // 2) Пробой уровня на объёме
  const avgVolume = candles.slice(-20).reduce((s, c) => s + c.volume, 0) / 20;
  const lastVolume = candles[candles.length - 1].volume;
  
  if (lastVolume > avgVolume * 1.5) {
    const lastCandle = candles[candles.length - 1];
    const prevHigh = Math.max(...candles.slice(-10, -1).map(c => c.high));
    const prevLow = Math.min(...candles.slice(-10, -1).map(c => c.low));
    
    if (lastCandle.close > prevHigh) {
      bull.push(`пробой сопротивления ${prevHigh.toFixed(2)} на объёме (гл. 7, 15)`);
    } else if (lastCandle.close < prevLow) {
      bear.push(`пробой поддержки ${prevLow.toFixed(2)} на объёме (гл. 7, 15)`);
    }
  }
  
  // 3) Удержание цены за прежним уровнем — проектный признак. Без отдельного
  // возврата и теста уровня это ещё не подтверждённая смена полярности.
  const levels = findLevels(candles);
  const lastClose = candles[candles.length - 1].close;
  
  for (const r of levels.resistance) {
    if (lastClose > r && candles.slice(-3).every(c => c.close > r * 0.995)) {
      bull.push('закрытия удерживаются выше прежнего сопротивления (проектный признак)');
      break;
    }
  }
  
  for (const s of levels.support) {
    if (lastClose < s && candles.slice(-3).every(c => c.close < s * 1.005)) {
      bear.push('закрытия удерживаются ниже прежней поддержки (проектный признак)');
      break;
    }
  }
  
  // 4) Окна — только на сессионном рынке акций. Случайный разрыв непрерывных
  // крипто-котировок не является книжным окном и не даёт голоса за тренд.
  if (market === 'stocks') {
    for (let i = candles.length - 15; i < candles.length - 1; i++) {
      const prev = candles[i];
      const curr = candles[i + 1];

      if (curr.low > prev.high && price > (prev.high + curr.low) / 2) {
        bull.push('окно вверх открыто и не закрыто (гл. 7)');
        break;
      }
      if (curr.high < prev.low && price < (prev.low + curr.high) / 2) {
        bear.push('окно вниз открыто и не закрыто (гл. 7)');
        break;
      }
    }
  }
  
  // 5) MA65 и пересечения. Нисон описывает общий принцип пересечения короткой
  //    и длинной SMA и часто использует SMA65; конкретная пара SMA10/SMA65 и
  //    окно свежести — проектная настройка, а не универсальное правило книги.
  const MA_CROSS_WINDOW = 8; // окно поиска факта пересечения (в барах)
  const ma65 = nisonSma(closes, 65); // Нисон гл. 13: SMA65
  const ma65Val = ma65[ma65.length - 1];
  const ma65Prev = ma65[ma65.length - 6];

  // FIX канона (гл. 13): факт пересечения ищется по ТОЧКАМ СРЕДНЕЙ на индексах
  // (close[i] против ma65[i]), а не против единственного текущего значения
  // ma65Val: при движущейся средней прежняя проверка ловила касания устаревших
  // уровней и давала голос «MA65 развернулась» внутри уже существующего тренда.
  const crossedMa65 = (sideUp: boolean) =>
    candles.slice(-12, -1).some((c, j) => {
      const idx = closes.length - 12 + j;
      if (idx < 0) return false;
      return sideUp ? c.close <= ma65[idx] : c.close >= ma65[idx];
    });

  if (price > ma65Val && ma65Val > ma65Prev && crossedMa65(true)) {
    bull.push('цена выше MA65, средняя развернулась вверх (гл. 13)');
  }
  if (price < ma65Val && ma65Val < ma65Prev && crossedMa65(false)) {
    bear.push('цена ниже MA65, средняя развернулась вниз (гл. 13)');
  }

  const ma10 = nisonSma(closes, 10); // Нисон гл. 13: SMA10
  const ma10Val = ma10[ma10.length - 1];

  // Факт пересечения MA10 через MA65: знак разности сменился в последнем окне.
  let goldenCross = false;
  let deathCross = false;
  for (let i = Math.max(1, ma10.length - 1 - MA_CROSS_WINDOW); i < ma10.length; i++) {
    const diffPrev = ma10[i - 1] - ma65[i - 1];
    const diffNow = ma10[i] - ma65[i];
    if (diffPrev <= 0 && diffNow > 0) goldenCross = true;
    if (diffPrev >= 0 && diffNow < 0) deathCross = true;
  }

  if (goldenCross && ma10Val > ma65Val) {
    bull.push('золотой крест MA10/MA65 — свежее пересечение (гл. 13)');
  }
  if (deathCross && ma10Val < ma65Val) {
    bear.push('мёртвый крест MA10/MA65 — свежее пересечение (гл. 13)');
  }
  
  // 6) Дивергенция RSI
  const rsiCloses = candles.map(c => c.close);
  const rsiValues = rsi(rsiCloses, 14);
  const recent = candles.slice(-20);
  const prev = candles.slice(-40, -20);
  
  const recentHigh = Math.max(...recent.map(c => c.high));
  const prevHigh = Math.max(...prev.map(c => c.high));
  const recentLow = Math.min(...recent.map(c => c.low));
  const prevLow = Math.min(...prev.map(c => c.low));

  // RSI сравнивается на тех же барах, где возникли ценовые экстремумы,
  // а не на последних барах двух произвольных двадцатидневных окон.
  const recentStart = candles.length - recent.length;
  const prevStart = candles.length - recent.length - prev.length;
  const recentHighIdx = recentStart + recent.findIndex(c => c.high === recentHigh);
  const prevHighIdx = prevStart + prev.findIndex(c => c.high === prevHigh);
  const recentLowIdx = recentStart + recent.findIndex(c => c.low === recentLow);
  const prevLowIdx = prevStart + prev.findIndex(c => c.low === prevLow);
  const recentHighRsi = rsiValues[recentHighIdx];
  const prevHighRsi = rsiValues[prevHighIdx];
  const recentLowRsi = rsiValues[recentLowIdx];
  const prevLowRsi = rsiValues[prevLowIdx];

  if (
    recentHigh > prevHigh
    && Number.isFinite(recentHighRsi) && Number.isFinite(prevHighRsi)
    && recentHighRsi < prevHighRsi - 5
  ) {
    bear.push('медвежья дивергенция RSI на ценовых максимумах (проектный порог 5 п.п.)');
  }
  if (
    recentLow < prevLow
    && Number.isFinite(recentLowRsi) && Number.isFinite(prevLowRsi)
    && recentLowRsi > prevLowRsi + 5
  ) {
    bull.push('бычья дивергенция RSI на ценовых минимумах (проектный порог 5 п.п.)');
  }
  
  // 7) Рост объёма
  const recentVolume = candles.slice(-5).reduce((s, c) => s + c.volume, 0) / 5;
  const prevVolume = candles.slice(-10, -5).reduce((s, c) => s + c.volume, 0) / 5;
  const oiRatio = prevVolume > 0 ? recentVolume / prevVolume : 1;
  const chg = candles[candles.length - 1].close - candles[candles.length - 5].close;
  
  if (oiRatio > 1.05 && chg > 0) {
    bull.push('объём растёт вместе с ценой (гл. 15)');
  }
  if (oiRatio > 1.05 && chg < 0) {
    bear.push('объём растёт при падении цены (гл. 15)');
  }
  
  // 8) Спружинивание
  const supOld = Math.min(...candles.slice(-25, -5).map(c => c.low));
  const resOld = Math.max(...candles.slice(-25, -5).map(c => c.high));
  
  if (candles.slice(-5).some(c => c.low < supOld) && candles[candles.length - 1].close > supOld) {
    bull.push('нижнее спружинивание: ложный пробой и возврат (гл. 11)');
  }
  if (candles.slice(-5).some(c => c.high > resOld) && candles[candles.length - 1].close < resOld) {
    bear.push('верхнее спружинивание: ложный пробой и возврат (гл. 11)');
  }
  
  const TREND_START_MIN_VOTES = 3;
  
  if (bull.length >= TREND_START_MIN_VOTES && bull.length > bear.length) {
    const confidence = Math.min(100, (bull.length / 8) * 100);
    return { detected: true, trend: 'ВОСХОДЯЩИЙ', reasons: bull, confidence };
  }
  if (bear.length >= TREND_START_MIN_VOTES && bear.length > bull.length) {
    const confidence = Math.min(100, (bear.length / 8) * 100);
    return { detected: true, trend: 'НИСХОДЯЩИЙ', reasons: bear, confidence };
  }
  
  return { detected: false, trend: null, reasons: [], confidence: 0 };
}

// ============================================================
// Каскад таймфреймов — проектная агрегация независимых контекстов
// ============================================================
// Нисон применяет одни и те же свечные принципы на разных ТФ и сочетает
// сигналы с техническим контекстом, но не задаёт алгоритм «самый старший
// направленный ТФ перекрывает все младшие». Поэтому этот каскад — отдельная
// эвристика проекта, а не книжное правило и не обязательный фильтр входа:
//   • направление каждого ТФ рассчитывается независимо;
//   • context показывает первый направленный ТФ от старшего к младшему;
//   • higherConfirmed означает, что тренд ТЕКУЩЕГО (последнего) ТФ совпадает
//     хотя бы с одним старшим ТФ;
//   • несовпадение не отменяет сигнал текущего ТФ.
export interface TimeframeTrendVote {
  timeframe: string;
  trend: TrendContext;
}

export interface TrendCascadeResult {
  /** Проектный контекст: первое направление от старшего ТФ к младшему */
  context: TrendContext;
  /** Тренд последнего (текущего) ТФ подтверждён хотя бы одним старшим ТФ */
  higherConfirmed: boolean;
  /** Голоса по каждому ТФ (от старшего к младшему) */
  votes: TimeframeTrendVote[];
  /** ТФ, чья структура определила контекст (null — все в боковике) */
  decidedByTimeframe: string | null;
}

/**
 * Определение тренда по каскаду ТФ. Входы идут ОТ СТАРШЕГО к МЛАДШЕМУ
 * (например: [['W', wCandles], ['D', dCandles], ['4H', h4], ['1H', h1]]).
 * Первый же старший ТФ с выраженной структурой (HH/HL или LH/LL) задаёт
 * направление; MA65-фильтр применяется только если структура молчит.
 */
export function getTrendCascade(
  entries: Array<[string, Candle[]]>,
  currentTrendOverride?: TrendContext,
): TrendCascadeResult {
  const votes: TimeframeTrendVote[] = [];

  for (const [index, [tf, candles]] of entries.entries()) {
    const isCurrent = index === entries.length - 1;
    if (isCurrent && currentTrendOverride !== undefined) {
      // Голос текущего графика обязан совпадать с основным regime/bookTrend.
      // Иначе k=4 и MA65-фолбэк getTrendMacro могли показать в строке текущего
      // ТФ направление, противоположное рассчитанному getTrendContext режиму.
      votes.push({ timeframe: tf, trend: currentTrendOverride });
      continue;
    }
    if (!candles || candles.length < 40) {
      votes.push({ timeframe: tf, trend: 'БОКОВИК' });
      continue;
    }
    // Старшие ступени остаются самостоятельным макроконтекстом. Текущая
    // ступень выше заменяется ровно тем результатом, который видит график.
    const t = getTrendMacro(candles, candles[candles.length - 1].close);
    votes.push({ timeframe: tf, trend: t });
  }

  const currentTrend = votes.length > 0 ? votes[votes.length - 1].trend : 'БОКОВИК';
  const higherConfirmed = currentTrend !== 'БОКОВИК' && votes
    .slice(0, -1)
    .some(v => v.trend === currentTrend);

  const decisiveIdx = votes.findIndex(v => v.trend !== 'БОКОВИК');
  if (decisiveIdx === -1) {
    return { context: 'БОКОВИК', higherConfirmed: false, votes, decidedByTimeframe: null };
  }

  const decisive = votes[decisiveIdx];
  return {
    context: decisive.trend,
    higherConfirmed,
    votes,
    decidedByTimeframe: decisive.timeframe,
  };
}

function findLevels(candles: Candle[], lookback: number = 50) {
  const recent = candles.slice(-lookback);
  const support: number[] = [];
  const resistance: number[] = [];
  
  for (let i = 2; i < recent.length - 2; i++) {
    const c = recent[i];
    
    if (c.low < recent[i - 1].low && c.low < recent[i - 2].low &&
        c.low < recent[i + 1].low && c.low < recent[i + 2].low) {
      support.push(c.low);
    }
    
    if (c.high > recent[i - 1].high && c.high > recent[i - 2].high &&
        c.high > recent[i + 1].high && c.high > recent[i + 2].high) {
      resistance.push(c.high);
    }
  }
  
  return { support, resistance };
}
