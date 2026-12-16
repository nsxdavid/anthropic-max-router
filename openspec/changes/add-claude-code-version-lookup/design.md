# Design: Reported Claude Code version

## Context

The OpenCode route makes a request look like traffic from Claude Code. Part of that is the Claude Code version, which the route names in the `user-agent` header and in the `cc_version` field of the billing header. Anthropic compares that version with the minimum that the requested model needs. Fable 5.2 and Haiku 5.5 need a newer version than `2.1.284`, the constant that the route reports.

The change `add-opencode-compat-endpoint` rejected an automatic update of the version at the time, because a lookup adds a network dependency. The repository owner chose the lookup on 2026-12-08, after requests for Fable failed. A constant that is raised by hand fails again each time Anthropic sets a higher minimum.

### Constraints

- The other routes stay byte-identical.
- The router must start when the registry is not reachable.
- The `user-agent` header and `cc_version` always name the same version.

## Goals / Non-Goals

### Goals

- No failed request and no manual change when Anthropic sets a higher minimum.
- A start that does not depend on the registry.

### Non-Goals

- A retry of a request that Anthropic refused.
- An environment variable that sets the version.
- Updates of the other values copied from the plugin.

## Decisions

### Decision 1: The version comes from the npm registry

**Choice:** The router reads the `version` field of the document that `https://registry.npmjs.org/@anthropic-ai/claude-code/latest` serves.

**Rationale:** That document names a real published release. Each minimum that Anthropic sets is a published release, so the latest release is always high enough. Nobody has to notice a failure to raise the version.

**Alternatives considered:**
- The model configuration page of Anthropic names a minimum for each model, but its numbers do not always match the server. It gives `2.1.321` for Fable 5.2, and the server asked for `2.1.290` on 2026-12-08.
- Read the minimum from the error and send the request again: the first request for the model fails, and that is the failure this change removes.
- An environment variable that sets the version: a person has to notice the failure, set the variable and start the router again.
- An invented version such as `99.0.0`: nobody has checked that Anthropic accepts a version that it did not publish.

### Decision 2: The lookup runs at start and every 24 hours

**Choice:** `startRouter()` waits for the first lookup before the router listens. A timer repeats the lookup every 24 hours while the router runs.

**Rationale:** A router that runs for weeks would otherwise report the version of its start day. A model that needs a newer version would then fail until a person started the router again.

**Alternatives considered:**
- A lookup at start only: simpler, but each new minimum then needs a restart of the router.
- A lookup for each request: one request to the registry for each request to Anthropic, for a value that changes rarely.

### Decision 3: A failed lookup keeps the reported version

**Choice:** When the registry is not reachable, answers with an error status, or does not name a version of the form `major.minor.patch`, the router logs an error and keeps the version it reported before. At start that is the bundled constant.

**Rationale:** The router must start without the registry. The function that refreshes the reported version holds the only `try`/`catch` of this change. The lookup itself lets errors propagate.

### Decision 4: The lookup waits at most five seconds

**Choice:** The request to the registry stops after five seconds.

**Rationale:** Without a limit, a registry that does not answer holds the start of the router for as long as the network stack waits.

### Decision 5: The reported version is a parameter of the rewrites

**Choice:** `src/router/claude-code-version.ts` holds the reported version and the lookup. The handler of the OpenCode route reads the reported version once for each request and passes it to `rewriteOpenCodeRequest` and to the function that formats the `user-agent` value.

**Rationale:** Both places that name the version are built from one value for one request, so they cannot disagree. The rewrite functions keep no state of their own.

## Risks / Trade-offs

- **A network that blocks the registry** → The router reports the bundled version and logs an error. The constant can then fall behind the latest release, as before this change.
- **A new release is reported before anyone has checked it** → The router reports a new release within 24 hours of its publication. The other values copied from the plugin were the same in the plugin releases that reported `2.1.284` and `2.1.322`, and a user of the plugin confirmed `2.1.327` on 2026-11-18 (issue 316 of the plugin).
- **A request that arrives during a refresh** → It reports the earlier or the later version. Both are published releases, and both places in the request name the same one.
