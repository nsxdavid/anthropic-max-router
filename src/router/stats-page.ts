/**
 * The /stats page: a filter form, two charts and a table of usage grouped by
 * client or by model, all rendered on the server, so that it works from a
 * browser's address bar with nothing but HTTP Basic auth. The only JavaScript
 * is one inline script that replaces the native tooltips of the chart bars
 * with styled ones (see TOOLTIP_SCRIPT); without it the page still works.
 * The rules it shares with the other pages of the router are in
 * BASE_PAGE_STYLE (html.ts); the rules below its placeholder are this page's
 * own.
 */

import { DayCounters, GroupDays, Grouping } from './stats.js';
import { BASE_PAGE_STYLE, escapeHtml, formatNumber } from './html.js';
import { TOKEN_MEASURES, TokenMeasure } from './token-measures.js';
import {
  formatDay,
  groupSmallestAsOther,
  groupSwatch,
  rankGroups,
  renderDailyChart,
  renderGroupChart,
  renderLegend,
  tokenTypeLegend,
} from './stats-charts.js';

const ONE_DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The offered ranges, as they are named in the query string. A number is that many UTC days, today included. */
export const DAY_RANGES = ['today', 7, 30, 90, 'all'] as const;
export type DayRange = (typeof DAY_RANGES)[number];

const RANGE_LABELS: Record<DayRange, string> = {
  today: 'Today',
  7: 'Last 7 days',
  30: 'Last 30 days',
  90: 'Last 90 days',
  all: 'All time',
};

/**
 * The first UTC day of a range, today included, or null for all time. `now`
 * is passed in rather than read from the clock so that one page render can
 * use the same instant for everything it shows; a request that straddles UTC
 * midnight would otherwise label one range and count another.
 */
export function firstDayOfRange(range: DayRange, now: Date): string | null {
  if (range === 'all') {
    return null;
  }
  const days = range === 'today' ? 1 : range;
  return new Date(now.getTime() - (days - 1) * ONE_DAY_IN_MILLISECONDS).toISOString().slice(0, 10);
}

export const TOKEN_MEASURES_ORDER: TokenMeasure[] = ['all', 'uncached', 'cached', 'output'];

/**
 * The form value of "every client". Client names are the values of all the
 * other options of the Client dropdown, so this one must be a string that is
 * never a client name. The empty string is one: the key middleware records
 * an empty client name as "unknown", so no stats are ever stored under "".
 */
export const ALL_CLIENTS = '';

export interface StatsFilters {
  range: DayRange;
  tokens: TokenMeasure;
  group: Grouping;
  /** A recorded client name, or null for every client. */
  client: string | null;
}

const DEFAULT_FILTERS: StatsFilters = { range: 30, tokens: 'all', group: 'client', client: null };

/**
 * Reads the four filter values from the query string of a GET form. A value
 * that is absent takes its default, which is what a visit to the bare /stats
 * sends. A value that is present but is not one of the offered options makes
 * the whole result null, so that the route can answer 400 instead of quietly
 * showing something the visitor did not ask for. Express parses repeated or
 * bracketed parameters into arrays and objects, so anything that is not a
 * string is rejected the same way. `clientNames` are the recorded client
 * names; a client parameter that is not one of them is rejected, since a page
 * filtered to an unknown client would show nothing and look like an outage.
 */
export function parseStatsFilters(
  query: Record<string, unknown>,
  clientNames: readonly string[]
): StatsFilters | null {
  if (Object.values(query).some((value) => typeof value !== 'string')) {
    return null;
  }
  const value = query as Record<string, string | undefined>;

  const range = value.range === undefined ? DEFAULT_FILTERS.range : value.range;
  if (!DAY_RANGES.some((offered) => String(offered) === String(range))) {
    return null;
  }
  const tokens = value.tokens ?? DEFAULT_FILTERS.tokens;
  if (!TOKEN_MEASURES_ORDER.includes(tokens as TokenMeasure)) {
    return null;
  }
  const group = value.group ?? DEFAULT_FILTERS.group;
  if (group !== 'client' && group !== 'model') {
    return null;
  }
  const client = value.client ?? ALL_CLIENTS;
  if (client !== ALL_CLIENTS && !clientNames.includes(client)) {
    return null;
  }
  return {
    range: range as DayRange,
    tokens: tokens as TokenMeasure,
    group,
    client: client === ALL_CLIENTS ? null : client,
  };
}

/**
 * Returns the password from an HTTP Basic Authorization header, or null when
 * the header is missing, is not the Basic scheme, or does not decode to
 * "user:password". The username is ignored by the caller, so the split is at
 * the first colon and the password may itself contain colons.
 */
