import { describe, expect, it } from 'vitest';
import {
  disparityIndex,
  kagi,
  kagiMultiLevelBreaks,
  kagiPivots,
  renko,
  threeLineBreak,
  type ClosePoint,
} from '../../utils/beyond_candlesticks';

const points = (closes: number[]): ClosePoint[] => closes.map((close, time) => ({ time, close }));

describe('индекс разницы', () => {
  it('считает процентное отклонение закрытия от SMA и ждёт полное окно', () => {
    const out = disparityIndex(points([10, 20, 30, 40]), 2);
    expect(out[0].disparity).toBeNaN();
    expect(out[1].movingAverage).toBe(15);
    expect(out[1].disparity).toBeCloseTo((20 - 15) / 15 * 100);
    expect(out[3].movingAverage).toBe(35);
    expect(out[3].disparity).toBeCloseTo((40 - 35) / 35 * 100);
  });

  it('не использует будущие закрытия на префиксах и отклоняет некорректный период', () => {
    const data = points([10, 12, 11, 15, 14, 18]);
    const full = disparityIndex(data, 3);
    for (let end = 1; end <= data.length; end++) {
      expect(disparityIndex(data.slice(0, end), 3)).toEqual(full.slice(0, end));
    }
    expect(() => disparityIndex(data, 0)).toThrow(RangeError);
    expect(() => disparityIndex(data, 1.5)).toThrow(RangeError);
  });
});

describe('three-line break', () => {
  it('строит первые линии только при выходе за базовую цену и диапазон первой', () => {
    const out = threeLineBreak(points([100, 100, 102, 101, 103, 102, 99]));
    expect(out.map(l => [l.startPrice, l.endPrice, l.direction])).toEqual([
      [100, 102, 'up'],
      [102, 103, 'up'],
      [102, 99, 'down'],
    ]);
    expect(out[2].reversal).toBe(true);
  });

  it('начинает разворот от основания самой высокой белой линии', () => {
    const data = points([100, 101, 102, 103, 102, 100.5, 100, 99]);
    const out = threeLineBreak(data);
    expect(out.slice(0, 3).every(l => l.direction === 'up')).toBe(true);
    expect(out).toHaveLength(4); // 100.5 и 100 — касания/внутри диапазона, 99 — разворот
    expect(out[3]).toMatchObject({ direction: 'down', startPrice: 102, endPrice: 99, reversal: true });
  });

  it('начинает разворот от вершины самой низкой чёрной линии', () => {
    const out = threeLineBreak(points([100, 99, 98, 99, 101]));
    expect(out[out.length - 1]).toMatchObject({
      direction: 'up', startPrice: 99, endPrice: 101, reversal: true,
    });
  });

  it('воспроизводит полную книжную таблицу 6.1, включая белую линию сессии 39', () => {
    const closes = [
      135, 132, 128, 133, 130, 130, 132, 134, 139, 137,
      145, 158, 147, 143, 150, 149, 160, 164, 167, 156,
      165, 168, 171, 173, 169, 177, 180, 176, 170, 175,
      179, 173, 170, 170, 168, 165, 171, 175, 179, 175,
    ];
    const out = threeLineBreak(points(closes));
    expect(out.map(l => [l.endTime, l.startPrice, l.endPrice, l.direction])).toEqual([
      [1, 135, 132, 'down'],
      [2, 132, 128, 'down'],
      [8, 132, 139, 'up'],
      [10, 139, 145, 'up'],
      [11, 145, 158, 'up'],
      [16, 158, 160, 'up'],
      [17, 160, 164, 'up'],
      [18, 164, 167, 'up'],
      [19, 164, 156, 'down'],
      [21, 164, 168, 'up'],
      [22, 168, 171, 'up'],
      [23, 171, 173, 'up'],
      [25, 173, 177, 'up'],
      [26, 177, 180, 'up'],
      [28, 177, 170, 'down'],
      [34, 170, 168, 'down'],
      [35, 168, 165, 'down'],
      [38, 168, 179, 'up'],
    ]);
  });

  it('сохраняет все прошлые линии на каждом префиксе книжной таблицы 6.1', () => {
    const data = points([
      135, 132, 128, 133, 130, 130, 132, 134, 139, 137,
      145, 158, 147, 143, 150, 149, 160, 164, 167, 156,
      165, 168, 171, 173, 169, 177, 180, 176, 170, 175,
      179, 173, 170, 170, 168, 165, 171, 175, 179, 175,
    ]);
    const full = threeLineBreak(data);
    for (let end = 1; end <= data.length; end++) {
      expect(threeLineBreak(data.slice(0, end))).toEqual(full.filter(line => line.endTime < end));
    }
  });
});

