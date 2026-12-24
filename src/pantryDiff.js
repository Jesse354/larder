// Larder — Weekly Meal Plan aggregation & Pantry-vs-Recipe diff engine

import {
  normalizeIngredientName,
  normalizeUnit,
  toBaseQuantity,
  fromBaseQuantity,
  roundClean,
  formatQuantity
} from "./units.js";

const EPSILON = 1e-4;

/**
 * Aggregate all ingredients needed across a weekly meal plan.
 *
 * @param {Array<{day?: string, slot?: string, recipeId: string, servingsScale?: number}>} mealPlanEntries
 * @param {Array<{id: string, name: string, ingredients: Array<{name: string, qty: number, unit: string, category?: string, optional?: boolean}>}>} recipes
 * @returns {Array<{key: string, normName: string, displayName: string, family: string, baseUnit: string, baseQty: number, preferredUnit: string, category: string, sources: string[]}>}
 */
export function aggregateMealPlanIngredients(mealPlanEntries, recipes) {
  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  const buckets = new Map();

  for (const entry of mealPlanEntries || []) {
    const recipe = recipeMap.get(entry.recipeId);
    if (!recipe || !Array.isArray(recipe.ingredients)) continue;
    const scale = Number(entry.servingsScale) > 0 ? Number(entry.servingsScale) : 1;

    for (const ing of recipe.ingredients) {
      if (ing.optional) continue;
      const normName = normalizeIngredientName(ing.name);
      if (!normName) continue;

      const unit = normalizeUnit(ing.unit);
      const { family, baseUnit, baseQty } = toBaseQuantity((Number(ing.qty) || 0) * scale, unit);
      const key = `${normName}::${family}`;

      if (!buckets.has(key)) {
        buckets.set(key, {
          key,
          normName,
          displayName: ing.name.trim(),
          family,
          baseUnit,
          baseQty: 0,
          preferredUnit: unit,
          category: ing.category || "pantry",
          sources: []
        });
      }

      const b = buckets.get(key);
      b.baseQty += baseQty;
      if (!b.sources.includes(recipe.name)) {
        b.sources.push(recipe.name);
      }
    }
  }

  return Array.from(buckets.values());
}

/**
 * Compare aggregated weekly meal-plan ingredients against current pantry stock.
 * Sends ONLY missing quantities to `missingForShoppingList`.
 *
 * Pantry items may specify:
 * - { name, qty, unit, category?, inStock?: boolean, alwaysOnHand?: boolean }
 *   If `alwaysOnHand` is true (e.g. salt, pepper, cooking oil), it covers any needed amount.
 *   If `inStock` is explicitly false, it is treated as 0 on hand.
 */
export function diffMealPlanAgainstPantry(mealPlanEntries, recipes, pantryItems) {
  const neededBuckets = aggregateMealPlanIngredients(mealPlanEntries, recipes);

  // Index pantry by normalized name + unit family, plus name-level staples
  const pantryByKey = new Map();
  const alwaysOnHandNames = new Set();

  for (const item of pantryItems || []) {
    if (item.inStock === false) continue;
    const normName = normalizeIngredientName(item.name);
    if (!normName) continue;

    if (item.alwaysOnHand) {
      alwaysOnHandNames.add(normName);
      continue;
    }

    const { family, baseQty } = toBaseQuantity(Number(item.qty) || 0, item.unit);
    if (baseQty <= EPSILON) continue;

    const key = `${normName}::${family}`;
    pantryByKey.set(key, (pantryByKey.get(key) || 0) + baseQty);
  }

  const needed = [];
  const coveredByPantry = [];
  const missingForShoppingList = [];

  for (const bucket of neededBuckets) {
    const neededDisplay = fromBaseQuantity(bucket.baseQty, bucket.family, bucket.preferredUnit);

    if (alwaysOnHandNames.has(bucket.normName)) {
      const record = {
        ...bucket,
        neededQty: neededDisplay.qty,
        neededUnit: neededDisplay.unit,
        haveQty: neededDisplay.qty,
        missingQty: 0,
        status: "covered_staple"
      };
      needed.push(record);
      coveredByPantry.push(record);
      continue;
    }

    const haveBase = pantryByKey.get(bucket.key) || 0;
    const missingBase = Math.max(0, bucket.baseQty - haveBase);
    const haveDisplay = fromBaseQuantity(Math.min(haveBase, bucket.baseQty), bucket.family, bucket.preferredUnit);
    const missingDisplay = fromBaseQuantity(missingBase, bucket.family, bucket.preferredUnit);

    const record = {
      ...bucket,
      neededQty: neededDisplay.qty,
      neededUnit: neededDisplay.unit,
      haveQty: haveDisplay.qty,
      haveUnit: haveDisplay.unit,
      missingQty: missingDisplay.qty,
      missingUnit: missingDisplay.unit,
      status: missingBase <= EPSILON ? "covered" : (haveBase > EPSILON ? "partial" : "missing")
    };

    needed.push(record);

    if (missingBase <= EPSILON) {
      coveredByPantry.push(record);
    } else {
      const cleanQty = roundClean(missingDisplay.qty);
      missingForShoppingList.push({
        id: `shop_${bucket.normName.replace(/\s+/g, "_")}_${bucket.family.replace(/[^a-z0-9]/g, "_")}`,
        name: bucket.displayName,
        normName: bucket.normName,
        quantity: cleanQty,
        qty: cleanQty,
        unit: missingDisplay.unit,
        displayQty: formatQuantity(missingDisplay.qty, missingDisplay.unit),
        category: bucket.category,
        source: "planner",
        inCart: false,
        unitPrice: null,
        taxableOverride: null,
        fromRecipes: bucket.sources,
        partialPantryNote: haveBase > EPSILON ? `Have ${formatQuantity(haveDisplay.qty, haveDisplay.unit)} in pantry` : null
      });
    }
  }

  // Sort shopping list by category then name for easy in-store walking
  missingForShoppingList.sort((a, b) =>
    a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
  );

  return {
    needed,
    coveredByPantry,
    missingForShoppingList,
    summary: {
      totalIngredientsNeeded: needed.length,
      coveredCount: coveredByPantry.length,
      missingCount: missingForShoppingList.length
    }
  };
}

