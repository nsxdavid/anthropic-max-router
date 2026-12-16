# Anthropic MAX Plan Router - Dual API Endpoints

<div align="center">

![Anthropic MAX Plan OAuth](https://raw.githubusercontent.com/nsxdavid/anthropic-max-router/main/assets/screenshot.png)

*Use your Anthropic MAX Plan with ANY AI tool - Anthropic SDK, OpenAI SDK, LangChain, and more!*

**Dual endpoints:** Native Anthropic API + OpenAI-compatible API (auto-translates to Anthropic)

[![npm version](https://img.shields.io/npm/v/anthropic-max-router.svg)](https://www.npmjs.com/package/anthropic-max-router)
[![npm downloads](https://img.shields.io/npm/dm/anthropic-max-router.svg)](https://www.npmjs.com/package/anthropic-max-router)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue.svg)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node.js-18+-green.svg)](https://nodejs.org/)
[![OpenAI Compatible](https://img.shields.io/badge/OpenAI-Compatible-412991.svg)](https://github.com/nsxdavid/anthropic-max-router)
[![Anthropic Native](https://img.shields.io/badge/Anthropic-Native-191919.svg)](https://github.com/nsxdavid/anthropic-max-router)
[![Status](https://img.shields.io/badge/Status-Verified%20Working-brightgreen.svg)](https://github.com/nsxdavid/anthropic-max-router)

</div>

---

## 📑 Quick Navigation

- [🌟 What Makes This Special?](#-what-makes-this-special)
- [⚡ Quick Start](#-quick-start---run-without-installing)
- [🚀 API Router](#-api-router)
- [🔧 Interactive CLI](#-interactive-cli)
- [📚 Implementation Guide](#-implementation-guide)
- [🧪 Testing](TESTING.md)

---

## 🌟 What Makes This Special?

This router gives you **dual API endpoints** - use your MAX Plan with tools built for **either** Anthropic or OpenAI!

| Endpoint | Format | Use With |
|----------|--------|----------|
| `/v1/messages` | Anthropic native | Anthropic SDK, Claude-specific tools |
| `/v1/chat/completions` | OpenAI compatible | OpenAI SDK, LangChain, LiteLLM, ChatGPT tools, any GPT-4 compatible tool |

**One router. Two APIs. Unlimited compatibility.** 🚀

---

## 🎯 Three Things in This Repository

### 🔧 **1. Interactive CLI** - Testing & Learning
A menu-driven tool to test OAuth flows, understand authentication, and experiment with API requests.
```bash
npm start
```

### 🚀 **2. API Router** - Production Ready
A standalone HTTP proxy with **both Anthropic and OpenAI endpoints** that lets ANY AI tool use your MAX Plan subscription via `http://localhost:3000`.

**Works with:** Anthropic SDK, OpenAI SDK, LangChain, LiteLLM, and any tool that supports custom base URLs!

```bash
npx anthropic-max-router
```

### 📚 **3. Implementation Guide** - Complete Documentation
Full technical documentation: OAuth PKCE flow, system prompt validation, token management, and API patterns.

[See ANTHROPIC-MAX-PLAN-IMPLEMENTATION-GUIDE.md](./ANTHROPIC-MAX-PLAN-IMPLEMENTATION-GUIDE.md)

---

## About This Repository

This repository provides **both practical tools and complete documentation** for using Anthropic's Claude MAX subscription plans with your own code.

**Why MAX Plan?** Flat-rate billing instead of pay-per-token. Perfect for high-volume AI development.

**Why This Router?** Use your MAX Plan with **ANY AI tool** - whether it's built for Anthropic's API or OpenAI's API. Both endpoints included!

**Special thanks to [OpenCode](https://github.com/sst/opencode)** - studying its OAuth implementation made this project possible.

---

> **⚠️ EDUCATIONAL AND RESEARCH PURPOSES**
>
> This project is provided for educational, research, and entertainment purposes only. It is not affiliated with, endorsed by, or sponsored by Anthropic PBC. Use of this software is at your own risk. The authors and contributors make no warranties and accept no liability for any damages or issues arising from use of this code. Users are responsible for ensuring their use complies with Anthropic's Terms of Service and all applicable laws. This software is provided "as-is" without any express or implied warranties.

---

## Requirements

- **Claude MAX Subscription** from [claude.ai](https://claude.ai) - $100/month or $200/month plan
- **Node.js** 18+

---

## ⚡ Quick Start - Run Without Installing

**The fastest way to get started** - no git clone, no npm install needed:

```bash
npx anthropic-max-router
```

That's it! The router will:
1. Automatically authenticate you via OAuth (first run only)
2. Start the proxy server on http://localhost:3000 with **both Anthropic and OpenAI endpoints**
3. Let you use MAX Plan billing from **any tool** - whether it uses Anthropic or OpenAI format!

### With Options

```bash
npx anthropic-max-router --help              # Show all options
npx anthropic-max-router --port 8080         # Custom port
npx anthropic-max-router --verbose           # Full request logging
npx anthropic-max-router -p 8080 --minimal   # Combine options
```

### Alternative Methods

<details>
<summary><b>Option 2: Run from GitHub (Latest Dev Version)</b></summary>

```bash
# Run directly from GitHub repository
npx github:nsxdavid/anthropic-max-router

# With options
npx github:nsxdavid/anthropic-max-router --port 8080 --verbose
```
</details>

<details>
<summary><b>Option 3: Clone and Run (For Development)</b></summary>

```bash
# Clone the repository
git clone https://github.com/nsxdavid/anthropic-max-router
cd anthropic-max-router
npm install

# Run the router
npm run router

# OR run the interactive CLI
npm start
```
</details>

---

## 🔧 Interactive CLI

A menu-driven application for testing, learning, and debugging OAuth flows.

### Features
- 🔐 OAuth authentication with step-by-step guidance
- 🔄 Manual token refresh testing
- 💬 Interactive chat mode with Claude
- 🗑️ Token logout/management
- ✅ MAX Plan validation proof test

### Usage

```bash
npm start
```

You'll see an interactive menu:
```
╔════════════════════════════════════════════════════════════╗
║   Anthropic MAX Plan OAuth CLI                             ║
╚════════════════════════════════════════════════════════════╝

1. Authenticate (OAuth flow)
2. Refresh access token
3. Send a chat message
4. Logout (delete tokens)
5. Proof of MAX Plan validation
6. Exit
```

### When to Use the CLI
- 🧪 Testing OAuth flows
- 📖 Learning how authentication works
- 🐛 Debugging API requests
- 🔍 Understanding MAX Plan validation
- 📝 Experimenting with system prompts

### CLI Source Files
```
src/
├── cli.ts           # Interactive menu
├── oauth.ts         # OAuth PKCE flow
├── client.ts        # API client with validation
├── token-manager.ts # Token storage/refresh
└── types.ts         # TypeScript definitions
```

---

## 🚀 API Router

A standalone HTTP proxy server with **dual API endpoints** (Anthropic + OpenAI) that lets **any AI tool or application** use your MAX Plan subscription.

**Supports both API formats:**
- `/v1/messages` - Native Anthropic Messages API
- `/v1/messages/count_tokens` - Anthropic token counting passthrough
- `/v1/models` - Anthropic model list passthrough
- `/v1/chat/completions` - OpenAI Chat Completions API (auto-translates to Anthropic)

Works with tools built for either Anthropic or OpenAI - just point them to `http://localhost:3000`!

### How It Works

```
┌─────────────────────┐
│   Your AI Tool      │
│   (any application) │
└──────────┬──────────┘
           │ http://localhost:3000
           ▼
┌─────────────────────────────────────┐
│  Router (This Application)          │
│  ├─ OAuth authentication            │
│  ├─ System prompt injection         │
│  ├─ Token auto-refresh              │
│  └─ Request logging                 │
└──────────┬──────────────────────────┘
           │ Authenticated requests
           ▼
┌─────────────────────┐
│  Anthropic MAX API  │
│  (Flat-rate billing)│
└─────────────────────┘
```

### Features
- ✅ **Dual API endpoints** - Anthropic native + OpenAI compatible
- ✅ **Universal compatibility** - Works with Anthropic SDK, OpenAI SDK, LangChain, LiteLLM, and more
- ✅ **Automatic translation** - OpenAI requests seamlessly converted to Anthropic format
- ✅ **Smart model mapping** - gpt-4, gpt-5, o1, etc. auto-mapped to Claude models
- ✅ Automatic OAuth authentication on first run
- ✅ Transparent system prompt injection (required by Anthropic)
- ✅ Token auto-refresh (8-hour expiration handled automatically)
- ✅ Configurable logging levels
- ✅ **Bearer token passthrough** - Clients can use their own API keys (enabled by default)

### Basic Usage

```bash
# Start router (default: port 3000, medium verbosity)
npm run router

# With options
npm run router -- --port 8080              # Custom port
npm run router -- --verbose                # Full request/response logging
npm run router -- --minimal                # One line per request
npm run router -- --quiet                  # No request logging
npm run router -- -p 8080 --verbose        # Combine options
```

**First run:** Router prompts you to authenticate via OAuth. Follow the instructions.

**Subsequent runs:** Router starts immediately and auto-refreshes tokens.

**Without the OAuth prompt:** set `CLAUDE_CODE_OAUTH_TOKEN` to the long-lived token printed by `claude setup-token`. The router sends that token to Anthropic on every request and does not read or refresh `.oauth-tokens.json`, so it starts without prompting and needs no token file. This is how to start the router with credentials in a non-interactive shell, such as an unattended container. See **Environment variables** below.

### Docker Deployment

The production `Dockerfile` and `docker-compose.yml` build the router from local source.
The service listens on `127.0.0.1:${ROUTER_HOST_PORT:-3000}` only and stores its OAuth
token in the `data` named volume, so it survives restarts and rebuilds.

```bash
export ROUTER_API_KEY=my-secret-key   # required; there is no default
docker compose up -d --build
```

**First run:** without OAuth tokens the container exits and restarts after printing an
authorization URL. Complete the flow with a TTY attached, then start the service again:

```bash
docker compose run --rm -it main
# Paste code#state when prompted; the token is saved to /data/.oauth-tokens.json.
docker compose up -d
```

**Instead of the interactive flow**, export `CLAUDE_CODE_OAUTH_TOKEN` before starting the service. The router then starts with no token file and no prompt:

```bash
export ROUTER_API_KEY='<your-router-key>'
export CLAUDE_CODE_OAUTH_TOKEN='sk-ant-oat01-...'
docker compose up -d --build
```

`docker-compose.yml` passes both variables through with no default. Leave `CLAUDE_CODE_OAUTH_TOKEN` unset to use the OAuth token in the `data` volume.

To redo the OAuth flow later, without restarting the running service:

```bash
docker compose exec -it main reauth
```

This does not affect a deployment that runs with `CLAUDE_CODE_OAUTH_TOKEN`: that token takes precedence over the file `reauth` writes.

Set `ROUTER_HOST_PORT` to change the published port:

```bash
ROUTER_HOST_PORT=44292 docker compose up -d
```

### Command Line Options

| Option | Short | Description |
|--------|-------|-------------|
| `--help` | `-h` | Show help message |
| `--version` | `-v` | Show version number |
| `--port PORT` | `-p` | Set port (default: 3000) |
| **Endpoint Control** | | |
| `--enable-anthropic` | | Enable Anthropic /v1/messages endpoint (default: enabled) |
| `--disable-anthropic` | | Disable Anthropic endpoint |
| `--enable-openai` | | Enable OpenAI /v1/chat/completions endpoint (default: enabled) |
| `--disable-openai` | | Disable OpenAI endpoint |
| `--enable-all-endpoints` | | Enable both Anthropic and OpenAI endpoints (same as default) |
| **Authentication** | | |
| `--disable-bearer-passthrough` | | Force all requests to use router's OAuth (default: passthrough enabled) |
| **Verbosity** | | |
| `--quiet` | `-q` | No request logging |
| `--minimal` | `-m` | One line per request |
| (default) | | Medium verbosity - summary per request |
| `--verbose` | `-V` | Full request/response bodies |

**Environment variables:**

### Bearer Token Passthrough

**By default, clients can use their own Anthropic API keys instead of the router's OAuth credentials.**

When a request includes an `Authorization: Bearer <token>` header:
- ✅ Router uses the provided bearer token
- ✅ Request counts against the client's quota (not MAX Plan)
- ✅ Multiple users can share one router with their own API keys

**Use cases:**
- Tools that already have Anthropic API keys
- Development teams with individual API keys
- Mixing MAX Plan usage with regular API usage
- Testing with different credentials

**To disable passthrough** (force all requests through OAuth):
```bash
npm run router -- --disable-bearer-passthrough
```

See [BEARER-TOKEN-PASSTHROUGH.md](BEARER-TOKEN-PASSTHROUGH.md) for detailed documentation.

### 🔒 Authenticated proxy mode (ROUTER_API_KEY)

**Set `ROUTER_API_KEY` to require clients to authenticate with the router itself.**

This is useful when you expose the router on a network and want to prevent unauthorized use.

```bash
ROUTER_API_KEY=my-secret-key npm run router
```

When set, every request (except `/health`, and `/stats` and `/admin`, which have their own login described below) must include the key via either:
- `Authorization: Bearer my-secret-key`
- `x-api-key: my-secret-key`

Requests without a valid key receive a `401 Unauthorized` response.

**Issued keys (recommended):** Give each client its own key, issued on the admin page (`/admin`, described below). A client sends its key the same way, for example `x-api-key: 3fZ9...` or `Authorization: Bearer 3fZ9...`, and its usage is recorded under the client name the key was issued for. A key can be revoked on the same page, which stops it at once. Issued keys are stored in `.router-keys.json` next to `.router-stats.json`, as a hash of each key with its client name; the key itself is shown once, when it is issued, and cannot be shown again.

**Client names (`name:key`, legacy):** This format will be removed once every client has an issued key; prefer issuing keys as described above. A client can prefix the key with a name of its choice, for example `alice:my-secret-key`, sent the same way (`x-api-key: alice:my-secret-key` or `Authorization: Bearer alice:my-secret-key`). The router splits the presented key at the *first* colon: everything before it is the client name, everything after it is checked against `ROUTER_API_KEY`. The usage of each request is then recorded under that name (see `/stats` below). A key sent without a name, or with an empty name, is recorded under `unknown`.

Two consequences of splitting at the first colon:

- A client name cannot contain a colon. Any further colons belong to the key.
- If `ROUTER_API_KEY` itself contains a colon, every client must send it with a client-name prefix (an empty name, `:my:key`, works too). Sent bare, the router takes the text before the key's first colon to be a client name, the remainder does not match, and the request is rejected with `401`.

**Usage stats page (`/stats`):** In authenticated proxy mode, open `http://localhost:3000/stats` in a browser to see usage per client and per model. Two charts show the tokens used per day (stacked by client or by model) and per client or per model (largest first), and a table lists each client's or model's request count, input, output, cache write and cache read tokens. Hovering a bar shows its details: the day or range, the request count, the selected token measure with its share of the day or range, the raw input, output, cache write and cache read counts, and the three largest models or clients that make up the bar. The page works with JavaScript disabled, when the browser shows the same text in its own tooltip.

A form above the charts picks the range (today, the last 7, 30 or 90 days, or all time; the last 30 by default), how the charts count tokens (all tokens weighted by price, uncached input (input plus cache write), cache read, or output), what to group by (client or model) and one client to show (all clients by default). Ranges are counted in UTC days with today included; all time starts at the first day with recorded usage. The chart and the table always show the selected range only. The weighting turns each token kind into roughly the same cost (input 1, cache write 1.25, cache read 0.05, output 5); it is an estimate, because the same weights are used for every model. With more than eight clients or models, the smallest are grouped as "other" in the charts; the table always lists every one. The Client dropdown offers only the client names that have recorded usage; any other name gets `400`, as does any value outside the offered options.

Each request is recorded under the client name and the model that the upstream response names (`unknown` when the response names none). Usage recorded before models were kept stays in the file and is shown under the model `unknown`.

The browser asks for a username and password: the username is ignored, the password is `ROUTER_API_KEY` exactly as configured, without a client-name prefix. A missing or wrong password gets `401 Unauthorized`. When `ROUTER_API_KEY` is unset, `/stats` returns `404` and all usage is recorded under `unknown`.

**Admin page (`/admin`):** In authenticated proxy mode, open `http://localhost:3000/admin` in a browser to issue and revoke the keys given to clients. The page lists every issued key, newest first, with its client name, when it was issued and when it was last used (or `never`), all in UTC, and a form issues a new key for a client name you choose. The key is shown on the page once, right after it has been issued, and cannot be shown again, so copy it and hand it to the client; the Revoke button on a row deletes that key, and the client gets `401` from then on. A Copy button next to the key, and a click on the key itself, copy the key to the clipboard. The Copy button needs JavaScript: with JavaScript disabled the button is not shown, and the page otherwise works the same without JavaScript. An empty client name gets `400`.

The login is the same as for `/stats`: the username is ignored and the password is `ROUTER_API_KEY`. When `ROUTER_API_KEY` is unset, `/admin` returns `404`.

**Interaction with bearer passthrough:** Bearer passthrough is automatically disabled in this mode. All Anthropic calls use the router's own OAuth token — the key is only used to authenticate the client to the router, not forwarded to Anthropic.

**`/v1/models`:** This endpoint works in this mode. The router forwards the request to Anthropic with its own OAuth token, so there is nothing to pass through from the client.

**`/health` is always unauthenticated** and can be used for liveness checks without a key.

**Note on SDK examples below:** The examples later in this README use `api_key="not-used"` or omit the key entirely — this only works when `ROUTER_API_KEY` is unset. In authenticated proxy mode, pass a key as the SDK's API key, an issued one or `ROUTER_API_KEY`, so that it is sent via `Authorization: Bearer <key>` (or set the `x-api-key` header directly).

When `ROUTER_API_KEY` is unset, behavior is unchanged from the default.

**Environment variables:**
- `ROUTER_PORT=8080` - Set port
- `ROUTER_API_KEY=<key>` - Enable authenticated proxy mode (see above)
- `CLAUDE_CODE_OAUTH_TOKEN='sk-ant-oat01-...'` - Use this long-lived OAuth token for all calls to Anthropic instead of the OAuth token in `.oauth-tokens.json`
- `ANTHROPIC_DEFAULT_MODEL=claude-haiku-5-5` - Override model mapping for OpenAI requests

**`CLAUDE_CODE_OAUTH_TOKEN`** takes the token printed by `claude setup-token` (it starts with `sk-ant-oat01-`). The variable has the same name Claude Code uses, so an environment that already runs Claude Code with it needs no extra setup. When it is set:

- The variable replaces only the router's own credential: the router sends this token as the bearer token for every call it makes to Anthropic itself. It does not read `.oauth-tokens.json` and never refreshes, because this kind of token has no refresh token.
- The router starts without the OAuth prompt and without validating a token file, so it can start in a non-interactive shell.
- It is not a client credential. Requests that use bearer passthrough still send the client's own token, which keeps its usual precedence over the router's credentials.

The token is valid for about one year and the router does not track its expiry. When it expires, Anthropic answers `401` to requests that use the router's credentials; see [Router Troubleshooting](#router-troubleshooting).

To return to the OAuth flow, unset the variable, delete `.oauth-tokens.json` if it holds an expired token, and restart.

### Verbosity Examples

**Minimal** (`-m`) - One line per request:
```
[10:30:45] ✓ 200 claude-sonnet-5-5 (in:28 out:19)
[10:31:12] ✓ 200 claude-sonnet-5-5 (in:300 out:500)
```

**Medium** (default) - Request summary:
```
[2025-11-02T10:30:45.123Z] [abc123] Incoming request
  Model: claude-sonnet-5-5
  Max tokens: 1000
  ✓ Injected required system prompt
  ✓ OAuth token validated
  → Forwarding to Anthropic API...
  ✓ Success (200)
  Tokens: input=28, output=19
```

**Verbose** (`-V`) - Full JSON request/response bodies for debugging.

**Quiet** (`-q`) - No request logging (only startup messages and errors).

### Router API Endpoints

The router exposes **both Anthropic and OpenAI endpoints** by default:

#### **`POST /v1/messages`** - Anthropic Messages API
Native Anthropic format. Use with Anthropic SDK or any Anthropic-compatible tool.

```bash
curl -X POST http://localhost:3000/v1/messages \
  -H "Content-Type: application/json" \
  -d '{"model":"claude-sonnet-5-5","max_tokens":100,"messages":[{"role":"user","content":"Hello"}]}'
```

#### **`POST /opencode/v1/messages`** - Anthropic Messages API for OpenCode
Same as `/v1/messages`, plus rewrites that make a request from OpenCode look like Claude Code traffic to Anthropic. Use it only for OpenCode. See [OpenCode](#opencode).

#### **`POST /v1/chat/completions`** - OpenAI Chat Completions API
OpenAI-compatible format with automatic translation to Anthropic. Use with OpenAI SDK, LangChain, LiteLLM, etc.

```bash
curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-4","messages":[{"role":"user","content":"Hello"}]}'
```

#### **`GET /v1/models`** - List Available Models
Lists the models available to the credential the request is sent with. The response is Anthropic's model list, passed through unchanged (it is not converted to the OpenAI list format).

```bash
curl http://localhost:3000/v1/models
```

The request reaches Anthropic with the same credential, `anthropic-version` and `anthropic-beta` headers as a `/v1/messages` request would:

- **Bearer passthrough enabled (default):** a client `Authorization: Bearer` token is sent to Anthropic as-is. Without one, the router uses its own OAuth token.
- **`--disable-bearer-passthrough` or `ROUTER_API_KEY` set:** the router always uses its own OAuth token.

The query string is forwarded as-is, so Anthropic's pagination parameters (`limit`, `after_id`, `before_id`) work:

```bash
curl "http://localhost:3000/v1/models?limit=5"
```

Each model entry has an `id`, and the list ends with `last_id`. To get the next page, pass that `last_id` as `after_id`:

```bash
curl "http://localhost:3000/v1/models?limit=5&after_id=<last_id from the previous response>"
```

A client that sends a key in the `x-api-key` header instead of `Authorization: Bearer` does not have that key forwarded; the router sends its own OAuth token.

#### **`GET /health`** - Health check
```bash
curl http://localhost:3000/health
# Returns: {"status":"ok","service":"anthropic-max-plan-router"}
```

### OpenAI API Compatibility

The router supports the OpenAI Chat Completions API format, enabling **zero-code integration** with tools built for OpenAI.

**Quick Comparison:**

| What You Have | What You Get | How |
|---------------|--------------|-----|
| Tool built for Anthropic | Use native Anthropic endpoint | Point to `http://localhost:3000` |
| Tool built for OpenAI | Use OpenAI-compatible endpoint | Point to `http://localhost:3000` |
| Both types of tools | Use both simultaneously! | Both endpoints work at the same time |

#### Why OpenAI Compatibility?

Many AI tools and libraries (Python OpenAI SDK, LangChain, etc.) are built exclusively for OpenAI's API format. With the OpenAI-compatible endpoint, these tools can use your MAX Plan subscription without any code changes - just point them to `http://localhost:3000`.

#### Using OpenAI Compatibility

Both endpoints are enabled by default! Just start the router:

```bash
npm run router
# or
npx anthropic-max-router
```

You can disable endpoints if needed:
```bash
# Disable OpenAI endpoint (Anthropic only)
npm run router -- --disable-openai

# Disable Anthropic endpoint (OpenAI only)
npm run router -- --disable-anthropic
```

When enabled, the router logs which endpoint each request uses:
```
[10:30:45] [OpenAI] ✓ 200 claude-sonnet-5-5 (in:28 out:19)
[10:31:12] [Anthropic] ✓ 200 claude-sonnet-5-5 (in:300 out:500)
```

#### How It Works

```
┌─────────────────────────┐
│  OpenAI-compatible Tool │
│  (Python SDK, etc.)     │
└───────────┬─────────────┘
            │ POST /v1/chat/completions
            │ OpenAI format request
            ▼
┌──────────────────────────────────────────┐
│  Router (Translation Layer)              │
│  1. Validate OpenAI request              │
│  2. Translate OpenAI → Anthropic format  │
│  3. Map model names (gpt-4 → claude)     │
│  4. Inject system prompt                 │
│  5. Forward to Anthropic API             │
│  6. Translate Anthropic → OpenAI response│
└───────────┬──────────────────────────────┘
            │ Anthropic Messages API
            ▼
┌──────────────────────────┐
│  Anthropic MAX API       │
│  (Flat-rate billing)     │
└──────────────────────────┘
```

#### Model Mapping

The router automatically maps OpenAI model names to Claude models using pattern-based detection:

| OpenAI Model Pattern | Maps To | Reason |
|---------------------|---------|--------|
| `claude-*` | Unchanged | Already a Claude model. Custom mappings and `ANTHROPIC_DEFAULT_MODEL` do not apply. |
| `*-pro`, `*-max`, `*-ultra`, `o1`, `o3`, `o4`, etc. (not `-mini`) | `claude-opus-5-5` | High-tier/reasoning models |
| `gpt-3.5-*`, `gpt-3-*`, `*-nano` | `claude-haiku-5-5` | Low-tier/fast models |
| Everything else (`gpt-4`, `gpt-5`, `o3-mini`, etc.) | `claude-sonnet-5-5` | Default (best for MAX Plan) |

Rules are checked top to bottom. The first match wins.

**Examples:**
```
claude-haiku-5-5     → claude-haiku-5-5
gpt-4                → claude-sonnet-5-5
gpt-4o               → claude-sonnet-5-5
gpt-5.1              → claude-sonnet-5-5
o1-mini              → claude-sonnet-5-5
o3                   → claude-opus-5-5
o3-pro               → claude-opus-5-5
gpt-3.5-turbo        → claude-haiku-5-5
gpt-5-nano           → claude-haiku-5-5
```

**Custom Mappings:**

Override specific models using `.router-mappings.json`:
```json
{
  "gpt-5-experimental": "claude-opus-5-5",
  "my-custom-model": "claude-haiku-5-5"
}
```

Or override all non-`claude-*` mappings with an environment variable:
```bash
ANTHROPIC_DEFAULT_MODEL=claude-haiku-5-5 npm run router -- --enable-openai
```

#### OpenAI Usage Examples

**Python (OpenAI SDK):**
```python
from openai import OpenAI

client = OpenAI(
    api_key="not-used",  # Can be anything - router handles auth
    base_url="http://localhost:3000/v1",  # Note: include /v1
)

response = client.chat.completions.create(
    model="gpt-4",  # Automatically mapped to claude-sonnet-5-5
    messages=[
        {"role": "system", "content": "You are a helpful assistant."},
        {"role": "user", "content": "Hello!"}
    ]
)

print(response.choices[0].message.content)
```

**JavaScript/TypeScript (OpenAI SDK):**
```javascript
import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: 'not-used',  // Can be anything - router handles auth
  baseURL: 'http://localhost:3000/v1',  // Note: include /v1
});

const response = await client.chat.completions.create({
  model: 'gpt-4',  // Automatically mapped to claude-sonnet-5-5
  messages: [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Hello!' }
  ]
});

console.log(response.choices[0].message.content);
```

**cURL:**
```bash
curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4",
    "messages": [
      {"role": "system", "content": "You are a helpful assistant."},
      {"role": "user", "content": "Hello!"}
    ]
  }'
```

#### Streaming Support

Streaming works with OpenAI-compatible requests:

```python
from openai import OpenAI

client = OpenAI(
    api_key="not-used",
    base_url="http://localhost:3000/v1",
)

stream = client.chat.completions.create(
    model="gpt-4",
    messages=[{"role": "user", "content": "Write a story"}],
    stream=True
)

for chunk in stream:
    if chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end='')
```

The router translates Anthropic's Server-Sent Events to OpenAI's streaming format automatically.

#### Translation Features

**Supported:**
- ✅ Message format translation (system/user/assistant roles)
- ✅ Model name mapping (gpt-4 → claude-sonnet-5-5)
- ✅ Streaming responses (SSE format translation)
- ✅ Tool/function calling (format translation)
- ✅ Token usage reporting (input_tokens → prompt_tokens)
- ✅ Temperature, max_tokens, stop sequences

**Not Supported (Anthropic limitations):**
- ❌ Multiple completions (`n > 1`) - Returns error
- ❌ Log probabilities (`logprobs`) - Returns error
- ❌ `presence_penalty` / `frequency_penalty` - Ignored with warning

#### Troubleshooting OpenAI Compatibility

**"Error: Multiple completions (n > 1) are not supported"**
→ Anthropic only returns one completion. Set `n=1` or omit the parameter.

**"Model 'gpt-xyz' mapped to 'claude-sonnet-5-5'"**
→ This is expected. Check medium/verbose logs to see the model mapping.

**Tool calling behaves differently**
→ Anthropic's tool calling is more rigid than OpenAI's. Some parallel tool calls may not work as expected.

**Want to see translation?**
→ Use `npm run router -- --enable-openai --verbose` to see full request/response translation.

### Testing the Router

Send a test request:

**PowerShell:**
```powershell
curl -X POST http://localhost:3000/v1/messages `
  -H "Content-Type: application/json" `
  -d '{"model":"claude-sonnet-5-5","max_tokens":50,"messages":[{"role":"user","content":"Say hello in one short sentence."}]}'
```

**Bash/Linux/Mac:**
```bash
curl -X POST http://localhost:3000/v1/messages \
  -H "Content-Type: application/json" \
  -d '{
    "model": "claude-sonnet-5-5",
    "max_tokens": 50,
    "messages": [
      {"role": "user", "content": "Say hello in one short sentence."}
    ]
  }'
```

You should see the request logged in your router terminal and get a JSON response from Claude.

### Using with AI Tools

Configure any AI tool that supports custom base URLs to point to:
```
http://localhost:3000
```

The official Anthropic SDK adds `/v1/messages` to this base URL itself. Some clients add only `/messages`, for example OpenCode. For those clients include the path in the base URL: `http://localhost:3000/v1`, or the router answers `404`.

> **🔑 Important Note About API Keys**
>
> The router handles OAuth authentication, so **the API key doesn't matter**. If your tool requires an API key, use any string it accepts - many tools don't even validate the format. Common values: `"not-used"`, `"dummy"`, `"sk-ant-1234"`, etc.
>
> The key is **never sent to Anthropic** - the router strips it and replaces it with OAuth credentials.

**JavaScript/TypeScript:**
```javascript
const client = new AnthropicClient({
  baseURL: 'http://localhost:3000',
  // No API key needed - router handles authentication
});
```

**Python:**
```python
import anthropic

client = anthropic.Anthropic(
    api_key="not-used",  # Can be anything - router handles auth
    base_url="http://localhost:3000",
)

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=1000,
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### What Gets Injected

Anthropic's MAX Plan requires this exact system prompt as the first element:
```
"You are Claude Code, Anthropic's official CLI for Claude."
```

The router:
- Checks if this prompt is already present
- Prepends it if missing
- Leaves your request unchanged if already there

### OpenCode

OpenCode sends its own system prompt and tool names. Anthropic then treats the request as coming from a third-party app and answers `You're out of extra usage. Add more at claude.ai/admin-settings/usage and keep going.` This can happen while the plan still has usage left.

The `/opencode/v1/messages` route adds rewrites that make the request look like Claude Code traffic. To use it, set the base URL of the `anthropic` provider to the router with the path `/opencode/v1`. Change only the value, in the same place where the base URL is set today. The key name differs between OpenCode versions. Current OpenCode:

```jsonc
{
  "providers": {
    "anthropic": {
      "settings": {
        "baseURL": "http://localhost:3000/opencode/v1"
      }
    }
  }
}
```

The route:
- puts a billing header and the line `You are a Claude agent, built on Anthropic's Claude Agent SDK.` in front of the system prompt
- removes the paragraphs that identify OpenCode
- renames tools to the form Claude Code uses (`bash` becomes `mcp_Bash`) and changes the names back in the response
- reports the latest published Claude Code release as the version of the client, in the `user-agent` header and in the billing header

Do not use the [opencode-anthropic-auth](https://github.com/ex-machina-co/opencode-anthropic-auth) plugin in OpenCode at the same time. Both do the same rewrites. Applied twice, the tool names change so that OpenCode cannot match them.

The rewrites copy details of how Claude Code talks to Anthropic, and Anthropic can change them without notice. They live in `src/router/opencode-compat.ts`, with a comment on each constant.
- If requests fail with `claude_code_version_too_old`, the router reports a Claude Code version older than the model needs. When the router starts, it reads the latest published Claude Code release from the npm registry (`registry.npmjs.org`) and reports that version in the `user-agent` header and in the billing header. It reads it again every 24 hours. A failed lookup is an error in the router log, and the router then keeps the version it reported before. Check that the router can reach `registry.npmjs.org` and start it again. Until the first successful lookup the router reports `CLAUDE_CODE_VERSION` in `src/router/opencode-compat.ts`. Keep that value at or above the latest Claude Code release, and update the expected values in `tests/opencode-compat.test.ts` and `tests/opencode-route.test.ts` when you raise it.
- If requests fail with the extra usage message again, compare the module with the plugin it was ported from.

### Router Source Files
```
src/router/
├── server.ts        # Express server with CLI argument parsing and endpoints
├── middleware.ts    # System prompt injection logic
├── opencode-compat.ts  # OpenCode compatibility rewrites for POST /opencode/v1/messages
├── translator.ts    # OpenAI ↔ Anthropic format translation
├── model-mapper.ts  # Model name mapping (gpt-4 → claude-sonnet-5-5)
└── logger.ts        # Verbosity-aware logging with endpoint distinction
```

### Router Troubleshooting

**"No OAuth tokens found"**
→ Router will automatically prompt you to authenticate on first run.

**Port already in use**
→ Use `npm run router -- --port 8080`

**Authentication fails**
→ Delete `.oauth-tokens.json` and restart. Router will re-authenticate.

**A request returns `401` while `CLAUDE_CODE_OAUTH_TOKEN` is set**
→ Check where the `401` comes from. One from Anthropic (`authentication_error` in the upstream response) means the request used the router's own credential and the token has expired (it lasts about one year) or was revoked. The router cannot refresh it and does not warn before it expires. Run `claude setup-token` again, set the new value, and restart the router. In Docker, export the new value in the shell where you run `docker compose up -d`. A `401` with `Invalid or missing API key.` comes from the router itself instead: it is the `ROUTER_API_KEY` check in authenticated proxy mode, so the client is not sending the right key, and `CLAUDE_CODE_OAUTH_TOKEN` plays no part.

**`You're out of extra usage. Add more at claude.ai/admin-settings/usage and keep going.`**
→ This message comes from Anthropic, not from the router. Anthropic treated the request as coming from a third-party app and tried to bill it to usage credits, and the account has none. The message alone does not say whether the plan limit is used up. For OpenCode, use the `/opencode/v1` base URL (see [OpenCode](#opencode)). Otherwise turn on usage credits with a monthly cap at claude.ai → Settings → Usage, or use a Console API key with the tool instead of the router.

**Want to see what's happening?**
→ Use `npm run router -- --verbose`

---

## 📚 Implementation Guide

Complete technical documentation covering the internals:

- **OAuth PKCE Flow** - Step-by-step authentication process
- **System Prompt Validation** - How Anthropic enforces MAX Plan restrictions
- **Token Management** - Refresh logic, expiration handling, storage patterns
- **API Request Format** - Required headers, body structure, beta flags
- **Implementation Patterns** - Best practices and production code examples
- **Testing Methodology** - Validation tests and proof of MAX enforcement

📖 **[ANTHROPIC-MAX-PLAN-IMPLEMENTATION-GUIDE.md](./ANTHROPIC-MAX-PLAN-IMPLEMENTATION-GUIDE.md)**

This guide is essential reading for understanding how the system works under the hood.


---

## Authentication Flow

### First Run (CLI and Router)

1. Application detects no OAuth tokens
2. Displays authorization URL
3. You visit the URL and authorize
4. Authorization page shows `code#state`
5. You paste the `code#state` back
6. Application exchanges code for OAuth tokens
7. Tokens saved to `.oauth-tokens.json`

### Subsequent Runs

1. Application loads tokens from `.oauth-tokens.json`
2. Validates and auto-refreshes if expired (8-hour lifetime)
3. Starts immediately

### Re-authenticating

Delete `.oauth-tokens.json` and restart. The application will prompt for re-authentication.

---

## Project Files

```
anthropic-max-router/
├── src/
│   ├── cli.ts                    # Interactive CLI application
│   ├── oauth.ts                  # OAuth PKCE flow implementation
│   ├── client.ts                 # API client with validation
│   ├── token-manager.ts          # Token storage and refresh
│   ├── types.ts                  # TypeScript type definitions (Anthropic + OpenAI)
│   └── router/
│       ├── server.ts             # Router with endpoints and CLI parsing
│       ├── middleware.ts         # System prompt injection
│       ├── opencode-compat.ts      # OpenCode compatibility rewrites for POST /opencode/v1/messages
│       ├── translator.ts         # OpenAI ↔ Anthropic format translation
│       ├── model-mapper.ts       # Model name mapping logic
│       └── logger.ts             # Verbosity-aware logging
├── examples/
│   └── test-router.js            # Example router usage
├── ANTHROPIC-MAX-PLAN-IMPLEMENTATION-GUIDE.md  # Technical docs
├── CHANGELOG.md
├── README.md                     # This file
└── package.json
```

---

## Author

**nsxdavid (David Whatley)**
- Website: [davidwhatley.com](https://davidwhatley.com)
- GitHub: [@nsxdavid](https://github.com/nsxdavid)

---

## License

MIT

---

## Technical Notes

This demonstrates Anthropic's official OAuth flow with MAX subscription. All authentication uses Anthropic's official endpoints. This is the same OAuth flow used by Claude Code.

Anthropic may change OAuth requirements at any time. Tested and verified working as of November 15th, 2025.
