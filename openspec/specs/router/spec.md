# router Specification

## Purpose
The router is the HTTP proxy that lets API clients use a Claude MAX plan subscription. It accepts Anthropic Messages API requests and OpenAI Chat Completions requests, sends them to Anthropic with the subscription login, and records usage per client. This specification covers the OpenCode compatibility route, an opt-in Messages API path whose rewrites make a request from OpenCode look like Claude Code traffic. The other routes are added here when their changes are archived.

## Requirements

### Requirement: OpenCode compatibility route
The router SHALL expose `POST /opencode/v1/messages`, registered under the same condition as `POST /v1/messages`, and SHALL apply the OpenCode compatibility rewrites to requests on that route only.

#### Scenario: Request on the compatibility route
- **WHEN** a POST request is sent to `/opencode/v1/messages` with a valid Messages API body
- **THEN** the router applies every OpenCode compatibility rewrite described in this specification
- **AND** forwards the rewritten request to the Anthropic Messages API

#### Scenario: Route unavailable when the Anthropic endpoint is disabled
- **WHEN** the router runs with the Anthropic endpoint disabled
- **THEN** `POST /opencode/v1/messages` returns 404

#### Scenario: Authentication is the same on both routes
- **WHEN** `ROUTER_API_KEY` is set and a request without a valid key is sent to `/opencode/v1/messages`
- **THEN** the router rejects it with the same status it uses for `/v1/messages`
- **AND** a request with a valid key is forwarded with the same token selection as `/v1/messages` (the router's OAuth token, or the client's bearer token when passthrough is enabled)

### Requirement: OpenCode system prompt rewrite
On the compatibility route the router SHALL replace the request's `system` field with a billing header block first, the identity line `You are a Claude agent, built on Anthropic's Claude Agent SDK.` second, and the sanitized client system prompt after them. The router SHALL NOT add the line `You are Claude Code, Anthropic's official CLI for Claude.` on this route.

#### Scenario: Billing header block
- **WHEN** the first user message has the text `hello` and the reported version is `2.1.284`
- **THEN** the first system block's text is `x-anthropic-billing-header: cc_version=2.1.284.<suffix>; cc_entrypoint=sdk-cli; cch=<hash>;`
- **AND** `<hash>` is the first 5 hex characters of the SHA-256 of `hello`
- **AND** `<suffix>` is the first 3 hex characters of the SHA-256 of `59cf53e54c78` followed by the characters at indexes 4, 7 and 20 of `hello` (the character `0` when the text is shorter than the index) followed by `2.1.284`

#### Scenario: Request without a user message
- **WHEN** the request contains no message with role `user`
- **THEN** the system prompt starts with the identity block
- **AND** no billing header block is present

#### Scenario: Client system prompt is sanitized
- **WHEN** the client's system prompt contains a paragraph that includes `You are OpenCode`, a paragraph that includes `github.com/anomalyco/opencode`, and a paragraph that includes `opencode.ai/docs`
- **THEN** those three paragraphs are removed, where a paragraph is text between blank lines
- **AND** every remaining occurrence of `if OpenCode honestly` is replaced with `if the assistant honestly`
- **AND** the sentence `Here is some useful information about the environment you are running in:` is replaced with `Environment context you are running in:`

#### Scenario: Client system prompt with no system field
- **WHEN** the request has no `system` field
- **THEN** the system prompt consists of the billing header block and the identity block only

### Requirement: OpenCode tool name namespacing
On the compatibility route the router SHALL prefix every tool name with `mcp_` followed by the name with its first character uppercased (`bash` becomes `mcp_Bash`) in tool definitions and in `tool_use` blocks, and SHALL remove that prefix from tool names in the response.

#### Scenario: Tool definitions and tool_use blocks are prefixed
- **WHEN** the request defines a tool named `bash` and contains a `tool_use` block named `bash`
- **THEN** both names are sent upstream as `mcp_Bash`

#### Scenario: Prefixed tool name in a JSON response
- **WHEN** the upstream JSON response contains a `tool_use` block named `mcp_Bash`
- **THEN** the client receives that block with the name `bash`

### Requirement: OpenCode upstream headers and URL
On the compatibility route the router SHALL send `user-agent: claude-cli/2.1.284 (external, cli)`, SHALL append `?beta=true` to the upstream URL, and SHALL send an `anthropic-beta` header that merges `oauth-2025-04-20,interleaved-thinking-2025-05-14` with the client's own `anthropic-beta` header without duplicates. The router SHALL NOT add `claude-code-20250219` on this route.

#### Scenario: Headers and URL sent upstream
- **WHEN** a request to `/opencode/v1/messages` is forwarded upstream
- **THEN** the upstream URL ends with `?beta=true`
- **AND** the `user-agent` header is `claude-cli/2.1.284 (external, cli)`
- **AND** the `anthropic-beta` header starts with `oauth-2025-04-20,interleaved-thinking-2025-05-14`

#### Scenario: Client beta header is merged
- **WHEN** the client sends `anthropic-beta: context-management-2025-06-27`
- **THEN** the upstream `anthropic-beta` header contains that value once, in addition to the two required betas

### Requirement: Stream-safe response stripping
On the compatibility route the router SHALL strip the tool name prefix from SSE responses with a line-buffered transform that rewrites only complete lines and keeps at most one incomplete line in memory, bounded by a maximum line size. The router SHALL NOT buffer a whole SSE response before forwarding it.

#### Scenario: Tool name split across chunks
- **WHEN** the upstream SSE stream splits the text `"name":"mcp_Bash"` across two chunks
- **THEN** the client receives `"name":"bash"` exactly once and no fragment of `mcp_`

#### Scenario: Memory stays bounded during a long stream
- **WHEN** the upstream streams a response with many events
- **THEN** the transform holds no more than one incomplete line at any time
- **AND** each complete line is forwarded to the client as soon as it arrives

#### Scenario: Oversized line
- **WHEN** an upstream SSE line exceeds the maximum line size
- **THEN** the transform fails instead of buffering the line without bound

### Requirement: Existing routes are unchanged
The router SHALL keep `POST /v1/messages`, `POST /v1/chat/completions` and `POST /v1/messages/count_tokens` byte-identical: no OpenCode compatibility rewrite SHALL apply to them.

#### Scenario: Request on the default route
- **WHEN** the same request body is sent to `POST /v1/messages`
- **THEN** the upstream request body, URL and headers are identical to those sent before the compatibility route existed
- **AND** the system prompt still starts with `You are Claude Code, Anthropic's official CLI for Claude.` when the client did not supply it

#### Scenario: Streaming on the default route is passed through
- **WHEN** the upstream responds to a `/v1/messages` request with an SSE stream
- **THEN** the router pipes the chunks to the client unchanged
