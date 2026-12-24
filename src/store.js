import { STARTER_RECIPES, STARTER_PANTRY } from './starterRecipes.js';
import { createDefaultTaxSettings } from './cartTax.js';

const STORAGE_KEY = 'larder_state_v2';
const STARTER_RECIPE_IDS = new Set(STARTER_RECIPES.map((r) => r.id));
const IDB_NAME = 'larder-db';
const IDB_STORE = 'kv';

export function getMondayIso(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function createDefaultState() {
  const tax = createDefaultTaxSettings();
  return {
    schemaVersion: 2,
    recipes: structuredClone(STARTER_RECIPES),
    mealPlan: {
      weekStartIso: getMondayIso(),
      days: {
        mon: ['rec_taco_night'],
        tue: [],
        wed: ['rec_garlic_butter_chicken_pasta'],
        thu: [],
        fri: ['rec_breakfast_for_dinner'],
        sat: [],
        sun: []
      }
    },
    pantry: structuredClone(STARTER_PANTRY),
    shoppingList: [],
    experiments: [], // Test Kitchen experiments (Experimenter's Lab)
    settings: {
      ...tax,
      isPro: false,
      savedLocation: null,
      locationPermissionAsked: false,
      locationOptOut: false,
      taxLookupEndpoint: ''
    }
  };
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
  if (!Array.isArray(st.recipes)) st.recipes = structuredClone(STARTER_RECIPES);
  if (!Array.isArray(st.pantry)) st.pantry = structuredClone(STARTER_PANTRY);
  if (!Array.isArray(st.shoppingList)) st.shoppingList = [];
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
  if (typeof st.settings.taxLookupEndpoint !== 'string') {
    st.settings.taxLookupEndpoint = '';
  }
  // Recipes saved before isStarter existed: built-in ids are starters, everything else is the user's own.
  for (const r of st.recipes) {
    if (r && typeof r === 'object' && typeof r.isStarter !== 'boolean') {
      r.isStarter = STARTER_RECIPE_IDS.has(r.id);
    }
    // Favorites: default false, keep an existing true/false choice.
    if (r && typeof r === 'object' && typeof r.isFavorite !== 'boolean') {
      r.isFavorite = false;
    }
  }
  return st;
}

function loadSync() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(Object.assign(createDefaultState(), JSON.parse(raw)));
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
