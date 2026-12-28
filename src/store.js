import { createDefaultTaxSettings } from './cartTax.js';

const STORAGE_KEY = 'larder_state_v2';
const IDB_NAME = 'larder-db';
const IDB_STORE = 'kv';

// Built-in seed IDs from the old starter recipe book and pantry. Used only to
// clear those defaults from browsers that already saved them.
const STARTER_RECIPE_IDS = new Set([
  'rec_taco_night',
  'rec_garlic_butter_chicken_pasta',
  'rec_sheet_pan_sausage',
  'rec_slow_cooker_chili',
  'rec_stir_fry_rice',
  'rec_breakfast_for_dinner'
]);
const STARTER_PANTRY_IDS = new Set([
  'pan_salt',
  'pan_pepper',
  'pan_olive_oil',
  'pan_garlic_powder',
  'pan_rice',
  'pan_butter',
  'pan_onion',
  'pan_soy_sauce'
]);
const STARTER_RECIPE_NAMES = new Set([
  'Weeknight Ground Beef Tacos',
  'Garlic Butter Chicken Pasta',
  'Sheet-Pan Sausage & Roasted Veggies',
  'Hearty Weeknight Chili',
  'Chicken & Veggie Stir-Fry Bowls',
  'Breakfast-for-Dinner Scramble & Toast'
]);

export function getMondayIso(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function emptyMealPlanDays() {
  return {
    mon: [],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: []
  };
}

export function createDefaultState() {
  const tax = createDefaultTaxSettings();
  return {
    schemaVersion: 2,
    recipes: [],
    mealPlan: {
      weekStartIso: getMondayIso(),
      days: emptyMealPlanDays()
    },
    pantry: [],
    shoppingList: [],
    experiments: [], // Test Kitchen experiments (Experimenter's Lab)
    settings: {
      ...tax,
      isPro: false,
      savedLocation: null,
      locationPermissionAsked: false,
      locationOptOut: false
    }
  };
}

function isStarterRecipeEntry(recipe) {
  if (!recipe || typeof recipe !== 'object') return false;
  if (STARTER_RECIPE_IDS.has(recipe.id)) return true;
  return recipe.isStarter === true;
}

function isStarterPantryEntry(item) {
  return Boolean(item && STARTER_PANTRY_IDS.has(item.id));
}

function shoppingItemSources(item) {
  if (!item || typeof item !== 'object') return [];
  if (Array.isArray(item.sources) && item.sources.length) return item.sources;
  if (Array.isArray(item.fromRecipes) && item.fromRecipes.length) return item.fromRecipes;
  return [];
}

/**
 * One-time cleanup of the old built-in starter recipes, pantry staples, and
 * planner shopping items that came only from those starter meals. Custom
 * recipes and items the shopper added themselves are left in place.
 */
function clearStarterSeedOnce(st) {
  if (!st.settings || typeof st.settings !== 'object') {
    st.settings = createDefaultState().settings;
  }
  if (st.settings.starterSeedCleared === true) return;

  const removedRecipeIds = new Set();
  st.recipes = (Array.isArray(st.recipes) ? st.recipes : []).filter((recipe) => {
    if (!isStarterRecipeEntry(recipe)) return true;
    if (recipe && recipe.id) removedRecipeIds.add(recipe.id);
    return false;
  });

  st.pantry = (Array.isArray(st.pantry) ? st.pantry : []).filter((item) => !isStarterPantryEntry(item));

  if (st.mealPlan && st.mealPlan.days && typeof st.mealPlan.days === 'object') {
    for (const day of Object.keys(st.mealPlan.days)) {
      const ids = Array.isArray(st.mealPlan.days[day]) ? st.mealPlan.days[day] : [];
      st.mealPlan.days[day] = ids.filter((id) => !removedRecipeIds.has(id) && !STARTER_RECIPE_IDS.has(id));
    }
  }

  st.shoppingList = (Array.isArray(st.shoppingList) ? st.shoppingList : []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (item.source !== 'planner') return true;
    const sources = shoppingItemSources(item).map((name) => String(name || '').trim()).filter(Boolean);
    if (!sources.length) return true;
    return sources.some((name) => !STARTER_RECIPE_NAMES.has(name));
  });

  st.settings.starterSeedCleared = true;
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeIdbMirror(data) {
  try {
    const db = await openIdb();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(data, STORAGE_KEY);
  } catch (_) {}
}

async function readIdbMirror() {
  try {
    const db = await openIdb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

/**
 * Migrate/normalize a saved state object in place so newer fields always exist
 * with the right shape (e.g. states saved before Test Kitchen have no experiments).
 */
export function normalizeState(st) {
  if (!st || typeof st !== 'object') return createDefaultState();
  if (!Array.isArray(st.experiments)) st.experiments = [];
  if (!Array.isArray(st.recipes)) st.recipes = [];
  if (!Array.isArray(st.pantry)) st.pantry = [];
  if (!Array.isArray(st.shoppingList)) st.shoppingList = [];
  for (const item of st.shoppingList) {
    if (!item || typeof item !== 'object') continue;
    const qty = Number(item.quantity ?? item.qty ?? item.cartQty);
    const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
    item.qty = safeQty;
    item.quantity = safeQty;
    item.cartQty = safeQty;
  }
  if (!st.mealPlan || typeof st.mealPlan !== 'object') {
    st.mealPlan = { weekStartIso: getMondayIso(), days: emptyMealPlanDays() };
  }
  if (!st.mealPlan.days || typeof st.mealPlan.days !== 'object') {
    st.mealPlan.days = emptyMealPlanDays();
  }
  if (!st.settings || typeof st.settings !== 'object') {
    st.settings = createDefaultState().settings;
  }
  if ('partnerName' in st.settings) {
    delete st.settings.partnerName;
  }
  if (!('savedLocation' in st.settings) || (st.settings.savedLocation != null && typeof st.settings.savedLocation !== 'object')) {
    st.settings.savedLocation = null;
  }
  if (typeof st.settings.locationPermissionAsked !== 'boolean') {
    st.settings.locationPermissionAsked = false;
  }
  if (typeof st.settings.locationOptOut !== 'boolean') {
    st.settings.locationOptOut = false;
  }
  if ('taxLookupEndpoint' in st.settings) {
    delete st.settings.taxLookupEndpoint;
  }
  for (const r of st.recipes) {
    if (r && typeof r === 'object' && typeof r.isFavorite !== 'boolean') {
      r.isFavorite = false;
    }
    if (r && typeof r === 'object' && r.madeCount != null && !Number.isFinite(Number(r.madeCount))) {
      r.madeCount = 0;
    }
  }
  clearStarterSeedOnce(st);
  return st;
}

function loadSync() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const next = normalizeState(Object.assign(createDefaultState(), JSON.parse(raw)));
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch (_) {}
        writeIdbMirror(next);
        return next;
      }
    }
  } catch (_) {}
  return createDefaultState();
}

