import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  billingContentHash,
  billingHeader,
  buildSystemBlocks,
  MAX_SSE_LINE_BYTES,
  rewriteOpenCodeRequest,
  sanitizeSystemText,
  stripToolPrefixes,
  stripToolPrefixesFromStream,
  versionSuffix,
} from '../src/router/opencode-compat.js';
import type { AnthropicRequest, AnthropicResponse } from '../src/types.js';

/**
 * A request in the shape OpenCode sends: its identity in the system prompt, the phrases the
 * classifier keys on, text in blocks that carry cache_control, and tools used earlier in the
 * conversation. The first user message is `hello`, so the billing header derived from it has
 * known values.
 */
const OPENCODE_REQUEST: AnthropicRequest = {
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
      input_schema: { type: 'object', properties: {}, required: [] },
    },
  ],
};

/** Returns a stream that emits each element of `chunks` as one stream chunk, in order. */
function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
}

const IDENTITY = "You are a Claude agent, built on Anthropic's Claude Agent SDK.";

// The expected values were computed with sha256sum, independently of the code under test.
// sha256("hello") starts with 2cf24. The characters of "hello" at positions 4, 7 and 20 are "o",
// "0" and "0", because a position past the end of the text contributes "0", and sha256 of the
// salt, "o00" and the version 2.1.337 starts with 946. The characters of "The quick brown fox"
// at those positions are "q", "c" and "0", and sha256 of the salt, "qc0" and the same version
// starts with b4c. The suffix changes when the version does: the same inputs with the version
// 2.1.284 give b93 and 94f.
describe('billing header', () => {
  it('uses the first five hex characters of the SHA-256 of the first user message text', () => {
    assert.equal(billingContentHash('hello'), '2cf24');
    assert.equal(billingContentHash('The quick brown fox'), '5cac4');
  });

  it('derives the version suffix from the salt, three sampled characters and the version', () => {
    assert.equal(versionSuffix('hello', '2.1.337'), '946');
    assert.equal(versionSuffix('The quick brown fox', '2.1.337'), 'b4c');
    assert.equal(versionSuffix('hello', '2.1.284'), 'b93');
    assert.equal(versionSuffix('The quick brown fox', '2.1.284'), '94f');
  });

  it('formats the header as the first system block', () => {
    assert.equal(
      billingHeader(OPENCODE_REQUEST.messages, '2.1.337'),
      'x-anthropic-billing-header: cc_version=2.1.337.946; cc_entrypoint=sdk-cli; cch=2cf24;'
    );
  });
});

describe('system prompt', () => {
  it('drops any paragraph that contains the OpenCode identity, wherever it is', () => {
    assert.equal(
      sanitizeSystemText('Keep one.\n\nThis mentions You are OpenCode in passing.\n\nKeep two.'),
      'Keep one.\n\nKeep two.'
    );
  });

  it('drops paragraphs that contain a removal anchor', () => {
    assert.equal(
      sanitizeSystemText('See github.com/anomalyco/opencode.\n\nSee opencode.ai/docs.\n\nKeep me.'),
      'Keep me.'
    );
  });

  it('applies both inline replacements to every occurrence in the paragraphs it keeps', () => {
    assert.equal(
      sanitizeSystemText(
        'if OpenCode honestly. Here is some useful information about the environment you are running in:\nAgain: if OpenCode honestly.'
      ),
      'if the assistant honestly. Environment context you are running in:\nAgain: if the assistant honestly.'
    );
  });

  it('leaves a prompt with nothing to remove as it was', () => {
    assert.equal(
      sanitizeSystemText('First.\n\nSecond line of the same paragraph.'),
      'First.\n\nSecond line of the same paragraph.'
    );
  });

  it('sends the billing header, then the identity line, then the sanitized client blocks', () => {
    const rewritten = rewriteOpenCodeRequest(OPENCODE_REQUEST, '2.1.337');
    assert.deepEqual(rewritten.system, [
      {
        type: 'text',
        text: 'x-anthropic-billing-header: cc_version=2.1.337.946; cc_entrypoint=sdk-cli; cch=2cf24;',
      },
      { type: 'text', text: IDENTITY },
      { type: 'text', text: 'This paragraph survives.', cache_control: { type: 'ephemeral' } },
      {
        type: 'text',
        text: 'Keep this paragraph. Answer honestly only if the assistant honestly deserves it.\n\nEnvironment context you are running in:\nPlatform: linux',
      },
    ]);
  });

  it('omits the billing header and keeps the identity line when there is no user message', () => {
    const rewritten = rewriteOpenCodeRequest(
      {
        ...OPENCODE_REQUEST,
        messages: [{ role: 'assistant', content: 'Hello' }],
      },
      '2.1.337'
    );
    assert.deepEqual(rewritten.system, [
      { type: 'text', text: IDENTITY },
      { type: 'text', text: 'This paragraph survives.', cache_control: { type: 'ephemeral' } },
      {
        type: 'text',
        text: 'Keep this paragraph. Answer honestly only if the assistant honestly deserves it.\n\nEnvironment context you are running in:\nPlatform: linux',
      },
    ]);
  });

  it('drops client blocks that are empty after sanitization', () => {
    const rewritten = rewriteOpenCodeRequest({
      ...OPENCODE_REQUEST,
      system: [
        {
          type: 'text',
          text: 'You are OpenCode, an AI coding assistant.',
          cache_control: { type: 'ephemeral' },
        },
        { type: 'text', text: 'Docs live at opencode.ai/docs.' },
        { type: 'text', text: 'This paragraph survives.' },
      ],
    }, '2.1.337');
    assert.deepEqual(rewritten.system, [
      {
        type: 'text',
        text: 'x-anthropic-billing-header: cc_version=2.1.337.946; cc_entrypoint=sdk-cli; cch=2cf24;',
      },
      { type: 'text', text: IDENTITY },
      { type: 'text', text: 'This paragraph survives.' },
    ]);
  });

  it('sends only the billing header and the identity line when the request has no system field', () => {
    const rewritten = rewriteOpenCodeRequest({ ...OPENCODE_REQUEST, system: undefined }, '2.1.337');
    assert.deepEqual(rewritten.system, [
      {
        type: 'text',
        text: 'x-anthropic-billing-header: cc_version=2.1.337.946; cc_entrypoint=sdk-cli; cch=2cf24;',
      },
      { type: 'text', text: IDENTITY },
    ]);
  });
});