describe('Renko', () => {
  it('не рисует кирпич до порога и строит несколько кирпичей на одном закрытии', () => {
    const out = renko(points([100, 100.9, 103.2]), 1);
    expect(out).toHaveLength(3);
    expect(out.map(b => [b.open, b.close])).toEqual([[100, 101], [101, 102], [102, 103]]);
    expect(out.every(b => b.endTime === 2)).toBe(true);
  });

  // C2 (ЗГ гл.7, правила 4–5): «Новый кирпич начинается с максимума предыдущего
  // кирпича» (правило 4) / от основания предыдущего кирпича (правило 5). Прежний
  // тест закреплял разворотные кирпичи [102→101], [101→100], перекрывающие
  // последний белый [101→102], — это отклонение от правил 4–5. Теперь первый
  // разворотный кирпич начинается от противоположной границы последнего кирпича:
  // для белого [101→102] чёрный стартует от 101 (триггер |delta| ≥ 2·brick не
  // менялся; close 99 даёт два кирпича [101→100], [100→99], а close 98 — ещё
  // один [99→98] как продолжение).
  it('требует двух кирпичей для смены направления и сохраняет геометрию разворота', () => {
    const out = renko(points([100, 102, 100.5, 99, 98]), 1);
    expect(out.slice(0, 2).map(b => b.direction)).toEqual(['up', 'up']);
    expect(out).toHaveLength(5);
    expect(out.slice(2).map(b => [b.open, b.close, b.direction])).toEqual([
      [101, 100, 'down'], [100, 99, 'down'], [99, 98, 'down'],
    ]);
    expect(out[2].reversal).toBe(true);
    expect(out[3].reversal).toBe(false);
    expect(out[4].reversal).toBe(false);
  });

  // C2 (ЗГ гл.7, правила 4–5): при развороте первый кирпич начинается от
  // противоположной границы последнего кирпича (основание белого / вершина
  // чёрного), а не от его дальнего края — кирпичи не перекрываются.
  describe('C2: кирпич строится от границы предыдущего (ЗГ гл.7 правила 4–5)', () => {
    it('разворот вниз на один порог: белый [100→105], close 95 → ровно ОДИН чёрный [95→100]', () => {
      const out = renko(points([100, 105, 95]), 5);
      const rev = out.filter(b => b.direction === 'down');
      expect(rev).toHaveLength(1);
      expect(rev[0]).toMatchObject({ open: 100, close: 95, reversal: true });
    });

    it('разворот вниз на два порога: белый [100→105], close 90 → ДВА чёрных [95→100], [90→95]', () => {
      const out = renko(points([100, 105, 90]), 5);
      const rev = out.filter(b => b.direction === 'down');
      expect(rev.map(b => [b.open, b.close])).toEqual([[100, 95], [95, 90]]);
      expect(rev[0].reversal).toBe(true);
      expect(rev[1].reversal).toBe(false);
    });

    it('пример из книги (табл. 7.1): чёрный [135→130], close 140 → ровно ОДИН белый [135→140]', () => {
      // Порог считается «на величину порога или более выше ВЕРШИНЫ последнего
      // кирпича» (135 + 5 = 140), новый кирпич — «с максимума предыдущего».
      const out = renko(points([135, 130, 140]), 5);
      expect(out.map(b => [b.open, b.close, b.direction])).toEqual([
        [135, 130, 'down'],
        [135, 140, 'up'],
      ]);
      expect(out[1].reversal).toBe(true);
    });

    it('разворот вверх на два порога: чёрный [135→130], close 145 → ДВА белых [135→140], [140→145]', () => {
      const out = renko(points([135, 130, 145]), 5);
      const up = out.filter(b => b.direction === 'up');
      expect(up.map(b => [b.open, b.close])).toEqual([[135, 140], [140, 145]]);
      expect(up[0].reversal).toBe(true);
      expect(up[1].reversal).toBe(false);
    });

    it('продолжение тренда: поведение не меняется (кирпичи от anchorPrice)', () => {
      const out = renko(points([100, 105, 110, 115]), 5);
      expect(out.map(b => [b.open, b.close, b.direction])).toEqual([
        [100, 105, 'up'], [105, 110, 'up'], [110, 115, 'up'],
      ]);
      expect(out.every(b => !b.reversal)).toBe(true);
    });
  });

  it('воспроизводит полную книжную таблицу 7.1 для пятипунктового Renko', () => {
    const data = points([
      135, 132, 128, 133, 130, 130, 132, 134, 139, 137,
      145, 158, 147, 143, 150, 149, 160, 164, 167, 156,
      165, 168, 171, 173, 169, 177, 180, 176, 170, 175,
      179, 173, 170, 170, 168, 165, 171, 175, 179, 175,
    ]);
    const out = renko(data, 5);
    expect(out.map(b => [b.endTime, b.open, b.close, b.direction, b.reversal])).toEqual([
      [2, 135, 130, 'down', false],
      [10, 135, 140, 'up', true], [10, 140, 145, 'up', false],
      [11, 145, 150, 'up', false], [11, 150, 155, 'up', false],
      [13, 150, 145, 'down', true],
      [16, 150, 155, 'up', true], [16, 155, 160, 'up', false],
      [18, 160, 165, 'up', false],
      [22, 165, 170, 'up', false],
      [25, 170, 175, 'up', false],
      [26, 175, 180, 'up', false],
      [28, 175, 170, 'down', true],
      [35, 170, 165, 'down', false],
      [37, 170, 175, 'up', true],
    ]);
    for (let end = 1; end <= data.length; end++) {
      expect(renko(data.slice(0, end), 5)).toEqual(out.filter(brick => brick.endTime < end));
    }
  });

  it('сохраняет равенство десятичного движения размеру кирпича', () => {
    expect(renko(points([0, 0.3]), 0.1).map(b => [b.open, b.close])).toEqual([
      [0, 0.1], [0.1, 0.2], [0.2, 0.30000000000000004],
    ]);
    expect(renko(points([0.2, 0.3]), 0.1)).toHaveLength(1);
    expect(renko(points([100, 100.1, 100.2, 100.30000000000001]), 0.1)).toHaveLength(3);
  });

  it('отклоняет неположительный размер кирпича', () => {
    expect(() => renko(points([1, 2]), 0)).toThrow(RangeError);
  });

  // P2-3: разворотный кирпич не должен иметь нулевую длительность
  // (startTime === endTime при j>=0 и reversal===true).
  it('разворотный кирпич имеет ненулевую длительность (P2-3)', () => {
    const out = renko(points([100, 102, 100.5, 99, 98]), 1);
    const rev = out.find((b) => b.reversal);
    expect(rev).toBeDefined();
    expect(rev!.startTime).not.toBe(rev!.endTime);
    // Все кирпичи одного построившего бара относятся к его времени закрытия.
    for (const b of out) {
      expect(b.endTime).toBeGreaterThanOrEqual(b.startTime);
    }
  });
});

