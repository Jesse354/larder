// Larder — Shopping List, In-Store Cart Mode, Sales Tax Engine & Settings Helpers (Gamma)

export const AISLE_CATEGORIES = [
  { id: "produce", label: "Produce" },
  { id: "meat", label: "Meat & Seafood" },
  { id: "dairy", label: "Dairy & Eggs" },
  { id: "bakery", label: "Bakery" },
  { id: "pantry", label: "Pantry & Dry Goods" },
  { id: "frozen", label: "Frozen" },
  { id: "household", label: "Household & Non-Food" },
  { id: "other", label: "Other" }
];

export const CATEGORY_IDS = AISLE_CATEGORIES.map((c) => c.id);

export function createDefaultTaxSettings(now = new Date()) {
  const categoryTaxable = {};
  for (const id of CATEGORY_IDS) {
    // Default example: Idaho flat 6% sales tax including groceries (all manually editable)
    categoryTaxable[id] = true;
  }
  return {
    zipOrLabel: "Idaho (6% flat example)",
    taxRatePercent: 6.0,
    categoryTaxable,
    lastVerifiedAt: now.toISOString(),
    reminderIntervalDays: 365,
    isPro: false
  };
}

export function normalizeCategory(category) {
  const c = String(category || "").trim().toLowerCase();
  if (CATEGORY_IDS.includes(c)) return c;
  if (c === "protein" || c === "seafood" || c === "deli") return "meat";
  if (c === "spices" || c === "canned" || c === "grains" || c === "baking") return "pantry";
  if (c === "cleaning" || c === "paper" || c === "personal") return "household";
  return "other";
}

export function sanitizeTaxRatePercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(25, Math.round(n * 1000) / 1000);
}

export function isTaxVerificationDue(settings, now = new Date()) {
  if (!settings || !settings.lastVerifiedAt) return true;
  const last = new Date(settings.lastVerifiedAt).getTime();
  if (!Number.isFinite(last)) return true;
  const days = Number(settings.reminderIntervalDays) > 0 ? Number(settings.reminderIntervalDays) : 365;
  const elapsedMs = now.getTime() - last;
  return elapsedMs >= days * 24 * 60 * 60 * 1000;
}

export function markTaxVerified(settings, now = new Date()) {
  return {
    ...settings,
    lastVerifiedAt: now.toISOString()
  };
}

export function isItemTaxable(item, settings) {
  if (!item) return false;
  if (typeof item.taxableOverride === "boolean") {
    return item.taxableOverride;
  }
  const cat = normalizeCategory(item.category);
  if (settings && settings.categoryTaxable && typeof settings.categoryTaxable[cat] === "boolean") {
    return settings.categoryTaxable[cat];
  }
  return true;
}

export function parsePriceToCents(rawPrice) {
  if (rawPrice === "" || rawPrice === null || rawPrice === undefined) return null;
  const cleaned = String(rawPrice).replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

/** Parse a shopper-typed price, ignoring currency symbols, commas, and spaces. */
export function parsePriceInput(rawPrice) {
  const cleaned = String(rawPrice ?? "").replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, n);
}

/** Display a stored or typed price as `$X.XX`, or empty when blank. */
export function formatPriceInput(rawPrice) {
  const cents = parsePriceToCents(rawPrice);
  if (cents === null) return "";
  return formatCents(cents);
}

/** Parse a shopper-typed quantity. Whole numbers and decimals are allowed. */
export function sanitizeShoppingQty(raw, fallback = 1) {
  if (raw === "" || raw === null || raw === undefined) return fallback;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(n * 1000) / 1000;
}

export function formatShoppingQty(qty) {
  return String(sanitizeShoppingQty(qty, 1));
}

export function getShoppingItemQty(item, fallback = 1) {
  if (!item) return fallback;
  return sanitizeShoppingQty(item.quantity ?? item.qty ?? item.cartQty, fallback);
}

export function applyShoppingItemQuantity(item, raw, fallback = 1) {
  if (!item) return fallback;
  const qty = sanitizeShoppingQty(raw, fallback);
  item.qty = qty;
  item.quantity = qty;
  item.cartQty = qty;
  return qty;
}

