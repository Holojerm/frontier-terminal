# Listing in ChatGPT's app directory

The MCP server is this app's own `/mcp` route, so the template's `mcp:pack` does not apply.
These two files are the ChatGPT plugin, kept by hand:

- [`plugin.json`](plugin.json): the listing (name, descriptions, links, starter prompts) and
  the reviewer's test cases.
- [`mcp.json`](mcp.json): the server address, and `auth: { "type": "none" }`, because `/mcp`
  takes no sign-in.

Keep them in step with [`server.json`](../../server.json) and the tool list. A test case names
real tools; if one is renamed, change it here too.

## What ChatGPT's review checks

- **Tool hints.** Every tool states `readOnlyHint: true`, `destructiveHint: false` and
  `openWorldHint: false` (`READ_ONLY` in `layers/core/server/utils/mcp-kit.ts`).
- **Copy that doesn't sell.** No prices, trials, offers or "free" in the name or descriptions.
- **At most three starter prompts** (`defaultPrompt`) and twenty `capabilities`.
- **Five positive and three negative test cases**, under `review.test_cases`.
- **A privacy policy.** `/about#privacy` is it. There is no terms page, so `termsOfServiceURL`
  is left out; add one here if the portal insists.
- **No sign-in to review.** With `auth: none` there is no reviewer account to set up.

## Submitting

The owner does these in the OpenAI platform portal. None of it runs from CI.

1. Verify the OpenAI organization that submits. `developerName` must match the person or
   business verified there.
2. The demo recording is `public/review/chatgpt-demo.mp4`, served at
   `review.demo_recording_url`. It shows all eight test cases running live in ChatGPT. If a test
   case changes, re-record it with the template's demo layer (`layers/demo`) and replace the file.
3. Build the ZIP. The icon files come from `public/`:

   ```sh
   rm -rf /tmp/ft-plugin && mkdir -p /tmp/ft-plugin/assets
   cp docs/chatgpt/plugin.json docs/chatgpt/mcp.json /tmp/ft-plugin/
   cp public/icon-512.png /tmp/ft-plugin/assets/logo.png
   cp public/icon-192.png /tmp/ft-plugin/assets/icon.png
   (cd /tmp/ft-plugin && zip -r ../frontier-terminal-chatgpt.zip .)
   ```

4. Upload `/tmp/frontier-terminal-chatgpt.zip` and pick the category in the portal.
5. The portal issues a domain token. Put it in `wrangler.toml › [vars]` as
   `NUXT_OPENAI_APPS_CHALLENGE` and deploy. `/.well-known/openai-apps-challenge` then serves it
   (it 404s while the var is empty). Clear the var once the domain is verified.
6. Submit for review. Feedback comes by email. After approval, the owner chooses when to publish.
