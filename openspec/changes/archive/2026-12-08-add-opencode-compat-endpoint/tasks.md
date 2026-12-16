# Implementation tasks

## 1. Compatibility module

- [x] 1.1 Create `src/router/opencode-compat.ts` with every protocol constant (reported version, entrypoint, salt, sampled indexes, tool prefix, identity line, paragraph anchors, inline replacements, user-agent format, required betas), each behind a comment naming the plugin repository and commit `93cdd23` it was copied from and warning that it may break when Anthropic changes its classification
- [x] 1.2 Implement the billing header computation (hash of the first user message text, version suffix from the sampled characters and the salt)
- [x] 1.3 Implement system block assembly: billing header block, identity block, then the sanitized client system blocks
- [x] 1.4 Implement system prompt sanitization (paragraph removal by anchor, then the two inline replacements)
- [x] 1.5 Implement tool name prefixing for tool definitions and `tool_use` blocks
- [x] 1.6 Implement upstream URL and header rewriting (`?beta=true`, `user-agent`, `anthropic-beta` merge without `claude-code-20250219`)
- [x] 1.7 Implement response tool name stripping: the line-buffered transform for SSE and the in-memory rewrite for JSON

## 2. Route registration

- [x] 2.1 Register `POST /opencode/v1/messages` in `src/router/server.ts` under the same condition as `POST /v1/messages`
- [x] 2.2 Reuse the existing authentication, token selection, logging and usage statistics on the new route
- [x] 2.3 Bypass the shared `ensureRequiredSystemPrompt` middleware on the new route only
- [x] 2.4 Route SSE and JSON responses through the stripping transform on the new route only
- [x] 2.5 Confirm that `POST /v1/messages`, `POST /v1/chat/completions` and `POST /v1/messages/count_tokens` code paths are unchanged

## 3. Tests

- [x] 3.1 Add a test runner (the repository has none today)
- [x] 3.2 Unit tests for the billing header: known hash values for `cch` and for the version suffix
- [x] 3.3 Unit tests for system prompt sanitization: identity paragraph removal, anchor removal, both inline replacements, and a prompt that is already clean
- [x] 3.4 Unit tests for tool name prefixing and stripping, including a tool name split across SSE chunk boundaries and a JSON response
- [x] 3.5 Integration test against a mock upstream asserting the exact wire format: billing header block first, identity block second, tools prefixed, `user-agent` set, `anthropic-beta` merged without `claude-code-20250219`, and `?beta=true` on the URL
- [x] 3.6 Regression test that a request to `POST /v1/messages` produces byte-identical upstream output to before this change
- [x] 3.7 Test that a request without a user message omits the billing header block and still sends the identity block

## 4. Documentation

- [x] 4.1 Document the `/opencode/v1` base URL in `README.md` and show how to point OpenCode's provider base URL at it
- [x] 4.2 Document the manual upkeep of the reported Claude Code version and the `claude_code_version_too_old` failure it prevents
