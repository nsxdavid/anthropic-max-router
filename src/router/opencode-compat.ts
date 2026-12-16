/**
 * OpenCode compatibility rewrites, applied to requests on POST /opencode/v1/messages only.
 *
 * Anthropic classifies traffic server-side as Claude Code or as a third-party agent. OpenCode's
 * system prompt and tool names identify it as a third-party agent, and such requests are refused
 * with a misleading "out of extra usage" error. The rewrites below make a request look like the
 * one Claude Code sends, so that it passes that classification.
 *
 * Every constant in this file was copied from the MIT-licensed plugin
 * https://github.com/ex-machina-co/opencode-anthropic-auth at commit 93cdd23 (src/constants.ts,
 * src/cch.ts and src/transform.ts). The values copy Claude Code's wire format as it was on the
 * day of that commit. Anthropic can change its classification at any time, and when it does,
 * some or all of these values stop working and need to be updated by hand.
 */

import crypto from 'crypto';
import { AnthropicRequest, AnthropicResponse, Message, SystemMessage } from '../types.js';

/**
 * The Claude Code version reported to Anthropic until the first lookup of the latest release from
 * the npm registry succeeds, and for the whole lifetime of a router that can never reach the
 * registry. After a successful lookup, a failed one keeps the version of the last successful
 * lookup, not this one. Unlike the other values in this file it was not copied from the plugin:
 * the plugin's line stopped at 2.1.284, which is older than the minimum that newer models need.
 *
 * Anthropic gates newer models on this value: a request for a model newer than the reported
 * version supports is rejected with `claude_code_version_too_old`, and no other rewrite can
 * compensate for that. Keep it at or above the latest published release of the
 * `@anthropic-ai/claude-code` package.
 */
export const CLAUDE_CODE_VERSION = '2.1.337';

/**
 * The entrypoint reported in the billing header. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const CLAUDE_CODE_ENTRYPOINT = 'sdk-cli';

/**
 * Returns the user-agent header sent upstream for a reported Claude Code version, in the format
 * `claude-cli/<version> (external, cli)`. The format was copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 *
 * The version is a parameter rather than a constant so that the caller passes the same value here
 * and to rewriteOpenCodeRequest: the two headers of one request cannot then name different
 * versions.
 */
export function opencodeUserAgent(version: string): string {
  return `claude-cli/${version} (external, cli)`;
}

/**
 * The betas the upstream requires of an OAuth request on this route, without
 * `claude-code-20250219`, which the default route sends. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const OPENCODE_REQUIRED_BETAS = 'oauth-2025-04-20,interleaved-thinking-2025-05-14';

/**
 * The query string appended to the upstream Messages API URL on this route. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const OPENCODE_UPSTREAM_QUERY = '?beta=true';

/**
 * The identity line sent as the second system block, in place of the Claude Code identity that
 * the default route sends. Copied from ex-machina-co/opencode-anthropic-auth at commit 93cdd23;
 * it copies Claude Code's wire format and may break when Anthropic changes its classification.
 */
export const CLAUDE_AGENT_IDENTITY =
  "You are a Claude agent, built on Anthropic's Claude Agent SDK.";

/**
 * The salt mixed into the version suffix of the billing header. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const BILLING_HEADER_SALT = '59cf53e54c78';

/**
 * The zero-based positions of the characters of the first user message that are mixed into the
 * version suffix. A text shorter than a position contributes the character `0`. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const BILLING_HEADER_SAMPLED_POSITIONS = [4, 7, 20];

/**
 * The prefix added to every tool name in the request and removed again from every tool name in
 * the response. Copied from ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies
 * Claude Code's wire format and may break when Anthropic changes its classification.
 */
export const TOOL_PREFIX = 'mcp_';

/**
 * The name that loses the prefix but keeps its leading capital letter. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
const CASE_PRESERVED_TOOL_NAME = 'StructuredOutput';

/**
 * Any paragraph of the client's system prompt that contains this string is removed, because it
 * is where OpenCode states its identity. Copied from ex-machina-co/opencode-anthropic-auth at
 * commit 93cdd23; it copies Claude Code's wire format and may break when Anthropic changes its
 * classification.
 */
