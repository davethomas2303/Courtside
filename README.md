# Warragul Courtside — Mention & Reach Tracker

A self-hosted mention tracker for the Warragul Basketball Association and Warragul Warriors, deployed as a single Cloudflare Worker (static React frontend + KV-backed API). Runs comfortably on Cloudflare's free tier.

## One-time setup

You'll need Node.js 18+ and a free Cloudflare account.

```bash
# 1. Install dependencies
npm install

# 2. Log in to Cloudflare
npx wrangler login

# 3. Create the KV namespace that stores your mention data
npx wrangler kv namespace create MENTIONS
```

Step 3 prints an `id` — paste it into `wrangler.jsonc`, replacing `REPLACE_WITH_YOUR_KV_NAMESPACE_ID`.

```bash
# 4. Set the club passphrase (this is what committee members type to log in)
npx wrangler secret put ACCESS_KEY

# 5. Build and deploy
npm run deploy
```

Wrangler prints your live URL, something like `https://warragul-courtside.<your-subdomain>.workers.dev`. You can add a custom domain later from the Cloudflare dashboard (Workers → your worker → Settings → Domains & Routes).

## Updating

Make changes, then `npm run deploy` again. Your data lives in KV, not in the code, so deploys never touch it.

## Local development

```bash
npm run dev
```

Note: the local Vite dev server has no API behind it, so the login screen will report a connection error. To test the full stack locally, use `npm run build && npx wrangler dev` instead, with a `.dev.vars` file containing `ACCESS_KEY=yourtestkey`.

## How data is stored

All mentions live as one JSON array under the `mentions` key in your KV namespace. Every save also writes the previous state to `mentions-backup`, so one bad save can always be undone:

```bash
# Restore the backup if something goes wrong
npx wrangler kv key get mentions-backup --binding MENTIONS --remote > restore.json
npx wrangler kv key put mentions --binding MENTIONS --remote --path restore.json
```

You can also export a CSV backup any time from the app's Import/Export tab.

## Changing the passphrase

```bash
npx wrangler secret put ACCESS_KEY
```

Everyone will need to re-enter the new passphrase (it's remembered per browser).
