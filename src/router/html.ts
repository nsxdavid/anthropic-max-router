/**
 * HTML building blocks shared by the pages the router serves, so that they
 * look the same and are styled in one place.
 */

/**
 * The stylesheet rules common to /stats and /admin. A page adds the rules of
 * its own after these; for an element both style, the page's own rule wins,
 * as it comes later.
 */
export const BASE_PAGE_STYLE = `:root { --text: #1a1a1a; --muted: #5c5c5c; --rule: #dcdcdc; --rule-strong: #a6a6a6; --surface: #f4f4f4; --control-border: #8c8c8c; --focus: #1a6fc4; --danger: #9b3a32; }
/* The content is capped and centred so that a line of table figures or a chart does not stretch across a wide monitor; the cap matches the widest element of /stats, its charts. Padding, not a margin, keeps the text off the edge of a narrow screen, where the padding is halved below. */
body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.5; color: var(--text); background: #fff; margin: 0 auto; padding: 2rem 1.5rem; max-width: 60rem; }
h1 { font-size: 1.5rem; font-weight: 600; margin: 0 0 0.5rem; }
h2 { font-size: 1.125rem; font-weight: 600; margin: 2rem 0 0.75rem; }
p { margin: 0 0 0.75rem; }
/* Controls wrap rather than overflow the page on a narrow screen; below 30rem every label takes a whole row. */
form { display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: flex-end; margin: 1rem 0; }
label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.9rem; color: var(--muted); }
/* Controls are 16px and 2.5rem tall on every screen: Safari on iOS zooms into any field with a smaller font, and 2.5rem is a comfortable touch target. Box-sizing is border-box and the height fixed, since browsers otherwise size a text input, a select and a button differently even with the same font, padding and border, and they would not line up. */
input, select, button { font: inherit; font-size: 1rem; box-sizing: border-box; height: 2.5rem; margin: 0; padding: 0 0.6rem; border: 1px solid var(--control-border); border-radius: 4px; background: #fff; color: var(--text); }
/* The one filled button of a page or form is its primary action (Show, Issue key); everything else is an outline button. */
button { cursor: pointer; padding: 0 1rem; font-weight: 500; background: var(--text); border-color: var(--text); color: #fff; }
button:hover { background: #333; border-color: #333; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.note, .empty { color: var(--muted); font-size: 0.9rem; }
.table-scroll { overflow-x: auto; max-width: 100%; }
table { border-collapse: collapse; font-variant-numeric: tabular-nums; white-space: nowrap; font-size: 0.9rem; }
th, td { padding: 0.5rem 0.75rem; text-align: right; border-bottom: 1px solid var(--rule); }
/* A tinted heading row and a heavier rule under it separate the headings from the first row, which otherwise reads as one more line of figures. */
thead th { font-weight: 600; background: var(--surface); border-bottom: 1px solid var(--rule-strong); vertical-align: bottom; }
tbody th[scope='row'] { text-align: left; font-weight: 400; }
tbody tr:hover { background: #f7f7f7; }
@media (max-width: 30rem) {
  body { padding: 1.25rem 1rem; }
  label { flex: 1 1 100%; }
  input, select { width: 100%; max-width: 100%; }
  th, td { padding: 0.5rem 0.4rem; }
}`;

/**
 * Text formatting for the HTML pages the router serves.
 */

const ESCAPED_CHARACTERS: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes text for interpolation into HTML. Client names are chosen by whoever
 * holds the client key, so they are treated as hostile everywhere they appear,
 * including inside inline SVG (text nodes, <title> tooltips).
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPED_CHARACTERS[character]);
}

/**
 * A number with thousands separators, for exact values. Rounded to the
 * nearest whole number here, at the point of display, because weighted
 * token counts are not whole numbers.
 */
export function formatNumber(number: number): string {
  return Math.round(number).toLocaleString('en-US');
}

/**
 * A number shortened for axis labels and bar labels, where space is scarce
 * and the value is one hover or one table cell away. One decimal at most,
 * and none when it would be a trailing zero: 1200000 is 1.2M, 1000000 is 1M.
 *
 * A weighted value below one is the one case where rounding to a whole number
 * loses everything: the smallest there is, one cache read token, weighs 0.05,
 * which would show as 0. These keep up to two decimals instead, which is
 * exact for them, since every weight (1, 1.25, 0.05, 5) is a multiple of
 * 0.05.
 */
export function formatAbbreviated(number: number): string {
  const units: [number, string][] = [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [size, suffix] of units) {
    if (number >= size) {
      const scaled = number / size;
      const text = scaled.toFixed(1).replace(/\.0$/, '');
      return text + suffix;
    }
  }
  if (number > 0 && number < 1) {
    return number.toFixed(2).replace(/\.?0+$/, '');
  }
  return String(Math.round(number));
}