export function extractBasicAuthPassword(authorization: string | undefined): string | null {
  if (authorization === undefined || !/^Basic /i.test(authorization)) {
    return null;
  }
  const userAndPassword = Buffer.from(authorization.slice(6), 'base64').toString('utf-8');
  const separatorIndex = userAndPassword.indexOf(':');
  if (separatorIndex === -1) {
    return null;
  }
  return userAndPassword.slice(separatorIndex + 1);
}

function renderFilterSelect(
  name: string,
  label: string,
  options: { value: string; label: string }[],
  selected: string
): string {
  // The value is escaped as well as the label, because the Client dropdown
  // puts client names, which are chosen by whoever holds the client key, in
  // both.
  const optionTags = options
    .map(
      (option) =>
        `<option value="${escapeHtml(option.value)}"${option.value === selected ? ' selected' : ''}>${escapeHtml(option.label)}</option>`
    )
    .join('');
  return `<label>${label}<select id="${name}" name="${name}">${optionTags}</select></label>`;
}

function renderForm(filters: StatsFilters, clientNames: string[]): string {
  return `<form method="get" action="/stats">
${renderFilterSelect(
  'range',
  'Range',
  DAY_RANGES.map((range) => ({ value: String(range), label: RANGE_LABELS[range] })),
  String(filters.range)
)}
${renderFilterSelect(
  'tokens',
  'Tokens',
  TOKEN_MEASURES_ORDER.map((measure) => ({ value: measure, label: TOKEN_MEASURES[measure].label })),
  filters.tokens
)}
${renderFilterSelect(
  'group',
  'Group by',
  [
    { value: 'client', label: 'Client' },
    { value: 'model', label: 'Model' },
  ],
  filters.group
)}
${renderFilterSelect(
  'client',
  'Client',
  [
    { value: ALL_CLIENTS, label: 'All clients' },
    ...clientNames.map((clientName) => ({ value: clientName, label: clientName })),
  ],
  filters.client ?? ALL_CLIENTS
)}
<button type="submit">Show</button>
</form>`;
}

const METRICS: { label: string; field: keyof DayCounters }[] = [
  { label: 'Requests', field: 'requests' },
  { label: 'Input', field: 'input_tokens' },
  { label: 'Output', field: 'output_tokens' },
  { label: 'Cache write', field: 'cache_creation_input_tokens' },
  { label: 'Cache read', field: 'cache_read_input_tokens' },
];

function renderRow(group: GroupDays): string {
  const cells = METRICS.map((metric) => `<td>${formatNumber(group.total[metric.field])}</td>`).join(
    ''
  );
  return `
    <tr>
      <th scope="row">${escapeHtml(group.name)}</th>
      ${cells}
    </tr>`;
}

function renderTable(groups: GroupDays[], filters: StatsFilters): string {
  const rows =
    groups.length === 0
      ? `<tr><td colspan="${1 + METRICS.length}">No usage in this range.</td></tr>`
      : groups.map(renderRow).join('');
  const header = METRICS.map((metric) => `<th scope="col">${metric.label}</th>`).join('');
  return `<table>
<thead><tr><th scope="col">${filters.group === 'client' ? 'Client' : 'Model'}</th>${header}</tr></thead>
<tbody>${rows}
</tbody>
</table>`;
}

/**
 * Renders the whole page for the usage of one selection and the filters that
 * selected it. The first and last day are printed because "last 7 days" is
 * ambiguous on its own: the ranges are UTC days with today included, which
 * may differ from the reader's local date. `usage` must have been computed
 * for the same instant as `now`.
 */