describe('Kagi', () => {
  it('строит первую восходящую линию как ян, а первую нисходящую как инь', () => {
    const up = kagi(points([135, 139]), { type: 'fixed', value: 4 });
    const down = kagi(points([135, 131]), { type: 'fixed', value: 4 });
    expect(up[0]).toMatchObject({ direction: 'up', style: 'yang', startPrice: 135, endPrice: 139 });
    expect(down[0]).toMatchObject({ direction: 'down', style: 'yin', startPrice: 135, endPrice: 131 });
  });

  it('продлевает линию на любую величину, но разворачивает только по порогу', () => {
    const out = kagi(points([100, 100.2, 101, 100.8, 99.5, 100.6]), {
      type: 'fixed', value: 1,
    });
    expect(out.map(s => [s.startPrice, s.endPrice, s.direction])).toEqual([
      [100, 101, 'up'], [101, 99.5, 'down'], [99.5, 100.6, 'up'],
    ]);
    expect(out[1].reversal).toBe(true);
  });

  it('поддерживает процентный порог', () => {
    const out = kagi(points([100, 103, 101.9, 100]), { type: 'percent', value: 2 });
    expect(out.map(s => s.direction)).toEqual(['up', 'down']);
    expect(out[1].endPrice).toBe(100);
  });

  it('меняет инь/ян при превышении предыдущего плеча и падении ниже талии', () => {
    const out = kagi(points([100, 105, 102, 104, 106, 103, 101]), {
      type: 'fixed', value: 2,
    });
    // Плечо 105 превышено на 106 -> ян; талия 102 пробита на 101 -> инь.
    expect(out.find(s => s.endPrice === 106)?.style).toBe('yang');
    expect(out[out.length - 1]).toMatchObject({ endPrice: 101, style: 'yin' });
  });

  it('разбивает вертикальную линию на уровне плеча и талии, не меняя стиль задним числом', () => {
    const out = kagi(points([100, 105, 102, 104, 106, 103, 101]), {
      type: 'fixed', value: 2,
    });
    expect(out.map(s => [s.startPrice, s.endPrice, s.direction, s.style])).toEqual([
      [100, 105, 'up', 'yang'],
      [105, 102, 'down', 'yang'],
      [102, 104, 'up', 'yang'],
      [104, 106, 'up', 'yang'],
      [106, 103, 'down', 'yang'],
      [103, 102, 'down', 'yang'],
      [102, 101, 'down', 'yin'],
    ]);
  });

  it('относит плечи и талии ко времени экстремума, а не более позднего разворота', () => {
    const out = kagi(points([100, 105, 102, 104]), { type: 'fixed', value: 2 });
    expect(kagiPivots(out)).toEqual([
      { time: 1, price: 105, kind: 'shoulder', segmentIndex: 1 },
      { time: 2, price: 102, kind: 'waist', segmentIndex: 2 },
    ]);
  });

  it('подтверждает двухуровневый прорыв двумя предыдущими плечами', () => {
    const out = kagi(points([100, 105, 102, 104, 102, 107]), { type: 'fixed', value: 2 });
    const oneLevel = kagiMultiLevelBreaks(out, 1);
    expect(oneLevel[oneLevel.length - 1]).toMatchObject({
      time: 5, direction: 'up', levels: 1, price: 104, close: 107,
    });
    expect(kagiMultiLevelBreaks(out, 2)).toEqual([
      { time: 5, direction: 'up', levels: 2, price: 105, close: 107, segmentIndex: 4 },
    ]);
    expect(kagiMultiLevelBreaks(out, 3)).toEqual([]);
  });

  it('зеркально подтверждает двухуровневый прорыв двумя талиями', () => {
    const out = kagi(points([100, 95, 98, 96, 98, 93]), { type: 'fixed', value: 2 });
    expect(kagiMultiLevelBreaks(out, 2)).toEqual([
      { time: 5, direction: 'down', levels: 2, price: 95, close: 93, segmentIndex: 4 },
    ]);
  });

  it('не выдаёт многоуровневый прорыв, пока закрытие не прошло крайний уровень', () => {
    const out = kagi(points([100, 105, 102, 104, 102, 104.5]), { type: 'fixed', value: 2 });
    expect(kagiMultiLevelBreaks(out, 2)).toEqual([]);
  });

  it('сохраняет равенство десятичного движения порогу разворота', () => {
    const initial = kagi(points([0.2, 0.3]), { type: 'fixed', value: 0.1 });
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({ direction: 'up', startPrice: 0.2, endPrice: 0.3 });

    const reversed = kagi(points([0.2, 0.3, 0.2]), { type: 'fixed', value: 0.1 });
    expect(reversed).toHaveLength(2);
    expect(reversed[1]).toMatchObject({ direction: 'down', reversal: true, startPrice: 0.3, endPrice: 0.2 });
  });

  it('воспроизводит полную книжную таблицу 8.1 для четырёхпунктового Kagi', () => {
    const data = points([
      135, 132, 128, 133, 130, 129, 127, 134, 139, 137,
      145, 158, 147, 143, 150, 149, 160, 164, 167, 156,
      165, 168, 171, 173, 169, 177, 180, 176, 170, 165,
      169, 173, 170, 170, 168, 165, 171, 175, 179, 175,
    ]);
    const out = kagi(data, { type: 'fixed', value: 4 });
    expect(out.map(s => [s.endTime, s.startPrice, s.endPrice, s.direction, s.style, s.reversal])).toEqual([
      [2, 135, 128, 'down', 'yin', false],
      [3, 128, 133, 'up', 'yin', true],
      [5, 133, 129, 'down', 'yin', true],
      [6, 129, 127, 'down', 'yin', false],
      [7, 127, 133, 'up', 'yin', true], [7, 133, 134, 'up', 'yang', false],
      [8, 134, 139, 'up', 'yang', false],
      [10, 139, 145, 'up', 'yang', false],
      [11, 145, 158, 'up', 'yang', false],
      [12, 158, 147, 'down', 'yang', true],
      [13, 147, 143, 'down', 'yang', false],
      [14, 143, 150, 'up', 'yang', true],
      [16, 150, 160, 'up', 'yang', false],
      [17, 160, 164, 'up', 'yang', false],
      [18, 164, 167, 'up', 'yang', false],
      [19, 167, 156, 'down', 'yang', true],
      [20, 156, 165, 'up', 'yang', true],
      [21, 165, 168, 'up', 'yang', false],
      [22, 168, 171, 'up', 'yang', false],
      [23, 171, 173, 'up', 'yang', false],
      [24, 173, 169, 'down', 'yang', true],
      [25, 169, 177, 'up', 'yang', true],
      [26, 177, 180, 'up', 'yang', false],
      [27, 180, 176, 'down', 'yang', true],
      [28, 176, 170, 'down', 'yang', false],
      [29, 170, 169, 'down', 'yang', false], [29, 169, 165, 'down', 'yin', false],
      [30, 165, 169, 'up', 'yin', true],
      [31, 169, 173, 'up', 'yin', false],
      [34, 173, 168, 'down', 'yin', true],
      [35, 168, 165, 'down', 'yin', false],
      [36, 165, 171, 'up', 'yin', true],
      [37, 171, 173, 'up', 'yin', false], [37, 173, 175, 'up', 'yang', false],
      [38, 175, 179, 'up', 'yang', false],
      [39, 179, 175, 'down', 'yang', true],
    ]);
    for (let end = 1; end <= data.length; end++) {
      expect(kagi(data.slice(0, end), { type: 'fixed', value: 4 }))
        .toEqual(out.filter(segment => segment.endTime < end));
    }
  });

  it('отклоняет некорректное число уровней', () => {
    expect(() => kagiMultiLevelBreaks([], 0)).toThrow(RangeError);
  });
});
