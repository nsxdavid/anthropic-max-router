#!/usr/bin/env node

import express, { Request, RequestHandler, Response } from 'express';
import readline from 'readline';
import crypto from 'crypto';
import {
  getEnvAccessToken,
  getValidAccessToken,
  loadTokens,
  saveTokens,
} from '../token-manager.js';
import { startOAuthFlow, exchangeCodeForTokens } from '../oauth.js';
import { lookup as lookupIssuedApiKey } from './api-keys.js';
import {
  create as createApiKey,
  list as listIssuedApiKeys,
  revoke as revokeApiKey,
} from './api-keys.js';
import { ADMIN_FORM_TOKEN_FIELD, renderAdminPage } from './admin-page.js';
import { ensureRequiredSystemPrompt, mergeBetaHeader, stripUnknownFields } from './middleware.js';
import { AnthropicRequest, AnthropicResponse, OpenAIChatCompletionRequest } from '../types.js';
import { logger } from './logger.js';
import { refreshClaudeCodeVersion, reportedClaudeCodeVersion } from './claude-code-version.js';
import {
  translateOpenAIToAnthropic,
  translateAnthropicToOpenAI,
  translateAnthropicStreamToOpenAI,
  translateAnthropicErrorToOpenAI,
  validateOpenAIRequest,
} from './translator.js';
import { readFileSync, realpathSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createStreamUsageReader, StreamUsage } from './usage.js';
import { getClientNames, getUsageInSelection, recordUsage } from './stats.js';
import {
  extractBasicAuthPassword,
  firstDayOfRange,
  parseStatsFilters,
  renderStatsPage,
} from './stats-page.js';
import {
  OPENCODE_REQUIRED_BETAS,
  OPENCODE_UPSTREAM_QUERY,
  opencodeUserAgent,
  rewriteOpenCodeRequest,
  stripToolPrefixes,
  stripToolPrefixesFromStream,
} from './opencode-compat.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Returns whether `entryPath`, the script the process was started with, is the file at
 * `modulePath`. Both are resolved to their real paths first. The package's bin entries start
 * dist/router/server.js through a symbolic link, and Node then reports the link path for the
 * script and the real path for the module, so comparing the two as given would say that the
 * router was not started, and it would exit without starting.
 *
 * A host that evaluates the module without a script, such as `node --input-type=module -e`,
 * passes no entry script. There is nothing to compare then, so the module is not the entry
 * point.
 */
export function isEntryPoint(entryPath: string | undefined, modulePath: string): boolean {
  if (entryPath === undefined) {
    return false;
  }
  return realpathSync(entryPath) === realpathSync(modulePath);
}

const packageJson = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf-8'));

function askQuestion(rl: readline.Interface, prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      resolve(answer);
    });
  });
}

// Read at startup so the value is fixed for the lifetime of the process.
// If the env var is explicitly set but empty/whitespace-only, that's a
// misconfiguration — fail fast rather than silently running without auth.
if (process.env.ROUTER_API_KEY !== undefined && process.env.ROUTER_API_KEY.trim() === '') {
  throw new Error(
    'ROUTER_API_KEY is set but empty or whitespace-only. ' +
      'Either set it to a real key or remove it entirely to disable auth.'
  );
}
const ROUTER_API_KEY: string | undefined = process.env.ROUTER_API_KEY?.trim() || undefined;

// A random nonce used to HMAC both sides of every key comparison. This ensures
// timingSafeEqual always receives fixed-length digests, preventing the early
// return on length mismatch from leaking the configured key length.
const HMAC_KEY = crypto.randomBytes(32);

/**
 * Extracts bearer token from Authorization header
 * @param req Express request object
 * @returns Bearer token if present, null otherwise
 */
function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  return null;
}

/**
 * Extracts the presented API key from a request, checking both the
 * x-api-key header and the Authorization: Bearer scheme.
 */
function extractPresentedKey(req: Request): string | null {
  const xApiKey = req.headers['x-api-key'];
  if (xApiKey && typeof xApiKey === 'string') {
    return xApiKey;
  }
  return extractBearerToken(req);
}

/**
 * Compares two secrets in a way that takes the same time whatever they are,
 * so that a measured response does not reveal how much of a guess was right.
 */
function matchesInConstantTime(presented: string, secret: string): boolean {
  // HMAC both values with the same nonce so timingSafeEqual always receives
  // 32-byte digests. Without this, comparing raw buffers of different lengths
  // requires an early return that leaks the configured key length via timing.
  const expected = crypto.createHmac('sha256', HMAC_KEY).update(secret).digest();
  const actual = crypto.createHmac('sha256', HMAC_KEY).update(presented).digest();
  return crypto.timingSafeEqual(expected, actual);
}

/**
 * Returns true when the presented key matches ROUTER_API_KEY using a
 * constant-time comparison to prevent timing attacks.
 */