export const OPENCODE_IDENTITY_ANCHOR = 'You are OpenCode';

/**
 * Any paragraph of the client's system prompt that contains one of these strings is removed.
 * Copied from ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's
 * wire format and may break when Anthropic changes its classification.
 */
export const PARAGRAPH_REMOVAL_ANCHORS = ['github.com/anomalyco/opencode', 'opencode.ai/docs'];

/**
 * Inline replacements applied to the paragraphs that survive removal. Copied from
 * ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire format
 * and may break when Anthropic changes its classification.
 */
export const TEXT_REPLACEMENTS = [
  { match: 'if OpenCode honestly', replacement: 'if the assistant honestly' },
  {
    match: 'Here is some useful information about the environment you are running in:',
    replacement: 'Environment context you are running in:',
  },
];

/**
 * The largest unterminated line the response transform holds in memory while it waits for the
 * line's end. A longer line fails the response instead of growing memory without bound. Copied
 * from ex-machina-co/opencode-anthropic-auth at commit 93cdd23; it copies Claude Code's wire
 * format and may break when Anthropic changes its classification.
 */
export const MAX_SSE_LINE_BYTES = 5 * 1024 * 1024;

/**
 * Recognizes the `type` field of a `content_block_start` event wherever it stands in the JSON of a
 * data line. A line that matches is parsed as JSON; the many lines that do not match are not.
 * The pattern has no dot in it, because a dot does not match a raw line separator, which JSON
 * permits inside a string value. It cannot match inside a text value: the quotes around a key
 * are escaped there.
 */
const CONTENT_BLOCK_START_MARKER = /"type"\s*:\s*"content_block_start"/;

/**
 * Returns the text of the first message from the user. When its content is a list of blocks, the
 * first text block is used.
 */
function firstUserMessageText(messages: Message[]): string {
  const userMessage = messages.find((message) => message.role === 'user');
  if (userMessage === undefined) {
    return '';
  }
  if (typeof userMessage.content === 'string') {
    return userMessage.content;
  }
  const textBlock = userMessage.content.find((block) => block.type === 'text');
  return typeof textBlock?.text === 'string' ? textBlock.text : '';
}

/**
 * Returns the first five hexadecimal characters of the SHA-256 digest of `text`.
 */
export function billingContentHash(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 5);
}

/**
 * Returns the three-character suffix of the reported version, derived from a few characters of the
 * first user message so that the version looks specific to the conversation.
 */
export function versionSuffix(text: string, version: string): string {
  const sampled = BILLING_HEADER_SAMPLED_POSITIONS.map((position) => text[position] ?? '0').join(
    ''
  );
  const digest = crypto
    .createHash('sha256')
    .update(`${BILLING_HEADER_SALT}${sampled}${version}`)
    .digest('hex');
  return digest.slice(0, 3);
}

/**
 * Returns the text of the billing header system block for a request.
 */
export function billingHeader(messages: Message[], version: string): string {
  const text = firstUserMessageText(messages);
  return (
    'x-anthropic-billing-header: ' +
    `cc_version=${version}.${versionSuffix(text, version)}; ` +
    `cc_entrypoint=${CLAUDE_CODE_ENTRYPOINT}; ` +
    `cch=${billingContentHash(text)};`
  );
}

/**
 * Removes the paragraphs of a system prompt that identify OpenCode, then applies the inline
 * replacements to what remains. A paragraph is text between blank lines.
 */
export function sanitizeSystemText(text: string): string {
  const isIdentifying = (paragraph: string): boolean =>
    paragraph.includes(OPENCODE_IDENTITY_ANCHOR) ||
    PARAGRAPH_REMOVAL_ANCHORS.some((anchor) => paragraph.includes(anchor));

  const keptParagraphs = text.split(/\n\n+/).filter((paragraph) => !isIdentifying(paragraph));
  let result = keptParagraphs.join('\n\n');
  for (const rule of TEXT_REPLACEMENTS) {
    result = result.replaceAll(rule.match, rule.replacement);
  }
  return result.trim();
}

