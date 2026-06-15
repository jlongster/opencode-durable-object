# FieldArt Backend

FieldArt embeds OpenCode's V2 session runtime in a Cloudflare Worker, with one SQLite-backed Durable Object per user. Users authenticate through ChatGPT device OAuth, and the included `chat.html` page exercises the complete local flow.

## Prerequisites

- [Bun](https://bun.sh/)
- A local OpenCode checkout at `~/projects/opencode`
- A ChatGPT account with Codex access
- ChatGPT device-code authorization enabled in ChatGPT Security Settings

The OpenCode checkout should use the `workerd` branch containing the Worker compatibility fixes.

```sh
cd ~/projects/opencode
git switch workerd
```

## Install

```sh
cd ~/projects/fieldart-backend
bun install
bun run link:opencode
```

`link:opencode` creates direct symlinks from this project's `node_modules/@opencode-ai` directory to:

```text
~/projects/opencode/packages/core
~/projects/opencode/packages/llm
~/projects/opencode/packages/effect-drizzle-sqlite
```

To use a different checkout:

```sh
OPENCODE_ROOT=/path/to/opencode bun run link:opencode
```

## Configure Local Secrets

Create `.dev.vars`:

```sh
cp .dev.vars.example .dev.vars
```

Generate a development secret:

```sh
openssl rand -base64 32
```

Place it in `.dev.vars`:

```env
FIELDART_SECRET=<generated value>
```

Keep this value stable. Changing it invalidates existing FieldArt sessions and makes stored OAuth credentials undecryptable.

`.dev.vars` is ignored by Git.

## Start The Backend

```sh
bun run dev
```

Wrangler starts the Worker at:

```text
http://localhost:8787
```

Verify it:

```sh
curl http://localhost:8787/health
```

Expected response:

```json
{"ok":true}
```

Leave this terminal running while using the chat page.

## Open The Chat UI

From another terminal:

```sh
open chat.html
```

Or open `chat.html` directly from Finder or your browser.

The page defaults to:

```text
http://localhost:8787
```

## Connect ChatGPT

1. Click **Connect ChatGPT**.
2. Click the displayed ChatGPT link.
3. Enter the one-time device code.
4. Return to `chat.html` and wait for the status to become **Connected**.
5. Send a prompt.

If ChatGPT says device authorization is disabled:

1. Open ChatGPT Settings.
2. Go to Security.
3. Enable device-code authorization for Codex.
4. Start the FieldArt connection again.

The FieldArt session is stored in browser `localStorage` for the standalone `file://` UI. Refreshing the page checks the saved session with the backend and restores the connected state.

## Debugging

Expand **Last response** below the prompt box to inspect the raw response. Use **Copy** to copy the full value.

The **Probe Endpoints** button tests the known OpenAI/ChatGPT model endpoints with the authenticated user credential and writes the results to **Last response**.

Probe response bodies are also printed in the `bun run dev` terminal.

## Validation Commands

Typecheck:

```sh
bun run typecheck
```

Run focused authentication tests:

```sh
bunx vitest run test/auth.test.ts
```

Validate the Worker bundle:

```sh
bun run deploy:dry-run
```

Regenerate Cloudflare binding types after changing `wrangler.jsonc`:

```sh
bun run types
```

## Reset Local State

Wrangler stores local Durable Object databases under:

```text
.wrangler/state/
```

To reset all local users, OAuth attempts, sessions, and credentials:

```sh
rm -rf .wrangler/state
```

Stop `bun run dev` before deleting local state.

## Current Limitation

ChatGPT OAuth, token verification, credential storage, refresh, identity-derived Durable Object routing, OpenCode session creation, and the OpenCode V2 runner all work.

Model requests from `workerd` to:

```text
https://chatgpt.com/backend-api/codex/responses
```

currently receive an HTML HTTP 403 page from the Cloudflare WAF in front of ChatGPT. The implementation matches the official Codex headers and maintains the same allowlisted Cloudflare infrastructure cookies, but the `workerd` transport remains blocked.

See [`CHATGPT-OAUTH-WORKER-INVESTIGATION.md`](./CHATGPT-OAUTH-WORKER-INVESTIGATION.md) for the full investigation and attempted fixes.

## Production Secret

Before deployment, set the production root secret:

```sh
bunx wrangler secret put FIELDART_SECRET
```

Do not reuse the development secret in production.
