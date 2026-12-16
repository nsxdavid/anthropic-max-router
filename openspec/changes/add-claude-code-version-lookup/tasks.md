# Implementation tasks

## 1. The reported version as a parameter

- [x] 1.1 Raise `CLAUDE_CODE_VERSION` in `src/router/opencode-compat.ts` from `2.1.284` to `2.1.337` and describe it as the version used until a lookup from the npm registry succeeds
- [x] 1.2 Give `versionSuffix`, `billingHeader`, `buildSystemBlocks` and `rewriteOpenCodeRequest` the reported version as a parameter, and format the `user-agent` value with a function of that version in place of the `OPENCODE_USER_AGENT` constant
- [x] 1.3 Pass the bundled version from the handler in `src/router/server.ts` until the lookup exists
- [x] 1.4 Update the expected values in `tests/opencode-compat.test.ts` and `tests/opencode-route.test.ts` for version `2.1.337`

## 2. The lookup of the latest published version

- [x] 2.1 Add `src/router/claude-code-version.ts` with the request to the npm registry, the check of the version and the reported version
- [x] 2.2 Wait for the first lookup in `startRouter()` before the router listens, and repeat the lookup every 24 hours
- [x] 2.3 Read the reported version for each request on `POST /opencode/v1/messages`
- [x] 2.4 Test the lookup with a stand-in for fetch: a valid document, a failed request, an error status, a document without a version of the form `major.minor.patch`, and a failed lookup after a successful one
- [x] 2.5 Test that `POST /opencode/v1/messages` reports the version read from the registry

## 3. Documentation

- [x] 3.1 Describe the lookup and the fallback in the section "OpenCode" of `README.md`
- [x] 3.2 Add an entry to `CHANGELOG.md`
