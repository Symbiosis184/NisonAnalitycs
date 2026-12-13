import { describe, expect, it } from 'vitest';
import {
  CONFIRMATION_REQUIRED_PATTERN_IDS,
  getConfirmationRuleById,
  PATTERN_CONFIRMATION_RULES,
} from '../../utils/confirmation_rules';
import { PATTERN_CLASSIFICATION } from '../../utils/pattern_classification';
import { CANONICAL_PATTERN_NAMES, getPatternId, requiresPriceConfirmation } from '../../utils/pattern_ids';

describe('единый реестр ценовых подтверждений', () => {
  it('список ID полностью выводится из behavior-реестра', () => {
    expect(new Set(CONFIRMATION_REQUIRED_PATTERN_IDS)).toEqual(new Set(Object.keys(PATTERN_CONFIRMATION_RULES)));
    expect(CONFIRMATION_REQUIRED_PATTERN_IDS).toHaveLength(15);
  });

  it('каждое специальное правило имеет источник, описание и книжный срок', () => {
    for (const id of CONFIRMATION_REQUIRED_PATTERN_IDS) {
      const rule = getConfirmationRuleById(id);
      expect(rule.kind).not.toBe('self');
      expect(rule.source.length).toBeGreaterThan(0);
      expect(rule.description.length).toBeGreaterThan(0);
      expect(rule.waitCandles === null || rule.waitCandles > 0).toBe(true);
      expect(requiresPriceConfirmationByCanonicalId(id)).toBe(true);
      expect(PATTERN_CLASSIFICATION[id].confirmation).not.toBe('The formation completes on its own last closed candle.');
    }
  });

  it('все остальные канонические модели не получают универсальное подтверждение', () => {
    for (const [name, id] of CANONICAL_PATTERN_NAMES) {
      const expected = CONFIRMATION_REQUIRED_PATTERN_IDS.includes(id);
      expect(requiresPriceConfirmation(name)).toBe(expected);
      expect(getPatternId(name)).toBe(id);
      if (!expected) expect(getConfirmationRuleById(id).kind).toBe('self');
    }
  });

  it('сроки заданы только там, где они формализованы', () => {
    expect(getConfirmationRuleById('DOJI_STAR_TOP').waitCandles).toBe(2);
    expect(getConfirmationRuleById('DOJI_STAR_BOTTOM').waitCandles).toBe(2);
    expect(getConfirmationRuleById('INVERTED_HAMMER').waitCandles).toBe(1);
    expect(getConfirmationRuleById('THREE_WINDOWS_UP').waitCandles).toBeNull();
    expect(getConfirmationRuleById('THRUSTING').waitCandles).toBeNull();
  });
});

function requiresPriceConfirmationByCanonicalId(id: typeof CONFIRMATION_REQUIRED_PATTERN_IDS[number]): boolean {
  const pair = CANONICAL_PATTERN_NAMES.find(([, candidateId]) => candidateId === id);
  return pair !== undefined && requiresPriceConfirmation(pair[0]);
}