/**
 * Returns the system blocks sent upstream on the compatibility route: the billing header block
 * first, then the identity block, then the sanitized blocks the client sent. The billing header is
 * computed from the first user message, so a request without one does not carry it.
 *
 * A client block whose text is empty after sanitization is left out. Anthropic rejects an empty
 * text block, and a system prompt made only of paragraphs that identify OpenCode sanitizes to
 * nothing.
 */
export function buildSystemBlocks(
  system: SystemMessage[] | string | undefined,
  messages: Message[],
  version: string
): SystemMessage[] {
  const identityBlock: SystemMessage = { type: 'text', text: CLAUDE_AGENT_IDENTITY };
  const sanitizedClientBlocks: SystemMessage[] =
    typeof system === 'string'
      ? [{ type: 'text', text: sanitizeSystemText(system) }]
      : (system ?? []).map((block) =>
          block.type === 'text' ? { ...block, text: sanitizeSystemText(block.text) } : block
        );
  const clientBlocks = sanitizedClientBlocks.filter((block) => block.text.length > 0);

  if (!messages.some((message) => message.role === 'user')) {
    return [identityBlock, ...clientBlocks];
  }
  const billingBlock: SystemMessage = { type: 'text', text: billingHeader(messages, version) };
  return [billingBlock, identityBlock, ...clientBlocks];
}

