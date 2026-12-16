/**
 * The two charts of the stats page as inline SVG. Everything is drawn here,
 * including the text of the tooltips and the legends. Each bar carries its
 * tooltip in an SVG <title>, which browsers show on hover without JavaScript;
 * with JavaScript, the small script at the end of the page moves the text
 * into a styled tooltip (see stats-page.ts).
 */

import { escapeHtml, formatAbbreviated, formatNumber } from './html.js';
import {
  addCountersByKey,
  DayCounters,
  DaysByOtherDimension,
  GroupDays,
  Grouping,
  sumCounters,
} from './stats.js';
import { TOKEN_MEASURES, measureCounters, TokenMeasure } from './token-measures.js';

const CHART_WIDTH = 960;

/** Groups (clients or models) beyond this many are lumped together as "other" in the charts. */
const NAMED_GROUP_LIMIT = 8;

const OTHER_GROUP_NAME = 'other';

/**
 * Colours for the eight largest groups, in rank order, and for the group of
 * the rest. They are assigned by rank rather than by name so that the same
 * colour never means a different entry in the two charts; an entry keeps its
 * colour across visits only as long as it keeps its rank.
 */
const GROUP_COLOURS = [
  '#4e79a7',
  '#f28e2b',
  '#e15759',
  '#76b7b2',
  '#59a14f',
  '#edc948',
  '#b07aa1',
  '#9c755f',
];
/**
 * The "other" group is hatched rather than given a flat colour. Every grey
 * shade is reserved for the token types of the per-group chart, and every
 * saturated colour is a named entry, so a flat fill here would read as one
 * or the other in the chart below. The hatch is defined twice, once as an
 * SVG pattern for the bars and once as a CSS background for the legend swatch,
 * because SVG fills cannot take CSS gradients.
 */
const OTHER_GROUP_FILL = 'url(#other-hatch)';
const OTHER_GROUP_SWATCH = 'repeating-linear-gradient(45deg, #999 0 2px, #fff 2px 6px)';
const OTHER_GROUP_HATCH_PATTERN = `<defs><pattern id="other-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#999" stroke-width="2"/></pattern></defs>`;

/**
 * One colour per token type, in the segment order of the weighted measure.
 * Four shades of one neutral, dark to light, so that no token type can be
 * mistaken for a group colour: groups are always drawn in saturated colours
 * or hatched, never in flat greys.
 */
const TOKEN_TYPE_COLOURS = ['#3b4252', '#727d8f', '#aab3bf', '#d5dbe2'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The most entries of the other dimension that a tooltip names before "+N more". */
const NAMED_MEMBER_LIMIT = 3;

/**
 * A client or model name as a tooltip may show it. The tooltip's text is
 * split into lines on line breaks and into label and value on tabs, so a
 * name that contained either would add rows or cells of its own; each of
 * those characters becomes one space here. Only the tooltip text is changed:
 * the stored name and every other place that shows it are left as they are.
 */
function tooltipName(name: string): string {
  return name.replace(/[\t\r\n]/g, ' ');
}

/** Separates the label of a tooltip line from its value. The script on the page splits each line on it to line the values up; the native tooltip shows it as whitespace. */
const LABEL_VALUE_SEPARATOR = '\t';

/** Minimum space between two neighbouring day labels. */
const LABEL_GAP = 8;

/**
 * An upper estimate of the width in pixels of `text` set in the chart's
 * 12px font. The server cannot measure glyphs, since the font is whatever
 * the browser picks for system-ui, so this errs on the wide side: at 12px a
 * digit, a lowercase letter or a space is about 7px wide at most, an
 * uppercase letter about 9px, and M and W about 11px. The date labels are
 * digits, short month names and spaces. Overestimating only makes the
 * chart label fewer days.
 */
function estimatedTextWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    width += /[MW]/.test(character) ? 11 : /[A-Z]/.test(character) ? 9 : 7;
  }
  return width;
}

/**
 * Identifies the "other" group in RankedGroup.key. A symbol rather than a
 * string, so that it cannot equal the key of a real entry however the client
 * or the upstream named it: an entry literally called "other" keeps its own
 * entry and colour, and is never merged into the group.
 */
export const OTHER_GROUP_KEY = Symbol('other');

