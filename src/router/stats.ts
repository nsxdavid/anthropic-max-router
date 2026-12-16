/**
 * Token usage statistics. Counts are kept per client name, per UTC day and
 * per model, in memory, and persisted to .router-stats.json after every
 * recorded request.
 */

import fs from 'fs/promises';
import { existsSync, readFileSync } from 'fs';
import type { Usage } from '../types.js';

// A relative path on purpose: this resolves against the working directory,
// exactly like .oauth-tokens.json in token-manager.ts, which is /data in the
// Docker image.
const STATS_FILE = '.router-stats.json';

/**
 * The model recorded for a request whose upstream response named none, and
 * for every request recorded before models were recorded at all (see
 * loadStats).
 */
export const UNKNOWN_MODEL = 'unknown';

export interface DayCounters {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}

/** Client name -> UTC date (YYYY-MM-DD) -> model name -> counters. */
export type Stats = Map<string, Map<string, Map<string, DayCounters>>>;

function emptyCounters(): DayCounters {
  return {
    requests: 0,
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
}

/**
 * Adds each entry of `added` to the entry of `totals` with the same name,
 * creating one where there is none yet. The charts use it to merge the days
 * and the other dimension's entries of the smallest groups into "other".
 */
export function addCountersByKey(
  totals: Map<string, DayCounters>,
  added: Map<string, DayCounters>
): void {
  for (const [name, counters] of added) {
    let total = totals.get(name);
    if (!total) {
      total = emptyCounters();
      totals.set(name, total);
    }
    addCounters(total, counters);
  }
}

/** Sum of an iterable of counters. */
export function sumCounters(counters: Iterable<DayCounters>): DayCounters {
  const total = emptyCounters();
  for (const entry of counters) {
    addCounters(total, entry);
  }
  return total;
}

function addCounters(total: DayCounters, counters: DayCounters): void {
  total.requests += counters.requests;
  total.input_tokens += counters.input_tokens;
  total.output_tokens += counters.output_tokens;
  total.cache_creation_input_tokens += counters.cache_creation_input_tokens;
  total.cache_read_input_tokens += counters.cache_read_input_tokens;
}

function isDayCounters(value: object): value is DayCounters {
  return typeof (value as Record<string, unknown>)['requests'] === 'number';
}

// Maps are used instead of plain objects because client names come from the
// client's key and model names come from the upstream response. Assigning
// stats['__proto__'] on a plain object would set the prototype instead of
// creating a property, silently dropping that client's usage from the
// serialized file.
function loadStats(): Stats {
  if (!existsSync(STATS_FILE)) {
    return new Map();
  }
  const parsed = JSON.parse(readFileSync(STATS_FILE, 'utf-8')) as Record<
    string,
    Record<string, Record<string, DayCounters> | DayCounters>
  >;
  const stats: Stats = new Map();
  for (const [clientName, days] of Object.entries(parsed)) {
    const clientDays = new Map<string, Map<string, DayCounters>>();
    for (const [day, models] of Object.entries(days)) {
      // Files written before models were recorded hold a day's counters
      // directly under the day. They are kept under the unknown model, since
      // nothing can recover which model served them, and the next write
      // stores them in the current shape. A model map keyed "requests" does
      // not exist: a model called "requests" would be nested one level
      // deeper, so the typeof check tells the two shapes apart.
      clientDays.set(
        day,
        isDayCounters(models) ? new Map([[UNKNOWN_MODEL, models]]) : new Map(Object.entries(models))
      );
    }
    stats.set(clientName, clientDays);
  }
  return stats;
}

const stats: Stats = loadStats();

export type Grouping = 'client' | 'model';

/** Counters per recorded UTC day in the selection, split by the entries of the other dimension. */
export type DaysByOtherDimension = Map<string, Map<string, DayCounters>>;

/**
 * One group of the selected dimension: its daily counters, split by the
 * entries of the other dimension.
 */
export interface GroupDays {
  /** The client name or the model name, depending on the grouping. */
  name: string;
  /**
   * Counters per recorded UTC day in the selection, split by the other
   * dimension: by model when the group is a client, by client when the group
   * is a model. The charts sum a day for the group's own totals and keep the
   * split for the hover tooltips, which list the other dimension.
   */
  days: DaysByOtherDimension;
  /** Sum of everything in `days`. */
  total: DayCounters;
}

/** Every client name that has anything recorded, sorted. */
export function getClientNames(): string[] {
  return [...stats.keys()].sort();
}

/**
 * Sums the recorded counters of one selection into groups of one dimension:
 * per client (all models together) or per model (all clients, or the one
 * client named by `clientName`, which is null for all clients).
 *
 * A selection is the run of UTC days from `firstDay` to the UTC day of
 * `now`, both included; a null `firstDay` selects all time. The upper bound
 * applies to all time too: a day later than today only arises if the system
 * clock was moved back after usage was recorded, and the page has nowhere
 * to put such a day, as its daily chart ends today.
 *
 * Groups with nothing recorded in the selection are left out. `now` is
 * passed in rather than read from the clock so that one page render can use
 * the same instant for everything it shows; a request that straddles UTC
 * midnight would otherwise label one range and count another.
 */
export function getUsageInSelection(
  grouping: Grouping,
  clientName: string | null,
  firstDay: string | null,
  now: Date
): GroupDays[] {
  const todayString = now.toISOString().slice(0, 10);
  const inSelection = (day: string): boolean =>
    day <= todayString && (firstDay === null || day >= firstDay);

  const groups = new Map<string, GroupDays>();
  const addCountersTo = (
    name: string,
    day: string,
    otherName: string,
    counters: DayCounters
  ): void => {
    let group = groups.get(name);
    if (!group) {
      group = { name, days: new Map(), total: emptyCounters() };
      groups.set(name, group);
    }
    addCounters(group.total, counters);
    let byOtherDimension = group.days.get(day);
    if (!byOtherDimension) {
      byOtherDimension = new Map();
      group.days.set(day, byOtherDimension);
    }
    let member = byOtherDimension.get(otherName);
    if (!member) {
      member = emptyCounters();
      byOtherDimension.set(otherName, member);
    }
    addCounters(member, counters);
  };

  for (const [client, days] of stats) {
    if (clientName !== null && client !== clientName) {
      continue;
    }
    for (const [day, models] of days) {
      if (!inSelection(day)) {
        continue;
      }
      for (const [model, counters] of models) {
        const [name, otherName] = grouping === 'client' ? [client, model] : [model, client];
        addCountersTo(name, day, otherName, counters);
      }
    }
  }
  return [...groups.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

async function saveStats(): Promise<void> {
  const serializable = Object.fromEntries(
    [...stats].map(([clientName, days]) => [
      clientName,
      Object.fromEntries([...days].map(([day, models]) => [day, Object.fromEntries(models)])),
    ])
  );
  // Write then rename, like saveTokens in token-manager.ts, so a reader never
  // sees a half-written file. A single temporary name is enough because all
  // writes go through one queue.
  const temporaryFile = `${STATS_FILE}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(serializable, null, 2), 'utf-8');
  await fs.rename(temporaryFile, STATS_FILE);
}

// Every write is chained onto the previous one. Without the chain, two
// concurrent requests would each start a write-to-temp-then-rename and the
// second rename could land first, leaving the file with the older counts.
let pendingWrite: Promise<void> = Promise.resolve();

/**
 * Adds one request's usage to the client's counters for today (UTC) and the
 * given model, and persists the result. Resolves once the file has been
 * written.
 *
 * `model` is whatever the upstream response named, taken from decoded JSON
 * and so not trusted to be a string: anything other than a non-empty string
 * (a missing, null, empty or oddly typed model) is recorded as the unknown
 * model, rather than becoming a key of the file.
 */
export async function recordUsage(clientName: string, model: unknown, usage: Usage): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const modelName = typeof model === 'string' && model !== '' ? model : UNKNOWN_MODEL;

  let days = stats.get(clientName);
  if (!days) {
    days = new Map();
    stats.set(clientName, days);
  }
  let models = days.get(today);
  if (!models) {
    models = new Map();
    days.set(today, models);
  }
  let counters = models.get(modelName);
  if (!counters) {
    counters = emptyCounters();
    models.set(modelName, counters);
  }

  counters.requests += 1;
  counters.input_tokens += usage.input_tokens;
  counters.output_tokens += usage.output_tokens;
  counters.cache_creation_input_tokens += usage.cache_creation_input_tokens ?? 0;
  counters.cache_read_input_tokens += usage.cache_read_input_tokens ?? 0;

  const write = pendingWrite.then(saveStats);
  // A failed write is reported to the request that caused it, but must not
  // reject the chain itself: every later `.then` would otherwise be skipped
  // and no usage would ever be persisted again until a restart.
  pendingWrite = write.catch(() => undefined);
  await write;
}