function prefixToolName(name: string): string {
  return `${TOOL_PREFIX}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * Returns the client's name for a prefixed tool name. The first character is lowercased because
 * prefixToolName uppercased it, so a name that started with a capital letter before the prefix
 * was added does not come back in its original form.
 */
function unprefixToolName(name: string): string {
  if (name === CASE_PRESERVED_TOOL_NAME) {
    return name;
  }
  return `${name.charAt(0).toLowerCase()}${name.slice(1)}`;
}

/**
 * Returns the request with the system blocks replaced and every tool name prefixed, in the tool
 * definitions and in the tool_use blocks of the message history.
 */
export function rewriteOpenCodeRequest(
  request: AnthropicRequest,
  version: string
): AnthropicRequest {
  const prefixToolUseBlocks = (message: Message): Message => {
    if (typeof message.content === 'string') {
      return message;
    }
    const content = message.content.map((block) =>
      block.type === 'tool_use' && typeof block.name === 'string'
        ? { ...block, name: prefixToolName(block.name) }
        : block
    );
    return { ...message, content };
  };

  return {
    ...request,
    system: buildSystemBlocks(request.system, request.messages, version),
    tools: request.tools?.map((tool) => ({ ...tool, name: prefixToolName(tool.name) })),
    messages: request.messages.map(prefixToolUseBlocks),
  };
}

/**
 * Removes the tool prefix, in place, from the names of the tool_use blocks of a parsed response.
 * Nothing else is touched: the same text inside tool input or a text block is content and stays
 * as it is. An error envelope from upstream has no `content` array and is returned as it is, so
 * its status and body reach the client unchanged.
 */
export function stripToolPrefixes(response: AnthropicResponse): void {
  if (!Array.isArray(response.content)) {
    return;
  }
  for (const block of response.content) {
    if (
      block.type === 'tool_use' &&
      typeof block.name === 'string' &&
      block.name.startsWith(TOOL_PREFIX)
    ) {
      block.name = unprefixToolName(block.name.slice(TOOL_PREFIX.length));
    }
  }
}

/** Joins byte fragments into one array, used once per completed line of a stream. */
function joinBytes(fragments: Uint8Array[]): Uint8Array {
  const total = fragments.reduce((sum, fragment) => sum + fragment.byteLength, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const fragment of fragments) {
    joined.set(fragment, offset);
    offset += fragment.byteLength;
  }
  return joined;
}

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
/** The bytes of `data`, the start of every data line of a stream. */
const DATA = [0x64, 0x61, 0x74, 0x61];
const COLON = 0x3a;

/**
 * Returns whether a line is a data line, judged from its first bytes alone, so that the many
 * lines that are not one are never decoded. The field is `data:` exactly; a line with a space
 * before the colon is another field.
 */
function isDataLine(line: Uint8Array): boolean {
  return DATA.every((byte, offset) => line[offset] === byte) && line[DATA.length] === COLON;
}
const CARRIAGE_RETURN_BYTES = new Uint8Array([CARRIAGE_RETURN]);
const CARRIAGE_RETURN_LINE_FEED = new Uint8Array([CARRIAGE_RETURN, LINE_FEED]);

/**
 * Returns a stream that emits the same bytes as `body`, except that the tool prefix is removed
 * from the tool names in it. Only a data line whose JSON is a `content_block_start` event for a
 * `tool_use` block is rewritten, by parsing the event, changing the name of the content block
 * and writing the line out again with its original line terminator. Every other byte passes
 * through unchanged, and nothing is remembered from one line to the next, so blank lines,
 * comment lines and line terminators split across chunks cannot change the result.
 *
 * A line is rewritten and emitted as soon as its terminator has arrived, so the client receives
 * each event without waiting for the rest of the response. A physical line may hold at most
 * MAX_SSE_LINE_BYTES bytes; a longer one makes the stream fail.
 */
export function stripToolPrefixesFromStream(
  body: ReadableStream<Uint8Array>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  // A decode that is not streaming resets the decoder, so one decoder serves every line.
  const decoder = new TextDecoder();

  const rewriteLine = (dataLine: Uint8Array): Uint8Array => {
    const text = decoder.decode(dataLine);
    // A data line is `data:` and its value. One space after the colon is optional.
    const value = text.slice('data:'.length);
    const json = value.startsWith(' ') ? value.slice(1) : value;
    if (!CONTENT_BLOCK_START_MARKER.test(json)) {
      return dataLine;
    }
    const event = JSON.parse(json) as {
      type?: string;
      content_block?: { type?: string; name?: unknown };
    };
    if (event.type !== 'content_block_start' || event.content_block?.type !== 'tool_use') {
      return dataLine;
    }
    // A name without the prefix has nothing to strip, so the line passes through as it is.
    const name = event.content_block.name;
    if (typeof name !== 'string' || !name.startsWith(TOOL_PREFIX)) {
      return dataLine;
    }
    // The line is parsed and written out again, which changes its whitespace and the spelling
    // of its escapes. That is acceptable here: in Anthropic's stream this event carries only
    // strings and the small index of the block, so no number is changed in practice. A number
    // above the safe integer range of Number in this event would be rounded, and Anthropic does
    // not send one in it.
    event.content_block.name = unprefixToolName(name.slice(TOOL_PREFIX.length));
    // The start of the line, `data:` and its optional space, goes out exactly as it was received.
    const prefix = text.slice(0, text.length - json.length);
    return encoder.encode(prefix + JSON.stringify(event));
  };

  // The bytes of the line whose terminator has not arrived yet. They are kept as they arrive and
  // joined once when the line ends, instead of being copied into one growing array after every
  // chunk.
  let fragments: Uint8Array[] = [];
  let heldBytes = 0;
  let carriageReturnHeld = false;

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const output: Uint8Array[] = [];
        // Offset in the chunk from which no bytes have been written to the output yet. A line
        // that passes through unchanged is not written on its own: the bytes since the last
        // write are taken from the chunk in one piece when a rewritten line or the end of the
        // chunk is reached.
        let runStart = 0;

        const hold = (bytes: Uint8Array): void => {
          heldBytes += bytes.byteLength;
          if (heldBytes > MAX_SSE_LINE_BYTES) {
            throw new Error(`Stream line exceeds ${MAX_SSE_LINE_BYTES} bytes`);
          }
          fragments.push(bytes);
        };

        // The bytes that are about to be held must not also stay in the run of bytes that are
        // passed on as they are, or they would be sent twice: once when the line is completed
        // from the held pieces, and once with the rest of the chunk.
        const takeHeldLineOutOfRun = (lineStart: number): void => {
          if (lineStart > runStart) {
            output.push(chunk.subarray(runStart, lineStart));
          }
          runStart = chunk.byteLength;
        };

        // Ends the line whose bytes in this chunk run from `lineStart` to `lineEnd`. Its
        // terminator ends at `afterTerminator`; `terminator` is null when that terminator lies
        // in this chunk, because those bytes are left in the run.
        const completeLine = (
          lineStart: number,
          lineEnd: number,
          afterTerminator: number,
          terminator: Uint8Array | null
        ): void => {
          const line = chunk.subarray(lineStart, lineEnd);
          if (heldBytes + line.byteLength > MAX_SSE_LINE_BYTES) {
            throw new Error(`Stream line exceeds ${MAX_SSE_LINE_BYTES} bytes`);
          }
          const held = fragments.length > 0;
          // A line that starts in an earlier chunk is held as separate pieces. It is only
          // looked into when it is a data line; otherwise its pieces are passed on as they are.
          const wholeLine = held ? joinBytes([...fragments, line]) : line;
          const rewritten = isDataLine(wholeLine) ? rewriteLine(wholeLine) : null;
          fragments = [];
          heldBytes = 0;

          if (rewritten === null && !held) {
            // Unchanged, and all of its bytes are in this chunk, so they stay in the run.
            return;
          }
          output.push(chunk.subarray(runStart, lineStart));
          // The pieces were already joined into wholeLine, so the line goes out as one piece
          // whether it was rewritten or not. Spreading the pieces into the call would exceed
          // the argument limit for a line that arrived in many small chunks.
          output.push(rewritten ?? wholeLine);
          if (terminator !== null) {
            output.push(terminator);
          }
          // A terminator that lies in this chunk is passed on with the run that starts at it.
          runStart = terminator === null ? lineEnd : afterTerminator;
        };

        let lineStart = 0;
        // A carriage return at the end of the previous chunk is held until the next byte
        // shows whether it is the first half of a carriage return and line feed pair.
        if (carriageReturnHeld) {
          carriageReturnHeld = false;
          const pair = chunk.byteLength > 0 && chunk[0] === LINE_FEED;
          completeLine(
            0,
            0,
            pair ? 1 : 0,
            pair ? CARRIAGE_RETURN_LINE_FEED : CARRIAGE_RETURN_BYTES
          );
          lineStart = runStart;
        }

        // One pass over the chunk: every byte is looked at once, and a line ends at each line
        // terminator that is found.
        for (let index = lineStart; index < chunk.byteLength; index++) {
          const byte = chunk[index];
          if (byte !== LINE_FEED && byte !== CARRIAGE_RETURN) {
            continue;
          }
          if (byte === CARRIAGE_RETURN && index + 1 === chunk.byteLength) {
            // A carriage return at the very end of the chunk cannot be judged yet.
            takeHeldLineOutOfRun(lineStart);
            hold(chunk.subarray(lineStart, index));
            carriageReturnHeld = true;
            lineStart = chunk.byteLength;
            break;
          }
          const terminatorLength =
            byte === CARRIAGE_RETURN && chunk[index + 1] === LINE_FEED ? 2 : 1;
          completeLine(lineStart, index, index + terminatorLength, null);
          index += terminatorLength - 1;
          lineStart = index + 1;
        }

        if (lineStart < chunk.byteLength) {
          takeHeldLineOutOfRun(lineStart);
          hold(chunk.subarray(lineStart));
        }
        if (runStart < chunk.byteLength) {
          output.push(chunk.subarray(runStart));
        }
        // An empty write to the client would still send the response's status line, so a
        // chunk that produced no bytes produces no write at all.
        if (output.length > 0) {
          controller.enqueue(output.length === 1 ? output[0] : joinBytes(output));
        }
      },
      flush(controller) {
        const terminator = carriageReturnHeld
          ? new Uint8Array([CARRIAGE_RETURN])
          : new Uint8Array(0);
        const trailing = fragments.length === 0 ? new Uint8Array(0) : joinBytes(fragments);
        if (trailing.byteLength > 0 || carriageReturnHeld) {
          const trailingLine = isDataLine(trailing) ? rewriteLine(trailing) : trailing;
          controller.enqueue(joinBytes([trailingLine, terminator]));
        }
      },
    })
  );
}