/**
 * Quick per-recipe pantry badge helper ("Ready to cook" vs "Missing N items").
 */
export function computeRecipeAvailability(recipe, pantryItems) {
  const result = diffMealPlanAgainstPantry([{ recipeId: recipe.id, servingsScale: 1 }], [recipe], pantryItems);
  const coveredCount = result.summary.coveredCount;
  const missingCount = result.summary.missingCount;
  const totalCount = coveredCount + missingCount;
  return {
    recipeId: recipe.id,
    readyToCook: result.missingForShoppingList.length === 0,
    coveredCount,
    missingCount,
    missingNames: result.missingForShoppingList.map((m) => m.name),
    inPantryCount: coveredCount,
    totalCount,
    // Share of required ingredients covered by pantry stock, 0-100.
    // A recipe with no required ingredients counts as fully available.
    matchPercent: totalCount === 0 ? 100 : Math.round((coveredCount / totalCount) * 100)
  };
}

/** True for built-in starter recipes; false for the user's own (created or promoted) recipes. */
export function isStarterRecipe(recipe) {
  if (!recipe) return false;
  if (typeof recipe.isStarter === "boolean") return recipe.isStarter;
  return /^rec_(taco_night|garlic_butter_chicken_pasta|sheet_pan_sausage|slow_cooker_chili|stir_fry_rice|breakfast_for_dinner)$/.test(String(recipe.id || ""));
}

/** Suggestion tier: 1 = favorite, 2 = user's own recipe, 3 = built-in starter. */
export function suggestionTier(recipe) {
  if (recipe && recipe.isFavorite === true) return 1;
  return isStarterRecipe(recipe) ? 3 : 2;
}

/**
 * "What Can I Make?" — score every recipe against current pantry stock and
 * return them best-first:
 *   1. favorites tier:
 *        Tier 1: isFavorite === true
 *        Tier 2: the rest of the user's own recipe book (!isStarter && !isFavorite)
 *        Tier 3: built-in starter recipes (isStarter && !isFavorite)
 *   2. within each tier: readyToCook first
 *   3. fewest missingCount
 *   4. highest matchPercent
 *   5. alphabetical by recipe name
 *
 * A recipe counts as a starter when isStarter === true, or (for recipes saved
 * before isStarter existed) when its id is a built-in rec_* starter id.
 *
 * @returns {Array<{recipe: object, availability: ReturnType<typeof computeRecipeAvailability>}>}
 */
export function suggestRecipesFromPantry(recipes, pantryItems) {
  const scored = (recipes || [])
    .filter((r) => r && typeof r === "object")
    .map((recipe) => ({
      recipe,
      availability: computeRecipeAvailability(recipe, pantryItems)
    }));

  scored.sort((a, b) => {
    const av = a.availability;
    const bv = b.availability;
    const aTier = suggestionTier(a.recipe);
    const bTier = suggestionTier(b.recipe);
    if (aTier !== bTier) return aTier - bTier;
    if (av.readyToCook !== bv.readyToCook) return av.readyToCook ? -1 : 1;
    if (av.missingCount !== bv.missingCount) return av.missingCount - bv.missingCount;
    if (av.matchPercent !== bv.matchPercent) return bv.matchPercent - av.matchPercent;
    return String(a.recipe.name || "").localeCompare(String(b.recipe.name || ""), undefined, { sensitivity: "base" });
  });

  return scored;
}
