// Строгие типы отчёта анализа — единый контракт между движками (utils/*),
// API-слоем (api/client.ts) и UI (pages/*, components/*).
// Поля соответствуют реальным источникам данных: PatternResult, Signal, Zone.

import type { PatternId, PatternOrigin } from '../utils/pattern_ids';
import type { SpecificationVerification } from '../utils/pattern_classification';
import type { TradingScenario } from '../utils/signal_generator';
import type { CostModel } from '../utils/costs';

export type RuleOrigin = 'BOOK_RULE' | 'PROJECT_HEURISTIC' | 'EXPERIMENTAL';

/** Свеча в сериализованном виде (то, что уходит в UI/чарт) */
export interface CandleDTO {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Окно (гл. 7 Нисона): разрыв между диапазонами соседних свечей. */
export interface GapDTO {
  /** openTime (мс) бара, который ОТКРЫЛ гэп */
  time: number;
  /** close предыдущего бара */
  prevClose: number;
  /** Историческое поле совместимости: верхняя граница окна, равная top. */
  open: number;
  /** верхняя граница зоны гэпа */
  top: number;
  /** нижняя граница зоны гэпа */
  bottom: number;
  direction: 'up' | 'down';
  /** Ширина разрыва в процентах от его нижней границы bottom. */
  pct: number;
  /** true — последующий диапазон ещё не достиг дальней границы окна. */
  unfilled: boolean;
  /** Окно заполнено: для up low ≤ bottom, для down high ≥ top. */
  filled: boolean;
  /** Закрытие прошло за дальнюю границу: для up close < bottom, для down close > top. */
  broken: boolean;
}

/** Тип паттерна для UI (маппинг русской классификации Нисона) */
export type PatternDirection = 'bullish' | 'bearish' | 'neutral';

/** Найденная свечная формация (из PatternDetector / detectPatterns) */
export interface PatternDTO {
  name: string;
  /** Стабильный ID и происхождение не меняют направление книжной модели. */
  patternId?: PatternId;
  origin?: PatternOrigin;
  verification?: SpecificationVerification;
  ruleOrigin?: RuleOrigin;
  type: PatternDirection;
  candleIndex: number;
  confirmed: boolean;
  status?: 'pending' | 'confirmed' | 'cancelled';
  /** Направленная стрелка доступна после книжного завершения/подтверждения модели. */
  priceConfirmed?: boolean;
  /** Направление стрелки; у нейтральных моделей отсутствует. */
  priceDirection?: 'bullish' | 'bearish';
  /** Краткое «повествование» по методологии книги */
  story: string;
  /**
   * openTime (мс) бара, закрытие которого подтвердило формацию (по Нисону).
   * null — если подтверждения ещё нет (pending).
   */
  confirmedTime?: number | null;
  /** Абсолютный индекс фактического бара подтверждения; null у pending. */
  confirmationIndex?: number | null;
}

/** Независимый книжный источник поддержки/сопротивления. */
export interface ZoneDTO {
  /** Середина фактического диапазона — только для позиционирования на графике. */
  level: number;
  low: number;
  high: number;
  source: 'swing' | 'polarity' | 'long-body' | 'window' | 'doji' | 'pattern';
  sourceLabel: string;
  initialRole: 'support' | 'resistance';
  role: 'support' | 'resistance';
  formedAt: number;
  availableAt: number;
  brokenAt: number | null;
  /** Фактические последующие неуспешные проверки, без перевода в балл силы. */
  touches: number;
  lastTouch?: number;
}

/** Зоны S/R на одном временнóм масштабе (мульти-ТФ анализ, getMultiTimeframeZones) */
export interface MultiTFZonesDTO {
  timeframe: string;
  price: number;
  support: ZoneDTO[];
  resistance: ZoneDTO[];
}

export interface NisonCoreLayerDTO {
  layer: 'A';
  patterns: PatternDTO[];
  support: ZoneDTO[];
  resistance: ZoneDTO[];
  gaps: GapDTO[];
}

/** Дополнительный контекст; не изменяет книжные направления и lifecycle. */
export interface MarketAnalysisLayerDTO {
  layer: 'B';
  sma10: number | null;
  sma65: number | null;
  lastClosedVolume: number | null;
}

/** Исследовательские решения; не являются книжными командами Нисона. */
export interface TradingDecisionLayerDTO {
  layer: 'C';
  scenarios: TradingScenario[];
  costs: CostModel;
  entryAssumption: 'CONFIRMATION_CLOSE_RESEARCH';
}

export interface AnalysisLayersDTO {
  A: NisonCoreLayerDTO;
  B: MarketAnalysisLayerDTO;
  C: TradingDecisionLayerDTO;
}

/** Верхнеуровневые поля сохранены для совместимости; layers разделяют A/B/C. */
export interface AnalysisReport {
  symbol: string;
  timeframe: string;
  price: number;
  change_24h: number;
  candles: CandleDTO[];
  patterns: PatternDTO[];
  support: ZoneDTO[];
  resistance: ZoneDTO[];
  /** Окна существуют только на рынках с торговыми сессиями. */
  gaps: GapDTO[];
  /** Книжные простые средние; null, если закрытой истории недостаточно. */
  sma10: number | null;
  sma65: number | null;
  layers: AnalysisLayersDTO;
  generated: number;
}

/** Карточка инструмента для обзора рынка (Dashboard). */
export interface MarketOverviewItem {
  symbol: string;
  price: number;
  change_24h: number;
  patterns: Array<Pick<PatternDTO, 'name' | 'type' | 'confirmed' | 'confirmedTime' | 'priceDirection'>>;
  support: ZoneDTO[];
  resistance: ZoneDTO[];
  volume: number;
}