/** One group's measure values over the selected range, in whatever grouping the charts show. */
export interface RankedGroup {
  /** The group's name, or OTHER_GROUP_KEY for the group of the smallest groups. */
  key: string | typeof OTHER_GROUP_KEY;
  name: string;
  /** Measure value per recorded UTC day in the range, unrounded. */
  valuesByDay: Map<string, number>;
  /** Total per segment over the range, in the measure's segment order, unrounded. */
  segmentTotals: number[];
  /** Total over the range, unrounded. */
  total: number;
  /**
   * Counters per recorded UTC day in the range, split by the entries of the
   * other dimension, for the tooltips. The days of the "other" group are
   * summed over its groups, so that one entry of the other dimension that
   * several of them share is listed once.
   */
  days: DaysByOtherDimension;
}

export interface LegendEntry {
  label: string;
  /** A CSS background, a flat colour or a repeating gradient for hatching. */
  swatch: string;
}

export function formatDay(day: string, includeYear = false): string {
  const monthAndDay = `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  return includeYear ? `${monthAndDay} ${day.slice(0, 4)}` : monthAndDay;
}

/** A UTC day with its weekday and year, as the tooltips spell it: "Wed 3 Dec 2026". */
export function formatFullDay(day: string): string {
  const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${formatDay(day, true)}`;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Measures each group's days in the range, largest total first. Ties are
 * broken by name so that the order, and with it the colour of each bar, does
 * not change between two visits over the same data. Groups that made
 * requests in the range but used no tokens of the selected kind are kept,
 * with a total of zero.
 */
export function rankGroups(groups: GroupDays[], measure: TokenMeasure): RankedGroup[] {
  const ranked = groups.map((group): RankedGroup => {
    const valuesByDay = new Map<string, number>();
    const segmentTotals = TOKEN_MEASURES[measure].segments.map(() => 0);
    for (const [day, byOtherDimension] of group.days) {
      const segments = measureCounters(measure, sumCounters(byOtherDimension.values()));
      segments.forEach((value, index) => {
        segmentTotals[index] += value;
      });
      valuesByDay.set(day, sum(segments));
    }
    return {
      key: group.name,
      name: group.name,
      valuesByDay,
      segmentTotals,
      total: sum(segmentTotals),
      days: group.days,
    };
  });
  return ranked.sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
}

/**
 * Keeps the eight largest groups and sums the rest into one group named
 * "other", which is always the last entry. The table below the charts still
 * lists every group separately.
 */
export function groupSmallestAsOther(ranked: RankedGroup[]): RankedGroup[] {
  if (ranked.length <= NAMED_GROUP_LIMIT) {
    return ranked;
  }
  const named = ranked.slice(0, NAMED_GROUP_LIMIT);
  const rest = ranked.slice(NAMED_GROUP_LIMIT);
  const valuesByDay = new Map<string, number>();
  for (const group of rest) {
    for (const [day, value] of group.valuesByDay) {
      valuesByDay.set(day, (valuesByDay.get(day) ?? 0) + value);
    }
  }
  const segmentTotals = named[0].segmentTotals.map((_, index) =>
    sum(rest.map((group) => group.segmentTotals[index]))
  );
  const days: DaysByOtherDimension = new Map();
  for (const group of rest) {
    for (const [day, byOtherDimension] of group.days) {
      const merged = days.get(day) ?? new Map<string, DayCounters>();
      addCountersByKey(merged, byOtherDimension);
      days.set(day, merged);
    }
  }
  return [
    ...named,
    {
      key: OTHER_GROUP_KEY,
      name: OTHER_GROUP_NAME,
      valuesByDay,
      segmentTotals,
      total: sum(segmentTotals),
      days,
    },
  ];
}

/** The SVG fill of a group at the given rank; see GROUP_COLOURS for how ranks are assigned. */
export function groupFill(group: RankedGroup, rank: number): string {
  return group.key === OTHER_GROUP_KEY ? OTHER_GROUP_FILL : GROUP_COLOURS[rank];
}

/** The legend swatch that matches groupFill. */
export function groupSwatch(group: RankedGroup, rank: number): string {
  return group.key === OTHER_GROUP_KEY ? OTHER_GROUP_SWATCH : GROUP_COLOURS[rank];
}

export function renderLegend(entries: LegendEntry[]): string {
  const items = entries.map(
    ({ label, swatch }) =>
      `<li><span class="swatch" style="background: ${swatch}"></span>${escapeHtml(label)}</li>`
  );
  return `<ul class="legend">\n${items.join('\n')}\n</ul>`;
}

/** The token types of the weighted measure, in the colours the per-group chart draws them. */
export function tokenTypeLegend(): string {
  return renderLegend(
    TOKEN_MEASURES.all.segments.map((segment, index) => ({
      label: segment.label,
      swatch: TOKEN_TYPE_COLOURS[index],
    }))
  );
}

/**
 * Axis ticks from zero up to the smallest round number that is at least the
 * maximum, in steps of 1, 2, 5 or 10 times a power of ten. The steps are
 * whole numbers even though weighted values are not, because an axis finer
 * than a token says nothing. The maximum is never below one, so a chart with
 * no usage still has a scale.
 */
function niceTicks(maximum: number): number[] {
  const roughStep = Math.max(1, maximum) / 4;
  const magnitude = Math.max(1, 10 ** Math.floor(Math.log10(roughStep)));
  const step = [1, 2, 5, 10]
    .map((multiplier) => multiplier * magnitude)
    .find((candidate) => maximum / candidate <= 4) as number;
  const tickCount = Math.ceil(Math.max(1, maximum) / step);
  return Array.from({ length: tickCount + 1 }, (_, index) => index * step);
}

/** Opens an SVG element with the accessible name and description every chart has. */
function openChart(height: number, id: string, title: string, description: string): string {
  return `<svg class="chart" viewBox="0 0 ${CHART_WIDTH} ${height}" role="img" aria-labelledby="${id}-title ${id}-description">
<title id="${id}-title">${escapeHtml(title)}</title>
<desc id="${id}-description">${escapeHtml(description)}</desc>`;
}

function renderYAxis(
  ticks: number[],
  plotLeft: number,
  plotWidth: number,
  y: (value: number) => number
): string {
  return ticks
    .map((tick) => {
      const tickY = y(tick);
      return `<line x1="${plotLeft}" x2="${plotLeft + plotWidth}" y1="${tickY}" y2="${tickY}" class="gridline"/>
<text x="${plotLeft - 8}" y="${tickY}" dy="0.32em" text-anchor="end">${formatAbbreviated(tick)}</text>`;
    })
    .join('\n');
}

/**
 * The entries of the other dimension that make up one bar, largest by the
 * selected measure first, with abbreviated values: the three largest by name,
 * then the count of the rest.
 */
function formatMembers(members: Map<string, DayCounters>, measure: TokenMeasure): string {
  const ranked = [...members]
    .map(([name, counters]) => ({ name, value: sum(measureCounters(measure, counters)) }))
    .sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : 1));
  const named = ranked
    .slice(0, NAMED_MEMBER_LIMIT)
    .map((member) => `${tooltipName(member.name)} ${formatAbbreviated(member.value)}`);
  const unnamed = ranked.length - named.length;
  return unnamed === 0 ? named.join(', ') : `${named.join(', ')}, +${unnamed} more`;
}

