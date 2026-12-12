import { describe, expect, it } from 'vitest';
import { c } from '../helpers/candles';
import { PatternDetector } from '../../utils/pattern_engine';
import { scanPatternCandidates } from '../../utils/pattern_scanner';
import { detectPatterns, patternStory } from '../../utils/patterns';
import { getPatternId, isDojiPatternName, requiresPriceConfirmation } from '../../utils/pattern_ids';
import { resolveSignalLifecycle } from '../../utils/signal_lifecycle';
import { hasTweezerBookSignificance } from '../../utils/signal_generator';

const STOCKS = { market: 'stocks' as const };

function rally(count = 6, start = 80, step = 2) {
  return Array.from({ length: count }, (_, i) => {
    const open = start + i * step;
    return c(open, open + step + 0.3, open - 0.3, open + step);
  });
}

function decline(count = 6, start = 120, step = 2) {
  return Array.from({ length: count }, (_, i) => {
    const open = start - i * step;
    return c(open, open + 0.3, open - step - 0.3, open - step);
  });
}

const risingThree = [
  c(100, 111, 99, 110),
  c(109.8, 110.2, 108.8, 109.4),
  c(109.4, 109.8, 108.2, 109),
  c(109, 109.5, 108, 108.6),
  c(109, 112.5, 108.5, 112),
];

const tasuki = [
  ...rally(),
  c(100, 105, 99, 104.5),
  c(106, 112.5, 105.5, 112),
  c(111.5, 112, 104.8, 105.2),
];

const gappingPlay = [
  ...rally(),
  c(92, 100.3, 91.8, 100), c(100, 108.3, 99.8, 108),
  c(108, 110, 107.8, 108.2), c(108.2, 109.8, 108, 108.4),
  c(108.3, 109.7, 108.1, 108.5), c(108.4, 109.9, 108.2, 108.6),
  c(108.5, 110, 108.3, 108.7),
  c(114, 119, 113.5, 118.5),
];

const threeRiversBase = [
  c(105, 106, 104, 105), c(103, 104, 101, 102), c(101, 102, 100, 101),
  c(101, 103, 101, 102), c(103, 105, 102, 104), c(103, 104, 100.5, 101),
  c(101, 102, 100.1, 101), c(101, 103, 100.6, 102), c(103, 106, 101, 104),
  c(103, 104, 100.4, 101), c(101, 102, 100.2, 101), c(101, 103, 101, 102),
  c(103, 105, 102, 104),
];

const threeMountainsBase = [
  c(104, 106, 103, 105), c(106, 108, 104, 107), c(108, 110, 106, 108),
  c(106, 108, 104, 105), c(104, 107, 103, 104), c(106, 108.5, 104, 107),
  c(108, 110.1, 106, 108), c(105, 108, 103, 104), c(103, 107, 102, 103),
  c(106, 108.5, 103, 107), c(108, 110.2, 105, 108), c(104, 108, 103, 104),
  c(103, 107, 102, 103),
];

