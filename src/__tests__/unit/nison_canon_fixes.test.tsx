import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';
import { getPatternId, getPatternOrigin, isActiveBookPatternId } from '../../utils/pattern_ids';
import { patternDirection, scanPatternCandidates } from '../../utils/pattern_scanner';
import { PATTERN_NAMES_EN, translateString } from '../../i18n/dictionaries';
import { detectPatterns } from '../../utils/patterns';

const c = (open: number, high: number, low: number, close: number, time = 0): Candle =>
  new Candle({ time, open, high, low, close, volume: 100 });
const trend = (direction: 'up' | 'down', count = 16): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = direction === 'up' ? 70 + i : 130 - i;
  return direction === 'up' ? c(close - 0.2, close + 0.5, close - 0.5, close, i) : c(close + 0.2, close + 0.5, close - 0.5, close, i);
});

describe('стабильный книжный реестр', () => {
  it('сохраняет старые ID, но исключает проектные и неформализованные модели из анализа', () => {
    expect(getPatternId('ЛЕСТНИЧНОЕ ДНО')).toBe('LADDER_BOTTOM');
    expect(getPatternOrigin('LADDER_BOTTOM')).toBe('PROJECT_ADAPTATION');
    expect(getPatternOrigin('DOUBLE_THRUSTING_BULL')).toBe('BOOK_PATTERN');
    expect(getPatternOrigin('THRUSTING_BULL')).toBe('BOOK_PATTERN');
    expect(getPatternOrigin('DUMPLING_TOP')).toBe('BOOK_UNFORMALIZED');
    expect(isActiveBookPatternId('LADDER_BOTTOM')).toBe(false);
    expect(isActiveBookPatternId('DUMPLING_TOP')).toBe(false);
    expect(isActiveBookPatternId('MORNING_STAR')).toBe(true);
    expect(getPatternOrigin('KEY_REVERSAL_BULL')).toBe('BOOK_TECHNIQUE');
  });

  it('даёт книжным бычьим толчкам направление, но не проектным ID', () => {
    expect(patternDirection('ДВОЙНОЙ ТОЛЧОК (БЫЧИЙ)')).toBe('long');
    expect(patternDirection('ТОЛЧОК (БЫЧИЙ)')).toBe('long');
    expect(patternDirection('НАКОПЛЕНИЕ')).toBe('neutral');
  });

  it('все активные книжные имена имеют перевод, а аналог не скрывается', () => {
    for (const value of Object.values(PATTERN_NAMES_EN)) expect(typeof value).toBe('string');
    expect(translateString('УТРЕННЯЯ ЗВЕЗДА (НЕПРЕРЫВНЫЙ АНАЛОГ)', 'en'))
      .toBe('Morning Star (CONTINUOUS-MARKET ANALOGUE)');
    expect(translateString('УТРЕННЯЯ ЗВЕЗДА', 'ru')).toBe('УТРЕННЯЯ ЗВЕЗДА');
  });
});

