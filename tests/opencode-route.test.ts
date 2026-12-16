import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { startTestRouter, TestRouter } from './helpers/test-router.js';
import type { AnthropicRequest } from '../src/types.js';

const GOLDEN_V1_UPSTREAM_REQUEST = JSON.parse(
  readFileSync(new URL('./fixtures/v1-messages-upstream.json', import.meta.url), 'utf-8')
);

/**
 * The same request is sent to both routes. The fixture holds what the default route sent upstream
 * before the OpenCode route existed, so the test proves that route did not change.
 */
const REQUEST: AnthropicRequest = {
  model: 'claude-sonnet-4-5',
  max_tokens: 1024,
  system: [
    {
      type: 'text',
      text: 'You are OpenCode, an AI coding assistant made by the OpenCode team.\n\nThis paragraph survives.',
      cache_control: { type: 'ephemeral' },
    },
    {
      type: 'text',
      text: 'Keep this paragraph. Answer honestly only if OpenCode honestly deserves it.\n\nHere is some useful information about the environment you are running in:\nPlatform: linux\n\nRead github.com/anomalyco/opencode before starting.\n\nDocs live at opencode.ai/docs.',
    },
  ],
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'bash', input: { command: 'ls' } }],
    },
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'file.txt' }],
    },
  ],
  tools: [
    {
      name: 'bash',
      description: 'Run a command',
      input_schema: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
    },
    {
      name: 'read_file',
      description: 'Read a file',
      input_schema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
  ],
};

const CLIENT_BETA_HEADER = { 'anthropic-beta': 'context-management-2025-06-27' };

const JSON_RESPONSE_BODY = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-sonnet-4-5',
  content: [{ type: 'tool_use', id: 'toolu_1', name: 'mcp_Bash', input: { command: 'ls' } }],
  stop_reason: 'tool_use',
  stop_sequence: null,
  usage: { input_tokens: 11, output_tokens: 7 },
};

