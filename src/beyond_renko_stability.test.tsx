import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import type { CandleDTO } from './api/types';
import { BeyondCandlesticksPanel } from './components/analysis/BeyondCandlesticksPanel';
import { I18nProvider } from './i18n';

const candle = (time: number, close: number): CandleDTO => ({
  time, open: close, high: close, low: close, close, volume: 100,
});

function view(candles: CandleDTO[]) {
  return <I18nProvider><BeyondCandlesticksPanel candles={candles} /></I18nProvider>;
}

describe('Renko в интерфейсе не меняет масштаб задним числом', () => {
  beforeEach(() => localStorage.setItem('kairi-lang', 'ru'));

  it('фиксирует процентный кирпич от первой цены ряда при добавлении бара', () => {
    const initial = [candle(0, 100), candle(1, 100.9), candle(2, 103.2)];
    const rendered = render(view(initial));
    fireEvent.click(rendered.getByRole('button', { name: 'Renko' }));

    const summary = () => rendered.getByText((_, element) =>
      element?.tagName === 'SPAN' && element.textContent?.includes('фиксированный размер') === true);
    expect(summary().textContent).toContain('фиксированный размер: 1,00');
    expect(rendered.container.querySelectorAll('svg[aria-label="Renko"] rect')).toHaveLength(3);

    rendered.rerender(view([...initial, candle(3, 200)]));
    expect(summary().textContent).toContain('фиксированный размер: 1,00');
    const bricks = rendered.container.querySelectorAll('svg[aria-label="Renko"] rect');
    expect(bricks.length).toBeGreaterThan(3);
  });
});
