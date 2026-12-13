import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TradingDecisionPanel } from '../../components/analysis/TradingDecisionPanel';
import type { TradingScenario } from '../../utils/signal_generator';

function scenario(index: number, overrides: Partial<TradingScenario> = {}): TradingScenario {
  return {
    id: `scenario-${index}`,
    patternId: 'HAMMER',
    pattern: `МОДЕЛЬ ${index}`,
    direction: 'long',
    layer: 'C',
    status: 'confirmed',
    formationIndex: index,
    formationTime: 1_700_000_000_000 + index * 60_000,
    confirmationIndex: index,
    confirmationTime: 1_700_000_000_000 + index * 60_000,
    invalidationIndex: null,
    invalidationTime: null,
    expirationIndex: null,
    expirationTime: null,
    entryIndex: index,
    entryTime: 1_700_000_000_000 + index * 60_000,
    entryPrice: 100 + index,
    stopLoss: 95,
    target: null,
    targetSource: null,
    risk: 5,
    rr: null,
    costR: 0,
    netRr: null,
    eligible: true,
    reason: 'Нет противоположной книжной зоны; механическая цель не назначена',
    story: 'Исследовательский сценарий',
    meta: { patternCandlesCount: 1, patternStartIdx: index, patternEndIdx: index, patternLow: 95, patternHigh: 105 },
    ...overrides,
  };
}

function renderPanel(scenarios: TradingScenario[]) {
  return render(<TradingDecisionPanel decision={{
    layer: 'C', scenarios,
    costs: { feeRate: 0, slippageRate: 0 },
    entryAssumption: 'CONFIRMATION_CLOSE_RESEARCH',
  }} />);
}

beforeEach(() => localStorage.setItem('kairi-lang', 'ru'));

describe('отдельный журнал слоя C', () => {
  it('показывает последние 12 строк, но раскрывает всю переданную историю без усечения генератора', () => {
    renderPanel(Array.from({ length: 15 }, (_, index) => scenario(index)));
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(screen.queryByText('МОДЕЛЬ 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Показать всю выборку' }));
    expect(screen.getAllByRole('article')).toHaveLength(15);
    expect(screen.getByText('МОДЕЛЬ 0')).toBeTruthy();
    expect(screen.getByText('Показана вся выборка: 15')).toBeTruthy();
  });

  it('фильтрует pending и без входа, не подставляя отсутствующим уровням числа', () => {
    renderPanel([
      scenario(1),
      scenario(2, {
        status: 'pending', confirmationIndex: null, confirmationTime: null,
        entryIndex: null, entryTime: null, entryPrice: null, stopLoss: null,
        risk: null, costR: null, eligible: false, reason: 'Ожидается подтверждение',
      }),
      scenario(3, { status: 'invalidated', eligible: false, entryIndex: null, entryTime: null, entryPrice: null }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Ожидают (1)' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('МОДЕЛЬ 2')).toBeTruthy();
    expect(screen.queryByText('100')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Без входа' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('МОДЕЛЬ 3')).toBeTruthy();
  });

  it('явно отделяет исследовательский сценарий от книжного предупреждения', () => {
    renderPanel([scenario(1)]);
    expect(screen.getByText('EXPERIMENTAL')).toBeTruthy();
    expect(screen.getByText(/не команда покупать или продавать/)).toBeTruthy();
    expect(screen.getByText('ДОПУЩЕН ПОЛИТИКОЙ C')).toBeTruthy();
  });
});