export function renderStatsPage(
  usage: GroupDays[],
  filters: StatsFilters,
  now: Date,
  clientNames: string[]
): string {
  const today = now.toISOString().slice(0, 10);
  const ago = (days: number): string =>
    new Date(now.getTime() - days * ONE_DAY_IN_MILLISECONDS).toISOString().slice(0, 10);

  // All time starts at the first recorded day of the selection, so that the
  // chart does not begin with months of empty bars; the fixed ranges are
  // the same length whether or not anything was recorded.
  const rangeDays = filters.range === 'today' ? 1 : (filters.range as number);
  // Walked in one pass and compared one day at a time, rather than spread
  // into Math.max: a long history has one argument per recorded day and
  // group, and spreads fail once they exceed the engine's argument limit.
  let earliestDay: string | null = null;
  for (const group of usage) {
    for (const day of group.days.keys()) {
      if (earliestDay === null || day < earliestDay) {
        earliestDay = day;
      }
    }
  }
  const hasRecordedDays = earliestDay !== null;
  const firstDayAgo =
    filters.range === 'all'
      ? hasRecordedDays
        ? Math.round(
            (Date.parse(today) - Date.parse(earliestDay as string)) / ONE_DAY_IN_MILLISECONDS
          )
        : 0
      : rangeDays - 1;
  const days = Array.from({ length: firstDayAgo + 1 }, (_, index) => ago(firstDayAgo - index));

  const measure = TOKEN_MEASURES[filters.tokens];
  const groups = groupSmallestAsOther(rankGroups(usage, filters.tokens));
  const legend = renderLegend(
    groups.map((group, index) => ({
      label: group.name,
      swatch: groupSwatch(group, index),
    }))
  );
  const emptyCharts = groups.length === 0;
  const emptyMessage = '<p class="empty">No usage in this range.</p>';

  const rangeLabel =
    !hasRecordedDays && filters.range === 'all'
      ? 'all recorded usage'
      : `${formatDay(days[0], true)} to ${formatDay(today, true)}`;
  const weightingNote =
    filters.tokens === 'all'
      ? `<p class="note">Weighted tokens count input as 1, cache write as 1.25, cache read as 0.05 and output as 5, roughly in proportion to what each kind costs.</p>`
      : '';
  const noun = filters.group;
  // Grouped by model with one client selected, every group is that client,
  // so the tooltips would repeat its name for every bar.
  const showOtherDimension = !(filters.group === 'model' && filters.client !== null);
  // Each chart and its legend are wrapped together so that they can scroll
  // sideways as one on a narrow screen (see .chart-scroll in the stylesheet).
  const dailyChart = `<div class="chart-scroll" tabindex="0">
${legend}
${renderDailyChart(groups, days, noun, filters.tokens, showOtherDimension)}
</div>`;
  const tokenTypeKey = measure.splitByTokenType ? `${tokenTypeLegend()}\n` : '';
  const groupChart = `<div class="chart-scroll" tabindex="0">
${tokenTypeKey}${renderGroupChart(groups, filters.tokens, noun, showOtherDimension)}
</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Router usage</title>
<style>
${BASE_PAGE_STYLE}
/* A select is as wide as its longest option, and client names can be arbitrarily long, so the Client select is capped and cuts long names when closed. The full name is in the table and the chart tooltips. */
/* The chart tooltip is created by the script at the end of the page and positioned by it next to the cursor, in page coordinates of the viewport (position: fixed), so its offsets are the same numbers as the pointer events give. It is a two-column grid: labels on the left, values right-aligned with tabular numbers, and the lines with no value (the heading, the Models or Clients line) across both columns. Space padding could not line the values up in the page's proportional font. The label column is as wide as its widest label and the value column takes the rest, so that a long name wraps instead of widening the tooltip past its cap; the cap is the viewport less the script's margin, so the tooltip always fits whatever the window's width. It applies to the box with its padding and border (box-sizing: border-box), since it is the whole box that has to fit. overflow-wrap: anywhere also breaks a name with no space in it. */
/* The [hidden] rule is needed because a display of its own overrides the browser's rule for the hidden attribute. */
.chart-tooltip { position: fixed; z-index: 1; display: grid; grid-template-columns: max-content minmax(0, 1fr); column-gap: 1.5rem; box-sizing: border-box; max-width: min(28rem, calc(100vw - 16px)); overflow-wrap: anywhere; padding: 0.5rem 0.7rem; border: 1px solid #bbb; border-radius: 3px; background: #fff; color: #1a1a1a; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15); font-size: 0.9rem; line-height: 1.4; white-space: pre-wrap; pointer-events: none; }
.chart-tooltip[hidden] { display: none; }
.chart-tooltip-value { text-align: right; font-variant-numeric: tabular-nums; }
.chart-tooltip-line { grid-column: 1 / -1; }
/* The shared rule right-aligns the table headings for the figure columns; the first column holds client or model names, so its heading follows the names. */
thead th:first-child { text-align: left; }
select { max-width: 16rem; white-space: nowrap; text-overflow: ellipsis; }
/* The Client select is capped above so that a long name cannot widen the form. On a narrow screen, where the shared rules give each label a whole row and the control the full width, that cap would leave the select narrower than the row: a page's rule comes after the shared ones, so the shared full-width rule loses to it. This restores the full width there. */
@media (max-width: 30rem) { select { max-width: 100%; } }
.legend { list-style: none; display: flex; flex-wrap: wrap; gap: 0.25rem 1.25rem; padding: 0; margin: 0 0 0.5rem; font-size: 0.9rem; }
.legend li { display: flex; align-items: center; gap: 0.4rem; }
.legend .swatch { width: 0.8rem; height: 0.8rem; display: inline-block; flex: none; }
/* The chart is drawn in a box 960 units wide (see stats-charts.ts) and scales to the width of its container, but not below 40rem: at the width of a phone its 12-unit labels would be about 4 pixels high and its bars a few pixels wide. Below 40rem the wrapper scrolls sideways instead, so the page itself never does. */
.chart-scroll { overflow-x: auto; max-width: 100%; }
.chart { display: block; width: 100%; min-width: 40rem; max-width: 60rem; height: auto; }
.chart text { font-size: 12px; fill: #444; }
.chart .gridline { stroke: #e0e0e0; }
.chart .axis { stroke: #888; }
.chart .bar:hover { stroke: #1a1a1a; }
.chart .group-label div { height: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: right; font-size: 12px; color: #444; }
</style>
</head>
<body>
<h1>Router usage</h1>
<p>Showing ${rangeLabel}, in UTC days.</p>
${renderForm(filters, clientNames)}
${weightingNote}
<h2>Usage per day</h2>
${emptyCharts ? emptyMessage : dailyChart}
<h2>Usage per ${noun}</h2>
${emptyCharts ? emptyMessage : groupChart}
<h2>Totals per ${noun}</h2>
<div class="table-scroll" tabindex="0">
${renderTable(usage, filters)}
</div>
<script>
${TOOLTIP_SCRIPT}
</script>
</body>
</html>
`;
}

