/**
 * Token usage extraction for Anthropic responses, shared by the passthrough
 * (/v1/messages) and OpenAI (/v1/chat/completions) handlers so that both record
 * the same numbers for the same upstream response.
 */

import type { Usage } from '../types.js';
import { logger } from './logger.js';

/**
 * Usage collected so far from the events of one streamed Message. `usage`
 * stays undefined until a `message_start` event has been seen, so a stream
 * that never got that far (for example an immediate upstream error) is
 * reported as having no usage and is not recorded. `model` is the model the
 * upstream named in that same event, and is undefined when `usage` is.
 */
export interface StreamUsage {
  usage: Usage | undefined;
  model: string | undefined;
}

/**
 * One event of an Message stream, narrowed to the two shapes that carry
 * usage: `message_start` nests it under `message`, `message_delta` has it
 * at the top level. Every other field is irrelevant here.
 */
interface StreamEvent {
  type?: string;
  message?: { usage?: Usage; model?: string };
  usage?: Usage;
}

const OVERWRITABLE_USAGE_FIELDS = [
  'input_tokens',
  'output_tokens',
  'cache_creation_input_tokens',
  'cache_read_input_tokens',
] as const;

/**
 * Folds the usage reported by one stream event into a StreamUsage.
 * `message_start` carries the initial figures. `message_delta` reports usage
 * cumulatively, so its numbers are the totals so far rather than increments.
 * It always carries the output count and may also restate the input and
 * cache figures with final values that differ from `message_start` (for
 * example with server tools), so every field it reports as a number
 * overwrites the earlier value, while the fields it leaves out or sends as
 * null keep the `message_start` value. The model is only ever named in
 * `message_start`.
 */
export function observeStreamEvent(streamUsage: StreamUsage, event: StreamEvent): void {
  if (event.type === 'message_start' && event.message?.usage) {
    const { input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens } =
      event.message.usage;
    streamUsage.model = event.message.model;
    streamUsage.usage = {
      input_tokens,
      output_tokens,
      cache_creation_input_tokens,
      cache_read_input_tokens,
    };
  } else if (event.type === 'message_delta' && event.usage && streamUsage.usage) {
    for (const field of OVERWRITABLE_USAGE_FIELDS) {
      if (typeof event.usage[field] === 'number') {
        streamUsage.usage[field] = event.usage[field];
      }
    }
  }
}

export interface StreamUsageReader {
  readonly streamUsage: StreamUsage;
  push(chunk: Uint8Array): void;
}

/**
 * Reads usage from an Anthropic SSE stream as its bytes arrive, without
 * altering them. The handler keeps forwarding the raw chunks to the client
 * and hands the same chunks to `push`, so the client receives a byte-identical
 * stream and no second connection to Anthropic is needed.
 */
export function createStreamUsageReader(): StreamUsageReader {
  const decoder = new TextDecoder();
  let buffer = '';
  const streamUsage: StreamUsage = { usage: undefined, model: undefined };

  return {
    streamUsage,
    push(chunk: Uint8Array): void {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      // The last element is either empty or an unfinished line that the
      // next chunk continues, so it goes back into the buffer.
      buffer = lines.pop() as string;
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice('data: '.length);
          try {
            observeStreamEvent(streamUsage, JSON.parse(data));
          } catch (error) {
            // Usage accounting must not interrupt the relay: push runs inside
            // the handler's forwarding loop, so letting a parse error escape
            // would abort the response to the client over a line that only
            // matters for statistics. The chunk has already been forwarded.
            logger.error('Usage reader skipped an unparseable SSE data line:', error);
          }
        }
      }
    },
  };
}
