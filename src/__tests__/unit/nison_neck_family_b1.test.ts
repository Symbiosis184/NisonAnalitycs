import { describe, it, expect } from 'vitest';
import { Candle } from '../../utils/candle';
import { PatternDetector } from '../../utils/pattern_engine';

const cc = (open: number, high: number, low: number, close: number): Candle =>
  new Candle({ time: 0, open, high, low, close, volume: 100 });

const history = (direction: 'up' | 'down', count = 30): Candle[] => Array.from({ length: count }, (_, i) => {
  const close = direction === 'down' ? 150 - i : 100 + i;
  const open = direction === 'down' ? close + 1 : close - 1;
  return cc(open, Math.max(open, close) + 0.5, Math.min(open, close) - 0.5, close);
});

const declining = history('down');
const rising = history('up');
const lastDecline = declining[declining.length - 1].close;
const lastRise = rising[rising.length - 1].close;
const black = cc(lastDecline + 10, lastDecline + 10.5, lastDecline - 1, lastDecline);

describe('семья шеи по главе 4', () => {
  it('НИЖЕ ШЕИ: малое белое закрытие находится в области минимума чёрной', () => {
    const white = cc(black.low, black.low + 0.6, black.low - 0.2, black.low + 0.2);
    expect(PatternDetector.isNeckFamily(black, white, declining).name).toBe('НИЖЕ ШЕИ');
  });

  it('НА ШЕЕ: малое белое закрытие чуть выше закрытия чёрной', () => {
    const white = cc(black.close - 0.2, black.close + 0.6, black.close - 0.4, black.close + 0.2);
    expect(PatternDetector.isNeckFamily(black, white, declining).name).toBe('НА ШЕЕ');
  });

  it('ТОЛЧОК: более длинная белая закрывается внутри чёрного тела ниже середины', () => {
    const white = cc(black.close, black.close + 4.2, black.close - 0.1, black.close + 4);
    expect(PatternDetector.isNeckFamily(black, white, declining).name).toBe('ТОЛЧОК');
  });

  it('при совпадающих low и close малое закрытие чуть выше относится к НА ШЕЕ', () => {
    const noWick = cc(black.open, black.high, black.close, black.close);
    const white = cc(noWick.low, noWick.low + 0.6, noWick.low - 0.2, noWick.low + 0.2);
    expect(PatternDetector.isNeckFamily(noWick, white, declining).name).toBe('НА ШЕЕ');
  });

  it('открытие белой выше закрытия чёрной не образует семью шеи', () => {
    const white = cc(black.close + 1, black.close + 5, black.close + 0.5, black.close + 4);
    expect(PatternDetector.isNeckFamily(black, white, declining).found).toBe(false);
  });

  it('та же геометрия толчка в период роста даёт книжный бычий вариант', () => {
    const blackUp = cc(lastRise + 10, lastRise + 10.5, lastRise - 1, lastRise);
    const white = cc(blackUp.close, blackUp.close + 4.2, blackUp.close - 0.1, blackUp.close + 4);
    expect(PatternDetector.isNeckFamily(blackUp, white, rising).name).toBe('ТОЛЧОК (БЫЧИЙ)');
  });

  it('без существующего движения модель не распознаётся', () => {
    const flat = Array.from({ length: 30 }, (_, i) => {
      const close = i % 2 === 0 ? 102 : 100;
      const open = i % 2 === 0 ? 100 : 102;
      return cc(open, 102.5, 99.5, close);
    });
    const last = flat[flat.length - 1].close;
    const flatBlack = cc(last + 10, last + 10.5, last - 1, last);
    const white = cc(flatBlack.close, flatBlack.close + 4.2, flatBlack.close - 0.1, flatBlack.close + 4);
    expect(PatternDetector.isNeckFamily(flatBlack, white, flat).found).toBe(false);
  });
});
