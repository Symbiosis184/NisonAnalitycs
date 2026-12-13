import type { RuleOrigin } from '../api/types';
import {
  getPatternClassification,
  type PatternClassification,
} from './pattern_classification';
import {
  getPatternId,
  getPatternOrigin,
  type PatternId,
  type PatternOrigin,
} from './pattern_ids';

export interface PatternPresentation {
  id: PatternId;
  origin: PatternOrigin;
  ruleOrigin: RuleOrigin;
  classification: PatternClassification;
}

/**
 * Непрерывный аналог оконной книжной формации не выдаётся за буквальное
 * правило книги. Verification остаётся независимым статусом доказательности.
 */
export function getPatternPresentation(name: string): PatternPresentation | null {
  const id = getPatternId(name);
  if (!id) return null;
  const origin = getPatternOrigin(id);
  const continuousAnalog = name.includes('НЕПРЕРЫВНЫЙ АНАЛОГ');
  return {
    id,
    origin,
    ruleOrigin: origin === 'PROJECT_ADAPTATION' || origin === 'PROJECT_CONTEXT' || continuousAnalog
      ? 'PROJECT_HEURISTIC'
      : 'BOOK_RULE',
    classification: getPatternClassification(id),
  };
}