/**
 * The text of a bar's tooltip, one line per value. A line with a value holds
 * the label and the value either side of LABEL_VALUE_SEPARATOR. `members` is
 * null when the other dimension adds nothing: grouped by model with a client
 * filter, every group is made of that one client. `value` is the bar's
 * measure value and `shareOf` the total it is a share of: the day's or the
 * range's.
 */
function tooltipText(options: {
  heading: string;
  counters: DayCounters;
  measure: TokenMeasure;
  value: number;
  shareOf: number;
  shareOfLabel: string;
  members: Map<string, DayCounters> | null;
  memberLabel: string;
  /** A line to add at the end: the token type of a split segment. */
  lastLine?: string;
}): string {
  const { counters, measure } = options;
  const tab = LABEL_VALUE_SEPARATOR;
  const measureValue = `${TOKEN_MEASURES[measure].shortLabel}${tab}${formatAbbreviated(options.value)} (${Math.round(
    (options.value / options.shareOf) * 100
  )}% of the ${options.shareOfLabel})`;
  const lines = [
    tooltipName(options.heading),
    `Requests${tab}${formatNumber(counters.requests)}`,
    measureValue,
    `Input${tab}${formatNumber(counters.input_tokens)}`,
    `Output${tab}${formatNumber(counters.output_tokens)}`,
    `Cache write${tab}${formatNumber(counters.cache_creation_input_tokens)}`,
    `Cache read${tab}${formatNumber(counters.cache_read_input_tokens)}`,
  ];
  if (options.members !== null) {
    lines.push(`${options.memberLabel}: ${formatMembers(options.members, measure)}`);
  }
  if (options.lastLine !== undefined) {
    lines.push(options.lastLine);
  }
  return lines.join('\n');
}

