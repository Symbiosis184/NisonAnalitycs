// Климакс объёма — высокообъёмное движение по прежнему тренду, затем разворот.
// Экстремум как зона S/R и порог 2×avg(60) — проектная операционализация.
import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { ZoneVoter } from '../../utils/zone_voter';

const mk = (time: number, open: number, high: number, low: number, close: number, volume = 100) =>
  new Candle({ time, open, high, low, close, volume });

const rallyWithBlowOff = (): Candle[] => {
  const h: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    const low = 80 + i * 0.4 - 0.2;
    const high = 80 + i * 0.4 + 0.2;
    h.push(mk(i + 1, low + 0.1, high, low, high - 0.1));
  }
  // Высокообъёмное завершающее движение ВВЕРХ, затем отдельный разворот вниз.
  h.push(mk(61, 104, 108, 103.8, 107.5, 500));
  h.push(mk(62, 107.4, 107.6, 105.8, 106, 100));
  return h;
};

const declineWithSellingClimax = (): Candle[] => {
  const h: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    const high = 108 - i * 0.4 + 0.2;
    const low = 108 - i * 0.4 - 0.2;
    h.push(mk(i + 1, high - 0.1, high, low, low + 0.1));
  }
  // Высокообъёмная ЧЁРНАЯ свеча падения, затем белая с обычным объёмом.
  h.push(mk(61, 87, 87.2, 83.8, 84, 500));
  h.push(mk(62, 84.2, 86.5, 84, 86.2, 100));
  return h;
};

const reasons = (candles: Candle[]) => {
  const supMap = new Map(); const resMap = new Map();
  (ZoneVoter as any).addVolumeClimaxLevels(candles, supMap, resMap, 0.005);
  return {
    support: [...supMap.values()].flatMap((d: any) => d.reasons),
    resistance: [...resMap.values()].flatMap((d: any) => d.reasons),
  };
};

describe('Объёмный климакс: событие и последующий разворот', () => {
  it('blow-off после ралли: белая высокообъёмная вершина + следующий разворот вниз', () => {
    const r = reasons(rallyWithBlowOff());
    expect(r.resistance.some((x: string) => /выпуск пара/i.test(x))).toBe(true);
    expect(r.resistance.some((x: string) => /проект/i.test(x))).toBe(true);
    expect(r.support.some((x: string) => /кульминация продаж/i.test(x))).toBe(false);
  });

  it('selling climax: чёрная высокообъёмная свеча + белая с обычным объёмом', () => {
    const r = reasons(declineWithSellingClimax());
    expect(r.support.some((x: string) => /кульминация продаж/i.test(x))).toBe(true);
    expect(r.resistance.some((x: string) => /выпуск пара/i.test(x))).toBe(false);
  });

  it('без последующего разворота климакс не считается подтверждённым', () => {
    const history = declineWithSellingClimax();
    const withoutReversal = history.slice(0, -1);
    const r = reasons(withoutReversal);
    expect(r.support.some((x: string) => /кульминация продаж/i.test(x))).toBe(false);
  });

  it('боковик без предшествующего движения не создаёт климакс-зон', () => {
    const flat: Candle[] = [];
    for (let i = 0; i < 60; i++) flat.push(mk(i + 1, 100, 100.3, 99.7, 100));
    flat.push(mk(61, 100, 100.4, 99.6, 100.1, 600));
    flat.push(mk(62, 100.1, 100.3, 99.8, 99.9));
    const r = reasons(flat);
    expect(r.support.length + r.resistance.length).toBe(0);
  });
});
