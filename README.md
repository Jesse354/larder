# Larder

**Plan the week. Check the pantry. Know your cart total before you hit the register.**

Larder is a mobile-first, offline-first meal planning, pantry check, and live grocery cart tracker built as a lightweight Progressive Web App (PWA) designed to work cleanly in grocery stores with weak or zero cell signal—and structured to wrap cleanly with Capacitor for future Google Play and iOS releases.

---

## Core Features

1. **Recipes & Weekly Meal Planner**
   - Start with an empty recipe book, pantry, shopping list, and meal plan, then add your own dinners.
   - Save recipes with structured ingredients (quantity, unit, and grocery category).
   - Take a photo of a printed or handwritten recipe with the in-app camera, or upload an existing photo, to pre-fill the Add Recipe form.
   - Assign meals across the week and invite someone to the meal calendar by text, email, or a standard `.ics` file they can import into Apple Calendar, Google Calendar, or Outlook.
   - Missing ingredients on a recipe card can be added to the shopping list or marked already in the pantry. After cooking, **Made This** asks whether you used up any ingredients so they can be restocked.

2. **Smart Pantry Check**
   - Track what's already on hand in your kitchen.
   - Planning meals aggregates every required ingredient, compares it against your pantry stock, and sends **only what's missing** to your shopping list.
   - Recipe cards use the same pantry matching, so casing and plurals stay consistent when you tap **Already in pantry**.

3. **Shopping List & Live Cart Tracker (with Sales Tax)**
   - Check off items as you toss them into the cart and enter prices on the fly.
   - Keeps a live running subtotal, estimated sales tax, and out-the-door total—no register surprises.
   - Confirm your city (from a one-time location prompt or by typing it in) and Larder looks up the local sales tax rate in the background. You can still enter the rate, ZIP/label, and taxable categories by hand, and a yearly reminder asks you to double-check the rate.

4. **Offline-First PWA**
   - All recipes, pantry items, meal plans, and cart totals persist locally (`localStorage` / IndexedDB) with a service worker and PWA manifest for instant loading and Add-to-Home-Screen support.

---

## Project Structure

```text
/workspace/larder/
├── index.html                      # App shell & PWA entry point
├── manifest.webmanifest            # PWA metadata & install config
├── sw.js                           # Offline-first service worker
├── src/                            # App state, routing, diff engine, cart, location tax & .ics export
├── workers/tax-lookup/             # Cloudflare Worker for background sales-tax lookup
├── styles/                         # Mobile-first kitchen/pantry CSS design system
├── icons/                          # PWA & UI icon assets
├── docs/
│   ├── microcopy.json              # Onboarding, empty states, reminders & UI strings
│   └── google_play_and_freemium.md # Play Store listing & respectful freemium/ad notes
└── README.md
```

## Running Locally

Serve the folder with any static HTTP server (needed for Service Worker registration and PWA install testing):

```bash
cd /workspace/larder
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser (or on your phone over local Wi-Fi).

Location-based tax lookup uses the deployed worker at `https://larder.curtis-jesse22.workers.dev/tax-rate`. Recipe photo scanning uses `https://larder.curtis-jesse22.workers.dev/parse-recipe`. If lookup or scanning fails, set the sales tax rate manually in Settings or add the recipe by hand. See `workers/tax-lookup/README.md` for worker deploy notes.

## Packaging for Mobile (Future Roadmap)

Larder uses zero heavy runtime dependencies so it can be wrapped directly with **Capacitor** (`@capacitor/core`, `@capacitor/android`, `@capacitor/ios`) for Google Play and App Store distribution without rewriting core screens or offline storage.