function renderBar(
  x: number,
  y: number,
  width: number,
  height: number,
  colour: string,
  tooltip: string
): string {
  return `<rect class="bar" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="${colour}"><title>${escapeHtml(tooltip)}</title></rect>`;
}

/**
 * One vertical bar per UTC day in the range, stacked by group in rank order
 * (largest at the bottom), with days that have no usage left empty so that
 * gaps in usage stay visible.
 */
export function renderDailyChart(
  groups: RankedGroup[],
  days: string[],
  grouping: Grouping,
  measure: TokenMeasure,
  /** Whether the tooltips list the other dimension; see tooltipText. */
  showMembers: boolean
): string {
  const memberLabel = grouping === 'client' ? 'Models' : 'Clients';
  // Labels carry the year when the shown days lie in more than one calendar
  // year, since "3 Mar" would not say which March otherwise.
  const includeYear = days[0].slice(0, 4) !== days[days.length - 1].slice(0, 4);
  const dayText = (day: string): string => formatDay(day, includeYear);
  const labelWidth = Math.max(...days.map((day) => estimatedTextWidth(dayText(day))));
  // The right margin holds half of the widest label. The last label is
  // always drawn (see labelStride) and is centred on its day's slot, so with
  // less margin it would run past the edge of the SVG and be cut off.
  const margin = {
    top: 24,
    right: Math.max(12, Math.ceil(labelWidth / 2) + 4),
    bottom: 36,
    left: 56,
  };
  const height = 320;
  const plotWidth = CHART_WIDTH - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;

  const dayTotals = days.map((day) => sum(groups.map((group) => group.valuesByDay.get(day) ?? 0)));
  const ticks = niceTicks(Math.max(0, ...dayTotals));
  const scaleTop = ticks[ticks.length - 1];
  const y = (value: number): number => margin.top + plotHeight * (1 - value / scaleTop);

  const slotWidth = plotWidth / days.length;
  const barWidth = slotWidth * 0.75;

  const bars = days
    .map((day, dayIndex) => {
      const x = margin.left + dayIndex * slotWidth + (slotWidth - barWidth) / 2;
      let stackedSoFar = 0;
      return groups
        .map((group, groupIndex) => {
          const value = group.valuesByDay.get(day) ?? 0;
          const bottom = stackedSoFar;
          stackedSoFar += value;
          if (value === 0) {
            return '';
          }
          // A value above zero means the day is recorded for the group.
          const dayMembers = group.days.get(day) as Map<string, DayCounters>;
          return renderBar(
            x,
            y(bottom + value),
            barWidth,
            y(bottom) - y(bottom + value),
            groupFill(group, groupIndex),
            tooltipText({
              heading: `${formatFullDay(day)} · ${group.name}`,
              counters: sumCounters(dayMembers.values()),
              measure,
              value,
              shareOf: dayTotals[dayIndex],
              shareOfLabel: 'day',
              members: showMembers ? dayMembers : null,
              memberLabel,
            })
          );
        })
        .join('\n');
    })
    .join('\n');

  // Labelling every day would overlap the labels on the longer ranges, so
  // every n-th day is labelled, counting back from today so that it is always
  // one of them. The stride is the smallest that leaves a gap of at least
  // LABEL_GAP between the widest labels, which are centred on their days'
  // slots.
  const labelStride = Math.max(1, Math.ceil((labelWidth + LABEL_GAP) / slotWidth));
  const otherHatch = groups.some((group) => group.key === OTHER_GROUP_KEY)
    ? OTHER_GROUP_HATCH_PATTERN
    : '';
  const dayLabels = days
    .map((day, dayIndex) => {
      if ((days.length - 1 - dayIndex) % labelStride !== 0) {
        return '';
      }
      const x = margin.left + dayIndex * slotWidth + slotWidth / 2;
      return `<text x="${x.toFixed(2)}" y="${height - margin.bottom + 20}" text-anchor="middle">${dayText(day)}</text>`;
    })
    .filter((label) => label !== '')
    .join('\n');

  return `${openChart(
    height,
    'daily-usage',
    'Usage per day',
    `Stacked bars, one per day, split by ${grouping}.`
  )}
${otherHatch}
${renderYAxis(ticks, margin.left, plotWidth, y)}
<line x1="${margin.left}" x2="${margin.left + plotWidth}" y1="${margin.top + plotHeight}" y2="${margin.top + plotHeight}" class="axis"/>
${bars}
${dayLabels}
</svg>`;
}