function isValidRouterApiKey(presented: string): boolean {
  return ROUTER_API_KEY !== undefined && matchesInConstantTime(presented, ROUTER_API_KEY);
}

/**
 * Middleware that enforces ROUTER_API_KEY authentication when the env var is
 * set. Requests that do not present the correct key receive a 401 response.
 * When ROUTER_API_KEY is unset this middleware is a no-op.
 *
 * When the env var is set, a presented key is first looked up among the keys
 * issued to single clients (api-keys.ts); a key found there is attributed to
 * the client name it was issued under. A key that is not an issued one may
 * be prefixed with a client name: "name:<ROUTER_API_KEY>". The name is
 * everything before the FIRST colon and the rest is compared to
 * ROUTER_API_KEY. Splitting at the first colon is what lets ROUTER_API_KEY
 * itself contain colons; the price is that a client name cannot. A key
 * without a colon is compared as a whole and attributed to 'unknown', and so
 * is one with an empty name.
 *
 * Issued keys are only checked when ROUTER_API_KEY is set, because the
 * env var is what turns authentication on at all.
 */
function requireRouterApiKey(req: Request, res: Response, next: () => void): void {
  if (!ROUTER_API_KEY) {
    // No router authentication means the presented key is the client's own
    // upstream credential, so there is no name to split off.
    res.locals.clientName = 'unknown';
    next();
    return;
  }
  const presented = extractPresentedKey(req);
  if (presented) {
    const issuedClientName = lookupIssuedApiKey(presented);
    if (issuedClientName !== null) {
      res.locals.clientName = issuedClientName;
      next();
      return;
    }

    // Temporary: this format is kept only until every client has been given an
    // issued key, and will be removed then.
    const separatorIndex = presented.indexOf(':');
    const secret = separatorIndex === -1 ? presented : presented.slice(separatorIndex + 1);
    if (isValidRouterApiKey(secret)) {
      // An empty name (":<ROUTER_API_KEY>") is a key sent without a name by
      // someone whose key contains a colon, which cannot be sent bare, so it
      // gets the same attribution as a nameless key.
      const clientName = separatorIndex === -1 ? '' : presented.slice(0, separatorIndex);
      res.locals.clientName = clientName === '' ? 'unknown' : clientName;
      next();
      return;
    }
  }
  res.status(401).json({
    type: 'error',
    error: {
      type: 'authentication_error',
      message: 'Invalid or missing API key.',
    },
  });
}

// Endpoint configuration
const endpointConfig = {
  anthropicEnabled: true, // default
  openaiEnabled: true, // default - enable both endpoints
  allowBearerPassthrough: true, // default - allow clients to use their own bearer tokens
};

/**
 * Picks the credential an Anthropic call is sent with: the client's own
 * bearer token when bearer passthrough is enabled and one was presented,
 * otherwise the router's OAuth token (refreshed if needed).
 * @param req Express request object
 * @param requestId Identifier used in the log lines
 * @returns The access token to send as Authorization: Bearer
 */
async function selectAccessToken(req: Request, requestId: string): Promise<string> {
  const clientBearerToken = extractBearerToken(req);
  if (endpointConfig.allowBearerPassthrough && clientBearerToken !== null) {
    if (logger['level'] === 'maximum') {
      logger.info(`[Passthrough] Using client bearer token for request ${requestId}`);
    }
    return clientBearerToken;
  }
  // Get a valid OAuth access token (auto-refreshes if needed)
  const accessToken = await getValidAccessToken();
  if (logger['level'] === 'maximum') {
    logger.info(`[OAuth] Using router OAuth token for request ${requestId}`);
  }
  return accessToken;
}

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--version' || arg === '-v') {
      console.log(`Anthropic MAX Plan Router v${packageJson.version}`);
      process.exit(0);
    }

    if (arg === '--help' || arg === '-h') {
      showHelp();
      process.exit(0);
    }

    if (arg === '--quiet' || arg === '-q') {
      logger.setLevel('quiet');
    } else if (arg === '--minimal' || arg === '-m') {
      logger.setLevel('minimal');
    } else if (arg === '--verbose' || arg === '-V') {
      logger.setLevel('maximum');
    } else if (arg === '--port' || arg === '-p') {
      const portValue = args[i + 1];
      if (portValue && !portValue.startsWith('-')) {
        PORT = parseInt(portValue);
        i++; // Skip next arg since we consumed it
      }
    } else if (arg === '--enable-all-endpoints') {
      endpointConfig.anthropicEnabled = true;
      endpointConfig.openaiEnabled = true;
    } else if (arg === '--enable-openai') {
      endpointConfig.openaiEnabled = true;
    } else if (arg === '--disable-openai') {
      endpointConfig.openaiEnabled = false;
    } else if (arg === '--enable-anthropic') {
      endpointConfig.anthropicEnabled = true;
    } else if (arg === '--disable-anthropic') {
      endpointConfig.anthropicEnabled = false;
    } else if (arg === '--disable-bearer-passthrough') {
      endpointConfig.allowBearerPassthrough = false;
    }
    // medium is default, no flag needed
  }

  // Validate that at least one endpoint is enabled
  if (!endpointConfig.anthropicEnabled && !endpointConfig.openaiEnabled) {
    console.error('Error: At least one endpoint must be enabled');
    console.error('Use --enable-anthropic or --enable-openai');
    process.exit(1);
  }
}

