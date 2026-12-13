import { describe, expect, it } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';

const c = (open: number, high: number, low: number, close: number): Candle =>
  new Candle({ time: 0, open, high, low, close, volume: 100 });
const prior = (direction: 'up' | 'down'): Candle[] => Array.from({ length: 16 }, (_, i) => {
  const close = direction === 'up' ? 70 + i : 130 - i;
  return direction === 'up' ? c(close - 2, close + 0.5, close - 2.5, close) : c(close + 2, close + 2.5, close - 0.5, close);
});

describe('восходящие и нисходящие три метода', () => {
  it('принимают две малые коррекционные свечи и возвращают размер четыре', () => {
    const rising = [...prior('up'), c(100, 111, 99, 110), c(109, 111, 107, 107.5), c(107, 110, 103, 105.5), c(106, 113, 105.5, 112)];
    const falling = [...prior('down'), c(110, 111, 99, 100), c(101, 105, 100.5, 102.5), c(102.5, 107, 100, 104), c(103.5, 104.5, 97, 98)];
    expect(PatternDetector.isRisingThree(rising)).toMatchObject({ found: true, formationSize: 4 });
    expect(PatternDetector.isFallingThree(falling)).toMatchObject({ found: true, formationSize: 4 });
  });

  it('принимают больше трёх малых свечей без типового ограничения', () => {
    const rising = [...prior('up'), c(100, 111, 99, 110), c(109, 109.5, 108, 108.5), c(108.5, 110, 107, 107.5), c(107.5, 110, 106, 106.5), c(106.5, 109, 105, 105.5), c(106, 113, 105.5, 112)];
    expect(PatternDetector.isRisingThree(rising)).toMatchObject({ found: true, formationSize: 6 });
  });

  it('отбрасывают дрейф паузы в сторону основного движения', () => {
    const rising = [...prior('up'), c(100, 111, 99, 110), c(105, 106, 104, 105.5), c(105.5, 108, 105, 107.5), c(108, 113, 107.8, 112)];
    const falling = [...prior('down'), c(110, 111, 99, 100), c(105, 106, 104, 104.5), c(104.5, 105, 102, 102.5), c(102, 103, 97, 98)];
    expect(PatternDetector.isRisingThree(rising).found).toBe(false);
    expect(PatternDetector.isFallingThree(falling).found).toBe(false);
  });

  it('требуют книжное открытие последней свечи за телом последней малой', () => {
    const rising = [...prior('up'), c(100, 111, 99, 110), c(109, 109.5, 107, 107.5), c(107.5, 108, 105, 105.5), c(105, 113, 104.5, 112)];
    const falling = [...prior('down'), c(110, 111, 99, 100), c(101, 103, 100.5, 102.5), c(102.5, 105, 102, 104.5), c(105, 105.5, 97, 98)];
    expect(PatternDetector.isRisingThree(rising).found).toBe(false);
    expect(PatternDetector.isFallingThree(falling).found).toBe(false);
  });

  it('не используют саму формацию как замену предшествующего тренда', () => {
    const flat = Array.from({ length: 16 }, () => c(100, 100.5, 99.5, 100));
    const rising = [...flat, c(100, 111, 99, 110), c(109, 109.5, 107, 107.5), c(107.5, 108, 105, 105.5), c(106, 113, 105.5, 112)];
    expect(PatternDetector.isRisingThree(rising).found).toBe(false);
  });
});
