# Change: Add the OpenCode compatibility endpoint

## Why

OpenCode speaks the Anthropic Messages API, but Anthropic's server-side classification of Claude Code traffic rejects its requests (OpenCode's system prompt and tool names identify it as a third-party agent, and the request is refused with a misleading "out of extra usage" error). Users who want to use OpenCode against a Claude MAX plan through the router currently have no way to do so.

The MIT-licensed plugin [ex-machina-co/opencode-anthropic-auth](https://github.com/ex-machina-co/opencode-anthropic-auth) (pinned at commit `93cdd23`) already solves this with a set of request rewrites that are known to work with this user's OpenCode setup. This change ports those rewrites into the router behind a separate base URL, so OpenCode only has to change its provider base URL.

## What Changes

- **Add a new opt-in route:** `POST /opencode/v1/messages`. The route is registered under the same condition as `POST /v1/messages` (the Anthropic endpoint must be enabled) and reuses the existing authentication, token selection, logging and usage statistics.
- **Apply OpenCode compatibility rewrites to each request on that route only:**
  - Prepend a computed billing header block as the first system block: `x-anthropic-billing-header: cc_version=2.1.284.<suffix>; cc_entrypoint=sdk-cli; cch=<hash>;` where `cch` is the first 5 hex characters of the SHA-256 of the first user message text, and `<suffix>` is the first 3 hex characters of the SHA-256 of the salt `59cf53e54c78` followed by the characters at indexes 4, 7 and 20 of that text, followed by the version `2.1.284`.
  - Use the identity line `You are a Claude agent, built on Anthropic's Claude Agent SDK.` as the second system block. This replaces the router's usual `You are Claude Code, Anthropic's official CLI for Claude.` line on this path only.
  - Sanitize the incoming system prompt: drop the paragraph that contains `You are OpenCode`, drop any paragraph that contains `github.com/anomalyco/opencode` or `opencode.ai/docs`, then apply two inline replacements (`if OpenCode honestly` becomes `if the assistant honestly`; `Here is some useful information about the environment you are running in:` becomes `Environment context you are running in:`).
  - Prefix every tool name with `mcp_` plus an uppercased first character (`bash` becomes `mcp_Bash`) in tool definitions and in `tool_use` blocks, and strip that prefix from tool names in responses.
  - Set the `user-agent` header to `claude-cli/2.1.284 (external, cli)`.
  - Add `?beta=true` to the upstream URL.
  - Send `anthropic-beta: oauth-2025-04-20,interleaved-thinking-2025-05-14` merged with the client's own `anthropic-beta` header. The router MUST NOT add `claude-code-20250219` on this path.
- **Stream-safe response rewriting:** strip the tool name prefix in SSE responses with a line-buffered transform that holds at most one incomplete line in memory, and in JSON responses by rewriting the buffered body.
- **Maintain existing behavior:** `POST /v1/messages`, `POST /v1/chat/completions` and `POST /v1/messages/count_tokens` stay byte-identical.

### Non-goals

- No `POST /opencode/v1/chat/completions` route.
- No `POST /opencode/v1/messages/count_tokens` route.
- No changes to the OAuth flow, token storage or token refresh.
- No changes to the model mapper.

## Impact

**Affected specs:**
- `router` (no capability spec exists yet; this change adds requirements for the new route and for the guarantees it must not break on `/v1`)

**Affected code:**
- `src/router/server.ts` - Register `POST /opencode/v1/messages` and route its upstream request and response through the compatibility module
- `src/router/opencode-compat.ts` - New module holding the ported rewrites and the protocol constants copied from the plugin
- `README.md` - Document the new base URL and how to point OpenCode at it

**Breaking changes:**
- None. Existing clients that use `/v1` are untouched; the new behavior is opt-in by using the `/opencode/v1` base URL.