function showHelp() {
  console.log(`
Anthropic MAX Plan Router v${packageJson.version}

Usage: npm run router [options]

Options:
  -h, --help                Show this help message
  -v, --version             Show version number
  -p, --port PORT           Port to listen on (default: 3000)

  Endpoint control (default: both enabled):
  --enable-anthropic        Enable Anthropic /v1/messages endpoint (default: enabled)
  --disable-anthropic       Disable Anthropic endpoint
  --enable-openai           Enable OpenAI /v1/chat/completions endpoint (default: enabled)
  --disable-openai          Disable OpenAI endpoint
  --enable-all-endpoints    Enable both Anthropic and OpenAI endpoints (same as default)

  Authentication control (default: passthrough enabled):
  --disable-bearer-passthrough  Force all requests to use router's OAuth tokens

  Verbosity levels (default: medium):
  -q, --quiet               Quiet mode - no request logging
  -m, --minimal             Minimal logging - one line per request
                            Default: Medium logging - summary per request
  -V, --verbose             Maximum logging - full request/response bodies

Environment variables:
  ROUTER_PORT               Port to listen on (default: 3000)
  ANTHROPIC_DEFAULT_MODEL   Override model mapping (e.g., claude-haiku-5-5)

Examples:
  npm run router                          # Start Anthropic endpoint only
  npm run router -- --enable-openai       # Enable OpenAI compatibility
  npm run router -- --enable-all-endpoints # Enable both endpoints
  npm run router -- --port 8080           # Start on port 8080
  npm run router -- --minimal             # Start with minimal logging
  npm run router -- --verbose             # Start with full request/response logging
  npm run router -- --quiet               # Start with no request logging
  npm run router -- -p 8080 --verbose     # Combine options

More info: https://github.com/nsxdavid/anthropic-max-router
`);
}

let PORT = process.env.ROUTER_PORT ? parseInt(process.env.ROUTER_PORT) : 3000;
parseArgs();

// When ROUTER_API_KEY is set the router owns authentication end-to-end, so
// bearer passthrough must be disabled regardless of any CLI flag.
if (ROUTER_API_KEY) {
  endpointConfig.allowBearerPassthrough = false;
}

export const app = express();

// Anthropic API configuration
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_COUNT_TOKENS_URL = 'https://api.anthropic.com/v1/messages/count_tokens';
const ANTHROPIC_MODELS_URL = 'https://api.anthropic.com/v1/models';
const ANTHROPIC_VERSION = '2023-06-01';
const ANTHROPIC_BETA =
  'oauth-2025-04-20,claude-code-20250219,interleaved-thinking-2025-05-14,fine-grained-tool-streaming-2025-05-14';

// Health check must be registered before auth middleware so monitoring tools
// can reach it without an API key even when ROUTER_API_KEY is set.
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'anthropic-max-plan-router' });
});