describe('Регрессии книжных границ и ложных моделей', () => {
  it('захват за пояс — одна свеча, а не двухсвечная формация', () => {
    const candles = [...decline(), c(100, 110, 100, 109.5)];
    const belt = scanPatternCandidates(candles).find((p) => p.name.startsWith('ЛИНИЯ ПОЯСА (БЫЧЬЯ)'));
    expect(belt).toBeDefined();
    expect(belt!.formationSize).toBe(1);
    expect(belt!.patternStartIdx).toBe(belt!.patternEndIdx);
  });

  it('завеса и просвет не допускают открытие на неправильной стороне close', () => {
    const firstWhite = c(100, 111, 99.5, 110);
    expect(PatternDetector.isDarkCloudCover(
      firstWhite, c(109, 111, 101, 102), rally(),
    ).found).toBe(false);
    expect(PatternDetector.isDarkCloudCover(
      firstWhite, c(110.5, 112, 101, 102), rally(),
    ).found).toBe(true);

    const firstBlack = c(110, 110.5, 99, 100);
    expect(PatternDetector.isPiercingPattern(
      firstBlack, c(101, 109, 100.5, 108), decline(),
    ).found).toBe(false);
    expect(PatternDetector.isPiercingPattern(
      firstBlack, c(99.5, 109, 99, 108), decline(),
    ).found).toBe(true);
  });

  it('спружинивание определяется ложным пробоем, а не цветом последней свечи', () => {
    const base = Array.from({ length: 24 }, () => c(100, 100.2, 99.8, 100));
    expect(PatternDetector.isSpring([...base, c(100.3, 100.4, 99, 100.2)]).found).toBe(true);
    expect(PatternDetector.isUpthrust([...base, c(99.9, 100.6, 99.7, 100)]).found).toBe(true);
  });

  it('несовершенный молот допускает нижнюю тень меньше одного тела', () => {
    const result = PatternDetector.isImperfectHammer(c(100, 100.4, 99.95, 100.2), decline());
    expect(result.found).toBe(true);
  });

  it('краткий откат внутри основного роста остаётся предшествующим снижением', () => {
    const history = [
      ...rally(12),
      c(104, 104.4, 101.5, 102),
      c(102, 102.3, 99.8, 100.2),
    ];
    const first = c(100.3, 100.6, 98.8, 99.2);
    const second = c(98.9, 101.2, 98.7, 100.8);
    expect(PatternDetector.isBullishEngulfing(first, second, history).found).toBe(true);
  });

  it('«ниже шеи» относится к минимуму чёрной, «на шее» — к её закрытию', () => {
    const black = c(110, 111, 99, 100);
    const onNeck = c(98.5, 99.3, 98.4, 99.1);
    const inNeck = c(98.5, 100.4, 98.4, 100.2);
    expect(PatternDetector.isNeckFamily(black, onNeck, decline()).name).toBe('НИЖЕ ШЕИ');
    expect(PatternDetector.isNeckFamily(black, inNeck, decline()).name).toBe('НА ШЕЕ');
    expect(getPatternId('НИЖЕ ШЕИ')).toBe('ON_NECK');
    expect(getPatternId('НА ШЕЕ')).toBe('IN_NECK');
  });

  it('звёздная часть может содержать несколько маленьких свечей', () => {
    const morning = [
      ...decline(), c(108, 108.5, 98, 99),
      c(98.5, 98.7, 98.2, 98.4), c(98.4, 98.8, 98.2, 98.6),
      c(98.7, 105, 98.5, 104),
    ];
    const morningResult = PatternDetector.isMorningStar(morning, STOCKS);
    expect(morningResult.found).toBe(true);
    expect(morningResult.formationSize).toBe(4);

    const evening = [
      ...rally(), c(92, 103, 91.5, 102),
      c(102.2, 102.5, 101.8, 102), c(102.1, 102.6, 101.9, 102.3),
      c(102.2, 102.5, 96, 96.5),
    ];
    const eveningResult = PatternDetector.isEveningStar(evening, STOCKS);
    expect(eveningResult.found).toBe(true);
    expect(eveningResult.formationSize).toBe(4);
  });

  it('три метода требуют предшествующего тренда', () => {
    expect(PatternDetector.isRisingThree(risingThree).found).toBe(false);
    expect(PatternDetector.isRisingThree([...rally(), ...risingThree]).found).toBe(true);
  });

  it('тасуки требуют открытие внутри второго тела и незакрытое окно', () => {
    expect(PatternDetector.isTasuki(tasuki, STOCKS).found).toBe(true);
    const wrongOpen = [...tasuki];
    wrongOpen[wrongOpen.length - 1] = c(112.6, 113, 104.8, 105.2);
    expect(PatternDetector.isTasuki(wrongOpen, STOCKS).found).toBe(false);
    const closedWindow = [...tasuki];
    closedWindow[closedWindow.length - 1] = c(111.5, 112, 104.5, 104.9);
    expect(PatternDetector.isTasuki(closedWindow, STOCKS).found).toBe(false);
  });

  it('gapping play требует фактический разрыв диапазонов и возвращает свою длину', () => {
    const valid = PatternDetector.isGappingPlay(gappingPlay, STOCKS);
    expect(valid.found).toBe(true);
    expect(valid.formationSize).toBe(6);
    const touching = [...gappingPlay];
    touching[touching.length - 1] = c(111, 115, 110, 114.5);
    expect(PatternDetector.isGappingPlay(touching, STOCKS).found).toBe(false);
  });

  it('три реки подтверждаются только выше промежуточных пиков', () => {
    const below = [...threeRiversBase, c(104, 106, 103.5, 105.5)];
    expect(PatternDetector.isThreeRivers(below).found).toBe(false);
    const above = [...threeRiversBase, c(105, 107, 104, 106.5)];
    const found = PatternDetector.isThreeRivers(above);
    expect(found.found).toBe(true);
    expect(found.formationSize).toBe(12);
  });

  it('три горы требуют медвежий свечной индикатор на последней горе', () => {
    const found = PatternDetector.isThreeMountains(threeMountainsBase);
    expect(found.found).toBe(true);
    expect(found.endIndex).toBe(10);
    expect(found.formationSize).toBe(9);

    const unconfirmed = threeMountainsBase.map((bar, i) => i === 10
      ? c(108, 110.2, 107.8, 109.5)
      : bar);
    expect(PatternDetector.isThreeMountains(unconfirmed).found).toBe(false);
    // Произвольная чёрная свеча позже не заменяет индикатор на последней горе.
    expect(PatternDetector.isThreeMountains([...unconfirmed, c(103, 104, 100, 100.5)]).found).toBe(false);

    const candidates = scanPatternCandidates(threeMountainsBase);
    expect(candidates.find(p => p.name === 'ТРИ ГОРЫ (ВЕРШИНА)')?.patternEndIdx).toBe(10);
  });

  it('три горы допускают последовательно повышающиеся вершины', () => {
    const risingPeaks = threeMountainsBase.map((bar, i) => {
      if (i === 2) return c(108, 110, 106, 108);
      if (i === 6) return c(108, 111, 106, 108);
      return bar;
    });
    // Третья вершина 110.2 > 111 здесь не подходит: делаем её выше второй.
    risingPeaks[10] = c(108, 112, 107.8, 108);
    expect(PatternDetector.isThreeMountains(risingPeaks).found).toBe(true);
  });

  it('отдельная звезда дожи требует разрыва тела на акциях и ждёт подтверждения', () => {
    const first = c(92, 103, 91.5, 102);
    const star = c(103, 103.4, 102.8, 103.05);
    const found = PatternDetector.isDojiStar(first, star, rally(), STOCKS);
    expect(found.found).toBe(true);
    expect(getPatternId(found.name)).toBe('DOJI_STAR_TOP');
    expect(requiresPriceConfirmation(found.name)).toBe(true);
    expect(PatternDetector.isDojiStar(first, c(102, 102.4, 101.8, 102.05), rally(), STOCKS).found).toBe(false);

    const candidates = scanPatternCandidates([...rally(), first, star], { context: STOCKS });
    expect(candidates.find(p => p.name === 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ')?.direction).toBe('short');
  });

  it('три звезды остаются контекстным предупреждением без стрелки', () => {
    const candles = [
      ...rally(),
      c(93, 93.4, 92.6, 93.02),
      c(94, 94.4, 93.8, 94.02),
      c(93, 93.4, 92.6, 93.01),
    ];
    expect(PatternDetector.isTriStar(candles, STOCKS).found).toBe(true);
    const candidate = scanPatternCandidates(candles, { context: STOCKS })
      .find(p => p.name === 'ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ');
    expect(candidate?.direction).toBe('neutral');
    expect(candidate?.tradeable).toBe(false);
  });

  it('особое основание три реки обновляет минимум второй свечой', () => {
    const candles = [
      ...decline(),
      c(108, 108.5, 98, 99),
      c(99.5, 99.7, 96.5, 99.2),
      c(99.15, 99.4, 99, 99.25),
    ];
    const found = PatternDetector.isUniqueThreeRiverBottom(candles);
    expect(found.found).toBe(true);
    expect(getPatternId(found.name)).toBe('UNIQUE_THREE_RIVER_BOTTOM');
    const noNewLow = [...candles];
    noNewLow[noNewLow.length - 2] = c(99.5, 99.7, 98.5, 99.2);
    expect(PatternDetector.isUniqueThreeRiverBottom(noNewLow).found).toBe(false);
  });

  it('центральная высокая гора распознаётся как три Будды', () => {
    const candles = threeMountainsBase.map((bar, i) => i === 6 ? c(108, 112, 106, 108) : bar);
    const found = PatternDetector.isThreeMountains(candles);
    expect(found.found).toBe(true);
    expect(found.name).toBe('ТРИ БУДДЫ (ВЕРШИНА)');
    expect(getPatternId(found.name)).toBe('THREE_BUDDHA_TOP');
  });

  it('центральная глубокая впадина распознаётся как перевёрнутая модель три Будды', () => {
    const base = threeRiversBase.map((bar, i) => i === 6 ? c(101, 102, 98, 101) : bar);
    const found = PatternDetector.isThreeRivers([...base, c(105, 107, 104, 106.5)]);
    expect(found.found).toBe(true);
    expect(found.name).toBe('ПЕРЕВЁРНУТАЯ МОДЕЛЬ ТРИ БУДДЫ');
    expect(getPatternId(found.name)).toBe('INVERTED_THREE_BUDDHA');
  });

  it('две чёрные разрывающие свечи и скатившаяся звезда сохраняют разную геометрию', () => {
    const twoBlack = [
      ...rally(), c(92, 93, 91.5, 92.5),
      c(90, 90.5, 88, 88.5), c(88.4, 88.6, 86.5, 87),
    ];
    expect(PatternDetector.isTwoBlackGapping(twoBlack, STOCKS).found).toBe(true);
    expect(PatternDetector.isTwoBlackGapping(twoBlack, { market: 'crypto' }).found).toBe(true);

    const collapsing = [
      ...rally(), c(92, 103, 91.5, 102),
      c(90, 90.4, 89.6, 90.02), c(89, 89.2, 87.5, 88),
    ];
    const found = PatternDetector.isCollapsingDojiStar(collapsing, STOCKS);
    expect(found.found).toBe(true);
    expect(getPatternId(found.name)).toBe('COLLAPSING_DOJI_STAR');
  });

  it('разрывающий дожи вниз распознаётся только в спаде и с разрывом на акциях', () => {
    const first = c(108, 108.5, 98, 99);
    const doji = c(97, 97.4, 96.6, 97);
    const found = PatternDetector.isGappingDoji(first, doji, decline(), STOCKS);
    expect(found.found).toBe(true);
    expect(found.name).toBe('РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ');
    expect(PatternDetector.isGappingDoji(first, doji, rally(), STOCKS).found).toBe(false);
  });

  it('три окна образуют предупреждение зрелости на третьем разрыве', () => {
    const candles = [
      c(99, 100, 98, 99.5), c(101, 102, 100.5, 101.5),
      c(103, 104, 102.5, 103.5), c(105, 106, 104.5, 105.5),
    ];
    const found = PatternDetector.isThreeWindows(candles, STOCKS);
    expect(found.found).toBe(true);
    expect(found.name).toBe('ТРИ ОКНА ВВЕРХ');
    expect(found.formationSize).toBe(4);
    expect(PatternDetector.isThreeWindows(candles, { market: 'crypto' }).found).toBe(false);
  });

  it('восемь рекордных максимумов остаются контекстом без самостоятельной стрелки', () => {
    const records = [c(99, 100, 98, 99), ...Array.from({ length: 8 }, (_, i) => {
      const open = 100 + i;
      return c(open, open + 1, open - 0.5, open + 0.5);
    })];
    const found = PatternDetector.isRecordSessions(records);
    expect(found.found).toBe(true);
    expect(found.name).toContain('8');
    const candidate = scanPatternCandidates(records).find(p => p.name.startsWith('РЕКОРДНЫЕ МАКСИМУМЫ'));
    expect(candidate?.direction).toBe('neutral');
    expect(candidate?.tradeable).toBe(false);
  });

  it('пологие модели требуют дугу маленьких тел и завершающее окно на акциях', () => {
    const top = [
      ...rally(),
      c(92.8, 93.3, 92.5, 93), c(93.9, 94.3, 93.6, 94),
      c(94.9, 95.3, 94.6, 95), c(94.1, 94.4, 93.7, 93.9),
      c(93.1, 93.3, 92.7, 92.9), c(92, 92.5, 91, 91.5),
    ];
    const topResult = PatternDetector.isDumplingTop(top, STOCKS);
    expect(topResult.found).toBe(true);
    expect(topResult.formationSize).toBe(6);

    const bottom = [
      ...decline(),
      c(107.2, 107.5, 106.8, 107), c(106.2, 106.5, 105.8, 106),
      c(105.2, 105.5, 104.8, 105), c(105.9, 106.3, 105.7, 106.1),
      c(106.9, 107.3, 106.7, 107.1), c(108, 110.5, 108.5, 110),
    ];
    const bottomResult = PatternDetector.isFryPanBottom(bottom, STOCKS);
    expect(bottomResult.found).toBe(true);
    expect(bottomResult.formationSize).toBe(6);
  });

  it('башни поддерживают переменную консолидацию и фактические границы', () => {
    const top = [
      ...rally(),
      c(92, 102.5, 91.5, 102),
      c(101.8, 102.3, 101.2, 101.6),
      c(101.6, 102.1, 101, 101.8),
      c(101.8, 102.2, 101.1, 101.6),
      c(101, 101.5, 89.5, 90),
    ];
    const foundTop = PatternDetector.isTowerTop(top);
    expect(foundTop.found).toBe(true);
    // Две длинные белые из финала рывка также входят в левую башню.
    expect(foundTop.formationSize).toBe(7);

    const bottom = [
      ...decline(),
      c(108, 108.5, 97.5, 98),
      c(98.2, 99, 97.8, 98.4),
      c(98.4, 99.2, 98, 98.2),
      c(98.2, 99, 97.9, 98.4),
      c(99, 110.5, 98.5, 110),
    ];
    const foundBottom = PatternDetector.isTowerBottom(bottom);
    expect(foundBottom.found).toBe(true);
    expect(foundBottom.formationSize).toBe(7);
  });
});

describe('Модельно-специфичные подтверждения Нисона', () => {
  it('дожи-звезда подтверждается входом в первое тело и отменяется белой свечой', () => {
    const first = c(92, 103, 91.5, 102);
    const star = c(103, 103.4, 102.8, 103.05);
    const base = [...rally(), first, star];
    const idx = base.length - 1;
    const bounds = { patternLow: 91.5, patternHigh: 103.4 };
    expect(resolveSignalLifecycle(base, idx, 'short', star.close, bounds, base.length, 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ').status).toBe('pending');
    const confirmed = [...base, c(102.5, 103, 96, 96.5)];
    expect(resolveSignalLifecycle(confirmed, idx, 'short', star.close, bounds, confirmed.length, 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ')).toMatchObject({
      status: 'confirmed', confirmationIndex: idx + 1,
    });
    const invalidated = [...base, c(103, 104, 102.5, 103.5)];
    expect(resolveSignalLifecycle(invalidated, idx, 'short', star.close, bounds, invalidated.length, 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ').status).toBe('invalidated');
  });

  it('разрывающий дожи подтверждается следующей чёрной свечой, а длинная белая отменяет сигнал', () => {
    const first = c(108, 108.5, 98, 99);
    const doji = c(97, 97.4, 96.6, 97);
    const base = [...decline(), first, doji];
    const idx = base.length - 1;
    const bounds = { patternLow: 96.6, patternHigh: 108.5 };
    const confirmed = [...base, c(96.8, 97, 95.5, 96)];
    expect(resolveSignalLifecycle(confirmed, idx, 'short', 97, bounds, confirmed.length, 'РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ')).toMatchObject({
      status: 'confirmed', confirmationIndex: idx + 1,
    });
    const morning = [...base, c(97.5, 104.5, 97, 104)];
    expect(resolveSignalLifecycle(morning, idx, 'short', 97, bounds, morning.length, 'РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ').status).toBe('invalidated');
  });

  it('три окна подтверждаются закрытием через последнее окно', () => {
    const base = [
      c(99, 100, 98, 99.5), c(101, 102, 100.5, 101.5),
      c(103, 104, 102.5, 103.5), c(105, 106, 104.5, 105.5),
    ];
    const bounds = { patternLow: 98, patternHigh: 106 };
    const idx = base.length - 1;
    expect(resolveSignalLifecycle(base, idx, 'short', 105.5, bounds, base.length, 'ТРИ ОКНА ВВЕРХ').status).toBe('pending');
    const confirmed = [...base, c(105, 105.2, 103, 103.5)];
    expect(resolveSignalLifecycle(confirmed, idx, 'short', 105.5, bounds, confirmed.length, 'ТРИ ОКНА ВВЕРХ')).toMatchObject({
      status: 'confirmed', confirmationIndex: idx + 1,
    });
  });

  it('только две вороны из этой группы ждут следующую сессию', () => {
    expect(requiresPriceConfirmation('ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ')).toBe(true);
    expect(requiresPriceConfirmation('ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ')).toBe(false);
    expect(requiresPriceConfirmation('ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (ВНИЗ)')).toBe(false);
  });

  it('четвёртая сессия ворон подтверждается без возврата к максимумам', () => {
    const bounds = { patternLow: 99, patternHigh: 112 };
    const base = [c(100, 101, 99, 100), c(111, 112, 110, 110.5), c(111, 111.5, 109, 109.5)];
    const confirmed = resolveSignalLifecycle(
      [...base, c(109.5, 111.9, 108, 109)], 2, 'short', 109.5, bounds, 4,
      'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
    );
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmationIndex).toBe(3);

    const returned = resolveSignalLifecycle(
      [...base, c(109.5, 112, 108, 109)], 2, 'short', 109.5, bounds, 4,
      'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
    );
    expect(returned.status).toBe('invalidated');
  });

  it('сканер/UI сохраняют ворон pending и подтверждают их на четвёртом баре', () => {
    const crows = [
      ...rally(),
      c(92, 101, 91.5, 100),
      c(101, 102, 99.8, 100.2),
      c(101.5, 102.2, 99.5, 100.1),
    ];
    const pending = detectPatterns(crows, 'D', STOCKS)
      .find((p) => p.name.startsWith('ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ'));
    expect(pending?.status).toBe('pending');
    const confirmed = detectPatterns(
      [...crows, c(100.2, 102.1, 99.7, 100.3)], 'D', STOCKS,
    ).find((p) => p.name.startsWith('ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ'));
    expect(confirmed?.status).toBe('confirmed');
    expect(confirmed?.confirmationIndex).toBe(crows.length);
  });

  it('смежные белые свечи завершены собственной последней свечой', () => {
    const sideBySide = [
      ...rally(),
      c(100, 105, 99.5, 104.5),
      c(106, 112, 105.5, 111.5),
      c(106, 112.2, 105.6, 111.7),
    ];
    const result = detectPatterns(sideBySide, 'D', STOCKS)
      .find((p) => p.name.startsWith('ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ'));
    expect(result?.status).toBe('confirmed');
    expect(result?.priceConfirmed).toBe(true);
    expect(result?.confirmationIndex).toBe(sideBySide.length - 1);
  });
});


describe('Стрелки завершённых разворотных моделей', () => {
  const engulfing = [
    ...decline(),
    c(108, 108.3, 105.7, 106),
    c(105.5, 110, 105, 109.5),
  ];

  it('завершённое бычье поглощение сохраняет стрелку независимо от следующей реакции', () => {
    const result = detectPatterns(
      [...engulfing, c(109, 109.8, 106, 107)], 'D', STOCKS,
    ).find((p) => p.name.startsWith('БЫЧЬЕ ПОГЛОЩЕНИЕ'));

    expect(result?.confirmed).toBe(true);
    expect(result?.priceConfirmed).toBe(true);
    expect(result?.priceDirection).toBe('bullish');
    expect(result?.confirmationIndex).toBe(engulfing.length - 1);
  });

  it('последующее закрытие не меняет время завершения бычьей формации', () => {
    const result = detectPatterns(
      [...engulfing, c(109.5, 111, 109, 110.5)],
      'D',
      STOCKS,
    ).find((p) => p.name.startsWith('БЫЧЬЕ ПОГЛОЩЕНИЕ'));

    expect(result?.confirmed).toBe(true);
    expect(result?.priceConfirmed).toBe(true);
  });
});

describe('Нейтральные дожи без самостоятельных стрелок', () => {
  it('дожи после роста остаётся предупреждением без преждевременной стрелки', () => {
    const result = detectPatterns([
      ...rally(),
      c(93, 94, 92.4, 93),
    ], 'D', STOCKS).find((p) => p.name === 'ДОДЖИ');

    expect(result?.type).toBe('нейтральный');
    expect(result?.confirmed).toBe(true);
    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
    expect(result?.confirmationIndex).toBe(rally().length);
  });

  it('закрытие ниже минимума не превращает одиночный дожи в медвежью модель', () => {
    const result = detectPatterns([
      ...rally(),
      c(93, 94, 92.4, 93),
      c(92.8, 93.8, 91.5, 92),
    ], 'D', STOCKS).find((p) => p.name === 'ДОДЖИ');

    expect(result?.type).toBe('нейтральный');
    expect(result?.confirmed).toBe(true);
    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
  });

  it('дожи на вершине не получает самостоятельную стрелку', () => {
    const result = detectPatterns([
      ...rally(),
      c(93, 94, 92.4, 93),
      c(93.1, 93.7, 92.6, 93.2),
    ], 'D', STOCKS).find((p) => p.name === 'ДОДЖИ');

    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
  });

  it('частые дожи остаются наблюдениями без направленной стрелки', () => {
    const history = rally();
    history[1] = c(history[1].close, history[1].close + 0.5, history[1].close - 0.5, history[1].close);
    history[3] = c(history[3].close, history[3].close + 0.5, history[3].close - 0.5, history[3].close);
    const candles = [...history, c(93, 94, 92.4, 93)];
    const result = detectPatterns(candles, '5m', STOCKS)
      .find(p => p.candleIndex === candles.length - 1 && p.name === 'ДОДЖИ');
    expect(result).toBeDefined();
    expect(result?.confirmed).toBe(true);
    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
  });

  it('одиночный дожи после снижения остаётся в списке без бычьей стрелки', () => {
    const history = decline();
    expect(PatternDetector.getDojiContextDirection(history)).toBeNull();

    const result = detectPatterns([
      ...history,
      c(107, 107.3, 106.4, 107),
      c(107.1, 108.2, 106.6, 108),
    ], 'D', STOCKS).find((p) => isDojiPatternName(p.name));

    expect(result).toBeDefined();
    expect(result?.type).toBe('нейтральный');
    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
  });

  it('дожи в боковике сохраняется в списке без направленной стрелки', () => {
    const sideways = Array.from({ length: 8 }, () => c(99.95, 100.3, 99.7, 100.05));
    const result = detectPatterns([
      ...sideways,
      c(100, 100.6, 99.6, 100),
      c(100.1, 100.4, 99.4, 99.8),
    ], 'D', STOCKS).find((p) => isDojiPatternName(p.name));

    expect(result).toBeDefined();
    expect(result?.type).toBe('нейтральный');
    expect(result?.priceConfirmed).toBe(false);
    expect(result?.priceDirection).toBeUndefined();
  });
});

describe('Пинцет через несколько сессий', () => {
  it('сканер сохраняет повторный экстремум и фактические границы формации', () => {
    const candles = [
      ...rally(25, 50, 2),
      c(100, 110, 99, 105),
      c(105, 106, 100, 101),
      c(101, 110, 100.5, 106),
    ];
    const result = scanPatternCandidates(candles)
      .find(p => p.name.startsWith('ПИНЦЕТ (ВЕРХ)') && p.patternEndIdx === candles.length - 1);
    expect(result).toBeDefined();
    expect(result?.patternStartIdx).toBe(candles.length - 3);
    expect(result?.formationSize).toBe(3);
    expect(result?.patternHigh).toBe(110);
  });

  it('не признаёт возврат к уровню после промежуточного пробоя пинцетом', () => {
    const cases = [
      {
        candles: [
          ...rally(25, 50, 2),
          c(100, 110, 99, 105),
          c(105, 112, 101, 111),
          c(103, 110, 102, 104),
        ],
        name: 'ПИНЦЕТ (ВЕРХ)',
      },
      {
        candles: [
          ...decline(25, 150, 2),
          c(105, 106, 100, 101),
          c(101, 104, 98, 99),
          c(103, 104, 100, 102),
        ],
        name: 'ПИНЦЕТ (НИЗ)',
      },
    ];
    for (const fixture of cases) {
      const result = scanPatternCandidates(fixture.candles)
        .find(p => p.name.startsWith(fixture.name) && p.patternEndIdx === fixture.candles.length - 1);
      expect(result).toBeUndefined();
    }
  });

  it('на дневном ТФ отделяет геометрию от книжной значимости сигнала', () => {
    const candles = [
      ...rally(45, 50, 2),
      c(100, 110, 99, 105),
      c(106, 110, 102, 109),
    ];
    const dailyCandidates = scanPatternCandidates(candles, { context: { timeframe: 'D' } });
    const daily = dailyCandidates
      .find(p => p.name === 'ПИНЦЕТ (ВЕРХ)' && p.patternEndIdx === candles.length - 1);
    const weeklyCandidates = scanPatternCandidates(candles, { context: { timeframe: 'W' } });
    const weekly = weeklyCandidates
      .find(p => p.name.startsWith('ПИНЦЕТ (ВЕРХ)') && p.patternEndIdx === candles.length - 1);

    expect(daily).toBeDefined();
    expect(hasTweezerBookSignificance(daily!, dailyCandidates, candles, 'D')).toBe(false);
    expect(hasTweezerBookSignificance(weekly!, weeklyCandidates, candles, 'W')).toBe(true);
  });

  it('на дневном ТФ сохраняет значимость пинцета после длительного тренда', () => {
    const candles = [
      ...rally(65, 50, 2),
      c(100, 110, 99, 105),
      c(106, 110, 102, 109),
    ];
    const candidates = scanPatternCandidates(candles, { context: { timeframe: 'D' } });
    const result = candidates
      .find(p => p.name === 'ПИНЦЕТ (ВЕРХ)' && p.patternEndIdx === candles.length - 1);
    expect(hasTweezerBookSignificance(result!, candidates, candles, 'D')).toBe(true);
  });
});

// ЯС гл. 7: «отбитое наступление» — убывающие тела ЛИБО длинные верхние тени.
describe('Отбитое наступление — оба книжных варианта ослабления', () => {
  // Три белых с последовательно убывающими телами поверх роста.
  const shrinkingBodies = [
    ...rally(),
    c(93, 98, 92.5, 97.5), // тело 4.5
    c(97.6, 100.5, 97, 100), // тело 2.4
    c(100.1, 101.6, 99.8, 101.2), // тело 1.1
  ];

  it('срабатывает при трёх повышающихся закрытиях и убывающих телах', () => {
    const d = PatternDetector.isAdvanceBlock(shrinkingBodies);
    expect(d.found).toBe(true);
    expect(d.name).toBe('ОТБИТОЕ НАСТУПЛЕНИЕ');
  });

  it('срабатывает при длинных верхних тенях у двух последних свечей', () => {
    const growingWithWicks = [
      ...rally(),
      c(93, 99, 92.5, 97),
      c(97, 103, 96.5, 101),
      c(101, 109, 100.5, 106),
    ];
    const d = PatternDetector.isAdvanceBlock(growingWithWicks);
    expect(d.found).toBe(true);
    expect(d.name).toBe('ОТБИТОЕ НАСТУПЛЕНИЕ');
  });

  it('не срабатывает без убывания тел и без длинных верхних теней', () => {
    const strongBodies = [
      ...rally(),
      c(93, 98, 92.5, 97.5),
      c(97.6, 103, 97, 102.5),
      c(102.6, 108, 102, 107.5),
    ];
    expect(PatternDetector.isAdvanceBlock(strongBodies).found).toBe(false);
  });

  it('не срабатывает без предшествующего роста', () => {
    const d = PatternDetector.isAdvanceBlock([...decline(), ...shrinkingBodies.slice(-3)]);
    expect(d.found).toBe(false);
  });
});

// P2-1g: «Прорыв консолидации» — относительная длина тела (гл. «Построение свечей» ЯС).
describe('P2-1g: прорыв консолидации — относительное длинное тело', () => {
  // Боковик из малых тел + широкая предыстория с крупными телами:
  // тело пробойной свечи заметно больше медианы предшествующих → срабатывает.
  it('срабатывает при теле, большом относительно предыстории', () => {
    const wideHistory = Array.from({ length: 16 }, (_, i) =>
      c(100 + i * 3, 104 + i * 3, 99 + i * 3, 103 + i * 3));
    const cons = [
      c(145, 146, 144, 145.5),
      c(145.5, 146.5, 144.8, 145.2),
      c(145.2, 146.2, 144.5, 145.8),
      c(145.8, 146.8, 145, 145.4),
    ];
    const breakout = c(146, 152, 145.5, 151.5, 500);
    const d = PatternDetector.isConsolidationBreakout([...wideHistory, ...cons, breakout]);
    expect(d.found).toBe(true);
    expect(d.name).toBe('ПРОРЫВ КОНСОЛИДАЦИИ (БЫЧИЙ)');
  });

  // Тело свечи меньше медианы крупных предыдущих тел → по канону это НЕ длинная свеча.
  it('не срабатывает, если тело мало относительно предыстории', () => {
    const wideHistory = Array.from({ length: 16 }, (_, i) =>
      c(100 + i * 3, 104 + i * 3, 99 + i * 3, 103 + i * 3));
    const cons = [
      c(145, 146, 144, 145.5),
      c(145.5, 146.5, 144.8, 145.2),
      c(145.2, 146.2, 144.5, 145.8),
      c(145.8, 146.8, 145, 145.4),
    ];
    // close > top, объём достаточный, но тело (0.7) << медиана предыстории (~4).
    const weakBreakout = c(146, 148.5, 145.5, 146.7, 500);
    const d = PatternDetector.isConsolidationBreakout([...wideHistory, ...cons, weakBreakout]);
    expect(d.found).toBe(false);
  });
});

// P2-6: «Три белых солдата» — база/консолидация как валидное основание (гл. 7 ЯС).
// Регрессия против прежнего строгого требования спада: модель должна срабатывать
// из узкого боковика и НЕ срабатывать после подтверждённого восходящего тренда.
describe('P2-6: три белых солдата — допустима база/консолидация вместо спада (гл. 7 ЯС)', () => {
  // Три канонические белые: повышающиеся закрытия, открытия внутри предыдущих тел,
  // длинные тела, короткие верхние тени.
  const soldiers = [
    c(100, 103.9, 99.7, 103.5),
    c(102.5, 106.4, 102.2, 106),
    c(105, 108.9, 104.7, 108.5),
  ];

  // Узкий флэт 60 баров (range < 8%, горизонтальная SMA) + солдаты на выходе.
  const base = Array.from({ length: 60 }, (_, i) =>
    c(100, 100.8, 99.5, 100.3));
  const flatBase = [...base.map((x) => x), ...soldiers];

  it('срабатывает из базы/консолидации (боковик), а не только после спада', () => {
    const d = PatternDetector.isThreeWhiteSoldiers(flatBase);
    expect(d.found).toBe(true);
    expect(d.name).toBe('ТРИ БЕЛЫХ СОЛДАТА');
  });

  it('противостоящий подтверждённый рост блокирует сигнал', () => {
    const upTrend = [
      ...Array.from({ length: 20 }, (_, i) => {
        const open = 80 + i * 2;
        return c(open, open + 2.3, open - 0.3, open + 2);
      }),
      ...soldiers.map(x => x),
    ];
    // Смещаем цены солдат вверх по тренду, чтобы тестировался именно контекст,
    // а не абсолютные уровни: солдаты продолжают рост.
    const shift = (cd: ReturnType<typeof c>, k: number) =>
      c(cd.open + k, cd.high + k, cd.low + k, cd.close + k, cd.volume);
    const continuing = [
      ...upTrend,
      shift(c(120, 123.9, 119.7, 123.5), 0),
      shift(c(122.5, 126.4, 122.2, 126), 0),
      shift(c(125, 128.9, 124.7, 128.5), 0),
    ];
    const d = PatternDetector.isThreeWhiteSoldiers(continuing);
    expect(d.found).toBe(false);
  });

  it('после спада модель срабатывает как раньше (без регрессии)', () => {
    const d = PatternDetector.isThreeWhiteSoldiers([
      ...decline(10, 130, 2.5),
      c(104, 107.9, 103.7, 107.5),
      c(106.5, 110.4, 106.2, 110),
      c(109, 112.9, 108.7, 112.5),
    ]);
    expect(d.found).toBe(true);
  });
});

// Последовательного уменьшения тел достаточно; дополнительного порога 40% нет.
describe('Advance block — убывание тел без дополнительного порога', () => {
  const cons = Array.from({ length: 20 }, (_, i) => {
    const open = 80 + i * 2;
    return c(open, open + 2.3, open - 0.3, open + 2);
  });

  it('резко сжимающиеся тела поверх роста — сигнал подтверждается', () => {
    const strong = [
      ...cons,
      c(118, 123.2, 117.7, 122.8), // тело 4.8
      c(122.9, 125.4, 122.6, 125), // тело 2.1
      c(125.1, 126.6, 124.8, 126.1), // тело 1.0
    ];
    const d = PatternDetector.isAdvanceBlock(strong);
    expect(d.found).toBe(true);
    expect(d.name).toBe('ОТБИТОЕ НАСТУПЛЕНИЕ');
  });

  it('последовательное сокращение тел достаточно без дополнительного порога 40%', () => {
    const marginal = [
      ...cons,
      c(118, 123.2, 117.7, 122.8), // тело 4.8
      c(122.9, 127.9, 122.6, 127.4), // тело 4.5
      c(127.5, 131.8, 127.2, 131.4), // тело 3.9
    ];
    const d = PatternDetector.isAdvanceBlock(marginal);
    expect(d.found).toBe(true);
  });
});

describe('Книжные описания новых моделей', () => {
  it.each([
    ['ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ', 'белая свеча', 'отменяет'],
    ['ЗВЕЗДА ДОЖИ В ОСНОВАНИИ', 'чёрная свеча', 'отменяет'],
    ['ТРИ ЗВЕЗДЫ НА ВЕРШИНЕ', 'редкое предупреждение', 'не самостоятельный торговый вход'],
    ['ОСОБОЕ ОСНОВАНИЕ ТРИ РЕКИ', 'новым минимумом', 'маленькая белая'],
    ['ТРИ БУДДЫ (ВЕРШИНА)', 'Центральная вершина', 'правого плеча'],
    ['ПЕРЕВЁРНУТАЯ МОДЕЛЬ ТРИ БУДДЫ', 'Центральная впадина', 'правого плеча'],
    ['ДВЕ ЧЁРНЫЕ РАЗРЫВАЮЩИЕ СВЕЧИ', 'нисходящего окна', 'продолжение спада'],
    ['ТРИ ОКНА ВВЕРХ', 'зрелости движения', 'закрытия через последнее окно'],
    ['РЕКОРДНЫЕ МАКСИМУМЫ: 8', '8–10', 'не является сигналом'],
    ['ПОЛОГАЯ ВЕРШИНА', 'Дуга из маленьких тел', 'окно вниз'],
    ['ОСНОВАНИЕ СКОВОРОДА', 'Дуга из маленьких тел', 'непрерывный вариант'],
    ['РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ', 'подтверждения следующей сессии', 'отменить продажу'],
    ['СКАТИВШАЯСЯ ЗВЕЗДА ДОЖИ', 'следующая чёрная', 'ещё один разрыв вниз'],
    ['ТОЛЧОК (БЫЧИЙ)', 'во время роста', 'не медвежья модель'],
  ])('%s: описание отражает книжную механику', (name, first, second) => {
    const story = patternStory(name);
    expect(story).toContain(first);
    expect(story).toContain(second);
    expect(story).not.toContain('Модель предупреждает о вероятном завершении');
  });

  it('бычий толчок не наследует описание продолжения спада', () => {
    expect(patternStory('ТОЛЧОК (БЫЧИЙ)')).not.toContain('медведи сохраняют контроль');
  });
});
