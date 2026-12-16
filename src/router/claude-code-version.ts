/**
 * The Claude Code version that the router reports on the OpenCode route.
 *
 * Anthropic refuses a model when the version in the request is older than the model needs, and a
 * constant that is raised by hand fails again each time Anthropic sets a higher minimum. The
 * version is therefore read from the npm registry, which names a real published release, and the
 * constant in opencode-compat.ts is only what the router reports until the first lookup succeeds.
 */

import { CLAUDE_CODE_VERSION } from './opencode-compat.js';
import { logger } from './logger.js';

/** The document the npm registry serves for the `latest` tag of the Claude Code package. */
const CLAUDE_CODE_LATEST_URL = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest';

/**
 * A lookup stops after this time. Without a limit, a registry that does not answer would hold the
 * start of the router for as long as the network stack waits.
 */
const LOOKUP_TIMEOUT_MILLISECONDS = 5000;

/**
 * A published release of the form `major.minor.patch`. A pre-release such as `2.2.0-rc.1` is
 * refused: Anthropic compares the version against a minimum, and nobody has checked that it
 * accepts a version that is not a release.
 */
const RELEASE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * Returns the version named by the document that the npm registry serves for the latest release
 * of `@anthropic-ai/claude-code`.
 *
 * A failed request, an error status and a document without a release version are all raised as
 * errors, so that the caller can treat every failure the same way: keep the version it reported
 * before.
 *
 * `fetchFunction` is a parameter so that a test can stand in for the network.
 */
export async function fetchLatestClaudeCodeVersion(fetchFunction: typeof fetch): Promise<string> {
  const response = await fetchFunction(CLAUDE_CODE_LATEST_URL, {
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MILLISECONDS),
  });
  if (!response.ok) {
    throw new Error(`The npm registry answered with status ${response.status}.`);
  }
  const document = (await response.json()) as { version?: unknown };
  const version = document.version;
  if (typeof version !== 'string' || !RELEASE_VERSION_PATTERN.test(version)) {
    throw new Error(
      `The npm registry names no release version for @anthropic-ai/claude-code: ${JSON.stringify(version)}.`
    );
  }
  return version;
}

let reportedVersion: string = CLAUDE_CODE_VERSION;

/** Returns the Claude Code version to report on the OpenCode route. */
export function reportedClaudeCodeVersion(): string {
  return reportedVersion;
}

/**
 * Reads the latest published Claude Code version and makes it the reported version. When the
 * lookup fails, the version reported before stays and an error is logged.
 *
 * This is the only place that catches the errors of a lookup. The router must start when the
 * registry is not reachable, and the timer that repeats the lookup in the router calls this
 * function without waiting for it, so an error that escaped here would be an unhandled rejection
 * and would stop the process.
 *
 * The global fetch function is read here, at the time of the lookup, because a test replaces it
 * with a stand-in after the module was loaded.
 */
export async function refreshClaudeCodeVersion(): Promise<void> {
  try {
    reportedVersion = await fetchLatestClaudeCodeVersion(globalThis.fetch);
    logger.info(`Reporting Claude Code version ${reportedVersion}, the latest npm release.`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.error(
      `Could not read the latest Claude Code version from ${CLAUDE_CODE_LATEST_URL}: ${reason} ` +
        `Reporting version ${reportedVersion} instead.`
    );
  }
}
