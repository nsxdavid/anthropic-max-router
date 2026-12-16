# Change: Report the latest published Claude Code version on the OpenCode route

## Why

Anthropic refuses a model when the Claude Code version named in the request is older than the model needs, and answers `claude_code_version_too_old`. The OpenCode route reports one constant, `2.1.284`, in the `user-agent` header and in the billing header. Fable 5.2 and Haiku 5.5 need a newer version, so each request for them on that route fails. The constant is raised by hand, and a failed request is the only sign that it is too old.

## What Changes

- **Read the latest published version from the npm registry.** When the router starts, it requests `https://registry.npmjs.org/@anthropic-ai/claude-code/latest` and reports the `version` from that document on the OpenCode route. It repeats the request every 24 hours while it runs.
- **Fall back to a bundled version.** When a lookup fails, the router keeps the version it reported before and logs an error. At start that is the bundled constant, which rises from `2.1.284` to `2.1.337`.
- **Pass the reported version to each rewrite.** The version is no longer fixed when the module loads. Each request on the route receives the current version, and the `user-agent` header and the `cc_version` field of the billing header are built from that one value.
- **Keep the other routes unchanged.** `POST /v1/messages`, `POST /v1/chat/completions` and `POST /v1/messages/count_tokens` do not change.

### Non-goals

- No retry of a request that Anthropic refused with `claude_code_version_too_old`.
- No environment variable that sets the version.
- No comparison between the version from the registry and the bundled version.

## Impact

**Affected specs:**
- `router` (two requirements stop naming a fixed version, and one requirement is added)

**Affected code:**
- `src/router/claude-code-version.ts` - New module with the request to the registry and the reported version
- `src/router/server.ts` - Start the lookup before the router listens, repeat it every 24 hours, and read the reported version for each request on the route
- `src/router/opencode-compat.ts` - The version becomes a parameter of the rewrites, and the constant is the fallback
- `tests/` - Expected values for version `2.1.337`, and tests for the lookup
- `README.md`, `CHANGELOG.md` - The lookup and the fallback

**Behavior change:**
- The router makes one request to `registry.npmjs.org` when it starts and one every 24 hours. A network that blocks that host makes the router report the bundled version and log an error.
