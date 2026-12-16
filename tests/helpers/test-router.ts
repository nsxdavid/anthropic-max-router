/**
 * Runs the router's Express app in the test process against a stand-in for the Anthropic API.
 *
 * The router is started by importing src/router/server.ts, which builds the app without
 * listening when it is not the entry point of the process. The router's calls to the Anthropic API
 * go through the global fetch function, which is replaced here by a stand-in that records every
 * request and answers with the responses a test queued. Requests to any other URL fail the test
 * instead of reaching the network.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest, IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Express } from 'express';
import { logger } from '../../src/router/logger.js';

export interface UpstreamRequest {
  url: string;
  headers: Record<string, string>;
  bodyText: string;
}

export interface RouterResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** The body as it is sent; a request without one sends nothing. */
  body?: string;
}

export interface TestRouter {
  baseUrl: string;
  upstreamRequests: UpstreamRequest[];
  queueResponse(response: Response): void;
  post(path: string, body: unknown, headers?: Record<string, string>): Promise<RouterResponse>;
  /**
   * Sends a request of any method with the headers and the body given, as they are. `post` is
   * this with a JSON body; the pages of the router are reached with this one.
   */
  request(method: string, path: string, options?: RequestOptions): Promise<RouterResponse>;
  readUsageFile(): string;
  /**
   * Resolves once at least `count` requests have been recorded. The router records a request's
   * usage after it has ended the response, so a client that has received the whole response
   * cannot yet assume that the usage file is written.
   */
  waitForRecordedRequests(count: number): Promise<void>;
  close(): Promise<void>;
}

/**
 * The token the router reads from CLAUDE_CODE_OAUTH_TOKEN, so that no test reads a token file.
 */
export const TEST_OAUTH_TOKEN = 'test-router-oauth-token';

/**
 * The directory the test process works from, created by the first call to startTestRouter.
 * The process stays in it until it exits: a router handler records the usage of a response
 * after sending it, so a handler can still write the usage file after a test has finished, and
 * that write must not land in the directory a real router instance uses.
 */
let temporaryDirectory: string | undefined;

/**
 * The process's own fetch function. Every start of a test router replaces it and every close
 * puts it back, so that a later start is not built on an earlier stand-in.
 */
const REAL_FETCH = globalThis.fetch;

function readUsageFile(): string {
  return readFileSync('.router-stats.json', 'utf-8');
}

export async function startTestRouter(options: { routerApiKey?: string }): Promise<TestRouter> {
  process.env.CLAUDE_CODE_OAUTH_TOKEN = TEST_OAUTH_TOKEN;
  if (options.routerApiKey === undefined) {
    delete process.env.ROUTER_API_KEY;
  } else {
    process.env.ROUTER_API_KEY = options.routerApiKey;
  }

  // The router records usage in .router-stats.json relative to the working directory.
  if (temporaryDirectory === undefined) {
    temporaryDirectory = mkdtempSync(join(tmpdir(), 'max-router-test-'));
    process.chdir(temporaryDirectory);
    process.on('exit', () =>
      rmSync(temporaryDirectory as string, { recursive: true, force: true })
    );
  }

  const queuedResponses: Response[] = [];
  const upstreamRequests: UpstreamRequest[] = [];
  const fetchStandIn: typeof fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith('https://api.anthropic.com/v1/messages')) {
      throw new Error(`Unexpected request to the Anthropic API stand-in: ${url}`);
    }
    if (queuedResponses.length === 0) {
      throw new Error(`No response is queued for the request to ${url}`);
    }
    upstreamRequests.push({
      url,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      bodyText: init?.body as string,
    });
    return queuedResponses.shift() as Response;
  };
  globalThis.fetch = fetchStandIn;

  const { app } = (await import('../../src/router/server.js')) as { app: Express };
  logger.setLevel('quiet');

  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.on('listening', resolve));
  const port = (server.address() as AddressInfo).port;

  function request(
    method: string,
    path: string,
    options: RequestOptions = {}
  ): Promise<RouterResponse> {
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          headers: options.headers ?? {},
        },
        (incoming) => {
          let text = '';
          incoming.setEncoding('utf8');
          incoming.on('data', (chunk) => {
            text += chunk;
          });
          incoming.on('end', () => {
            resolve({
              status: incoming.statusCode as number,
              headers: incoming.headers,
              body: text,
            });
          });
        }
      );
      outgoing.on('error', reject);
      outgoing.end(options.body);
    });
  }

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    upstreamRequests,
    queueResponse(response: Response): void {
      queuedResponses.push(response);
    },
    post(
      path: string,
      body: unknown,
      headers: Record<string, string> = {}
    ): Promise<RouterResponse> {
      return request('POST', path, {
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    },
    request,


    readUsageFile(): string {
      return readUsageFile();
    },
    async waitForRecordedRequests(count: number): Promise<void> {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const usage = existsSync('.router-stats.json') ? JSON.parse(readUsageFile()) : {};
        // The usage file counts per client, per day and per model.
        const recorded = Object.values(usage)
          .flatMap((days) =>
            Object.values(days as Record<string, Record<string, { requests: number }>>)
          )
          .flatMap((models) => Object.values(models))
          .reduce((total, counters) => total + counters.requests, 0);
        if (recorded >= count) {
          return;
        }
        await delay(10);
      }
      throw new Error(`Fewer than ${count} requests were recorded within five seconds`);
    },
    async close(): Promise<void> {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      globalThis.fetch = REAL_FETCH;
    },
  };
}
