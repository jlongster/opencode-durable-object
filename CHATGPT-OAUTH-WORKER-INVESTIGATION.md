# ChatGPT OAuth From Cloudflare Workers

## Goal

Use a user's ChatGPT/Codex subscription from FieldArt by:

1. Authenticating with ChatGPT OAuth.
2. Storing the OAuth credential in the user's Durable Object.
3. Running the OpenCode V2 session loop in that Durable Object.
4. Sending model requests to the ChatGPT Codex Responses API.

## Current Problem

OAuth login succeeds, including device authorization, token exchange, ID-token verification, identity derivation, encrypted credential storage, session creation, and token refresh.

Model requests from `workerd` to ChatGPT fail with an HTML HTTP 403 response from the Cloudflare WAF in front of `chatgpt.com`:

```text
Unable to load site
Please try again later. If you are using a VPN, try turning it off.
```

This happens before the Codex backend returns a normal JSON API response.

## Evidence

The request includes:

```http
Authorization: Bearer <OAuth access token>
ChatGPT-Account-Id: <account ID>
originator: codex_cli_rs
User-Agent: codex_cli_rs/0.138.0 (Mac OS 15; arm64)
session-id: <OpenCode session ID>
```

The OAuth token is recognized by `api.openai.com`, but lacks OpenAI Platform API scopes:

```text
GET /v1/models
403: Missing scope api.model.read

POST /v1/responses
401: Missing scope api.responses.write
```

This confirms that the OAuth token is a ChatGPT/Codex token, not an OpenAI Platform API key.

Both ChatGPT response paths return the WAF page:

```text
https://chatgpt.com/backend-api/codex/responses
https://chatgpt.com/backend-api/wham/responses
```

The official Codex source currently uses:

```text
https://chatgpt.com/backend-api/codex/responses
```

## Steps Tried

### 1. Embedded OpenCode Core In A Durable Object

- Linked `@opencode-ai/core`, `@opencode-ai/llm`, and Effect Drizzle directly from the local OpenCode checkout.
- Implemented a Durable Object SQLite adapter over `ctx.storage.sql`.
- Adapted transactions to `ctx.storage.transactionSync()`.
- Ran OpenCode migrations inside the user's Durable Object.
- Successfully validated the OpenCode V2 session loop in `workerd` with a fake LLM response.

### 2. Fixed Worker Compatibility Issues In OpenCode

- Changed ambiguous `.sql` imports to explicit `.sql.js` imports so Wrangler would not treat TypeScript modules as SQL text assets.
- Disabled the embedded customize-opencode skill import in the workerd branch to avoid unsupported text import attributes.
- Moved observability run-ID generation out of global module scope.
- Made npm path URL construction lazy instead of evaluating it globally.
- Added a `bun:sqlite` shim in Wrangler for statically reachable but unused Bun SQLite code.

### 3. Implemented ChatGPT Device OAuth

- Started device authorization at OpenAI.
- Persisted OAuth attempt state in a dedicated SQLite-backed Durable Object.
- Polled OpenAI for authorization completion.
- Exchanged the authorization code for access, refresh, and ID tokens.
- Verified the ID token signature through OpenAI JWKS.
- Verified issuer, audience, expiration, signing algorithm, and subject.
- Derived the FieldArt user ID from `sha256(issuer + ":" + subject)`.
- Issued a signed FieldArt session.
- Stored OAuth credentials encrypted with AES-256-GCM.
- Added automatic access-token refresh.

### 4. Matched OpenCode's Codex Request

- Used the OpenAI Responses protocol.
- Targeted `https://chatgpt.com/backend-api/codex/responses`.
- Sent the OAuth bearer token.
- Sent `ChatGPT-Account-Id` extracted from token claims.
- Added `originator`, `User-Agent`, and `session-id` headers.
- Used `gpt-5.5`.
- Set Codex-style options such as `store: false`, encrypted reasoning content, and reasoning summary.

### 5. Matched Current Official Codex Headers

- Changed `originator` from `opencode` to `codex_cli_rs`.
- Changed the user agent to a Codex-style value.
- Confirmed the account ID header was present.

### 6. Tested Alternate Endpoints

- Tested the Codex models endpoint.
- Tested the WHAM models endpoint.
- Tested the Codex Responses endpoint.
- Tested the WHAM Responses endpoint.
- Tested the normal OpenAI models and Responses endpoints.

Results:

- ChatGPT endpoints returned Cloudflare WAF HTML 403 pages.
- OpenAI Platform endpoints returned JSON scope errors.

### 7. Implemented Official Codex Cloudflare Cookie Behavior

The official Codex client keeps a restricted cookie jar containing only Cloudflare infrastructure cookies:

```text
__cf_bm
__cflb
__cfruid
__cfseq
__cfwaitingroom
_cfuvid
cf_clearance
cf_ob_info
cf_use_ob
cf_chl_*
```

FieldArt implemented the same allowlist:

- Captured allowed `Set-Cookie` values.
- Stored them per user Durable Object.
- Replayed them on later ChatGPT requests.
- Retried a 403 once after capturing new cookies.

The response initially set `__cf_bm`, but retrying with it still returned the same HTML 403 page.

### 8. Forced Public Worker Fetch Routing

Enabled:

```jsonc
"global_fetch_strictly_public"
```

This asks Cloudflare to route global `fetch()` through the public path instead of internal Worker-to-Worker routing.

The ChatGPT WAF response remained unchanged in local testing.

## Current Assessment

The OAuth flow and OpenCode integration work. The remaining failure is specifically the HTTP transport from `workerd` to the ChatGPT Codex backend.

The official Codex client uses native Rust `reqwest`, a Codex user agent, and a persistent Cloudflare cookie jar. FieldArt now matches the headers and cookie behavior, but `workerd` still receives a browser challenge page.

Likely remaining differences include:

- Source network/IP reputation.
- TLS and HTTP client fingerprint.
- Cloudflare Worker egress behavior.
- A Cloudflare challenge that requires browser execution or clearance unavailable to `workerd`.

## Next Tests

1. Deploy a staging Worker with `global_fetch_strictly_public` and repeat the probe in production Cloudflare, since local Miniflare may not reproduce the flag's routing behavior.
2. Make the same OAuth request from a conventional VPS using native Node, curl, or Rust.
3. Test from a Cloudflare Container using native Codex or curl.
4. If native/container/VPS succeeds, use a thin authenticated Responses transport while keeping Durable Objects as the durable state and coordination layer.
5. Ask OpenAI whether there is a supported hosted endpoint or client registration for subscription-backed Codex access.

## Important Distinction

This investigation does not show that ChatGPT OAuth is invalid. OAuth succeeds and produces valid Codex credentials. It shows that the ChatGPT Codex Responses endpoint rejects the current `workerd` transport before returning a normal authenticated API response.