let state = loadSync();
const listeners = new Set();

function persist() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (_) {}
  writeIdbMirror(state);
  listeners.forEach((fn) => fn(state));
}

if (typeof localStorage !== 'undefined' && !localStorage.getItem(STORAGE_KEY)) {
  readIdbMirror().then((mirror) => {
    if (mirror) {
      state = normalizeState(Object.assign(createDefaultState(), mirror));
      persist();
    }
  });
}

function makeUid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Test Kitchen: convert an experiment into a permanent saved recipe.
 * Preserves the dish name, ingredients, and cooking notes; marks the experiment
 * promoted. Promoting twice returns the already-created recipe (no duplicates).
 * The new recipe is marked isStarter: false (part of the user's own recipe book).
 *
 * @returns {{ recipe: object, alreadyPromoted: boolean } | null}
 */
export function promoteExperimentToRecipe(st, experimentId) {
  if (!st || !Array.isArray(st.experiments)) return null;
  const exp = st.experiments.find((e) => e && e.id === experimentId);
  if (!exp) return null;
  if (!Array.isArray(st.recipes)) st.recipes = [];

  if (exp.promoted && exp.promotedRecipeId) {
    const existing = st.recipes.find((r) => r.id === exp.promotedRecipeId);
    if (existing) return { recipe: existing, alreadyPromoted: true };
  }

  const recipe = {
    id: makeUid('rec'),
    name: String(exp.name || 'Untitled Experiment').trim(),
    servings: Number(exp.servings) > 0 ? Number(exp.servings) : 4,
    prepMinutes: Number(exp.prepMinutes) > 0 ? Number(exp.prepMinutes) : 25,
    tags: ['test-kitchen'],
    notes: exp.notes || '',
    ingredients: (exp.ingredients || []).map((i) => ({
      name: String(i.name || '').trim(),
      qty: i.qty === '' || i.qty == null ? 1 : (Number.isFinite(Number(i.qty)) ? Number(i.qty) : i.qty),
      unit: i.unit || 'each',
      category: i.category || 'pantry'
    })).filter((i) => i.name),
    isStarter: false,
    isFavorite: false,
    sourceExperimentId: exp.id,
    createdAt: new Date().toISOString()
  };
  if (exp.rating) recipe.experimentRating = exp.rating;

  st.recipes.push(recipe);
  exp.promoted = true;
  exp.promotedRecipeId = recipe.id;
  exp.promotedAt = recipe.createdAt;
  return { recipe, alreadyPromoted: false };
}

export const LarderStore = {
  getState() {
    return state;
  },
  update(mutator) {
    mutator(state);
    persist();
  },
  reset() {
    state = createDefaultState();
    persist();
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  uid(prefix = 'id') {
    return makeUid(prefix);
  },
  exportJson() {
    return JSON.stringify(state, null, 2);
  }
};
