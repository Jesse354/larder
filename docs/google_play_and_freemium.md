# Larder — Google Play Positioning & Freemium Notes

## 1. Positioning & Audience
- **Core Hook:** *"Plan the week, check your pantry, and know your exact grocery total—including sales tax—before you reach the register."*
- **Why Larder Stands Out:**
  - Most meal-planning apps require accounts, subscriptions, and cloud sync—and freeze up in grocery store dead zones.
  - Most grocery list apps ignore **live sales tax math** and **pantry-first diffing**.
  - Larder combines all three in a fast, private, offline-first app with zero location tracking.
- **Primary Audience:** Budget-conscious families, couples coordinating weekly dinners, and shoppers who hate checkout total surprises.

---

## 2. Draft Google Play Store Listing
- **App Title (30 chars max):** `Larder: Meal Plan & Cart Math` *(29 chars)*
- **Short Description (80 chars max):** `Offline meal planner, pantry check & live grocery cart total with sales tax.` *(76 chars)*
- **Key Feature Bullets (Full Description):**
  - **Weekly Meal Planner + Calendar Export:** Assign dinners for the week and share `.ics` invites with your partner in one tap.
  - **Pantry-First Shopping Lists:** Track what's already in your kitchen so only missing ingredients hit your list.
  - **Live Cart Total + Sales Tax:** Check off items with prices in the aisle and see your real out-the-door total—with customizable tax rates and per-category toggles.
  - **Works 100% Offline:** Zero signal in the back of the store? No problem. Everything stays on your device.
  - **Private by Design:** No account required and no GPS location tracking.

- **Suggested Screenshot Storyboard (5 Phone Frames):**
  1. **Live Cart Mode:** Running subtotal + 6% tax + out-the-door total with checked grocery items.
  2. **Pantry Diff:** "4 on hand · 6 missing → Send to Shopping List."
  3. **Weekly Meal Plan:** Clean 7-day dinner view + "Export .ics" button.
  4. **Recipe Detail:** Ingredients with quantities, units, and one-tap add to week.
  5. **Tax Settings:** Simple rate input + category toggles + "No GPS tracking" trust callout.

---

## 3. Respectful Freemium & Ad-Removal Plan
Keep the free tier genuinely useful (all 4 core features unlocked!) so word-of-mouth and ratings stay high, and monetize cleanly without breaking in-store usability.

### Free Tier (Ad-Supported)
- Full access to Recipes, Weekly Planner + `.ics` export, Pantry Check, and Shopping List + Live Cart Tax Tracker.
- **Ad Placement Rules (Non-Intrusive):**
  - **Allowed:** One slim, fixed bottom banner (`50dp` height) ONLY on browsing/planning tabs (**Recipes**, **Meal Plan**, **Pantry**), cleanly separated above the bottom navigation bar with a reserved layout slot so content never jumps (zero CLS / misclick traps).
  - **NEVER place ads in:**
    - **Active Cart / Shopping Mode** (keeps the price-entry keypad, checkboxes, and live total bar 100% distraction-free and fast in the store).
    - **Mid-flow interstitials** when checking off items or exporting `.ics` files (nothing drives 1-star grocery-app reviews faster than a full-screen video ad in the checkout line).

### One-Time Paid Upgrade — "Larder Pro" ($2.99–$4.99 One-Time IAP)
- **Removes all banner ads permanently.**
- **Future optional Pro perks (v1.1+):** Multiple saved store profiles (e.g., Grocery vs. Warehouse Club tax/aisle presets), JSON backup/restore export, and custom themes.
- **No subscriptions for basic offline utilities:** A single fair one-time unlock is a huge selling point on Google Play reviews.

### Technical Hooks to Reserve Now (Zero Overhead in v0.1)
- Keep a single `adSlotContainer` CSS hook (hidden by default in v0.1 PWA) on planning views only, plus a `settings.isPro` boolean flag in local state so Capacitor + AdMob / Play Billing drop in cleanly later without touching core UI layouts.
