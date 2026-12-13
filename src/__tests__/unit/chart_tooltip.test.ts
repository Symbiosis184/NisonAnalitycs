import { describe, expect, it } from 'vitest';
import { buildBookWarningMarkers, warningCandleIndex } from '../../utils/chart_markers';

const candles = Array.from({ length: 8 }, (_, index) => ({ time: 1_700_000_000_000 + index * 60_000 }));
const warning = (overrides: Record<string, unknown> = {}) => ({
  name: 'МОДЕЛЬ A',
  type: 'bullish' as const,
  candleIndex: 2,
  confirmationIndex: 4,
  confirmed: true,
  priceConfirmed: true,
  priceDirection: 'bullish' as const,
  ...overrides,
});

describe('контракт книжных маркеров слоя A', () => {
  it('ставит предупреждение на фактический бар подтверждения', () => {
    const pattern = warning();
    expect(warningCandleIndex(pattern)).toBe(4);
    expect(buildBookWarningMarkers([pattern], candles)).toEqual([{
      time: Math.floor(candles[4].time / 1000), candleIndex: 4, direction: 'bullish', names: ['МОДЕЛЬ A'], count: 1,
    }]);
  });

  it('группирует однонаправленные модели, но не смешивает бычьи и медвежьи на одном баре', () => {
    const markers = buildBookWarningMarkers([
      warning(),
      warning({ name: 'МОДЕЛЬ B' }),
      warning({ name: 'МЕДВЕЖЬЯ', priceDirection: 'bearish' }),
    ], candles);
    expect(markers).toHaveLength(2);
    expect(markers.find(marker => marker.direction === 'bullish')).toMatchObject({ count: 2, names: ['МОДЕЛЬ A', 'МОДЕЛЬ B'] });
    expect(markers.find(marker => marker.direction === 'bearish')).toMatchObject({ count: 1, names: ['МЕДВЕЖЬЯ'] });
  });

  it('fromIndex меняет только видимость, не направление и не привязку к подтверждению', () => {
    const all = [warning(), warning({ name: 'СТАРАЯ', candleIndex: 0, confirmationIndex: 0 })];
    expect(buildBookWarningMarkers(all, candles)).toHaveLength(2);
    expect(buildBookWarningMarkers(all, candles, 3)).toEqual([buildBookWarningMarkers([warning()], candles)[0]]);
  });

  it('не создаёт торговую команду из pending, neutral или неподтверждённого предупреждения', () => {
    expect(buildBookWarningMarkers([
      warning({ confirmed: false }),
      warning({ priceConfirmed: false }),
      warning({ type: 'neutral', priceDirection: undefined }),
      warning({ confirmationIndex: 99 }),
    ], candles)).toEqual([]);
  });

  it('в reversal оставляет только книжные развороты, а all сохраняет все направленные модели', () => {
    const patterns = [
      warning({ name: 'БЫЧЬЕ ПОГЛОЩЕНИЕ', confirmationIndex: 4 }),
      warning({ name: 'ВОСХОДЯЩИЕ ТРИ МЕТОДА', confirmationIndex: 5 }),
      warning({ name: 'ДОДЖИ', type: 'neutral', confirmationIndex: 6 }),
    ];

    expect(buildBookWarningMarkers(patterns, candles, 0, 'reversal')).toEqual([{
      time: Math.floor(candles[4].time / 1000),
      candleIndex: 4,
      direction: 'bullish',
      names: ['БЫЧЬЕ ПОГЛОЩЕНИЕ'],
      count: 1,
    }]);
    expect(buildBookWarningMarkers(patterns, candles, 0, 'all').flatMap(marker => marker.names)).toEqual([
      'БЫЧЬЕ ПОГЛОЩЕНИЕ',
      'ВОСХОДЯЩИЕ ТРИ МЕТОДА',
      'ДОДЖИ',
    ]);
  });
});
