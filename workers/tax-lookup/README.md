# Larder tax lookup worker

Cloudflare Worker that looks up a combined sales tax rate with xAI Grok and returns JSON for the Larder PWA.

## Deploy

1. `npx wrangler login`
2. `npx wrangler secret put XAI_API_KEY`
3. `npx wrangler deploy`

The Larder PWA calls the live worker at `https://larder.curtis-jesse22.workers.dev/tax-rate` in the background. Shoppers do not configure a worker URL in Settings.

The worker accepts `POST /tax-rate` (or `POST /`) with `{ city, state, postalCode }` and responds with `{ city, state, taxRatePercent, groceryTaxable, note, verifiedAt }`.

Optional: set `CORS_ALLOW_ORIGIN=*` in Wrangler vars if you need to allow any browser origin. By default the worker allows `https://jesse354.github.io`, `http://localhost:*`, and `http://127.0.0.1:*`.