/**
 * One horizontal bar per group, largest first.
 *
 * The name sits in a label column of a fixed width that fits about twenty
 * characters. It is an HTML div inside a foreignObject rather than an SVG
 * text element, so that the browser measures the real glyphs: a name that
 * fits is right-aligned against the bars, and a longer one is cut with an
 * ellipsis at its end, the same way the browser truncates any other text. SVG
 * text cannot do that, because the server cannot know how wide the browser
 * will draw a string. The full name is in the tooltip of every bar and in
 * the table.
 */
export function renderGroupChart(
  groups: RankedGroup[],
  measure: TokenMeasure,
  grouping: Grouping,
  /** Whether the tooltips list the other dimension; see tooltipText. */
  showMembers: boolean
): string {
  const rangeTotal = sum(groups.map((group) => group.total));
  const rowHeight = 30;
  const barHeight = 20;
  const labelWidth = 180;
  const valueLabelWidth = 80;
  const plotWidth = CHART_WIDTH - labelWidth - valueLabelWidth;
  const height = groups.length * rowHeight + 16;
  const maximum = Math.max(1, ...groups.map((group) => group.total));
  const widthOf = (value: number): number => (plotWidth * value) / maximum;
  const split = TOKEN_MEASURES[measure].splitByTokenType;
  const memberLabel = grouping === 'client' ? 'Models' : 'Clients';

  const rows = groups
    .map((group, index) => {
      // The range total of each entry of the other dimension, summed over the
      // days in which it was recorded.
      const groupMembers = new Map<string, DayCounters>();
      const groupTotal = sumCounters(
        [...group.days.values()].map((byOtherDimension) => sumCounters(byOtherDimension.values()))
      );
      for (const byOtherDimension of group.days.values()) {
        addCountersByKey(groupMembers, byOtherDimension);
      }
      const rowTop = 8 + index * rowHeight;
      const barTop = rowTop + (rowHeight - barHeight) / 2;
      const label = `<foreignObject class="group-label" x="0" y="${rowTop}" width="${labelWidth - 12}" height="${rowHeight}"><div xmlns="http://www.w3.org/1999/xhtml" style="line-height: ${rowHeight}px">${escapeHtml(group.name)}</div></foreignObject>`;
      const parts = split ? group.segmentTotals : [group.total];
      let stackedSoFar = 0;
      const bars = parts
        .map((part, partIndex) => {
          const start = stackedSoFar;
          stackedSoFar += part;
          if (part === 0) {
            return '';
          }
          const colour = split ? TOKEN_TYPE_COLOURS[partIndex] : groupFill(group, 0);
          return renderBar(
            labelWidth + widthOf(start),
            barTop,
            widthOf(part),
            barHeight,
            colour,
            tooltipText({
              heading: group.name,
              counters: groupTotal,
              measure,
              value: group.total,
              shareOf: rangeTotal,
              shareOfLabel: 'range',
              members: showMembers ? groupMembers : null,
              memberLabel: memberLabel,
              lastLine: split
                ? `${TOKEN_MEASURES.all.segments[partIndex].label}: ${formatNumber(part)} of ${formatNumber(group.total)}`
                : undefined,
            })
          );
        })
        .filter((bar) => bar !== '')
        .join('\n');
      const valueLabel = `<text x="${(labelWidth + widthOf(group.total) + 6).toFixed(2)}" y="${rowTop + rowHeight / 2}" dy="0.32em">${formatAbbreviated(group.total)}</text>`;
      return `${label}\n${bars}\n${valueLabel}`;
    })
    .join('\n');

  return `${openChart(
    height,
    'group-usage',
    `Usage per ${grouping}`,
    `One horizontal bar per ${grouping}, largest first.`
  )}
${rows}
</svg>`;
}
