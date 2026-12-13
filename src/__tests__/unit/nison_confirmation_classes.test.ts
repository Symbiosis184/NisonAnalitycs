// У Нисона нет общего класса «все односвечные модели ждут следующую свечу».
// Последующее ценовое подтверждение применяется только там, где оно прямо
// описано для конкретной модели (ЯС гл. 4–7; ЗГ гл. 3).
import { describe, it, expect } from 'vitest';
import { requiresPriceConfirmation } from '../../utils/pattern_ids';
import { Candle } from '../../utils/candle';
import { detectPatterns } from '../../utils/patterns';

const cc = (o: number, h: number, l: number, cl: number, volume = 100) =>
  new Candle({ time: 0, open: o, high: h, low: l, close: cl, volume });

describe('Классы подтверждения по Нисону', () => {
  it('отдельное последующее подтверждение назначено только конкретным моделям', () => {
    for (const name of [
      'ПЕРЕВЁРНУТЫЙ МОЛОТ', 'ПОВЕШЕННЫЙ', 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
      'ТОЛЧОК', 'НА ШЕЕ', 'НИЖЕ ШЕИ', 'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ',
      'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ОСНОВАНИЕ)', 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ВЕРШИНА)',
    ]) {
      expect(requiresPriceConfirmation(name)).toBe(true);
    }
  });

  it('завершённые модели не ждут дополнительную следующую свечу', () => {
    for (const name of [
      'МОЛОТ', 'ПАДАЮЩАЯ ЗВЕЗДА', 'ДОДЖИ', 'ЛИНИЯ ПОЯСА (БЫЧЬЯ)',
      'БЫЧИЙ ХАРАМИ', 'МЕДВЕЖИЙ ХАРАМИ-КРЕСТ', 'УДЕРЖАНИЕ НА ТАТАМИ',
      'КОНТРАТАКА (БЫЧЬЯ)', 'ПИНЦЕТ (НИЗ)', 'РАЗДЕЛЕНИЕ (БЫЧЬЕ)',
      'ТОЛЧОК (БЫЧИЙ)', 'ДВОЙНОЙ ТОЛЧОК (БЫЧИЙ)',
      'ГЭП СМЕЖНЫХ БЕЛЫХ СВЕЧЕЙ (ВНИЗ)',
      'УТРЕННЯЯ ЗВЕЗДА', 'ВЕЧЕРНЯЯ ЗВЕЗДА', 'БЫЧЬЕ ПОГЛОЩЕНИЕ',
      'МЕДВЕЖЬЕ ПОГЛОЩЕНИЕ', 'ЗАВЕСА ИЗ ТЁМНЫХ ОБЛАКОВ', 'ПРОСВЕТ В ОБЛАКАХ',
      'ТРИ БЕЛЫХ СОЛДАТА', 'ТРИ ЧЁРНЫХ ВОРОНЫ', 'ПОКИНУТЫЙ МЛАДЕНЕЦ (НИЗ)',
    ]) {
      expect(requiresPriceConfirmation(name)).toBe(false);
    }
  });

  it('утренняя звезда подтверждена собственной третьей свечой', () => {
    const candles: Candle[] = [];
    const pushLeg = (from: number, to: number, steps: number) => {
      for (let k = 0; k < steps; k++) {
        const open = from + ((to - from) * k) / steps;
        const close = from + ((to - from) * (k + 1)) / steps;
        candles.push(cc(open, Math.max(open, close) + 0.4, Math.min(open, close) - 0.4, close));
      }
    };
    pushLeg(200, 180, 8); pushLeg(180, 190, 6);
    pushLeg(190, 170, 8); pushLeg(170, 178, 6);
    pushLeg(178, 155, 8); pushLeg(155, 163, 6);
    pushLeg(163, 145, 10);
    candles.push(cc(145, 145.5, 141, 141.5));
    candles.push(cc(141, 141.4, 139.8, 140.4));
    candles.push(cc(140.6, 144.5, 140.4, 144.2));
    const forming = cc(141.2, 141.5, 140.8, 141.3);
    (forming as unknown as { isForming: boolean }).isForming = true;
    candles.push(forming);

    const star = detectPatterns(candles, 'D')
      .find(p => p.name.includes('УТРЕННЯЯ ЗВЕЗДА'));
    expect(star).toBeDefined();
    expect(star!.status).toBe('confirmed');
    expect(star!.priceConfirmed).toBe(true);
    expect(star!.priceDirection).toBe('bullish');
    expect(star!.confirmationIndex).toBe(candles.length - 2);
  });

  it('завершённый молот распознаётся на собственном баре', () => {
    const candles: Candle[] = [];
    for (let i = 0; i < 40; i++) {
      const close = 200 - i * 1.5;
      candles.push(cc(close + 0.5, close + 0.9, close - 0.9, close));
    }
    candles.push(cc(141.5, 141.9, 137, 141.8));
    const forming = cc(141.8, 142, 141.3, 141.6);
    (forming as unknown as { isForming: boolean }).isForming = true;
    candles.push(forming);

    const hammer = detectPatterns(candles, 'D')
      .find(p => p.candleIndex === candles.length - 2 && p.name.startsWith('МОЛОТ'));
    expect(hammer).toBeDefined();
    expect(hammer!.status).toBe('confirmed');
    expect(hammer!.confirmed).toBe(true);
    expect(hammer!.priceConfirmed).toBe(true);
    expect(hammer!.priceDirection).toBe('bullish');
    expect(hammer!.confirmationIndex).toBe(candles.length - 2);
  });
});
