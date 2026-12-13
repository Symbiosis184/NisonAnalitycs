import { describe, expect, it } from 'vitest';
import type { CandleDTO } from '../../api/types';
import { Candle } from '../../utils/candle';
import { detectGaps } from '../../utils/gaps';
import { BookZones } from '../../utils/zone_voter';

const bar = (
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
): CandleDTO => ({ time, open, high, low, close, volume: 100 });

const candle = (
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Candle => new Candle(bar(time, open, high, low, close));

describe('Окна Нисона: независимые статусы и отсутствие lookahead', () => {
  it('бар более позднего окна участвует в fill/break более раннего окна', () => {
    const gaps = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 105.2, 106, 105, 105.5), // окно вверх 101…105
      bar(2, 106, 107, 106, 106.5),
      bar(3, 101.8, 102, 100, 101.5), // новое окно вниз; заполняет первое, но не пробивает его закрытием
    ], 'stock');

    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({
      time: 1, direction: 'up', bottom: 101, top: 105,
      filled: true, unfilled: false, broken: false,
    });
    expect(gaps[1]).toMatchObject({
      time: 3, direction: 'down', bottom: 102, top: 106,
      filled: false, unfilled: true, broken: false,
    });
  });

  it('тот же промежуточный бар учитывается при строгом пробое закрытием', () => {
    const gaps = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 105.2, 106, 105, 105.5),
      bar(2, 106, 107, 106, 106.5),
      bar(3, 99.5, 100, 98, 99),
    ], 'stock');

    expect(gaps[0]).toMatchObject({ filled: true, broken: true });
    expect(gaps[1]).toMatchObject({ filled: false, broken: false });
  });

  it('достижение дальней границы закрытием заполняет окно, но не является строгим пробоем', () => {
    const up = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 103.5, 105, 102.5, 104),
      bar(2, 102, 103, 100.5, 101),
    ], 'stock');
    expect(up[0]).toMatchObject({ filled: true, broken: false });

    const down = detectGaps([
      bar(0, 100, 101, 99, 100),
      bar(1, 96, 97.4, 95, 96.5),
      bar(2, 97, 99.2, 96, 99),
    ], 'stock');
    expect(down[0]).toMatchObject({ filled: true, broken: false });
  });

  it('префикс истории не изменяется после добавления будущего пробоя', () => {
    const bars = [
      bar(0, 100, 101, 99, 100),
      bar(1, 103.5, 105, 102.5, 104),
      bar(2, 102, 103, 100.5, 100.9),
    ];
    const before = detectGaps(bars.slice(0, 2), 'stock');
    expect(before[0]).toMatchObject({ filled: false, unfilled: true, broken: false });
    expect(detectGaps(bars, 'stock')[0]).toMatchObject({ filled: true, broken: true });
    expect(before[0]).toMatchObject({ filled: false, unfilled: true, broken: false });
  });

  it('сохраняет совместимый DTO: open — верхняя граница, pct — ширина от её основания', () => {
    const gap = detectGaps([
      bar(0, 100, 100, 98, 99),
      bar(1, 100.4, 101, 100.5, 100.8),
    ], 'stock')[0];
    expect(gap.open).toBe(gap.top);
    expect(gap.prevClose).toBe(99);
    expect(gap.pct).toBeCloseTo(0.5);
  });

  it('криптовалютный разрыв диапазонов не создаёт ни GapDTO, ни книжную window-зону', () => {
    const bars = [
      candle(0, 100, 101, 99, 100),
      candle(1, 103.5, 105, 102.5, 104),
    ];
    expect(detectGaps(bars, 'crypto')).toEqual([]);
    const zones = BookZones.collect(bars, 'crypto');
    expect([...zones.support, ...zones.resistance].some(zone => zone.source === 'window')).toBe(false);
  });
});

