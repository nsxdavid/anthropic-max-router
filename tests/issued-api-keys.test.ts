import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, it } from 'node:test';
import type { IssuedApiKey } from '../src/router/api-keys.js';
import { startTestRouter, TestRouter } from './helpers/test-router.js';

const ROUTER_API_KEY = 'test-router-key';

function upstreamJsonResponse(): Response {
  return new Response(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [{ type: 'text', text: 'Hello' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 3, output_tokens: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

function messageRequest(): Record<string, unknown> {
  return { model: 'claude-sonnet-4-5', max_tokens: 8, messages: [{ role: 'user', content: 'hello' }] };
}

function readKeyFile(): string {
  return readFileSync('.router-keys.json', 'utf-8');
}

describe('Issued API keys with ROUTER_API_KEY set', () => {
  let router: TestRouter;
  let key: string;
  let apiKeys: typeof import('../src/router/api-keys.js');
  let record: IssuedApiKey;

  before(async () => {
    router = await startTestRouter({ routerApiKey: ROUTER_API_KEY });
    // The module reads .router-keys.json from the working directory when it is loaded, so it is
    // loaded after the test router has switched to its temporary directory.
    apiKeys = await import('../src/router/api-keys.js');
    const issued = await apiKeys.create('  acme  ');
    key = issued.key;
    record = issued.record;
  });

  after(async () => {
    await router.close();
  });

  it('issues a twenty-character base58 key and stores only its hash', async () => {
    assert.match(key, /^[1-9A-HJ-NP-Za-km-z]{20}$/);

    // The store file is written before create resolves, so it can be read as is.
    const stored = JSON.parse(readKeyFile()) as IssuedApiKey[];
    assert.deepEqual(stored, [record]);
    assert.equal(stored[0].clientName, 'acme');
    assert.equal(stored[0].keyHash, createHash('sha256').update(key).digest('hex'));
    assert.equal(stored[0].lastUsedAt, null);
    assert.ok(!readKeyFile().includes(key));
  });

  it('accepts an issued key on /v1/messages and records its usage under its client name', async () => {
    router.queueResponse(upstreamJsonResponse());

    const response = await router.post('/v1/messages', messageRequest(), { 'x-api-key': key });

    assert.equal(response.status, 200);
    await router.waitForRecordedRequests(1);
    assert.deepEqual(JSON.parse(router.readUsageFile()), {
      acme: {
        [Object.keys(JSON.parse(router.readUsageFile()).acme)[0]]: {
          'claude-sonnet-4-5': {
            requests: 1,
            input_tokens: 3,
            output_tokens: 1,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
          },
        },
      },
    });

    // The last used time is set in memory when the key is looked up, before the
    // request is answered, but the file write that goes with it is not waited
    // for, so the file is polled.
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const stored = JSON.parse(readKeyFile()) as IssuedApiKey[];
      if (stored[0].lastUsedAt !== null && !readKeyFile().includes(key)) {
        assert.equal(stored[0].lastUsedAt, apiKeys.list()[0].lastUsedAt);
        return;
      }
      await delay(10);
    }
    assert.fail('The key file did not record the last used time within five seconds');
  });

  it('rejects an issued key sent with a client-name prefix', async () => {
    const upstreamRequestsBefore = router.upstreamRequests.length;
    const response = await router.post('/v1/messages', messageRequest(), {
      'x-api-key': `someone-else:${key}`,
    });

    assert.equal(response.status, 401);
    assert.equal(router.upstreamRequests.length, upstreamRequestsBefore);
  });

  it('rejects a revoked key immediately', async () => {
    const revoked = await apiKeys.create('former-client');
    await apiKeys.revoke(revoked.record.id);

    const response = await router.post('/v1/messages', messageRequest(), {
      'x-api-key': revoked.key,
    });

    assert.equal(response.status, 401);
    // Revoking one key leaves the others alone.
    assert.deepEqual(
      (JSON.parse(readKeyFile()) as IssuedApiKey[]).map((entry) => entry.id),
      [record.id]
    );
  });

  it('still accepts the legacy name:<ROUTER_API_KEY> format', async () => {
    router.queueResponse(upstreamJsonResponse());

    const response = await router.post('/v1/messages', messageRequest(), {
      authorization: `Bearer legacy-client:${ROUTER_API_KEY}`,
    });

    assert.equal(response.status, 200);
    await router.waitForRecordedRequests(2);
    const usage = JSON.parse(router.readUsageFile()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(usage).sort(), ['acme', 'legacy-client']);
  });

  it('refuses an empty client name', async () => {
    await assert.rejects(apiKeys.create('   '), /cannot be empty/);
    assert.equal(apiKeys.list().length, 1);
  });
});
