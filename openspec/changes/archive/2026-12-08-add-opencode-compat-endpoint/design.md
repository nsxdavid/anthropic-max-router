# Design: OpenCode compatibility endpoint

## Context

The router forwards Messages API requests to `https://api.anthropic.com/v1/messages` with the router's OAuth token and a Claude Code identity line. Anthropic classifies traffic server-side as Claude Code or not, and OpenCode's default system prompt and tool names mark its requests as a third-party agent, which upstream then rejects.

The plugin [ex-machina-co/opencode-anthropic-auth](https://github.com/ex-machina-co/opencode-anthropic-auth) at commit `93cdd23` works around this classification with a fixed set of request rewrites. This change ports those rewrites into the router. The plugin's source at that commit is the reference for every constant and every exact string below.

### Constraints

- `POST /v1/messages`, `POST /v1/chat/completions` and `POST /v1/messages/count_tokens` must stay byte-identical.
- Authentication and token selection must be the same on both paths.
- The router currently pipes SSE chunks straight to the client, so response rewriting cannot assume the whole body is available.
- The protocol constants copy Claude Code's wire format as of one point in time and need manual upkeep.

## Goals / Non-Goals

### Goals

- Let OpenCode use the router by changing only its provider base URL.
- Keep every ported constant in one module with comments naming its source.
- Rewrite tool names in responses without buffering whole streams.

### Non-Goals

- An OpenAI-format route under `/opencode/v1`.
- A token counting route under `/opencode/v1`.
- Changes to the OAuth flow or to the model mapper.
- Automatic updates of the reported Claude Code version.

## Decisions

### Decision 1: The opt-in is the path itself

**Choice:** The compatibility rewrites apply to requests sent to `POST /opencode/v1/messages` only. There is no request header and no server-wide switch that turns them on.

**Rationale:**
- Existing scripts and tools point at `/v1` and keep their exact current behavior with no configuration change.
- OpenCode exposes a provider base URL setting, so switching to the new path is a one-line change on the client side.
- A header-based opt-in would require every OpenCode release to send that header, which the router does not control.

**Alternatives considered:**
- A request header that enables the rewrites: OpenCode would have to be configured to send it on every request, and a missing header would silently send unsanitized traffic.
- A server-wide switch: it would change `/v1` behavior for every client and break the byte-identical guarantee.

### Decision 2: The path selects behavior only

**Choice:** `POST /opencode/v1/messages` differs from `POST /v1/messages` only in the request and response rewriting. The `ROUTER_API_KEY` middleware, bearer token passthrough, the choice between the router's OAuth token and the client's bearer token, logging and usage statistics are identical for both paths.

**Rationale:** The rewrites exist to satisfy upstream's traffic classification; they have nothing to do with who is allowed to use the router or which token pays for the request. Keeping authentication shared means the new path cannot become a way around `ROUTER_API_KEY`.

**Alternatives considered:**
- A separate authentication scheme for the new path: adds a second security boundary to maintain for no benefit.

### Decision 3: The system blocks are assembled by the compatibility module, not by the shared system prompt middleware

**Choice:** On this path the request's `system` field is replaced with the sequence `[billing header block, identity block, ...sanitized client system blocks]`. The shared `ensureRequiredSystemPrompt` middleware does not run on this path.

**Rationale:** The shared middleware prepends `You are Claude Code, Anthropic's official CLI for Claude.` whenever the first system block is not that line. If it ran after the compatibility rewrite it would see the billing header first and prepend the Claude Code line, producing a system prompt that matches neither Claude Code nor the plugin's layout.

**Alternatives considered:**
- Running the shared middleware and then removing its line: wasteful and fragile, since the middleware's detection would still see the wrong first block.

### Decision 4: Protocol constants are copied from the plugin and live in one module

**Choice:** `src/router/opencode-compat.ts` holds every constant: the reported Claude Code version (`2.1.284`), the entrypoint (`sdk-cli`), the billing header salt (`59cf53e54c78`), the sampled character indexes (4, 7 and 20), the tool name prefix (`mcp_`), the identity line, the paragraph removal anchors, the two inline replacements, the user-agent format and the required beta list. Each constant carries a comment naming the plugin repository and commit it was copied from.

**Rationale:** This exact combination is known to work with this user's OpenCode setup today. The constants track Anthropic's current server-side classification of Claude Code traffic and may break without notice, so keeping them together makes the manual upkeep a single-file change and makes a failure easy to diagnose.

**Alternatives considered:**
- Deriving the constants from the installed Claude Code release at runtime: adds a network dependency and a failure mode for a value that changes rarely.

### Decision 5: The reported Claude Code version has a floor

**Choice:** The reported version `2.1.284` appears in both the `user-agent` header and the `cc_version` field of the billing header, and both MUST report the same value. The version must stay at or above the latest published `claude-code` release.

**Rationale:** Anthropic gates newer models on the reported client version. If the reported version is older than the model requires, upstream rejects the request with `claude_code_version_too_old`, and the rewrites cannot compensate for that.

### Decision 6: Response tool name stripping is stream-safe

**Choice:** For SSE responses the route pipes the upstream body through a line-buffered transform that rewrites complete lines as they arrive and keeps at most one incomplete line in memory, with an upper bound on that line's size. For JSON responses the handler buffers the body (as it already does) and rewrites tool names in memory.

**Rationale:** The router pipes SSE chunks straight through today, so a tool name can be split across chunk boundaries. Buffering the whole stream would delay every token until the end of the response. Line buffering keeps latency unchanged and bounds memory. Because the body length changes, response headers that describe the body (such as `content-length`) are dropped on this path.

**Alternatives considered:**
- Buffering the full SSE response and rewriting at the end: breaks streaming for the client and removes the main benefit of SSE.
- A regular expression over each raw chunk: misses tool names split across chunk boundaries.

## Risks / Trade-offs

- **Upstream classification changes without notice** → The constants are isolated in one module and commented; a failure is fixed by updating that module.
- **The reported version falls behind the latest Claude Code release** → Newer models start failing with `claude_code_version_too_old`; the version is a single constant and is bumped manually.
- **Tool name round trip is lossy for names that already start with an uppercase letter** → Prefixing uppercases the first character and stripping lowercases it again, which reproduces the client's name only when its first character was lowercase. Anthropic tool names are lowercase by convention, so this follows the plugin's behavior unchanged.
- **A malformed or oversized SSE line** → The transform fails the request instead of growing memory without bound.

## Open Questions

- Should the path strip `claude-code-20250219` when the client itself sends it in its own `anthropic-beta` header? This proposal takes the narrow reading: the router does not add that beta, and the client's header is merged unchanged.
- The repository has no test runner today. The implementation needs one to add the unit and integration tests the tasks call for; which runner to add is left to the implementation ticket.