describe('Книжные уровни: доступность, строгий пробой и полярность', () => {
  it('свинг и дожи отсутствуют до закрытия правого соседа', () => {
    const swing = [
      candle(0, 9, 10, 8, 9),
      candle(1, 9.5, 12, 9, 11),
      candle(2, 11, 11, 10, 10.5),
    ];
    expect(BookZones.collect(swing.slice(0, 2), 'crypto').resistance.some(zone =>
      zone.source === 'swing' && zone.formedAt === 1)).toBe(false);
    expect(BookZones.collect(swing, 'crypto').resistance.find(zone =>
      zone.source === 'swing' && zone.formedAt === 1)).toMatchObject({
        formedAt: 1, availableAt: 2, touches: 0,
      });

    const doji = [
      candle(0, 100, 100.5, 99.5, 100.2),
      candle(1, 100.2, 100.7, 99.7, 100),
      candle(2, 100, 106, 100, 100),
      candle(3, 100, 100.5, 99.5, 100.2),
    ];
    expect(BookZones.collect(doji.slice(0, 3), 'crypto').resistance.some(zone =>
      zone.source === 'doji' && zone.formedAt === 2)).toBe(false);
    expect(BookZones.collect(doji, 'crypto').resistance.find(zone =>
      zone.source === 'doji' && zone.formedAt === 2)).toMatchObject({
        formedAt: 2, availableAt: 3, touches: 0,
      });
  });

  it('закрытие ровно на границе — касание; полярность меняется только после строгого закрытия за ней', () => {
    const bars = [
      candle(0, 9, 10, 9, 9.5),
      candle(1, 8.5, 9, 8, 8.5),
      candle(2, 8.7, 9.2, 9, 9),
      candle(3, 8.2, 8.4, 7.5, 8),
      candle(4, 8, 8.1, 7.4, 7.9),
    ];
    const atBoundary = BookZones.collect(bars.slice(0, 4), 'crypto').support.find(zone =>
      zone.initialRole === 'support' && zone.source === 'swing' && zone.formedAt === 1);
    expect(atBoundary).toMatchObject({
      role: 'support', brokenAt: null, touches: 1, lastTouch: 3,
    });

    const broken = BookZones.collect(bars, 'crypto').resistance.find(zone =>
      zone.initialRole === 'support' && zone.formedAt === 1 && zone.low === 8 && zone.high === 8);
    expect(broken).toMatchObject({
      source: 'polarity', role: 'resistance', brokenAt: 4, touches: 1, lastTouch: 3,
    });
  });

  it('window-зона отличает касание от первого close-break и меняет полярность один раз', () => {
    const bars = [
      candle(0, 100, 101, 99, 100),
      candle(1, 103.5, 105, 102.5, 104),
      candle(2, 103, 103.5, 100.5, 102),
      candle(3, 101, 101.2, 100, 100.9),
      candle(4, 100.8, 101.5, 100.7, 101.2),
    ];
    const zone = BookZones.collect(bars, 'stock').resistance.find(item =>
      item.source === 'window' && item.formedAt === 1);
    expect(zone).toMatchObject({
      initialRole: 'support', role: 'resistance', low: 101, high: 102.5,
      availableAt: 1, touches: 1, lastTouch: 2, brokenAt: 3,
    });
  });

  it('pending или чужое подтверждение не создаёт pattern-зону', () => {
    const bars = Array.from({ length: 7 }, (_, i) =>
      candle(i, 100, 101, 99, 100));
    const candidate = {
      name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', direction: 'long' as const, formationSize: 2,
      patternStartIdx: 1, patternEndIdx: 2, patternLow: 90, patternHigh: 100,
    };
    for (const completion of [
      [{ name: candidate.name, candleIndex: 2, confirmed: false, confirmationIndex: null }],
      [{ name: candidate.name, candleIndex: 3, confirmed: true, confirmationIndex: 4 }],
      [{ name: 'МЕДВЕЖЬЕ ПОГЛОЩЕНИЕ', candleIndex: 2, confirmed: true, confirmationIndex: 4 }],
    ]) {
      const zones = BookZones.collect(bars, 'crypto', [candidate], completion);
      expect([...zones.support, ...zones.resistance].some(zone => zone.source === 'pattern')).toBe(false);
    }
  });
});
