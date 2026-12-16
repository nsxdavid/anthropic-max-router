# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).


## Unreleased

### Changed
- **The OpenCode route reports the latest published Claude Code version** - Anthropic refuses a model when the Claude Code version in the request is older than the model needs, and answers `claude_code_version_too_old`. Fable 5.2 and Haiku 5.5 need a newer version than the `2.1.284` that the route reported, so each request for them failed. When the router starts, it now reads the latest published release of `@anthropic-ai/claude-code` from the npm registry and reports it in the `user-agent` header and in the billing header. It reads it again every 24 hours. When the registry does not answer within five seconds or does not name a version of the form `major.minor.patch`, the router logs an error and keeps the version it reported before. Until the first successful lookup that is `CLAUDE_CODE_VERSION` in `src/router/opencode-compat.ts`, raised to `2.1.337`. The other routes are unchanged.
- **`GET /v1/models` uses the router's token selection** - The endpoint is forwarded to Anthropic with the same credential, `anthropic-version` and `anthropic-beta` headers as `/v1/messages`: the client's bearer token when bearer passthrough applies, otherwise the router's OAuth token. The query string (`limit`, `after_id`, `before_id`) is forwarded, and Anthropic's status and response body are returned unchanged. The endpoint no longer returns `501` when `ROUTER_API_KEY` is set, and a client key sent in the `x-api-key` header is no longer forwarded. A client that wants its own key used for this endpoint should send it as `Authorization: Bearer` instead. That only takes effect while bearer passthrough is enabled: with `ROUTER_API_KEY` set (or `--disable-bearer-passthrough`), clients send the router key to authenticate and the router uses its own OAuth token upstream, whatever header the key arrived in.

### Added
- **OpenCode route at `/opencode/v1/messages`** - A second Messages API route for OpenCode, which Anthropic otherwise treats as a third-party app and bills to usage credits ("You're out of extra usage"). The route adds rewrites that make the request look like Claude Code traffic: a billing header and the Claude Agent SDK identity line in front of the system prompt, removal of the paragraphs that identify OpenCode, `mcp_`-prefixed tool names (changed back in the response), a `claude-cli` user agent and `?beta=true` on the upstream URL. The path only selects the rewrites: authentication, token selection, logging and usage statistics are the same as on `/v1/messages`, which is unchanged. The copied protocol details live in `src/router/opencode-compat.ts` and need manual updates when Anthropic changes them. The repository now also has a test script (`npm test`) built on Node's test runner.
- **Usage stats page at `/stats`** - A server-rendered page with two charts and a table, grouped by client or by model. The table shows request count, input, output, cache write and cache read tokens for the selected range. Above it, one chart shows usage per UTC day, stacked by client or by model, and another shows usage per client or per model, largest first. Hovering a bar of either chart shows its requests, the selected token measure with its share of the day or range, the raw token counts and the three largest models or clients behind it, in a tooltip styled like the page; with JavaScript disabled the browser's own tooltip shows the same text. A form chooses the range (today, the last 7, 30 or 90 days, or all time, the last 30 by default), how the charts count tokens (all tokens weighted by price, uncached input (input plus cache write), cache read, or output), the grouping (client or model) and one client to show (all clients by default). All time starts at the first day with recorded usage. With more than eight clients or models, the smallest are grouped as "other" in the charts only. Values outside the offered options, including a client name with nothing recorded, return `400`. Available in authenticated proxy mode only; the browser's password prompt takes `ROUTER_API_KEY` as the password with any username. Without `ROUTER_API_KEY` the route returns `404`.
- **Usage recording** - Every proxied request is recorded with its client name, the UTC day and the model that the upstream response names, for streamed and non-streamed responses on both `/v1/messages` and `/v1/chat/completions`. A response that names no model is recorded under `unknown`, and so is everything recorded by earlier versions, which did not keep the model. An existing `.router-stats.json` is read in either shape and rewritten in the new one on the next recorded request.
- **Long-lived OAuth token from `CLAUDE_CODE_OAUTH_TOKEN`** - When this variable is set, the router sends that token to Anthropic for all of its own calls, instead of the token in `.oauth-tokens.json`, which it then neither reads nor refreshes. The token is the one printed by `claude setup-token` (valid about one year, no refresh token). The router starts without the OAuth prompt, so it can run unattended with no token file. `docker-compose.yml` passes the variable through with no default. The router does not detect expiry: when the token expires, Anthropic returns `401`, and the fix is to run `claude setup-token` again and restart. Unset, behaviour is unchanged.
- **Per-client usage recording** - When `ROUTER_API_KEY` is set, a client can send its key as `name:<ROUTER_API_KEY>` (via `x-api-key` or `Authorization: Bearer`) and its usage is recorded under that name. The split is at the first colon, so a client name cannot contain a colon, and a `ROUTER_API_KEY` that contains a colon must always be sent with a name prefix. A key sent without a name, or with an empty name (`:<ROUTER_API_KEY>`), is recorded under `unknown`. Usage is stored in `.router-stats.json` in the working directory.

