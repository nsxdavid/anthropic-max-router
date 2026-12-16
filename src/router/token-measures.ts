/**
 * The ways the charts on the stats page can count tokens.
 */

import { DayCounters } from './stats.js';

/** The four token fields of a day's counters, leaving out the request count. */
export type TokenField = Exclude<keyof DayCounters, 'requests'>;

/**
 * Price-proportional weights for the "all" measure. They are the price ratios
 * of Claude Opus 5.5 (USD per million tokens: input 4, 5-minute cache write 5,
 * cache read 0.20, output 20), so that one weighted token costs roughly the
 * same whatever kind it is and the measures are comparable. Older models
 * charge a cache read at a tenth of the input price rather than a twentieth,
 * and a cache write with a one-hour time to live costs twice the base input
 * price, where the five-minute write costs 1.25 times it. The weights are the
 * same for every model, and the cache time to live is not recorded, so the
 * router cannot correct for either, and a weighted total is an estimate of
 * where the money goes rather than an exact figure.
 */
export const WEIGHTS: Record<TokenField, number> = {
  input_tokens: 1,
  cache_creation_input_tokens: 1.25,
  cache_read_input_tokens: 0.05,
  output_tokens: 5,
};

/** One coloured part of a bar: a labelled sum of token fields, each weighted. */
export interface TokenSegment {
  label: string;
  weightedFields: [TokenField, number][];
}

export type TokenMeasure = 'all' | 'uncached' | 'cached' | 'output';

export interface TokenMeasureDefinition {
  label: string;
  /** A short name for the bar tooltips, where the full label of the dropdown is too long. */
  shortLabel: string;
  segments: TokenSegment[];
  /**
   * Whether the per-client chart shows the segments of a bar separately. Only
   * the weighted measure mixes token kinds that differ in price, so it is the
   * only one where the split says anything.
   */
  splitByTokenType: boolean;
}

export const TOKEN_MEASURES: Record<TokenMeasure, TokenMeasureDefinition> = {
  all: {
    label: 'All, weighted by price',
    shortLabel: 'Weighted tokens',
    splitByTokenType: true,
    segments: [
      { label: 'Input', weightedFields: [['input_tokens', WEIGHTS.input_tokens]] },
      {
        label: 'Cache write',
        weightedFields: [['cache_creation_input_tokens', WEIGHTS.cache_creation_input_tokens]],
      },
      {
        label: 'Cache read',
        weightedFields: [['cache_read_input_tokens', WEIGHTS.cache_read_input_tokens]],
      },
      { label: 'Output', weightedFields: [['output_tokens', WEIGHTS.output_tokens]] },
    ],
  },
  uncached: {
    label: 'Uncached input (input and cache write)',
    shortLabel: 'Uncached input',
    splitByTokenType: false,
    // Anthropic reports the three input fields as disjoint counts, so a
    // token that was written to the cache this turn is not also counted as
    // input, and adding the two counts no token twice.
    segments: [
      {
        label: 'Uncached input',
        weightedFields: [
          ['input_tokens', 1],
          ['cache_creation_input_tokens', 1],
        ],
      },
    ],
  },
  cached: {
    label: 'Cache read',
    shortLabel: 'Cached input',
    splitByTokenType: false,
    segments: [{ label: 'Cache read', weightedFields: [['cache_read_input_tokens', 1]] }],
  },
  output: {
    label: 'Output',
    shortLabel: 'Output tokens',
    splitByTokenType: false,
    segments: [{ label: 'Output', weightedFields: [['output_tokens', 1]] }],
  },
};

/**
 * Measures one day's counters, returning one number per segment of the
 * measure.
 */
export function measureCounters(measure: TokenMeasure, counters: DayCounters): number[] {
  return TOKEN_MEASURES[measure].segments.map((segment) =>
    segment.weightedFields.reduce((sum, [field, weight]) => sum + counters[field] * weight, 0)
  );
}