/**
 * Replaces the native tooltip of each chart bar with one styled like the
 * page. Every bar carries its tooltip text in an SVG <title>, which the
 * browser shows on hover with no script at all, which is the fallback when
 * JavaScript is off. Once the text has been read into a data attribute of the
 * bar, the <title> is removed, so that the browser's tooltip does not show
 * next to this one. The text is written on the server only once, in the
 * <title>, not a second time in an attribute. The script is inline and in
 * plain JavaScript, with no library or external file, because the page must
 * work behind nothing but HTTP Basic auth and depends on no other asset.
 *
 * The text reaches the tooltip through textContent only, never through HTML:
 * client names are chosen by whoever holds the client key and model names by
 * the upstream, so a name is treated as hostile. Each line of the text that
 * holds a tab is split into a label and a value, which the stylesheet lays
 * out in the two columns; any other line goes across both.
 *
 * No template literals or "${" appear in the script, since it is written
 * inside a template literal itself; for the same reason its string escapes
 * are written double, so that the script the browser receives has "\n" and
 * "\t" and not a newline and a tab inside its string literals.
 */
const TOOLTIP_SCRIPT = `(function () {
  var tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;
  document.body.appendChild(tooltip);

  var GAP = 12;
  var EDGE = 8;
  var LABEL_VALUE_SEPARATOR = '\\t';

  // Places the tooltip below and to the right of the pointer, or above and
  // to the left when it would leave the viewport on that side. It is
  // positioned in viewport coordinates, so no scroll offset is added. The
  // width is measured with the tooltip at the left edge, since a fixed box
  // is only as wide as the room it has from its left offset: measured where
  // the last bar left it, it would come out too narrow near that edge, and
  // the script would then place it past the right edge.
  function move(event) {
    tooltip.style.left = EDGE + 'px';
    var box = tooltip.getBoundingClientRect();
    var left = event.clientX + GAP;
    var top = event.clientY + GAP;
    if (left + box.width > window.innerWidth - EDGE) {
      left = event.clientX - box.width - GAP;
    }
    if (top + box.height > window.innerHeight - EDGE) {
      top = event.clientY - box.height - GAP;
    }
    tooltip.style.left = Math.max(EDGE, left) + 'px';
    tooltip.style.top = Math.max(EDGE, top) + 'px';
  }

  function addCell(parent, className, text) {
    var cell = document.createElement('span');
    cell.className = className;
    cell.textContent = text;
    parent.appendChild(cell);
  }

  // Fills the tooltip with the lines of the bar's text. Setting textContent
  // to the empty string first removes the cells of the bar shown before.
  function show(text) {
    tooltip.textContent = '';
    var lines = text.split('\\n');
    for (var index = 0; index < lines.length; index++) {
      var parts = lines[index].split(LABEL_VALUE_SEPARATOR);
      if (parts.length === 2) {
        addCell(tooltip, 'chart-tooltip-label', parts[0]);
        addCell(tooltip, 'chart-tooltip-value', parts[1]);
      } else {
        addCell(tooltip, 'chart-tooltip-line', lines[index]);
      }
    }
  }

  var bars = document.querySelectorAll('.chart .bar');
  for (var index = 0; index < bars.length; index++) {
    var bar = bars[index];
    var title = bar.querySelector('title');
    bar.setAttribute('data-tooltip', title.textContent);
    title.parentNode.removeChild(title);
    bar.addEventListener('pointerenter', function (event) {
      show(this.getAttribute('data-tooltip'));
      tooltip.hidden = false;
      move(event);
    });
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerleave', function () {
      tooltip.hidden = true;
    });
  }
})();`;