export function formatCents(cents) {
  const safe = Number.isFinite(cents) ? cents : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(Math.round(safe));
  const dollars = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars}.${rem}`;
}

export function getItemLineCents(item) {
  const unitCents = parsePriceToCents(item.unitPrice);
  if (unitCents === null) return null;
  const qty = getShoppingItemQty(item, 1);
  return Math.round(unitCents * qty);
}

/**
 * Compute live cart totals using integer-cent math.
 */
export function calculateCartTotals(items = [], settings = createDefaultTaxSettings()) {
  const ratePercent = sanitizeTaxRatePercent(settings.taxRatePercent);
  let inCartCount = 0;
  let pricedInCartCount = 0;
  let unpricedInCartCount = 0;
  let taxableSubtotalCents = 0;
  let nonTaxableSubtotalCents = 0;

  for (const item of items) {
    if (!item || !item.inCart) continue;
    inCartCount += 1;
    const lineCents = getItemLineCents(item);
    if (lineCents === null) {
      unpricedInCartCount += 1;
      continue;
    }
    pricedInCartCount += 1;
    if (isItemTaxable(item, settings)) {
      taxableSubtotalCents += lineCents;
    } else {
      nonTaxableSubtotalCents += lineCents;
    }
  }

  const subtotalCents = taxableSubtotalCents + nonTaxableSubtotalCents;
  const taxCents = Math.round(taxableSubtotalCents * (ratePercent / 100));
  const totalCents = subtotalCents + taxCents;

  return {
    totalItemCount: items.length,
    inCartCount,
    remainingCount: Math.max(0, items.length - inCartCount),
    pricedInCartCount,
    unpricedInCartCount,
    taxRatePercent: ratePercent,
    subtotalCents,
    taxableSubtotalCents,
    nonTaxableSubtotalCents,
    taxCents,
    totalCents,
    formatted: {
      subtotal: formatCents(subtotalCents),
      tax: formatCents(taxCents),
      total: formatCents(totalCents)
    }
  };
}

/**
 * Create a normalized shopping list item.
 */
export function createShoppingItem({
  id,
  name,
  qty = 1,
  unit = "",
  category = "other",
  source = "manual",
  sources = [],
  inCart = false,
  unitPrice = null,
  priceMode = "per_unit",
  cartQty = null,
  taxableOverride = null
}) {
  const safeQty = sanitizeShoppingQty(qty, 1);
  return {
    id: id || `shop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || "").trim(),
    qty: safeQty,
    quantity: safeQty,
    unit: String(unit || "").trim(),
    category: normalizeCategory(category),
    source,
    sources: Array.isArray(sources) ? sources : [],
    inCart: Boolean(inCart),
    unitPrice: unitPrice === "" ? null : unitPrice,
    priceMode,
    cartQty: sanitizeShoppingQty(cartQty, safeQty),
    taxableOverride: typeof taxableOverride === "boolean" ? taxableOverride : null,
    checkedAt: inCart ? new Date().toISOString() : null
  };
}

/**
 * Merge Michael's `diffMealPlanAgainstPantry(...).missingForShoppingList` into the shopping list
 * while preserving manual items and any items already checked into the cart.
 */
export function mergeMissingIntoShoppingList(existingList = [], missingItems = []) {
  const next = existingList.map((i) => ({ ...i }));
  const byNormName = new Map();
  for (const item of next) {
    byNormName.set(item.name.trim().toLowerCase(), item);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const m of missingItems || []) {
    const displayName = String(m.displayName || m.name || "").trim();
    if (!displayName) continue;
    const key = displayName.toLowerCase();
    const qty = Number(m.quantity ?? m.missingQty ?? m.qty) || 1;
    const unit = String(m.neededUnit ?? m.unit ?? "").trim();
    const category = normalizeCategory(m.category);

    const existing = byNormName.get(key);
    if (existing) {
      // Do not overwrite an item the shopper already placed in their cart
      if (!existing.inCart && existing.source === "planner") {
        existing.qty = qty;
        existing.quantity = qty;
        existing.cartQty = qty;
        existing.unit = unit;
        existing.category = category;
        existing.sources = Array.isArray(m.sources) ? m.sources : existing.sources;
        updatedCount += 1;
      }
    } else {
      const created = createShoppingItem({
        name: displayName,
        qty,
        unit,
        category,
        source: "planner",
        sources: Array.isArray(m.sources) ? m.sources : []
      });
      next.push(created);
      byNormName.set(key, created);
      addedCount += 1;
    }
  }

  return { items: next, addedCount, updatedCount };
}

/**
 * Group shopping items by aisle category, keeping unchecked items before in-cart items.
 */
export function groupShoppingListByCategory(items = []) {
  const groups = new Map();
  for (const cat of AISLE_CATEGORIES) {
    groups.set(cat.id, { id: cat.id, label: cat.label, items: [] });
  }
  for (const item of items) {
    const catId = normalizeCategory(item.category);
    groups.get(catId).items.push(item);
  }
  const result = [];
  for (const group of groups.values()) {
    if (group.items.length === 0) continue;
    group.items.sort((a, b) => Number(a.inCart) - Number(b.inCart) || a.name.localeCompare(b.name));
    result.push(group);
  }
  return result;
}

/**
 * Finish an in-store shopping trip: remove checked/in-cart items from the shopping list
 * and optionally add them into pantry stock.
 */
export function finishShoppingTrip(shoppingItems = [], pantryItems = [], { moveToPantry = true } = {}) {
  const remainingList = [];
  const boughtItems = [];

  for (const item of shoppingItems) {
    if (item && item.inCart) {
      boughtItems.push(item);
    } else if (item) {
      remainingList.push(item);
    }
  }

  if (!moveToPantry || boughtItems.length === 0) {
    return { remainingList, updatedPantry: pantryItems.map((p) => ({ ...p })), boughtCount: boughtItems.length };
  }

  const updatedPantry = pantryItems.map((p) => ({ ...p }));
  const pantryByName = new Map();
  for (const p of updatedPantry) {
    pantryByName.set(String(p.name || "").trim().toLowerCase(), p);
  }

  for (const bought of boughtItems) {
    const key = bought.name.trim().toLowerCase();
    const existing = pantryByName.get(key);
    if (existing) {
      existing.inStock = true;
      if (!existing.alwaysOnHand) {
        existing.qty = (Number(existing.qty) || 0) + sanitizeShoppingQty(bought.quantity ?? bought.qty, 1);
      }
    } else {
      const added = {
        id: `pantry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: bought.name,
        qty: sanitizeShoppingQty(bought.quantity ?? bought.qty, 1),
        unit: bought.unit || "count",
        category: normalizeCategory(bought.category),
        inStock: true,
        alwaysOnHand: false
      };
      updatedPantry.push(added);
      pantryByName.set(key, added);
    }
  }

  return { remainingList, updatedPantry, boughtCount: boughtItems.length };
}
