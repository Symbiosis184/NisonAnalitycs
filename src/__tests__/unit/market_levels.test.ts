import { describe, expect, it } from 'vitest';
import type { ZoneDTO } from '../../api/types';
import { latestConfirmedPatterns, nearestMarketZone, nearestMarketZones } from '../../utils/market_levels';

function zone(low: number, high: number, availableAt = 1): ZoneDTO {
  return {
    level: (low + high) / 2,
    low,
    high,
    source: 'swing',
    sourceLabel: 'тестовый уровень',
    initialRole: 'support',
    role: 'support',
    formedAt: availableAt,
    availableAt,
    brokenAt: null,
    touches: 0,
  };
}

describe('ближайшие уровни карточки рынка', () => {
  it('выбирает поддержку только на цене или ниже по фактическому расстоянию', () => {
    const result = nearestMarketZone([
      zone(80, 90),
      zone(95, 97),
      zone(105, 110),
    ], 100, 'support');

    expect(result?.zone).toMatchObject({ low: 95, high: 97 });
    expect(result?.distance).toBe(3);
    expect(result?.distancePct).toBe(3);
  });

  it('выбирает сопротивление только на цене или выше', () => {
    const result = nearestMarketZone([
      zone(90, 95),
      zone(101, 103),
      zone(110, 120),
    ], 100, 'resistance');

    expect(result?.zone).toMatchObject({ low: 101, high: 103 });
    expect(result?.distance).toBe(1);
    expect(result?.distancePct).toBe(1);
  });

  it('признаёт нахождение цены внутри диапазона и ставит нулевое расстояние', () => {
    expect(nearestMarketZones({
      price: 100,
      support: [zone(99, 101)],
      resistance: [zone(99, 101)],
    })).toEqual({
      support: expect.objectContaining({ distance: 0, containsPrice: true }),
      resistance: expect.objectContaining({ distance: 0, containsPrice: true }),
    });
  });

  it('не использует касания как балл, а при равном расстоянии берёт более свежий источник', () => {
    const older = { ...zone(95, 96, 10), touches: 100 };
    const newer = { ...zone(95, 96, 20), touches: 0 };
    expect(nearestMarketZone([older, newer], 100, 'support')?.zone.availableAt).toBe(20);
  });

  it('возвращает null при отсутствии корректной стороны и не считает процент от нулевой цены', () => {
    expect(nearestMarketZone([zone(101, 102)], 100, 'support')).toBeNull();
    expect(nearestMarketZone([zone(0, 0)], 0, 'support')?.distancePct).toBeNull();
  });
});

describe('свежие модели карточки', () => {
  it('показывает последние подтверждения вместо первых событий сканера', () => {
    const patterns = [
      { name: 'СТАРАЯ', type: 'bullish' as const, confirmed: true, confirmedTime: 10 },
      { name: 'ОЖИДАЕТ', type: 'bullish' as const, confirmed: false, confirmedTime: 1000 },
      { name: 'НОВАЯ', type: 'bearish' as const, confirmed: true, confirmedTime: 30 },
      { name: 'СРЕДНЯЯ', type: 'bullish' as const, confirmed: true, confirmedTime: 20 },
    ];
    expect(latestConfirmedPatterns(patterns).map(pattern => pattern.name)).toEqual(['НОВАЯ', 'СРЕДНЯЯ']);
  });
});