const STREAM_CHUNKS = [
  'event: message_start\ndata: {"type":"message_start","message":{"model":"claude-sonnet-4-5","usage":{"input_tokens":11,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","na',
  'me":"mcp_Bas',
  'h","input":{}}}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":7}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

function streamResponse(chunks: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new TextEncoder().encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Returns an event stream response that fails after `firstEvent` has been read by the client of
 * the stream, or at once when it is null. The error is raised on a later pull on purpose: a
 * stream that is errored while its first chunk is still queued drops that chunk, and the test
 * needs the first event to reach the router.
 */
function failingStreamResponse(firstEvent: string | null): Response {
  let firstEventDelivered = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (firstEvent !== null && !firstEventDelivered) {
        firstEventDelivered = true;
        controller.enqueue(new TextEncoder().encode(firstEvent));
        return;
      }
      controller.error(new Error('Upstream stream broke'));
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

// This group runs first in the file because the usage counters it reads keep growing with every
// request the process makes, so only a group that starts from zero can check exact numbers.
describe('usage statistics on POST /opencode/v1/messages', () => {
  let router: TestRouter;

  before(async () => {
    router = await startTestRouter({});
  });

  after(async () => {
    await router.close();
  });

  it('records a JSON response and a streamed response for the client', async () => {
    router.queueResponse(jsonResponse(JSON_RESPONSE_BODY));
    router.queueResponse(streamResponse(STREAM_CHUNKS));
    // Without ROUTER_API_KEY the router cannot split a name off the presented key, so the usage
    // of every client is recorded under "unknown".
    await router.post('/opencode/v1/messages', REQUEST, { authorization: 'Bearer client-token' });
    await router.post('/opencode/v1/messages', REQUEST, { authorization: 'Bearer client-token' });
    await router.waitForRecordedRequests(2);

    const usage = JSON.parse(router.readUsageFile());
    assert.deepEqual(usage, {
      unknown: {
        [Object.keys(usage.unknown)[0]]: {
          'claude-sonnet-4-5': {
            requests: 2,
            input_tokens: 22,
            output_tokens: 14,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
          },
        },
      },
    });
  });
});

describe('POST /opencode/v1/messages', () => {
  let router: TestRouter;

  before(async () => {
    router = await startTestRouter({});
  });

  after(async () => {
    await router.close();
  });

  it('sends the rewritten request upstream in the Claude Code wire format', async () => {
    router.queueResponse(jsonResponse(JSON_RESPONSE_BODY));

    const response = await router.post('/opencode/v1/messages', REQUEST, CLIENT_BETA_HEADER);

    assert.equal(response.status, 200);
    assert.equal(router.upstreamRequests.length, 1);
    const upstream = router.upstreamRequests[0];
    assert.equal(upstream.url, 'https://api.anthropic.com/v1/messages?beta=true');
    assert.deepEqual(upstream.headers, {
      'anthropic-beta':
        'oauth-2025-04-20,interleaved-thinking-2025-05-14,context-management-2025-06-27',
      'anthropic-version': '2023-06-01',
      authorization: 'Bearer test-router-oauth-token',
      'content-type': 'application/json',
      'user-agent': 'claude-cli/2.1.337 (external, cli)',
    });
    assert.deepEqual(JSON.parse(upstream.bodyText), {
      model: 'claude-sonnet-4-5',
      max_tokens: 1024,
      system: [
        {
          type: 'text',
          text: 'x-anthropic-billing-header: cc_version=2.1.337.946; cc_entrypoint=sdk-cli; cch=2cf24;',
        },
        { type: 'text', text: "You are a Claude agent, built on Anthropic's Claude Agent SDK." },
        { type: 'text', text: 'This paragraph survives.', cache_control: { type: 'ephemeral' } },
        {
          type: 'text',
          text: 'Keep this paragraph. Answer honestly only if the assistant honestly deserves it.\n\nEnvironment context you are running in:\nPlatform: linux',
        },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'toolu_1', name: 'mcp_Bash', input: { command: 'ls' } },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'file.txt' }],
        },
      ],
      tools: [
        {
          name: 'mcp_Bash',
          description: 'Run a command',
          input_schema: {
            type: 'object',
            properties: { command: { type: 'string' } },
            required: ['command'],
          },
        },
        {
          name: 'mcp_Read_file',
          description: 'Read a file',
          input_schema: {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          },
        },
      ],
    });
  });

  it('uses the client bearer token upstream when bearer passthrough is enabled', async () => {
    router.queueResponse(jsonResponse(JSON_RESPONSE_BODY));

    await router.post('/opencode/v1/messages', REQUEST, { authorization: 'Bearer client-token' });

    assert.equal(router.upstreamRequests.at(-1)?.headers.authorization, 'Bearer client-token');
  });

  it('gives the client its own tool name back in a JSON response', async () => {
    router.queueResponse(jsonResponse(JSON_RESPONSE_BODY));

    const response = await router.post('/opencode/v1/messages', REQUEST);

    assert.deepEqual(JSON.parse(response.body).content, [
      { type: 'tool_use', id: 'toolu_1', name: 'bash', input: { command: 'ls' } },
    ]);
    // The body changed on its way to the client, so its length header must match the new body.
    assert.equal(response.headers['content-length'], String(Buffer.byteLength(response.body)));
  });

  it('strips tool names from a stream, also when a name is split across chunks', async () => {
    router.queueResponse(streamResponse(STREAM_CHUNKS));

    const response = await router.post('/opencode/v1/messages', REQUEST);

    assert.equal(
      response.body,
      STREAM_CHUNKS.join('').replace('"name":"mcp_Bash"', '"name":"bash"')
    );
    assert.equal(response.headers['content-type'], 'text/event-stream');
    assert.equal(response.headers['content-length'], undefined);
  });

  // An error envelope from upstream has no content blocks. It must reach the client with its own
  // status and body instead of turning into an error of the router.
  for (const [status, errorType] of [
    [401, 'authentication_error'],
    [429, 'overloaded_error'],
  ] as const) {
    it(`passes an upstream ${status} error envelope through with its status and body`, async () => {
      const errorEnvelope = { type: 'error', error: { type: errorType, message: 'Refused' } };
      router.queueResponse(new Response(JSON.stringify(errorEnvelope), { status }));

      const response = await router.post('/opencode/v1/messages', REQUEST);

      assert.equal(response.status, status);
      assert.deepEqual(JSON.parse(response.body), errorEnvelope);
    });
  }

  it('ends the response when the upstream stream fails after an event reached the client', async () => {
    const firstEvent = STREAM_CHUNKS[0];
    router.queueResponse(failingStreamResponse(firstEvent));

    // Without an end of the response, this request would wait for the rest of the stream forever.
    const response = await router.post('/opencode/v1/messages', REQUEST);

    assert.equal(response.status, 200);
    assert.equal(response.body, firstEvent);
  });

  it('answers with the JSON error when the first line of a stream is too long', async () => {
    // The first line arrives in pieces, none of which is a complete line, and together they
    // are longer than the limit. The router must not write an empty chunk to the client before
    // the limit is hit, because that would send a 200 status line that cannot be taken back.
    const piece = 'a'.repeat(3 * 1024 * 1024);
    router.queueResponse(streamResponse([piece, piece + '\n']));

    const response = await router.post('/opencode/v1/messages', REQUEST);

    assert.equal(response.status, 500);
    assert.match(String(response.headers['content-type']), /^application\/json/);
    assert.match(JSON.parse(response.body).error.message, /Stream line exceeds/);
  });

  it('sends the error as JSON when the upstream stream fails before anything was written', async () => {
    router.queueResponse(failingStreamResponse(null));

    const response = await router.post('/opencode/v1/messages', REQUEST);

    assert.equal(response.status, 500);
    // The streaming branch has set the event stream content type by then; the error must
    // still arrive as JSON.
    assert.match(String(response.headers['content-type']), /^application\/json/);
    assert.deepEqual(JSON.parse(response.body), {
      error: { type: 'internal_error', message: 'Upstream stream broke' },
    });
  });
});

describe('POST /v1/messages with the OpenCode route present', () => {
  let router: TestRouter;

  before(async () => {
    router = await startTestRouter({});
  });

  after(async () => {
    await router.close();
  });

  it('sends upstream the same request and headers as before the OpenCode route existed', async () => {
    router.queueResponse(jsonResponse(JSON_RESPONSE_BODY));

    const response = await router.post('/v1/messages', REQUEST, CLIENT_BETA_HEADER);

    assert.equal(response.status, 200);
    const upstream = router.upstreamRequests[0];
    assert.equal(upstream.url, GOLDEN_V1_UPSTREAM_REQUEST.url);
    assert.deepEqual(upstream.headers, GOLDEN_V1_UPSTREAM_REQUEST.headers);
    assert.equal(upstream.bodyText, JSON.stringify(GOLDEN_V1_UPSTREAM_REQUEST.body));
    assert.equal(
      JSON.parse(upstream.bodyText).system[0].text,
      "You are Claude Code, Anthropic's official CLI for Claude."
    );
    assert.ok(!upstream.bodyText.includes('mcp_'));
    assert.ok(!upstream.bodyText.includes('billing-header'));
  });

  it('passes a stream through unchanged, prefix included', async () => {
    router.queueResponse(streamResponse(STREAM_CHUNKS));

    const response = await router.post('/v1/messages', REQUEST);

    assert.equal(response.body, STREAM_CHUNKS.join(''));
  });
});