describe('tool names', () => {
  it('prefixes tool definitions and tool_use blocks', () => {
    const rewritten = rewriteOpenCodeRequest(OPENCODE_REQUEST, '2.1.337');
    assert.equal(rewritten.tools?.[0].name, 'mcp_Bash');
    const toolUse = rewritten.messages[1].content as Array<Record<string, unknown>>;
    assert.equal(toolUse[0].name, 'mcp_Bash');
  });

  it('gives a prefixed tool name back its lowercase form in a JSON response', () => {
    const response = JSON.parse('{"content":[{"type":"tool_use","name":"mcp_Bash","input":{}}]}');
    stripToolPrefixes(response);
    assert.deepEqual(response, { content: [{ type: 'tool_use', name: 'bash', input: {} }] });
  });

  it('strips the prefix from a tool name split across stream chunks', async () => {
    const chunks = [
      'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"tool_use","na',
      'me":"mcp_Bas',
      'h","input":{}}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n',
    ].map((chunk) => new TextEncoder().encode(chunk));
    const stream = stripToolPrefixesFromStream(streamOf(chunks));
    const output = new Response(stream).text();
    assert.equal(
      await output,
      'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"tool_use","name":"bash","input":{}}}\n\n' +
        'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    );
  });

  it('emits a complete line as soon as it arrives, without waiting for the rest of the stream', async () => {
    let sourceController!: ReadableStreamDefaultController<Uint8Array>;
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        sourceController = controller;
      },
    });
    const reader = stripToolPrefixesFromStream(source).getReader();
    sourceController.enqueue(
      new TextEncoder().encode(
        'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"tool_use","name":"mcp_Bash"}}\n'
      )
    );
    // Only the first line has been written to the source. The transform must emit it now.
    assert.deepEqual(await reader.read(), {
      done: false,
      value: new TextEncoder().encode(
        'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"tool_use","name":"bash"}}\n'
      ),
    });
    sourceController.enqueue(
      new TextEncoder().encode(
        'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"tool_use","name":"mcp_Read_file"}}'
      )
    );
    sourceController.close();
    // The data line of the second event has no line break yet, so it is the last thing the
    // stream emits, on its own, when the source closes.
    assert.deepEqual(await reader.read(), {
      done: false,
      value: new TextEncoder().encode('event: content_block_start\n'),
    });
    assert.deepEqual(await reader.read(), {
      done: false,
      value: new TextEncoder().encode(
        'data: {"type":"content_block_start","content_block":{"type":"tool_use","name":"read_file"}}'
      ),
    });
    assert.deepEqual(await reader.read(), { done: true, value: undefined });
    reader.releaseLock();
  });

  it('fails a line longer than the maximum line size', async () => {
    const oversized = new Uint8Array(MAX_SSE_LINE_BYTES + 1).fill(0x61);
    const reader = stripToolPrefixesFromStream(streamOf([oversized])).getReader();
    await assert.rejects(reader.read(), /Stream line exceeds/);
  });
  it('fails an oversized line also when its line break arrives in the same chunk', async () => {
    const oversized = new Uint8Array(MAX_SSE_LINE_BYTES + 1).fill(0x61);
    const withLineBreak = new Uint8Array(oversized.length + 1);
    withLineBreak.set(oversized);
    withLineBreak[oversized.length] = 0x0a;
    const reader = stripToolPrefixesFromStream(streamOf([withLineBreak])).getReader();
    await assert.rejects(reader.read(), /Stream line exceeds/);
  });

  it('rewrites only the tool name in a JSON response and leaves the same text elsewhere alone', () => {
    const response: AnthropicResponse = JSON.parse(
      '{"id":"msg_1","type":"message","role":"assistant","model":"m","stop_reason":null,"stop_sequence":null,' +
        '"usage":{"input_tokens":1,"output_tokens":1},' +
        '"content":[' +
        '{"type":"tool_use","name":"mcp_Bash","input":{"name":"mcp_Example"}},' +
        '{"type":"text","text":"The JSON field \\"name\\":\\"mcp_Example\\" is quoted here."}]}'
    );
    stripToolPrefixes(response);
    assert.deepEqual(response.content, [
      { type: 'tool_use', name: 'bash', input: { name: 'mcp_Example' } },
      { type: 'text', text: 'The JSON field "name":"mcp_Example" is quoted here.' },
    ]);
  });

  it('rewrites only the data line after event: content_block_start in a stream', async () => {
    const streamText = [
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{}}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"name\":\"mcp_Example\"}"}}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","name":"mcp_Example","text":""}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"a name mcp_Example and \"name\":\"mcp_Example\""}}',
      '',
      '',
    ].join('\n');
    const output = new Response(
      stripToolPrefixesFromStream(streamOf([new TextEncoder().encode(streamText)]))
    ).text();
    assert.equal(
      await output,
      streamText.replace(
        '"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{}',
        '"type":"tool_use","id":"toolu_1","name":"bash","input":{}'
      )
    );
  });

  const TOOL_USE_START =
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{}}}';

  const streamTextOf = async (chunks: string[]): Promise<string> => {
    const stream = stripToolPrefixesFromStream(
      streamOf(chunks.map((chunk) => new TextEncoder().encode(chunk)))
    );
    return new Response(stream).text();
  };

  it('leaves a nested name on the content_block_start line unchanged', async () => {
    const line =
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{"name":"mcp_Example"}}}';
    assert.equal(
      await streamTextOf(['event: content_block_start\n' + line + '\n\n']),
      'event: content_block_start\n' +
        'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_1","name":"bash","input":{"name":"mcp_Example"}}}\n\n'
    );
  });

  it('rewrites a line whose carriage return and line feed are split across chunks', async () => {
    const chunks = [
      'event: content_block_start\r',
      '\n' + TOOL_USE_START + '\r',
      '\nevent: message_stop\r\ndata: {"type":"message_stop"}\r\n',
    ];
    assert.equal(
      await streamTextOf(chunks),
      'event: content_block_start\r\n' +
        TOOL_USE_START.replace('"mcp_Bash"', '"bash"') +
        '\r\nevent: message_stop\r\ndata: {"type":"message_stop"}\r\n'
    );
  });

  it('rewrites the data line also when type is not its first key', async () => {
    const text =
      'event: content_block_start\n' +
      'data: {"content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{}},"type":"content_block_start","index":0}\n\n';
    assert.equal(await streamTextOf([text]), text.replace('"mcp_Bash"', '"bash"'));
  });

  it('rewrites the data line also when a comment line follows the event line', async () => {
    const text = 'event: content_block_start\n: a comment in a stream\n' + TOOL_USE_START + '\n\n';
    assert.equal(await streamTextOf([text]), text.replace('"mcp_Bash"', '"bash"'));
  });

  it('leaves a line whose field is "data :" alone, because it is not a data line', async () => {
    const text =
      'data : {"type":"content_block_start","content_block":{"type":"tool_use","name":"mcp_Bash"}}\n';
    assert.equal(await streamTextOf([text]), text);
  });

  it('rewrites a data line that holds a raw line separator in a string value', async () => {
    // A dot in a regular expression does not match this character, which JSON allows inside a
    // string value. The rewrite must not depend on one.
    const lineSeparator = String.fromCharCode(0x2028);
    const text =
      'data: {"content_block":{"type":"tool_use","id":"a' +
      lineSeparator +
      'b","name":"mcp_Bash"},"type":"content_block_start"}\n';
    assert.equal(await streamTextOf([text]), text.replace('"mcp_Bash"', '"bash"'));
  });

  it('rewrites the name of a tool_use block start and leaves every other line as it was', async () => {
    // The data line is written out again from the parsed event. For the line Anthropic sends,
    // which holds strings and the index of the block, the result must be the original line with
    // only the name changed, and the other lines must keep their bytes.
    const dataLine =
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_Bash","input":{}}}';
    const linesIn = [
      'event: content_block_start',
      dataLine,
      '',
      'event: message_stop',
      'data: {"type":"message_stop"}',
      '',
    ];
    const text = linesIn.join('\n') + '\n';

    const output = await streamTextOf([text]);

    assert.equal(output, text.replace('"name":"mcp_Bash"', '"name":"bash"'));
  });

  it('rewrites the real name of a tool_use block start, not a name nested before it', async () => {
    const text =
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_1","metadata":{"content_block":{"name":"mcp_Other"}},"name":"mcp_Bash"}}\n';
    const event = JSON.parse((await streamTextOf([text])).trim().slice('data: '.length));
    assert.equal(event.content_block.name, 'bash');
    assert.equal(event.content_block.metadata.content_block.name, 'mcp_Other');
  });

  it('rewrites a tool_use block start whose earlier string value holds a brace', async () => {
    const text =
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"a{b","name":"mcp_Bash"}}\n';
    const event = JSON.parse((await streamTextOf([text])).trim().slice('data: '.length));
    assert.equal(event.content_block.id, 'a{b');
    assert.equal(event.content_block.name, 'bash');
  });

  it('rewrites a tool_use block start whose name is spelled with an escape', async () => {
    const text =
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_1","name":"mcp_\\u0042ash"}}\n';
    const event = JSON.parse((await streamTextOf([text])).trim().slice('data: '.length));
    assert.equal(event.content_block.name, 'bash');
  });

  it('passes a long line that arrives in one-byte chunks through unchanged', async () => {
    // Spreading the held pieces of this line into one call would exceed the limit on the
    // number of arguments long before the size limit of a line was reached. The source hands
    // out one byte per pull, and the last of them is the line feed, so the line is completed
    // in the transform rather than at the end of the stream.
    const line = 'x'.repeat(150 * 1024) + '\n';
    const bytes = new TextEncoder().encode(line);
    let position = 0;
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(bytes.subarray(position, position + 1));
        position++;
        if (position === bytes.byteLength) {
          controller.close();
        }
      },
    });
    const output = await new Response(stripToolPrefixesFromStream(source)).text();
    assert.equal(output, line);
  });

  it('passes a tool_use block start whose name has no prefix through unchanged', async () => {
    const text =
      'data: {"type":"content_block_start","content_block":{"type":"tool_use","name":"bash"}}\n';
    assert.equal(await streamTextOf([text]), text);
  });

  it('handles a chunk of two hundred thousand lines in one pass over the bytes', async () => {
    // A chunk with this many lines took tens of seconds while the transform searched for the
    // next line terminator again from the start of the remaining bytes for every line.
    const lineFeeds = '\n'.repeat(200000);
    const text = lineFeeds.slice(0, 100000) + TOOL_USE_START + '\n' + lineFeeds.slice(100000);
    assert.equal(await streamTextOf([text]), text.replace('"mcp_Bash"', '"bash"'));
  });

  it('accepts a chunk of many short lines whose total length is over the limit', async () => {
    const line = 'x'.repeat(4096) + '\n';
    const text = line.repeat(Math.ceil(MAX_SSE_LINE_BYTES / line.length) + 1);
    assert.equal(await streamTextOf([text]), text);
  });

  it('round-trips names that start with a capital letter only approximately, as the plugin does', () => {
    const rewritten = rewriteOpenCodeRequest({
      ...OPENCODE_REQUEST,
      tools: [{ name: 'Bash', description: '', input_schema: { type: 'object', properties: {} } }],
    }, '2.1.337');
    assert.equal(rewritten.tools?.[0].name, 'mcp_Bash');
    const response = {
      content: [{ type: 'tool_use', name: rewritten.tools[0].name }],
    } as unknown as AnthropicResponse;
    stripToolPrefixes(response);
    assert.equal(response.content[0].name, 'bash');
  });
});
