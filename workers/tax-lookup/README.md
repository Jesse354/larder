# Larder tax lookup worker

Cloudflare Worker that looks up a combined sales tax rate with xAI Grok and parses recipe photos into structured JSON for the Larder PWA.

## Deploy

1. `npx wrangler login`
2. `npx wrangler secret put XAI_API_KEY`
3. `npx wrangler deploy`

The Larder PWA calls the live worker at `https://larder.curtis-jesse22.workers.dev/tax-rate` and `https://larder.curtis-jesse22.workers.dev/parse-recipe` in the background. Shoppers do not configure a worker URL in Settings.

The worker accepts `POST /tax-rate` (or `POST /`) with `{ city, state, postalCode }` and responds with `{ city, state, taxRatePercent, groceryTaxable, note, verifiedAt }`.

It also accepts `POST /parse-recipe` with `{ imageDataUrl }` (a JPEG, PNG, or WebP data URL) and responds with `{ recipe }` using Larder's recipe fields: `name`, `servings`, `prepMinutes`, `cookMinutes`, `ingredients` (`qty`, `unit`, `name`, `category`), `instructions`, `notes`, and `tags`. Vision uses `XAI_VISION_MODEL` (default `grok-4.3`, the current Text/Image → Text model; `grok-4-fast-non-reasoning` redirects there).

Optional: set `CORS_ALLOW_ORIGIN=*` in Wrangler vars if you need to allow any browser origin. By default the worker allows `https://jesse354.github.io`, `http://localhost:*`, and `http://127.0.0.1:*`.