## [1.4.2] - 2025-12-12

### Added
- **High-tier model mapping to Claude Opus 4.5** - Premium OpenAI models now map to Claude's most capable model
  - `-pro`, `-max`, `-ultra` suffixes → `claude-opus-4-5`
  - o-series reasoning models (o1, o3, o4, etc.) → `claude-opus-4-5`
  - o-series `-mini` variants remain mapped to Sonnet (e.g., `o3-mini` → `claude-sonnet-4-5`)
  - Examples: `gpt-5.2-pro`, `gpt-6-ultra`, `o3` → `claude-opus-4-5`

### Changed
- **Model mapping tiers** - Now three tiers instead of two:
  - High-tier (Opus): `-pro`, `-max`, `-ultra` suffixes, o-series (non-mini)
  - Low-tier (Haiku): `-nano`, `gpt-3.5`, `gpt-3`
  - Default (Sonnet): Everything else (`gpt-4`, `gpt-5.2`, `-mini`, `-turbo`, etc.)
- Updated `getModelMappingReason()` to report high-tier pattern matches in logs

## [1.4.1] - 2025-12-04

### Changed
- Code quality improvements: replaced `any` types with proper TypeScript types
- Removed unused imports and variables
- Fixed all ESLint warnings (22 total)
- Improved type safety throughout the codebase

## [1.4.0] - 2025-12-04

### Added
- **Bearer token passthrough** - Requests with bearer tokens can now use their own Anthropic API credentials
  - Enabled by default - clients can provide their own API keys via `Authorization: Bearer` header
  - Router will use the provided bearer token instead of OAuth credentials when present
  - Allows mixing of OAuth MAX Plan usage with regular API key usage
  - Useful for tools that already have Anthropic API keys
  - `--disable-bearer-passthrough` flag to force all requests through OAuth (previous behavior)
  - Works with both `/v1/messages` (Anthropic) and `/v1/chat/completions` (OpenAI) endpoints
  - Verbose logging shows which authentication method is used for each request
  - System prompt injection still applies regardless of authentication method
  - See `BEARER-TOKEN-PASSTHROUGH.md` for detailed documentation

### Changed
- OAuth tokens are now optional when bearer passthrough is enabled
- Router can start in "passthrough-only" mode without OAuth tokens
- Startup messages now show bearer passthrough status


## [1.3.0] - 2025-11-29

### Added
- **`GET /v1/models` endpoint** - List available Claude models from Anthropic
  - Proxies to Anthropic's `/v1/models` API endpoint
  - Requires Anthropic API key authentication (not OAuth)
  - Returns current list of available Claude models
  - Compatible with OpenAI-compatible tools that query model lists (e.g., n8n)
  - Clear error message when API key is not provided, explaining it's only needed for this endpoint

### Changed
- **Documentation** - Added comprehensive `/v1/models` endpoint documentation
  - Explains why API key is required (Anthropic's endpoint doesn't support OAuth)
  - Clarifies API key is ONLY used for `/v1/models`, not other endpoints
  - Usage examples with curl
  - Error response documentation

### Notes
- The `/v1/models` endpoint is the only endpoint that requires an API key
- All other endpoints (`/v1/messages`, `/v1/chat/completions`) continue to use OAuth authentication
- This enables better compatibility with tools like N8n that expect to query available models

## [1.2.2] - 2025-11-25

### Fixed
- **npm package documentation** - Fixed screenshot image not displaying on npm package page
  - Changed image path from relative (`assets/screenshot.png`) to absolute GitHub URL
  - Image now loads correctly on both GitHub and npm package pages

### Security
- **Dependencies** - Updated dependencies and verified clear of Shai-Hulud 1/2 worm vulnerability

## [1.2.1] - 2025-11-15

