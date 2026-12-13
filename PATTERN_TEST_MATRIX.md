# Матрица тестирования моделей

Дата среза: 2026-12-13.

## Обязательный OHLC-контракт

Файл `src/__tests__/unit/pattern_ohlc_matrix.test.ts` содержит явную пару фикстур для каждого активного ID:

1. положительный OHLC-пример должен вернуть `found=true`, фактический `formationSize>0` и именно ожидаемый PatternId;
2. близкий отрицательный пример не должен вернуть этот PatternId — он может законно образовать другую модель, например обычную дожи вместо дожи-стрекозы;
3. отдельный тест сравнивает ключи матрицы со всеми активными ID реестра, поэтому пропуск нового активного ID ломает тест;
4. тесты детектора не заменяют отдельные проверки lifecycle, confirmationIndex, no-lookahead, зон, окон и Beyond Candlesticks.

| PatternId | Происхождение | Активен | Положительный OHLC | Отрицательный OHLC | Основной файл | Verification |
|---|---|---|---|---|---|---|
| HAMMER | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| IMPERFECT_HAMMER | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | UNVERIFIED |
| INVERTED_HAMMER | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| HANGING_MAN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SHOOTING_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BULLISH_ENGULFING | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BEARISH_ENGULFING | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| COLLAPSING_DOJI_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| GAPPING_DOJI_UP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| GAPPING_DOJI_DOWN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TWO_BLACK_GAPPING | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_WINDOWS_UP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_WINDOWS_DOWN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DUMPLING_TOP | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| FRY_PAN_BOTTOM | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| RECORD_SESSION_HIGHS | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| RECORD_SESSION_LOWS | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DOJI_STAR_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DOJI_STAR_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TRI_STAR_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TRI_STAR_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| UNIQUE_THREE_RIVER_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| INVERTED_THREE_BUDDHA | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| THREE_BUDDHA_TOP | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| MORNING_DOJI_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| EVENING_DOJI_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| MORNING_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| EVENING_STAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_IDENTICAL_CROWS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_WHITE_SOLDIERS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_BLACK_CROWS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TWO_CROWS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DRAGONFLY_DOJI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| GRAVESTONE_DOJI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| RICKSHAW_MAN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| LONG_LEGGED_DOJI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DOJI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| HIGH_WAVE | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SPRING | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| UPTHRUST | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TOWER_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TOWER_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THREE_MOUNTAINS | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| THREE_RIVERS | BOOK_UNFORMALIZED | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | UNVERIFIED |
| BULL_HARAMI_CROSS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BEAR_HARAMI_CROSS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BULL_HARAMI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BEAR_HARAMI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TWEEZER_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TWEEZER_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DARK_CLOUD_COVER | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| PIERCING_PATTERN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BELT_HOLD_BULL | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| BELT_HOLD_BEAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| COUNTERATTACK_BULL | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| COUNTERATTACK_BEAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SEPARATING_LINE_BULL | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SEPARATING_LINE_BEAR | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| ON_NECK | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| IN_NECK | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THRUSTING_BULL | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| THRUSTING | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| DOUBLE_THRUSTING_BULL | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SIDE_BY_SIDE_GAP_DOWN | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| SIDE_BY_SIDE_GAP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| RISE_THREE_METHODS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| FALL_THREE_METHODS | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TATAMI | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| LADDER_BOTTOM | PROJECT_ADAPTATION | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| ABANDONED_BABY_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| ABANDONED_BABY_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TASUKI_UP_GAP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| TASUKI_DOWN_GAP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| GAPPING_PLAY_HIGH | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| GAPPING_PLAY_LOW | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| CONSOLIDATION_BREAKOUT_BULL | PROJECT_ADAPTATION | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| CONSOLIDATION_BREAKOUT_BEAR | PROJECT_ADAPTATION | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| KEY_REVERSAL_BULL | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| KEY_REVERSAL_BEAR | BOOK_TECHNIQUE | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| LAST_ENGULFING_BOTTOM | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| LAST_ENGULFING_TOP | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| VOL_SPIN_ACCUMULATION | PROJECT_ADAPTATION | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| VOL_SPIN_DISTRIBUTION | PROJECT_ADAPTATION | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| LEVEL_TEST_BULL | PROJECT_CONTEXT | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| LEVEL_TEST_BEAR | PROJECT_CONTEXT | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| TREND_PULLBACK_WHITE | PROJECT_CONTEXT | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| TREND_PULLBACK_BLACK | PROJECT_CONTEXT | Нет | N/A — не сканируется | N/A — не сканируется | Реестр/классификация; OHLC не применим | PARTIAL |
| ADVANCE_BLOCK | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |
| STALLED | BOOK_PATTERN | Да | PASS | PASS | `pattern_ohlc_matrix.test.ts` | PARTIAL |

## Дополнительные обязательные наборы

| Область | Файлы | Что проверяется |
|---|---|---|
| Классификация и направления | `nison_canon_fixes.test.tsx`, `pattern_classification.test.ts` | Все 89 ID, stable names, long/short/neutral, unknown→null |
| Контекст и геометрия | `nison_geometry_context.test.ts`, `nison_audit_regressions.test.ts` | Закрытые price legs, без будущих пивотов, фактические границы |
| Подтверждения | `nison_confirmation_classes.test.ts`, `nison_lifecycle.test.ts`, `signal_lifecycle.test.ts` | 15 специальных правил, PENDING/CONFIRMED/INVALIDATED/EXPIRED |
| S/R и окна | `nison_zones_windows.test.ts`, `gap_crypto.test.ts` | Доступность, touches, close-break, полярность, независимые истории окон |
| Beyond Candlesticks | `beyond_candlesticks.test.ts`, `beyond_renko_stability.test.tsx` | Таблицы 6.1/7.1/8.1, prefix-инварианты, decimal tolerance |
| Слой C | `trading_decision.test.ts`, `backtest_validation.test.ts` | Полная история, confirmation-close, stop-first, gaps, costs, walk-forward/OOS-атрибуция |
| Маркеры и UI | `chart_tooltip.test.ts`, `trading_decision_panel.test.tsx`, `analysis_layers.test.ts` | Confirmation bar, разделение направлений, видимый диапазон, полный журнал A/B/C |

Фактические имена некоторых legacy-файлов могут отличаться от сокращений в первой колонке; канонический полный список запускается командой `npm test`. Численный итог финального прогона зафиксирован в `AUDIT_BASELINE.md`.

## Что матрица не доказывает

Она не калибрует вероятность прибыли, не доказывает статистическое преимущество и не повышает PARTIAL/UNVERIFIED до VERIFIED. Для VERIFIED нужны явные ссылки на первоисточник по геометрии, контексту, подтверждению и инвалидации плюс проверка этих правил, а не только один положительный пример.
