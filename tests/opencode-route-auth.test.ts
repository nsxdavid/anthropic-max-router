import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestRouter, TEST_OAUTH_TOKEN, TestRouter } from './helpers/test-router.js';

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

describe('POST /opencode/v1/messages with ROUTER_API_KEY set', () => {
  let router: TestRouter;

  before(async () => {
    router = await startTestRouter({ routerApiKey: ROUTER_API_KEY });
  });

  after(async () => {
    await router.close();
  });

  it('rejects a request without the key the same way /v1/messages does', async () => {
    const withoutKey = await router.post('/opencode/v1/messages', {
      model: 'claude-sonnet-4-5',
      max_tokens: 8,
      messages: [],
    });
    const onDefaultRoute = await router.post('/v1/messages', {
      model: 'claude-sonnet-4-5',
      max_tokens: 8,
      messages: [],
    });

    assert.equal(withoutKey.status, 401);
    assert.equal(withoutKey.status, onDefaultRoute.status);
    assert.deepEqual(JSON.parse(withoutKey.body), JSON.parse(onDefaultRoute.body));
    assert.equal(router.upstreamRequests.length, 0);
  });

  it('forwards a request with the key and attributes its usage to the named client', async () => {
    router.queueResponse(upstreamJsonResponse());

    const response = await router.post(
      '/opencode/v1/messages',
      { model: 'claude-sonnet-4-5', max_tokens: 8, messages: [{ role: 'user', content: 'hello' }] },
      { 'x-api-key': `acme:${ROUTER_API_KEY}` }
    );

    assert.equal(response.status, 200);
    await router.waitForRecordedRequests(1);
    // With ROUTER_API_KEY set, bearer passthrough is off and the router's own token pays for the
    // request on this route as on the default route.
    assert.equal(router.upstreamRequests[0].headers.authorization, `Bearer ${TEST_OAUTH_TOKEN}`);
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
  });
});