### Fixed
- **System prompt handling** - Fixed crash when system prompt is a string instead of array
  - Added `normalizeSystemPrompt()` function in middleware to handle both string and array formats
  - Prevents "TypeError: system.map is not a function" error
  - Thanks to @geoh for the contribution (PR #1)
- **PORT variable initialization** - Fixed reference error where PORT was used before initialization
  - Moved PORT declaration before parseArgs() call to ensure proper initialization order
  - Thanks to @geoh for the contribution (PR #1)

## [1.2.0] - 2025-11-15

### Added
- **OpenAI API Compatibility** - Router now supports OpenAI Chat Completions API format
  - New endpoint: `POST /v1/chat/completions`
  - Zero-code integration with tools built for OpenAI (Python SDK, LangChain, etc.)
  - Bidirectional API translation (OpenAI ↔ Anthropic format)
  - Pattern-based model mapping (gpt-4 → claude-sonnet-4-5, etc.)
  - Full streaming support with SSE format translation
  - Tool/function calling translation
  - Configurable via CLI flags (opt-in for backward compatibility)
- **Endpoint Control Flags**
  - Both endpoints enabled by default (Anthropic + OpenAI)
  - `--enable-openai` - Enable OpenAI compatibility endpoint (default: enabled)
  - `--disable-openai` - Disable OpenAI endpoint
  - `--enable-anthropic` - Enable Anthropic endpoint (default: enabled)
  - `--disable-anthropic` - Disable Anthropic endpoint
  - `--enable-all-endpoints` - Enable both endpoints (same as default)
  - Validation ensures at least one endpoint is enabled
- **Model Mapping System** (`src/router/model-mapper.ts`)
  - Pattern-based intelligent mapping (future-proof for new OpenAI models)
  - Low-tier detection (nano, gpt-3.5, gpt-3) → `claude-haiku-4-5`
  - All other models → `claude-sonnet-4-5` (best for MAX Plan)
  - Custom mapping support via `.router-mappings.json` file
  - Environment variable override: `ANTHROPIC_DEFAULT_MODEL`
- **Translation Layer** (`src/router/translator.ts`)
  - Request translation: OpenAI → Anthropic format
    - System message extraction and consolidation
    - Message alternation enforcement (required by Anthropic)
    - Tool definition translation
    - Parameter mapping (temperature, max_tokens, etc.)
  - Response translation: Anthropic → OpenAI format
    - Content block to choices array conversion
    - Token usage mapping (input_tokens → prompt_tokens)
    - Finish reason translation (end_turn → stop, max_tokens → length)
    - Tool use translation
  - Streaming translation with SSE format conversion
  - Request validation with helpful error messages for unsupported features
- **Enhanced Logging** - Logger now distinguishes between Anthropic and OpenAI requests
  - Minimal: `[OpenAI]` / `[Anthropic]` prefix
  - Medium: "Incoming OpenAI request" / "Incoming Anthropic request"
  - Verbose: Full translation details
- **Type Definitions** - Added comprehensive OpenAI types to `src/types.ts`
  - `OpenAIChatCompletionRequest` / `OpenAIChatCompletionResponse`
  - `OpenAIMessage`, `OpenAITool`, `OpenAIToolCall`
  - `OpenAIChatCompletionChunk` for streaming
  - `OpenAIErrorResponse` for error translation

### Changed
- **Help text** - Updated with new endpoint control flags and environment variables
- **Startup logging** - Router now displays which endpoints are enabled
- **README.md** - Extensive documentation of OpenAI compatibility
  - Model mapping table with examples
  - Python and JavaScript usage examples with OpenAI SDK
  - Streaming examples
  - Custom mapping configuration instructions
  - Feature support matrix
  - Troubleshooting section for OpenAI compatibility
- **Command line options table** - Reorganized with endpoint control section
- **Project files structure** - Updated to show new modules

### Features
- ✅ OpenAI Chat Completions API endpoint (`/v1/chat/completions`)
- ✅ Automatic model name translation (gpt-4, gpt-5, o1, o3, etc.)
- ✅ Request/response format translation
- ✅ Streaming support with OpenAI format
- ✅ Tool calling translation
- ✅ Both endpoints enabled by default for maximum compatibility
- ✅ Flexible model mapping (pattern-based + custom overrides)
- ✅ Works with Python OpenAI SDK, JavaScript OpenAI SDK, and any OpenAI-compatible tool

### OpenAI Compatibility Notes
- **Supported**: Messages, streaming, tools, basic parameters
- **Not Supported**: Multiple completions (n > 1), logprobs
- **Ignored with warning**: presence_penalty, frequency_penalty, logit_bias
- Both endpoints enabled by default - use whichever format your tool supports!

## [1.1.4] - 2025-11-08

### Fixed
- **Streaming support** - Router now properly handles streaming responses from Anthropic API
  - Detects `text/event-stream` content type and pipes the stream directly to client
  - Fixes issues with tools that require streaming responses
  - Maintains proper headers and connection handling for SSE

## [1.1.3] - 2025-11-05

### Fixed
- **Payload size limit** - Increased Express body-parser limit from 100kb to 50mb
  - Fixes "PayloadTooLargeError: request entity too large" when handling large API responses
  - Particularly important for requests with extensive accessibility trees or large screenshots
  - Router now handles large payloads from tools like Stagehand without errors

## [1.1.2] - 2025-11-03

### Fixed
- **npx compatibility** - Package now properly compiles TypeScript before publishing
  - Added `build` script to compile TypeScript to `dist/`
  - Added `prepublishOnly` hook to auto-build before publishing
  - Updated `bin` paths to point to compiled `.js` files instead of source `.ts` files
  - Added `files` field to control npm package contents
  - `npx anthropic-max-router` now works correctly

## [1.1.1] - 2025-11-02

### Changed
- Enhanced router startup with ASCII art banner displaying "MAX PLAN" logo
- Added decorative "═══════ Router ═══════" subtitle to startup sequence

## [1.1.0] - 2025-11-02

### Added
- **API Router Application** - Standalone HTTP proxy server that allows any AI tool to use MAX Plan billing
  - Automatic OAuth authentication on first run
  - Transparent system prompt injection
  - Token auto-refresh with 8-hour expiration handling
  - Express-based proxy server on configurable port
- **Command Line Interface** for router
  - `--help` / `-h` - Display usage information
  - `--version` / `-v` - Show version number
  - `--port` / `-p` - Specify custom port (default: 3000)
  - Verbosity levels:
    - `--quiet` / `-q` - No request logging
    - `--minimal` / `-m` - One-line per request
    - Default (medium) - Summary per request
    - `--verbose` / `-V` - Full request/response bodies
- **Smart Logging System** - Verbosity-aware logger with request tracking
  - Request IDs and timestamps
  - Token usage reporting
  - Conditional system prompt injection logging
  - Error handling with detailed messages
- **Health Check Endpoint** - `GET /health` for monitoring router status
- **npx Support** - Can now run directly from GitHub without cloning
  - Added `bin` field to package.json
  - Added shebang to router server
  - Supports both `anthropic-max-router` and `max-router` commands
  - Run with: `npx github:nsxdavid/anthropic-max-router`
- **Comprehensive Documentation**
  - Restructured README to equally highlight CLI, Router, and Implementation Guide
  - Complete command-line options documentation
  - PowerShell and Bash curl test examples
  - Use case examples (JavaScript, Python)
  - API key usage clarification
  - npx installation instructions
  - Troubleshooting guide

### Changed
- **Repository renamed** from `anthropic-oauth-max-plan` to `anthropic-max-router`
  - Package name updated to `anthropic-max-router`
  - Better reflects that router is now the main feature
  - GitHub will auto-redirect old URLs
- README restructured to highlight both educational purpose and practical router application
- Documentation now emphasizes router as main feature while maintaining educational focus
- Improved project structure organization with router as separate application
- Updated description to better reflect router functionality

### Fixed
- TypeScript compilation error in client.ts with unknown type casting

### Features
- ✅ Standalone router - run with `npm run router`
- ✅ Zero-configuration OAuth (prompts on first run)
- ✅ Automatic system prompt injection if missing
- ✅ Works with any tool that supports custom base URLs
- ✅ Live activity monitoring with adjustable verbosity
- ✅ Configurable port via CLI or environment variable

## [1.0.0] - 2025-11-01

### Added
- Initial release of Anthropic MAX Plan OAuth implementation
- Interactive CLI with menu-driven interface
- OAuth authentication flow (PKCE)
- Token management with automatic refresh
- Chat mode for sending messages to Claude
- Proof of MAX Plan validation test feature
- Comprehensive documentation (README + Implementation Guide)
- MIT License
- Security-focused .gitignore

### Features
- ✅ Authenticate with Anthropic MAX Plan OAuth
- ✅ Access premium models (Sonnet 4.5, Opus) with flat-rate billing
- ✅ Automatic token refresh (8-hour expiration)
- ✅ Chat mode with continuous conversation
- ✅ Token storage and management
- ✅ Logout/delete tokens option
- ✅ Educational validation test to prove MAX plan enforcement

### Documentation
- Detailed implementation guide with system prompt validation tests
- Quick start guide in README
- Code examples for basic and advanced usage
- Troubleshooting section
- Security best practices

### Security
- OAuth tokens never committed to git
- Comprehensive .gitignore for secrets, tokens, and sensitive files
- Educational disclaimers throughout
- CSRF protection with state parameter validation

---

## Development Notes

This project demonstrates using Anthropic's official OAuth flow with Claude MAX subscription for flat-rate billing instead of pay-per-token pricing.

Tested and verified working as of November 1st, 2025.