describe('книжные граничные правила', () => {
  it('record sessions допускают паузы до трёх сессий без снижения рекордного ориентира', () => {
    const bars = [c(99, 100, 98, 99, 0), c(99, 101, 98, 100, 1), c(100, 102, 99, 101, 2)];
    for (let i = 0; i < 3; i++) bars.push(c(100, 100.5, 99, 100, 3 + i));
    for (let i = 0; i < 6; i++) bars.push(c(102 + i, 103 + i, 101 + i, 102.5 + i, 6 + i));
    expect(PatternDetector.isRecordSessions(bars)).toMatchObject({ found: true, name: 'РЕКОРДНЫЕ МАКСИМУМЫ: 8' });
  });

  it('четыре паузы подряд завершают прежнюю серию', () => {
    const bars = [c(99, 100, 98, 99, 0), c(99, 101, 98, 100, 1), c(100, 102, 99, 101, 2)];
    for (let i = 0; i < 4; i++) bars.push(c(100, 100.5, 99, 100, 3 + i));
    for (let i = 0; i < 6; i++) bars.push(c(102 + i, 103 + i, 101 + i, 102.5 + i, 7 + i));
    expect(PatternDetector.isRecordSessions(bars).found).toBe(false);
  });

  const gappingPlay = (consolidationCount: number): Candle[] => {
    const bars = [...trend('up'), c(100, 111, 99, 110, 16)];
    for (let i = 0; i < consolidationCount; i++) bars.push(c(109, 110, 108, 109.2, 17 + i));
    bars.push(c(110.5, 113, 110, 112, 17 + consolidationCount));
    return bars;
  };

  it('high price gapping play принимает консолидацию до 11 сессий', () => {
    expect(PatternDetector.isGappingPlay(gappingPlay(11), { market: 'crypto' })).toMatchObject({ found: true, formationSize: 13 });
  });

  it('не выдаёт 12 сессий консолидации за книжные не более 11', () => {
    expect(PatternDetector.isGappingPlay(gappingPlay(12), { market: 'crypto' }).found).toBe(false);
  });

  it('разрывающий дожи после роста медвежий, после спада бычий', () => {
    expect(patternDirection('РАЗРЫВАЮЩИЙ ДОЖИ ВВЕРХ')).toBe('short');
    expect(patternDirection('РАЗРЫВАЮЩИЙ ДОЖИ ВНИЗ')).toBe('long');
  });

  it('две чёрные разрывающие свечи требуют спад и более низкое закрытие', () => {
    const base = [...trend('down'), c(120, 121, 119, 120, 16), c(117, 118, 114, 115, 17), c(115, 116, 112, 113, 18)];
    expect(PatternDetector.isTwoBlackGapping(base, { market: 'stocks' }).found).toBe(true);
    expect(PatternDetector.isTwoBlackGapping(base.slice(0, -1).concat(c(115, 117, 114, 116, 18)), { market: 'stocks' }).found).toBe(false);
    expect(PatternDetector.isTwoBlackGapping(base, { market: 'stocks' }).formationSize).toBe(3);
  });

  it('толчок после роста бычий, а две соседние формации образуют двойной толчок', () => {
    const lastRise = trend('up')[trend('up').length - 1].close;
    expect(PatternDetector.isNeckFamily(
      c(lastRise + 10, lastRise + 10.5, lastRise - 0.5, lastRise),
      c(lastRise, lastRise + 4.2, lastRise - 0.1, lastRise + 4),
      trend('up'),
    ).name).toBe('ТОЛЧОК (БЫЧИЙ)');

    const base = trend('down');
    const last = base[base.length - 1].close;
    const doubled = [
      ...base,
      c(last + 10, last + 10.5, last - 0.5, last, 16),
      c(last, last + 4.2, last - 0.2, last + 4, 17),
      c(last + 14, last + 14.5, last + 3.5, last + 4, 18),
      c(last + 4, last + 8.2, last + 3.8, last + 8, 19),
    ];
    expect(PatternDetector.isDoubleThrusting(doubled)).toMatchObject({
      found: true,
      name: 'ДВОЙНОЙ ТОЛЧОК (БЫЧИЙ)',
      formationSize: 4,
    });
  });
});

describe('отсутствие подавления прошлого будущей звездой', () => {
  const prefix = [
    ...trend('down', 14),
    c(100, 101, 89, 90, 14),
    c(88, 88.5, 87.5, 88, 15),
  ];
  const completed = [...prefix, c(88, 97, 87.8, 96, 16)];

  it('ранняя дожи-звезда остаётся в кандидатах после полной утренней звезды', () => {
    const before = scanPatternCandidates(prefix, { context: { market: 'stocks' } });
    const after = scanPatternCandidates(completed, { context: { market: 'stocks' } });
    expect(before.some(p => getPatternId(p.name) === 'DOJI_STAR_BOTTOM')).toBe(true);
    expect(after.some(p => getPatternId(p.name) === 'DOJI_STAR_BOTTOM' && p.patternEndIdx === 15)).toBe(true);
    expect(after.some(p => getPatternId(p.name) === 'MORNING_DOJI_STAR' && p.patternEndIdx === 16)).toBe(true);
    expect(after.filter(p => p.patternEndIdx < completed.length - 1)).toEqual(before);
  });

  it('lifecycle подтверждения использует фактический будущий бар, а не переписывает формацию', () => {
    const results = detectPatterns(completed, 'D', { market: 'stocks' });
    const star = results.find(p => getPatternId(p.name) === 'DOJI_STAR_BOTTOM');
    expect(star).toMatchObject({ candleIndex: 15, confirmationIndex: 16, confirmed: true, priceDirection: 'bullish' });
  });
});
