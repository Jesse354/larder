// Larder — recipe-card pantry quick-fill and post-cook restock helpers.
// Matching uses the same normalized-name + unit-family pantry diff as meal planning.

import { computeRecipeAvailability } from './pantryDiff.js';
import { normalizeIngredientName } from './units.js';
import { createShoppingItem } from './cartTax.js';

function ingredientName(ingredient) {
  return String((ingredient && ingredient.name) || '').trim();
}

function ingredientNorm(ingredient) {
  return normalizeIngredientName(ingredientName(ingredient));
}

function shoppingNorm(item) {
  return normalizeIngredientName(item && item.name);
}

/**
 * True when Larder's pantry diff treats this ingredient as fully covered.
 * Optional flags are ignored so every named recipe ingredient can be checked.
 */
export function isIngredientInPantry(ingredient, pantryItems) {
  const name = ingredientName(ingredient);
  if (!name) return false;
  const recipe = {
    id: '_quick_fill',
    name: '_quick_fill',
    ingredients: [{
      name,
      qty: ingredient.qty,
      unit: ingredient.unit,
      category: ingredient.category,
      optional: false
    }]
  };
  return computeRecipeAvailability(recipe, pantryItems || []).readyToCook;
}

export function findShoppingItemForIngredient(shoppingList, ingredient) {
  const norm = ingredientNorm(ingredient);
  if (!norm) return null;
  return (shoppingList || []).find((item) => shoppingNorm(item) === norm) || null;
}

export function isIngredientOnShoppingList(ingredient, shoppingList) {
  return Boolean(findShoppingItemForIngredient(shoppingList, ingredient));
}

function pantryQtyForIngredient(ingredient) {
  const qty = Number(ingredient && ingredient.qty);
  return Number.isFinite(qty) && qty > 0 ? qty : 1;
}

/**
 * Add or refresh a pantry row so this recipe ingredient registers as in-pantry.
 * Reuses an existing normalized-name match when present.
 */
export function addIngredientToPantry(pantryItems, ingredient, uid) {
  const name = ingredientName(ingredient);
  if (!name) return { pantry: pantryItems || [], added: false, updated: false };

  const pantry = Array.isArray(pantryItems) ? pantryItems : [];
  const norm = ingredientNorm(ingredient);
  const qty = pantryQtyForIngredient(ingredient);
  const unit = String((ingredient && ingredient.unit) || 'each').trim() || 'each';
  const category = (ingredient && ingredient.category) || 'pantry';
  const existing = pantry.find((item) => normalizeIngredientName(item && item.name) === norm);

  if (existing) {
    existing.inStock = true;
    if (!existing.alwaysOnHand && !isIngredientInPantry(ingredient, [existing])) {
      existing.qty = qty;
      existing.unit = unit;
      if (!existing.category) existing.category = category;
    }
    return { pantry, added: false, updated: true, item: existing };
  }

  const item = {
    id: typeof uid === 'function' ? uid('pan') : `pan_${Date.now().toString(36)}`,
    name,
    qty,
    unit,
    category,
    alwaysOnHand: false,
    inStock: true
  };
  pantry.push(item);
  return { pantry, added: true, updated: false, item };
}

/**
 * Add a recipe ingredient to the shopping list unless a normalized-name match
 * is already present.
 */
export function addIngredientToShoppingList(shoppingList, ingredient, recipeName) {
  const name = ingredientName(ingredient);
  const list = Array.isArray(shoppingList) ? shoppingList : [];
  if (!name) return { items: list, added: false, alreadyPresent: false };

  const existing = findShoppingItemForIngredient(list, ingredient);
  if (existing) {
    return { items: list, added: false, alreadyPresent: true, item: existing };
  }

  const item = createShoppingItem({
    name,
    qty: pantryQtyForIngredient(ingredient),
    unit: String((ingredient && ingredient.unit) || '').trim(),
    category: (ingredient && ingredient.category) || 'pantry',
    source: 'recipe',
    sources: recipeName ? [recipeName] : []
  });
  list.push(item);
  return { items: list, added: true, alreadyPresent: false, item };
}

export function recipeIngredientEntries(recipe) {
  return (recipe && Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
    .map((ingredient, idx) => ({ ingredient, idx }))
    .filter(({ ingredient }) => ingredientName(ingredient));
}

/**
 * After cooking: checked ingredients are treated as used up.
 * They are removed from the pantry when present and added to the shopping list
 * without creating duplicates.
 */
export function applyPostCookRestock(state, recipe, checkedIndexes) {
  const next = state || {};
  if (!Array.isArray(next.pantry)) next.pantry = [];
  if (!Array.isArray(next.shoppingList)) next.shoppingList = [];

  const indexes = Array.isArray(checkedIndexes) ? checkedIndexes : [];
  const ingredients = recipe && Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
  const usedNorms = new Set();
  let addedCount = 0;
  let alreadyListedCount = 0;
  let removedFromPantryCount = 0;

  for (const rawIdx of indexes) {
    const idx = Number(rawIdx);
    const ingredient = ingredients[idx];
    const norm = ingredientNorm(ingredient);
    if (!norm || usedNorms.has(norm)) continue;
    usedNorms.add(norm);

    const before = next.pantry.length;
    next.pantry = next.pantry.filter((item) => normalizeIngredientName(item && item.name) !== norm);
    if (next.pantry.length < before) removedFromPantryCount += before - next.pantry.length;

    const shop = addIngredientToShoppingList(next.shoppingList, ingredient, recipe && recipe.name);
    next.shoppingList = shop.items;
    if (shop.added) addedCount += 1;
    else if (shop.alreadyPresent) alreadyListedCount += 1;
  }

  return {
    state: next,
    checkedCount: usedNorms.size,
    addedCount,
    alreadyListedCount,
    removedFromPantryCount
  };
}

export function markRecipeMade(recipe, now = new Date()) {
  if (!recipe || typeof recipe !== 'object') return recipe;
  recipe.lastMadeAt = now.toISOString();
  recipe.madeCount = (Number(recipe.madeCount) || 0) + 1;
  return recipe;
}
