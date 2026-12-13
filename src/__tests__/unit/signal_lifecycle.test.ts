// Модельно-специфичные подтверждения Нисона. Универсального пробоя high/low
// всей формации и произвольного тайм-аута здесь намеренно нет.
import { describe, it, expect } from 'vitest';
import { resolveSignalLifecycle, resolveSignalStatus } from '../../utils/signal_lifecycle';
import { c } from '../helpers/candles';

const bounds = { patternLow: 95, patternHigh: 105 };

describe('Перевернутый молот и повешенный — следующая сессия', () => {
  it('перевернутый молот подтверждается открытием выше тела', () => {
    const base = c(100, 103, 99, 100.2);
    const result = resolveSignalLifecycle(
      [base, c(100.3, 101, 100.1, 100.8)], 0, 'long', base.close, bounds, 2,
      'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    );
    expect(result.status).toBe('confirmed');
    expect(result.confirmationIndex).toBe(1);
  });

  it('перевернутый молот также подтверждается белой свечой с более высоким close', () => {
    const base = c(100, 103, 99, 100.2);
    const result = resolveSignalLifecycle(
      [base, c(99.8, 100.5, 99.6, 100.3)], 0, 'long', base.close, bounds, 2,
      'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    );
    expect(result.status).toBe('confirmed');
  });

  it('без следующей закрытой свечи перевернутый молот остаётся pending', () => {
    const base = c(100, 103, 99, 100.2);
    expect(resolveSignalStatus(
      [base], 0, 'long', base.close, bounds, 1, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toBe('pending');
  });

  it('повешенный подтверждается закрытием ниже его тела', () => {
    const base = c(100, 100.3, 97, 100.1);
    const result = resolveSignalLifecycle(
      [base, c(100, 100.1, 99.4, 99.8)], 0, 'short', base.close, bounds, 2,
      'ПОВЕШЕННЫЙ',
    );
    expect(result.status).toBe('confirmed');
  });

  it('следующая свеча без медвежьего подтверждения не подтверждает повешенного', () => {
    const base = c(100, 100.3, 97, 100.1);
    expect(resolveSignalStatus(
      [base, c(100.2, 100.6, 100.1, 100.5)], 0, 'short', base.close, bounds, 2,
      'ПОВЕШЕННЫЙ',
    )).toBe('invalidated');
  });
});

describe('Две вороны и последнее поглощение', () => {
  it('четвёртая сессия ворон подтверждается без возврата к максимумам', () => {
    const crows = [
      c(100, 101, 99, 100), c(111, 112, 110, 110.5), c(111, 111.5, 109, 109.5),
    ];
    const result = resolveSignalLifecycle(
      [...crows, c(109.5, 111.9, 108, 109)], 2, 'short', 109.5,
      { patternLow: 99, patternHigh: 112 }, 4, 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
    );
    expect(result.status).toBe('confirmed');
    expect(result.confirmationIndex).toBe(3);
  });

  it('возврат к максимумам на четвёртой сессии отменяет ожидаемое подтверждение ворон', () => {
    const crows = [
      c(100, 101, 99, 100), c(111, 112, 110, 110.5), c(111, 111.5, 109, 109.5),
    ];
    expect(resolveSignalStatus(
      [...crows, c(109.5, 112, 108, 109)], 2, 'short', 109.5,
      { patternLow: 99, patternHigh: 112 }, 4, 'ДВЕ ВЗЛЕТЁВШИЕ ВОРОНЫ',
    )).toBe('invalidated');
  });

  it('основание последнего поглощения использует close второй свечи, а не high формации', () => {
    const second = c(100, 102, 99, 101.5);
    const formationBounds = { patternLow: 98, patternHigh: 104 };
    const confirmed = resolveSignalLifecycle(
      [c(102, 103, 101, 101.2), second, c(101.4, 101.8, 101, 101.6)],
      1, 'long', second.close, formationBounds, 3, 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ОСНОВАНИЕ)',
    );
    expect(confirmed.status).toBe('confirmed');
    const failed = resolveSignalLifecycle(
      [c(102, 103, 101, 101.2), second, c(101.4, 103.5, 101, 101.5)],
      1, 'long', second.close, formationBounds, 3, 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ОСНОВАНИЕ)',
    );
    expect(failed.status).toBe('invalidated');
  });

  it('вершина последнего поглощения подтверждается close ниже второй свечи', () => {
    const second = c(100, 100.2, 98, 98.5);
    expect(resolveSignalStatus(
      [c(98, 99, 97.8, 98.8), second, c(98.6, 99, 98.2, 98.4)],
      1, 'short', second.close, bounds, 3, 'ПОСЛЕДНЕЕ ПОГЛОЩЕНИЕ (ВЕРШИНА)',
    )).toBe('confirmed');
  });
});

describe('Семейство шеи и закрытые бары', () => {
  it('толчок подтверждается снижением ниже минимума белой свечи', () => {
    const white = c(98, 100, 99, 99.8);
    const result = resolveSignalLifecycle(
      // Минимум всей формации = 90 (чёрная), минимум белой = 99. Прокол 98.9
      // подтверждает по книге, хотя дальняя граница формации ещё не пробита.
      [c(102, 103, 90, 100.2), white, c(99.7, 100, 98.9, 99.5)],
      1, 'short', white.close, bounds, 3, 'ТОЛЧОК',
    );
    expect(result.status).toBe('confirmed');
    expect(result.confirmationIndex).toBe(2);
  });

  it('книга не задаёт трёхбарный срок: ожидание не превращается в expired', () => {
    const white = c(98, 100, 99, 99.8);
    const later = Array.from({ length: 6 }, () => c(99.8, 100.2, 99.1, 99.7));
    const result = resolveSignalLifecycle(
      [c(102, 103, 100, 100.2), white, ...later],
      1, 'short', white.close, bounds, 8, 'НА ШЕЕ',
    );
    expect(result.status).toBe('pending');
    expect(result.expirationIndex).toBeNull();
  });

  it('формирующаяся свеча не участвует в подтверждении', () => {
    const base = c(100, 103, 99, 100.2);
    const next = c(100.3, 101, 100.1, 100.8);
    expect(resolveSignalStatus(
      [base, next], 0, 'long', base.close, bounds, 1, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toBe('pending');
    expect(resolveSignalStatus(
      [base, next], 0, 'long', base.close, bounds, 2, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toBe('confirmed');
  });

  it('подтверждение остаётся подтверждением после добавления последующих баров', () => {
    const base = c(100, 103, 99, 100.2);
    const arr = [base, c(100.3, 101, 100.1, 100.8), c(100.8, 101, 96, 97)];
    expect(resolveSignalStatus(
      arr, 0, 'long', base.close, bounds, arr.length, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toBe('confirmed');
  });
});


describe('Централизованная конфигурация и фактические индексы lifecycle', () => {
  it('завершённая модель подтверждается собственным закрытым баром', () => {
    const hammer = c(100, 100.5, 96, 100.2);
    expect(resolveSignalLifecycle(
      [hammer], 0, 'long', hammer.close, bounds, 1, 'МОЛОТ',
    )).toEqual({
      status: 'confirmed', formationIndex: 0, confirmationIndex: 0,
      invalidationIndex: null, expirationIndex: null,
    });
  });

  it('pending и invalidated сохраняют формирование и фактический бар отмены', () => {
    const base = c(100, 103, 99, 100.2);
    expect(resolveSignalLifecycle(
      [base], 0, 'long', base.close, bounds, 1, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toMatchObject({ status: 'pending', formationIndex: 0, confirmationIndex: null });
    expect(resolveSignalLifecycle(
      [base, c(99.8, 100, 99.2, 99.5)], 0, 'long', base.close, bounds, 2, 'ПЕРЕВЁРНУТЫЙ МОЛОТ',
    )).toMatchObject({ status: 'invalidated', formationIndex: 0, invalidationIndex: 1 });
  });

  it('истечение звезды дожи хранит вторую свечу ожидания', () => {
    const first = c(100, 111, 99, 110);
    const star = c(112, 113, 111, 112);
    const ambiguous1 = c(112, 112.5, 111.5, 112);
    const ambiguous2 = c(112, 112.5, 111.5, 112);
    expect(resolveSignalLifecycle(
      [first, star, ambiguous1, ambiguous2], 1, 'short', star.close, bounds, 4, 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ',
    )).toEqual({
      status: 'expired', formationIndex: 1, confirmationIndex: null,
      invalidationIndex: null, expirationIndex: 3,
    });
  });

  it('первое терминальное событие не переписывается последующими барами', () => {
    const bars = [
      c(100, 111, 99, 110), c(112, 113, 111, 112),
      c(112, 112.5, 103, 104), c(104, 120, 103, 119),
    ];
    expect(resolveSignalLifecycle(
      bars, 1, 'short', 112, bounds, bars.length, 'ЗВЕЗДА ДОЖИ НА ВЕРШИНЕ',
    )).toMatchObject({ status: 'confirmed', formationIndex: 1, confirmationIndex: 2 });
  });

  it('некорректный индекс формации не превращается в книжный сигнал', () => {
    expect(() => resolveSignalLifecycle([c(100, 101, 99, 100.5)], -1, 'long', 100.5, bounds, 1, 'МОЛОТ'))
      .toThrow(RangeError);
  });
});
