## MODIFIED Requirements

### Requirement: OpenCode system prompt rewrite
On the compatibility route the router SHALL replace the request's `system` field with a billing header block first, the identity line `You are a Claude agent, built on Anthropic's Claude Agent SDK.` second, and the sanitized client system prompt after them. The router SHALL NOT add the line `You are Claude Code, Anthropic's official CLI for Claude.` on this route.

#### Scenario: Billing header block
- **WHEN** the first user message has the text `hello` and the router reports Claude Code version `<version>`
- **THEN** the first system block's text is `x-anthropic-billing-header: cc_version=<version>.<suffix>; cc_entrypoint=sdk-cli; cch=<hash>;`
- **AND** `<hash>` is the first 5 hex characters of the SHA-256 of `hello`
- **AND** `<suffix>` is the first 3 hex characters of the SHA-256 of `59cf53e54c78` followed by the characters at indexes 4, 7 and 20 of `hello` (the character `0` when the text is shorter than the index) followed by `<version>`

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

### Requirement: OpenCode upstream headers and URL
On the compatibility route the router SHALL send `user-agent: claude-cli/<version> (external, cli)`, where `<version>` is the Claude Code version that the router reports at that moment, the same value that it puts in `cc_version` of the billing header. The router SHALL append `?beta=true` to the upstream URL, and SHALL send an `anthropic-beta` header that merges `oauth-2025-04-20,interleaved-thinking-2025-05-14` with the client's own `anthropic-beta` header without duplicates. The router SHALL NOT add `claude-code-20250219` on this route.

#### Scenario: Headers and URL sent upstream
- **WHEN** a request to `/opencode/v1/messages` is forwarded upstream and the router reports Claude Code version `<version>`
- **THEN** the upstream URL ends with `?beta=true`
- **AND** the `user-agent` header is `claude-cli/<version> (external, cli)`
- **AND** the `anthropic-beta` header starts with `oauth-2025-04-20,interleaved-thinking-2025-05-14`

#### Scenario: Client beta header is merged
- **WHEN** the client sends `anthropic-beta: context-management-2025-06-27`
- **THEN** the upstream `anthropic-beta` header contains that value once, in addition to the two required betas

## ADDED Requirements

### Requirement: Reported Claude Code version
On the compatibility route the router SHALL report the latest published release of the `@anthropic-ai/claude-code` package as the Claude Code version, in the `user-agent` header and in `cc_version` of the billing header. The router SHALL read the version from the document that the npm registry serves for that package under the `latest` tag when it starts, and SHALL read it again every 24 hours while it runs. Each request SHALL use the version that the last successful lookup returned.

#### Scenario: Lookup succeeds before the router listens
- **WHEN** the router starts and the document from the registry names the version `2.1.400`
- **THEN** a request on the compatibility route sent afterwards reports `2.1.400` in the `user-agent` header and in `cc_version`

#### Scenario: Registry names a later release
- **WHEN** a later lookup names a version newer than the one reported so far
- **THEN** requests on the compatibility route sent afterwards report the newer version

### Requirement: Reported version when the lookup fails
When a lookup fails, the router SHALL keep the version that it reported before and SHALL write an error to the log. A lookup fails when the registry has not answered within 5 seconds, answers with an error status, or names no version of the form `major.minor.patch`. Before the first successful lookup the router SHALL report the bundled constant in `src/router/opencode-compat.ts`, which is kept at or above the latest published release.

#### Scenario: Lookup fails at start
- **WHEN** the router starts and the registry cannot be reached
- **THEN** the router starts and reports the bundled version
- **AND** the log holds an error that names the registry

#### Scenario: Registry does not name a release version
- **WHEN** a lookup returns a document whose `version` is `2.2.0-rc.1`
- **THEN** the router keeps the version that it reported before