// Enforce ROUTER_API_KEY on every request when the env var is set. Placed
// before express.json() so unauthenticated requests are rejected before the
// body is parsed, avoiding unnecessary memory allocation for large payloads.
// The stats page is only registered when ROUTER_API_KEY is set: with no key
// there is nothing to check a password against, and the usage file is not
// worth exposing unauthenticated, so the route answers 404 instead. Like
// /health it sits before requireRouterApiKey, because a request to it cannot
// carry the key the middleware expects: a browser visiting the address bar
// sends no custom header, and the Basic password is the whole key rather than
// the "name:key" form the middleware splits.
if (ROUTER_API_KEY) {
  app.get('/stats', (req: Request, res: Response) => {
    const password = extractBasicAuthPassword(req.headers['authorization']);
    if (password === null || !isValidRouterApiKey(password)) {
      res
        .status(401)
        .set('WWW-Authenticate', 'Basic realm="router"')
        .type('text/plain')
        .send('Authentication required.');
      return;
    }
    const clientNames = getClientNames();
    const filters = parseStatsFilters(req.query, clientNames);
    if (filters === null) {
      res
        .status(400)
        .type('text/plain')
        .send(
          'range must be today, 7, 30, 90 or all; tokens must be all, uncached, cached or output; group must be client or model; client must be omitted, empty, or a recorded client name.'
        );
      return;
    }
    // One instant for the selection, the chart data and the labels, so
    // that a request that straddles UTC midnight does not mix two days.
    const now = new Date();
    const usage = getUsageInSelection(
      filters.group,
      filters.client,
      firstDayOfRange(filters.range, now),
      now
    );
    // The page carries client names and is protected by a password, so it must
    // not be kept in a browser or proxy cache.
    res
      .set('Cache-Control', 'no-store')
      .type('html')
      .send(renderStatsPage(usage, filters, now, clientNames));
  });

  // The page that issues and revokes API keys. It is registered under the
  // same condition and for the same reasons as /stats: with no key there is
  // no password to check against, and the request cannot carry the key that
  // requireRouterApiKey expects, so the route sits before it and answers
  // 404 when ROUTER_API_KEY is unset.
  const setAdminPageHeaders: RequestHandler = (_req, res, next) => {
    // The page carries client names and, right after a key is issued, the
    // plain key; neither may be kept in a browser or proxy cache.
    res.set('Cache-Control', 'no-store');
    // The Revoke buttons are one click on a page behind the login, so a
    // page of another site could show the admin page in a frame, hide it
    // under its own content and have the click land on a button. The page
    // may not be shown in any frame at all.
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
    next();
  };

  const requireAdminPassword: RequestHandler = (req, res, next) => {
    const password = extractBasicAuthPassword(req.headers['authorization']);
    if (password === null || !isValidRouterApiKey(password)) {
      res
        .status(401)
        .set('WWW-Authenticate', 'Basic realm="router"')
        .type('text/plain')
        .send('Authentication required.');
      return;
    }
    next();
  };

  // Every form on the admin page carries a token in a hidden field, and a
  // POST without it is refused. A browser attaches the Basic credentials it
  // has saved for the router to every request to it, including one that a
  // form on another site has sent the browser to, which is how a page
  // elsewhere could issue or revoke keys through a visitor who is logged in
  // here. The password check alone cannot tell such a request from a real
  // one. The token is in the admin page, which a page of another site cannot
  // read under the browser's same-origin rule, so only a form of the admin
  // page itself can send it. A client that is not a browser fetches the page
  // for the token first and sends it like a browser does.
  //
  // The Origin header is not compared against the Host header instead:
  // nginx passes requests to an upstream under the upstream's name by
  // default, so the router would see the proxy's name as Host while the
  // browser names the public address in Origin, and every POST from a
  // browser would be refused.
  //
  // The token is derived from ROUTER_API_KEY rather than kept in a file or
  // in memory, so that every instance of the router with the same key accepts
  // the same forms and nothing has to be stored or rotated.
  const adminFormToken = crypto
    .createHmac('sha256', ROUTER_API_KEY)
    .update('admin-form')
    .digest('hex');
  const requireFormToken: RequestHandler = (req, res, next) => {
    const presented: unknown = req.body[ADMIN_FORM_TOKEN_FIELD];
    if (typeof presented !== 'string' || !matchesInConstantTime(presented, adminFormToken)) {
      res
        .status(403)
        .type('text/plain')
        .send('The form was not sent from the admin page and was refused.');
      return;
    }
    next();
  };

  const adminRequestHandlers: RequestHandler[] = [setAdminPageHeaders, requireAdminPassword];

  // The body parsers of the router read JSON; the admin forms send
  // application/x-www-form-urlencoded, which is parsed here and only here.
  const parseAdminForm = express.urlencoded({ extended: false });

  app.get('/admin', ...adminRequestHandlers, (_req: Request, res: Response) => {
    // list() is oldest first, so the order is flipped for the page.
    res.type('html').send(renderAdminPage(listIssuedApiKeys().reverse(), null, adminFormToken));
  });

  app.post(
    '/admin/keys',
    ...adminRequestHandlers,
    parseAdminForm,
    requireFormToken,
    (req, res, next) => {
      // A field sent twice is parsed as an array rather than a string, and
      // a body without the field has no value. Express types the parsed
      // body as any, so the check is on the value itself.
      const clientName: unknown = req.body['client-name'];
      // The empty name is refused here rather than by create, whose error
      // would otherwise reach Express as an unhandled rejection, since
      // Express 4 does not pass a rejected handler promise to its error
      // handler.
      if (typeof clientName !== 'string' || clientName.trim() === '') {
        res.status(400).type('text/plain').send('The client name cannot be empty.');
        return;
      }
      // The page is rendered with the new key rather than answering with a
      // redirect to /admin: the key exists only in this response, and a page
      // reached by a redirect could not show it.
      //
      // A failed write of the key file is handed to Express with next, which
      // answers 500. Express 4 does not do that for a rejected handler promise,
      // which would instead end the process and take the proxy down with it.
      return createApiKey(clientName)
        .then((newKey) => {
          res
            .status(201)
            .type('html')
            .send(renderAdminPage(listIssuedApiKeys().reverse(), newKey, adminFormToken));
        })
        .catch(next);
    }
  );

  app.post(
    '/admin/keys/:id/revoke',
    ...adminRequestHandlers,
    parseAdminForm,
    requireFormToken,
    (req, res, next) => {
      return revokeApiKey(req.params.id)
        .then(() => {
          // 303 has the browser follow the redirect with a GET, so that reloading
          // the page it lands on does not submit the revocation again.
          res.redirect(303, '/admin');
        })
        .catch(next);
    }
  );
}

