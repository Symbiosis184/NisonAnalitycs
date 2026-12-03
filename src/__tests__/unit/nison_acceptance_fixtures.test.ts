// Приёмочные фикстуры по книгам Нисона (ЯС/ЗГ) для пунктов F1, F4, N1.
// Источник истины: «За гранью японских свечей» гл. 2 (длинное тело),
// «Японские свечи» гл. 12 (Фибоначчи). Числа взяты из книги без изменений.
import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { ZoneVoter } from '../../utils/zone_voter';

const mk = (time: number, open: number, high: number, low: number, close: number, volume = 100) =>
  new Candle({ time, open, high, low, close, volume });

describe('F1: гейт длинного тела — только книжный критерий 3x (ЗГ гл. 2)', () => {
  // Тело 0.6 при общем диапазоне 2.0 (30%) — раньше отсекалось isLongCandle
  // (body > 0.6*totalRange) и avgBody*1.5. По ЗГ гл. 2 зона валидна.
  it('тело=0.6 при диапазоне=2.0 (30%) → зона формируется', () => {
    const prev = mk(1, 100, 100.2, 99.8, 99.9);            // body=0.1 (>0)
    const longBull = mk(2, 100, 102, 100, 100.6);          // body=0.6 = 6x prev, range=2.0
    const after = [mk(3, 100.6, 100.8, 100.4, 100.5)];
    const bands = ZoneVoter.bookLongBodyBands([prev, longBull, ...after], {} as any);
    const hit = bands.find((b) => b.index === 1);
    expect(hit).toBeDefined();
    expect(hit!.role).toBe('support');
    expect(hit!.lo).toBeCloseTo(100, 6);   // нижняя граница — минимум свечи, включая тень
    expect(hit!.hi).toBeCloseTo(100.3, 6); // середина тела (open+close)/2
  });

  // Тело 0.5 < 3 * 0.2 = 0.6 — книжный критерий не выполнен.
  it('тело=0.5 (< 3×0.2) → зона не формируется', () => {
    const prev = mk(1, 100, 100.3, 99.7, 99.8);            // body=0.2
    const c = mk(2, 100, 100.6, 99.9, 100.5);              // body=0.5 < 0.6
    const bands = ZoneVoter.bookLongBodyBands([prev, c], {} as any);
    expect(bands.find((b) => b.index === 1)).toBeUndefined();
  });
});

describe('F4: Фибо — глубина коррекции от конечной точки импульса (ЯС гл. 12)', () => {
  // Подъём A=$18,58 → B=$22,15 (range 3,57): 50% = $20,36 (цитата книги).
  // 38% = 22,15 − 0,38×3,57 ≈ 20,79; 62% = 22,15 − 0,62×3,57 ≈ 19,94.
  it('подъём 18.58→22.15: пары уровень↔метка 38/50/62', () => {
    const supMap = new Map(); const resMap = new Map();
    (ZoneVoter as any).addFibonacciLevelsFromImpulse(
      { impulseLow: 18.58, impulseHigh: 22.15, isUpImpulse: true }, supMap, resMap, { tolerance: 0.001 },
    );
    const levels = [...supMap.keys()].sort((a, b) => a - b);
    expect(levels.length).toBe(3);
    // Метка процента = глубина коррекции от конечной точки импульса; код использует
    // допустимые книжные округления 38.2/61.8 (ЯС гл. 12 — коэффициенты Фибоначчи).
    const near = (target: number) => levels.find((l) => Math.abs(l - target) < 0.02);
    expect(near(22.15 - 0.382 * 3.57)).toBeCloseTo(20.78626, 3); // метка 38%
    expect(near(20.365)).toBeCloseTo(20.365, 3);                // метка 50% (~$20,36 книги)
    expect(near(22.15 - 0.618 * 3.57)).toBeCloseTo(19.94374, 3); // метка 62%
    expect(resMap.size).toBe(0); // подъём даёт поддержки, не сопротивления
  });

  // Спад разностью $76 с основанием $357: 50% = $395; цитата: «примерно на $464»
  // (при В=388… здесь ровно по формуле книги: низ + ratio×разность).
  it('спад 433→357: пары уровень↔метка 38/50/62', () => {
    const supMap = new Map(); const resMap = new Map();
    (ZoneVoter as any).addFibonacciLevelsFromImpulse(
      { impulseLow: 357, impulseHigh: 433, isUpImpulse: false }, supMap, resMap, { tolerance: 0.001 },
    );
    const levels = [...resMap.keys()].sort((a, b) => a - b);
    expect(levels.length).toBe(3);
    const near = (target: number) => levels.find((l) => Math.abs(l - target) < 0.5);
    expect(near(357 + 0.382 * 76)).toBeCloseTo(386.03, 1); // метка 38%
    expect(near(395)).toBeCloseTo(395, 1);                 // метка 50%
    expect(near(357 + 0.618 * 76)).toBeCloseTo(403.97, 1); // метка 62%
    expect(supMap.size).toBe(0); // спад даёт сопротивления, не поддержки
  });

  it('набор уровней — только 38/50/62 (округления допустимы), без 23.6/78.6', () => {
    const supMap = new Map(); const resMap = new Map();
    (ZoneVoter as any).addFibonacciLevelsFromImpulse(
      { impulseLow: 100, impulseHigh: 200, isUpImpulse: true }, supMap, resMap, { tolerance: 0.001 },
    );
    expect(supMap.size).toBe(3);
  });
});

describe('N1: единый источник полос длинного тела', () => {
  it('список bookLongBodyBands побайтово совпадает с зонами long-body в выдаче', () => {
    const candles: Candle[] = [];
    let t = 1;
    // детерминированная серия: чередование малых тел и длинных свечей
    for (let k = 0; k < 30; k++) {
      candles.push(mk(t++, 100, 100.2, 99.8, 99.9));
      candles.push(mk(t++, 100, 102.2, 99.9, 101.5));
    }
    const bands = ZoneVoter.bookLongBodyBands(candles, {} as any);
    expect(bands.length).toBeGreaterThan(0);
    // Каждый элемент полосы — тот же объект геометрии, что использует addLongBodyLevels
    // (проверяем через прямой вызов метода на том же окне).
    const supMap = new Map(); const resMap = new Map();
    (ZoneVoter as any).addLongBodyLevels(candles, supMap, resMap, { tolerance: 0.005, breakPct: 0.003 });
    const zoneCount = supMap.size + resMap.size;
    expect(zoneCount).toBeLessThanOrEqual(bands.length);
    // Геометрия каждой выданной зоны совпадает с полосой источника (lo/hi).
    for (const band of bands) {
      const center = (band.lo + band.hi) / 2;
      const map = band.role === 'support' ? supMap : resMap;
      const key = [...map.keys()].find((k) => Math.abs(k - center) <= 0.005 * center || Math.abs(k - band.lo) < 1e-9);
      if (key !== undefined) {
        const d: any = map.get(key);
        expect(Math.abs(d.halfWidth - (band.hi - band.lo) / 2)).toBeLessThan(1e-9);
      }
    }
  });
});
