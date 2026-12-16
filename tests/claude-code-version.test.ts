import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import {
  fetchLatestClaudeCodeVersion,
  refreshClaudeCodeVersion,
  reportedClaudeCodeVersion,
} from '../src/router/claude-code-version.js';
import { CLAUDE_CODE_VERSION } from '../src/router/opencode-compat.js';
import type { AnthropicRequest } from '../src/types.js';
import { startTestRouter, TestRouter } from './helpers/test-router.js';

const REGISTRY_URL = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest';

/** Returns a stand-in for fetch that answers every request with `response`. */
function fetchAnswering(response: Response): typeof fetch {
  return async () => response;
}

describe('fetchLatestClaudeCodeVersion', () => {
  it('returns the version of a valid registry document', async () => {
    const requested: string[] = [];
    const fetchStandIn: typeof fetch = async (input, init) => {
      requested.push(String(input));
      assert.ok(init?.signal instanceof AbortSignal);
      return new Response(JSON.stringify({ version: '2.1.400' }));
    };

    assert.equal(await fetchLatestClaudeCodeVersion(fetchStandIn), '2.1.400');
    assert.deepEqual(requested, [REGISTRY_URL]);
  });

  it('propagates a rejected request', async () => {
    const failure = new Error('Connection refused');
    const fetchStandIn: typeof fetch = async () => {
      throw failure;
    };

    await assert.rejects(fetchLatestClaudeCodeVersion(fetchStandIn), (error: unknown) => error === failure);
  });

  it('rejects an error status', async () => {
    await assert.rejects(
      fetchLatestClaudeCodeVersion(fetchAnswering(new Response('Not found', { status: 404 }))),
      /status 404/
    );
  });

  it('rejects a pre-release version', async () => {
    const document = new Response(JSON.stringify({ version: '2.2.0-rc.1' }));

    await assert.rejects(fetchLatestClaudeCodeVersion(fetchAnswering(document)), /no release version/);
  });

  it('rejects a document without a version', async () => {
    const document = new Response(JSON.stringify({ name: '@anthropic-ai/claude-code' }));

    await assert.rejects(fetchLatestClaudeCodeVersion(fetchAnswering(document)), /no release version/);
  });
});

describe('refreshClaudeCodeVersion', () => {
  const REAL_FETCH = globalThis.fetch;

  after(() => {
    globalThis.fetch = REAL_FETCH;
  });

  it('sets the reported version after a successful lookup and keeps it after a failed one', async () => {
    assert.equal(reportedClaudeCodeVersion(), CLAUDE_CODE_VERSION);

    globalThis.fetch = fetchAnswering(new Response(JSON.stringify({ version: '2.1.400' })));
    await refreshClaudeCodeVersion();
    assert.equal(reportedClaudeCodeVersion(), '2.1.400');

    globalThis.fetch = fetchAnswering(new Response('Not found', { status: 503 }));
    await refreshClaudeCodeVersion();
    assert.equal(reportedClaudeCodeVersion(), '2.1.400');
  });
});

describe('POST /opencode/v1/messages', () => {
  let router: TestRouter;

  after(async () => {
    await router.close();
  });

  it('reports the version read from the registry in the user-agent header and the billing header', async () => {
    router = await startTestRouter({});
    // The test router replaces the global fetch function with its stand-in for the Anthropic API,
    // and puts the original back when it closes. Only the registry request is answered here; every
    // other request still goes to that stand-in.
    const anthropicStandIn = globalThis.fetch;
    globalThis.fetch = async (input, init) =>
      String(input) === REGISTRY_URL
        ? new Response(JSON.stringify({ version: '2.1.999' }))
        : anthropicStandIn(input, init);

    await refreshClaudeCodeVersion();

    router.queueResponse(
      new Response(JSON.stringify({ content: [], usage: { input_tokens: 1, output_tokens: 1 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const request: AnthropicRequest = {
      model: 'claude-sonnet-4-5',
      max_tokens: 64,
      messages: [{ role: 'user', content: 'hello' }],
    };

    const response = await router.post('/opencode/v1/messages', request);

    assert.equal(response.status, 200);
    const upstream = router.upstreamRequests[0];
    assert.equal(upstream.headers['user-agent'], 'claude-cli/2.1.999 (external, cli)');
    const system = (JSON.parse(upstream.bodyText) as AnthropicRequest).system;
    // sha256 of the salt, "o00" and 2.1.999 starts with ee8, computed with sha256sum.
    assert.deepEqual(system, [
      {
        type: 'text',
        text: 'x-anthropic-billing-header: cc_version=2.1.999.ee8; cc_entrypoint=sdk-cli; cch=2cf24;',
      },
      { type: 'text', text: "You are a Claude agent, built on Anthropic's Claude Agent SDK." },
    ]);
  });
});