app.use(requireRouterApiKey);

// Parse JSON request bodies with increased limit for large payloads
app.use(express.json({ limit: '50mb' }));

// Models endpoint. It is forwarded to Anthropic with the same credential,
// version and beta headers as /v1/messages, so it works the same way in
// every authentication mode. Anthropic accepts an OAuth token here only with
// the oauth-2025-04-20 beta, which ANTHROPIC_BETA always includes.
// The response is passed through unchanged, so it stays in Anthropic's
// format rather than the OpenAI list format some clients expect here.
app.get('/v1/models', async (req: Request, res: Response) => {
  const requestId = Math.random().toString(36).substring(7);

  try {
    const accessToken = await selectAccessToken(req, requestId);

    // The raw query is taken from the original URL rather than rebuilt from
    // req.query, which would re-encode the values. Express's request type has
    // no `querystring` property.
    const queryString = new URL(req.originalUrl, 'http://localhost').search;

    const response = await fetch(`${ANTHROPIC_MODELS_URL}${queryString}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-beta': mergeBetaHeader(ANTHROPIC_BETA, req.headers['anthropic-beta']),
      },
    });

    // The body is written with res.end rather than res.send or res.json.
    // res.send generates an ETag from the body and answers 304 to a matching
    // If-None-Match, which would turn an upstream 200 into a bodyless 304.
    // Anthropic always sends a content type; the fallback covers a response
    // without one.
    res
      .status(response.status)
      .type(response.headers.get('content-type') ?? 'application/json')
      .end(await response.text());
  } catch (error) {
    res.status(500).json({
      type: 'error',
      error: {
        type: 'internal_error',
        message: error instanceof Error ? error.message : 'Failed to fetch models',
      },
    });
  }
});

// Which set of rewrites a Messages API request receives. The default routes send the request to
// Anthropic as they always did; the opencode route applies the OpenCode compatibility rewrites.
// Nothing else depends on the route: authentication, the choice of token, logging and usage
// statistics are the same for both.
type MessagesRoute = 'default' | 'opencode';

// Shared handler for /v1/messages endpoint
const createMessagesHandler = (route: MessagesRoute) => async (req: Request, res: Response) => {
  const requestId = Math.random().toString(36).substring(7);
  const timestamp = new Date().toISOString();
  const isOpencodeRoute = route === 'opencode';
  // Read once per request, so that the user-agent header and the billing header of one request
  // name the same version even when a lookup changes the reported version in between.
  const claudeCodeVersion = reportedClaudeCodeVersion();

  try {
    // Get the request body and strip unknown fields (e.g., context_management from Agent SDK)
    const originalRequest = stripUnknownFields(req.body as Record<string, unknown>);

    const hadSystemPrompt = !!(originalRequest.system && originalRequest.system.length > 0);

    // Ensure the required system prompt is present, or on the opencode route replace the system
    // prompt with the blocks Claude Code sends. The shared middleware must not run on that route:
    // it would see the billing header where it expects the Claude Code identity line and prepend
    // that line in front of it.
    const modifiedRequest = isOpencodeRoute
      ? rewriteOpenCodeRequest(originalRequest, claudeCodeVersion)
      : ensureRequiredSystemPrompt(originalRequest);

    const accessToken = await selectAccessToken(req, requestId);

    // Forward the request to Anthropic API
    const response = await fetch(
      isOpencodeRoute ? `${ANTHROPIC_API_URL}${OPENCODE_UPSTREAM_QUERY}` : ANTHROPIC_API_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'anthropic-version': ANTHROPIC_VERSION,
          // The opencode route does not send claude-code-20250219, so its required betas differ.
          'anthropic-beta': mergeBetaHeader(
            isOpencodeRoute ? OPENCODE_REQUIRED_BETAS : ANTHROPIC_BETA,
            req.headers['anthropic-beta']
          ),
          ...(isOpencodeRoute ? { 'user-agent': opencodeUserAgent(claudeCodeVersion) } : {}),
        },
        body: JSON.stringify(modifiedRequest),
      }
    );

    // Forward the status code and response
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.status(response.status);
      // Pipe the Anthropic response stream directly to the client. The same
      // chunks are handed to the usage reader on the way through, so the
      // client's bytes are untouched while the usage in them is recorded. On
      // the opencode route the chunks pass through a transform first that gives
      // tool names back their client-side form; usage is reported outside tool
      // names, so the reader sees the same figures in the rewritten chunks.
      const usageReader = createStreamUsageReader();
      const clientStream: AsyncIterable<Uint8Array> = isOpencodeRoute
        ? stripToolPrefixesFromStream(response.body as ReadableStream<Uint8Array>)
        : (response.body as AsyncIterable<Uint8Array>);
      for await (const chunk of clientStream) {
        res.write(chunk);
        usageReader.push(chunk);
      }
      res.end();
      // A stream that ended without a message_start (an upstream error sent as
      // an event) has no usage, so there is nothing to record.
      if (usageReader.streamUsage.usage) {
        await recordUsage(
          res.locals.clientName,
          usageReader.streamUsage.model,
          usageReader.streamUsage.usage
        );
      }
      // Logging for streaming responses
      logger.logRequest(requestId, timestamp, originalRequest, hadSystemPrompt, {
        status: response.status,
        data: undefined,
      });
    } else {
      const responseData = (await response.json()) as AnthropicResponse;
      if (isOpencodeRoute) {
        stripToolPrefixes(responseData);
      }
      logger.logRequest(requestId, timestamp, originalRequest, hadSystemPrompt, {
        status: response.status,
        data: responseData,
      });
      res.status(response.status).json(responseData);
      // Error responses carry no usage and are not counted as requests.
      if (responseData.usage) {
        await recordUsage(res.locals.clientName, responseData.model, responseData.usage);
      }
    }
  } catch (error) {
    // Log the error
    logger.logRequest(
      requestId,
      timestamp,
      req.body as AnthropicRequest,
      false,
      undefined,
      error instanceof Error ? error : new Error('Unknown error')
    );

    // If headers were already sent (e.g., streaming response in progress),
    // we cannot send an error response, so the response is ended where it
    // stands. Left open, it would keep the client waiting for the rest of a
    // stream that is not coming.
    if (res.headersSent) {
      logger.error(`[${requestId}] Error occurred after headers sent:`, error);
      res.end();
      return;
    }

    // A streaming response that failed before its first write has already
    // set the text/event-stream content type, and res.json keeps a content
    // type that is already set. Removing it lets the JSON error below go out
    // as application/json.
    res.removeHeader('Content-Type');

    // Handle specific error cases
    if (error instanceof Error) {
      res.status(500).json({
        error: {
          type: 'internal_error',
          message: error.message,
        },
      });
      return;
    }

    res.status(500).json({
      error: {
        type: 'internal_error',
        message: 'An unexpected error occurred',
      },
    });
  }
};

const handleMessagesRequest = createMessagesHandler('default');
const handleOpencodeMessagesRequest = createMessagesHandler('opencode');

// Shared handler for /v1/messages/count_tokens. Forwards the body untouched
// and returns Anthropic's status and JSON body unchanged. Unlike /v1/messages
// it must not strip fields (count_tokens rejects max_tokens/stream) or inject
// the system prompt (which would inflate the count).
const handleCountTokensRequest = async (req: Request, res: Response) => {
  const requestId = Math.random().toString(36).substring(7);

  try {
    const accessToken = await selectAccessToken(req, requestId);

    // Forward the request body as-is
    const response = await fetch(ANTHROPIC_COUNT_TOKENS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-beta': mergeBetaHeader(ANTHROPIC_BETA, req.headers['anthropic-beta']),
      },
      body: JSON.stringify(req.body),
    });

    const responseData = await response.json();
    res.status(response.status).json(responseData);
  } catch (error) {
    logger.error(`[${requestId}] count_tokens request failed:`, error);

    // If headers were already sent we cannot send an error response
    if (res.headersSent) {
      return;
    }

    res.status(500).json({
      error: {
        type: 'internal_error',
        message: error instanceof Error ? error.message : 'An unexpected error occurred',
      },
    });
  }
};

// OpenAI Chat Completions endpoint handler
const handleChatCompletionsRequest = async (req: Request, res: Response) => {
  const requestId = Math.random().toString(36).substring(7);
  const timestamp = new Date().toISOString();

  try {
    // Get the request body as an OpenAI request
    const openaiRequest = req.body as OpenAIChatCompletionRequest;

    // Validate the request
    validateOpenAIRequest(openaiRequest);

    // Translate OpenAI request to Anthropic format
    const anthropicRequest = translateOpenAIToAnthropic(openaiRequest);

    const hadSystemPrompt = !!(anthropicRequest.system && anthropicRequest.system.length > 0);

    // Ensure the required system prompt is present
    const modifiedRequest = ensureRequiredSystemPrompt(anthropicRequest);

    const accessToken = await selectAccessToken(req, requestId);

    // Forward the request to Anthropic API
    const response = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-beta': ANTHROPIC_BETA,
      },
      body: JSON.stringify(modifiedRequest),
    });

    // Handle streaming responses
    if (
      openaiRequest.stream &&
      response.headers.get('content-type')?.includes('text/event-stream')
    ) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.status(response.status);

      // Generate a message ID for the stream
      const messageId = `chatcmpl-${requestId}`;

      // Translate Anthropic stream to OpenAI format. The translator reads the
      // Anthropic events anyway, so it fills in the usage instead of parsing
      // the stream a second time.
      const streamUsage: StreamUsage = { usage: undefined, model: undefined };
      for await (const chunk of translateAnthropicStreamToOpenAI(
        response.body as AsyncIterable<Uint8Array>,
        openaiRequest.model,
        messageId,
        streamUsage
      )) {
        res.write(chunk);
      }

      res.end();
      if (streamUsage.usage) {
        await recordUsage(res.locals.clientName, streamUsage.model, streamUsage.usage);
      }

      // Log streaming response
      logger.logRequest(
        requestId,
        timestamp,
        modifiedRequest,
        hadSystemPrompt,
        { status: response.status, data: undefined },
        undefined,
        'openai'
      );
    } else {
      // Handle non-streaming response
      if (!response.ok) {
        const errorData = await response.json();
        const openaiError = translateAnthropicErrorToOpenAI(errorData);
        logger.logRequest(
          requestId,
          timestamp,
          modifiedRequest,
          hadSystemPrompt,
          { status: response.status, data: errorData as AnthropicResponse },
          undefined,
          'openai'
        );
        res.status(response.status).json(openaiError);
        return;
      }

      const anthropicResponse = (await response.json()) as AnthropicResponse;
      const openaiResponse = translateAnthropicToOpenAI(anthropicResponse, openaiRequest.model);

      logger.logRequest(
        requestId,
        timestamp,
        modifiedRequest,
        hadSystemPrompt,
        { status: response.status, data: anthropicResponse },
        undefined,
        'openai'
      );

      res.status(response.status).json(openaiResponse);
      await recordUsage(res.locals.clientName, anthropicResponse.model, anthropicResponse.usage);
    }
  } catch (error) {
    // Log the error
    logger.logRequest(
      requestId,
      timestamp,
      req.body as AnthropicRequest,
      false,
      undefined,
      error instanceof Error ? error : new Error('Unknown error'),
      'openai'
    );

    // If headers were already sent (e.g., streaming response in progress),
    // we cannot send an error response - just log and return
    if (res.headersSent) {
      logger.error(`[${requestId}] Error occurred after headers sent:`, error);
      return;
    }

    // Return OpenAI-format error
    const openaiError = translateAnthropicErrorToOpenAI(
      error instanceof Error ? { message: error.message } : { message: 'Unknown error' }
    );

    res.status(500).json(openaiError);
  }
};

// Register endpoints conditionally based on configuration
if (endpointConfig.anthropicEnabled) {
  // Main Anthropic proxy endpoint
  app.post('/v1/messages', handleMessagesRequest);

  // Token counting passthrough endpoint
  app.post('/v1/messages/count_tokens', handleCountTokensRequest);

  // Route alias to handle Stagehand v3 SDK bug that doubles the /v1 prefix
  app.post('/v1/v1/messages', handleMessagesRequest);

  // OpenCode compatibility route. It sits after requireRouterApiKey and
  // express.json like the default route, so it shares that route's authentication.
  app.post('/opencode/v1/messages', handleOpencodeMessagesRequest);
}

if (endpointConfig.openaiEnabled) {
  // OpenAI Chat Completions endpoint
  app.post('/v1/chat/completions', handleChatCompletionsRequest);
}

// Startup sequence
async function startRouter() {
  // The terminal is taken over when the router starts rather than when the module loads, so that
  // importing the module, as the tests do, does not hold the process open through stdin.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  logger.startup('');
  logger.startup('███╗   ███╗ █████╗ ██╗  ██╗    ██████╗ ██╗      █████╗ ███╗   ██╗');
  logger.startup('████╗ ████║██╔══██╗╚██╗██╔╝    ██╔══██╗██║     ██╔══██╗████╗  ██║');
  logger.startup('██╔████╔██║███████║ ╚███╔╝     ██████╔╝██║     ███████║██╔██╗ ██║');
  logger.startup('██║╚██╔╝██║██╔══██║ ██╔██╗     ██╔═══╝ ██║     ██╔══██║██║╚██╗██║');
  logger.startup('██║ ╚═╝ ██║██║  ██║██╔╝ ██╗    ██║     ███████╗██║  ██║██║ ╚████║');
  logger.startup('╚═╝     ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝    ╚═╝     ╚══════╝╚═╝  ╚═╝╚═╝  ╚═══╝');
  logger.startup('                         ═══════ Router ═══════                     ');
  logger.startup('');

  // The env token is checked before the token file, because the operator set
  // it explicitly and it needs no interactive step: an unattended container
  // can start with this set and no token file at all. The token file is not
  // even read in that case.
  if (getEnvAccessToken() !== undefined) {
    logger.startup('✅ Using access token from CLAUDE_CODE_OAUTH_TOKEN (token file not used).');
  } else {
    // Check if we have tokens
    let tokens = await loadTokens();

    if (tokens) {
      logger.startup('✅ OAuth tokens found.');
    } else if (!endpointConfig.allowBearerPassthrough) {
      // OAuth is required when bearer passthrough is disabled
      logger.startup('No OAuth tokens found. Starting authentication...');
      logger.startup('');

      try {
        const { code, verifier, state } = await startOAuthFlow((prompt) => askQuestion(rl, prompt));
        logger.startup('✅ Authorization received');
        logger.startup('🔄 Exchanging for tokens...\n');

        const newTokens = await exchangeCodeForTokens(code, verifier, state);
        await saveTokens(newTokens);
        tokens = newTokens;

        logger.startup('✅ Authentication successful!');
        logger.startup('');
      } catch (error) {
        logger.error('❌ Authentication failed:', error instanceof Error ? error.message : error);
        rl.close();
        process.exit(1);
      }
    } else {
      logger.startup('⚠️  No OAuth tokens - bearer passthrough mode only');
    }

    // Validate or refresh the file token, skipped when there is no token file
    // (passthrough-only mode). The env token never reaches this point: it has
    // no recorded expiry and cannot be refreshed, so only Anthropic's response
    // shows whether it is still valid.
    if (tokens) {
      try {
        await getValidAccessToken();
        logger.startup('✅ Token validated.');
      } catch (error) {
        logger.error('❌ Token validation failed:', error);
        logger.info('Please delete .oauth-tokens.json and restart.');
        rl.close();
        process.exit(1);
      }
    }
  }

  // Close readline interface since we don't need it anymore
  rl.close();

  logger.startup('');

  // The first lookup runs before the router listens, so that no request reports an older version
  // than necessary while the registry is reachable. A router that runs for weeks would otherwise
  // report the version of its start day, and each new minimum would need a restart. The refresh
  // logs its own failures and never rejects, so the router starts without the registry.
  await refreshClaudeCodeVersion();
  const versionRefreshInterval = setInterval(
    () => {
      void refreshClaudeCodeVersion();
    },
    24 * 60 * 60 * 1000
  );
  // The timer must not keep the process alive on its own: a router that is stopped closes its
  // server, and without this the process would wait for the next lookup forever.
  versionRefreshInterval.unref();

  // Start the server
  app.listen(PORT, () => {
    logger.startup(`🚀 Router running on http://localhost:${PORT}`);
    logger.startup('');
    logger.startup('📋 Endpoints:');

    if (endpointConfig.anthropicEnabled) {
      logger.startup(`   POST http://localhost:${PORT}/v1/messages (Anthropic)`);
    }

    if (endpointConfig.openaiEnabled) {
      logger.startup(`   POST http://localhost:${PORT}/v1/chat/completions (OpenAI)`);
    }

    logger.startup(`   GET  http://localhost:${PORT}/health`);
    logger.startup('');

    if (endpointConfig.anthropicEnabled && endpointConfig.openaiEnabled) {
      logger.startup('💡 Both Anthropic and OpenAI endpoints are enabled');
    } else if (endpointConfig.openaiEnabled) {
      logger.startup(
        '💡 OpenAI compatibility mode - configure tools to use OpenAI Chat Completions API'
      );
    } else {
      logger.startup(
        '💡 Configure your AI tool to use http://localhost:' + PORT + ' as the base URL'
      );
    }

    if (ROUTER_API_KEY) {
      logger.startup('🔐 Authenticated proxy mode: ENABLED (ROUTER_API_KEY is set)');
      logger.startup(
        `📊 Usage per client: http://localhost:${PORT}/stats (HTTP Basic auth, password = ROUTER_API_KEY)`
      );
      logger.startup(
        `🔑 Issue and revoke client keys: http://localhost:${PORT}/admin (HTTP Basic auth, password = ROUTER_API_KEY)`
      );
      logger.startup('🔑 Bearer token passthrough: DISABLED - all requests use router OAuth');
    } else if (endpointConfig.allowBearerPassthrough) {
      logger.startup('🔑 Bearer token passthrough: ENABLED - clients can use their own API keys');
    } else {
      logger.startup('🔑 Bearer token passthrough: DISABLED - all requests use router OAuth');
    }

    logger.startup('');
  });
}

// Start the router only when this file is the entry point of the process. Importing the module
// builds the Express app and nothing else, so a test can send requests to the app without the
// router reading a token file, taking over the terminal or listening on a port.
if (isEntryPoint(process.argv[1], __filename)) {
  startRouter().catch((error) => {
    logger.error('Failed to start router:', error);
    process.exit(1);
  });
}
