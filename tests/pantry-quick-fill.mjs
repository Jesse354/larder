import assert from 'node:assert/strict';
import {
  isIngredientInPantry,
  isIngredientOnShoppingList,
  addIngredientToPantry,
  addIngredientToShoppingList,
  applyPostCookRestock,
  markRecipeMade
} from '../src/pantryQuickFill.js';

function check(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (err) {
    console.error(`not ok  ${name}`);
    throw err;
  }
}

const chicken = { name: 'Chicken breast', qty: 1, unit: 'lb', category: 'meat' };
const broccoli = { name: 'Broccoli', qty: 2, unit: 'cup', category: 'produce' };
const soy = { name: 'Soy sauce', qty: 3, unit: 'tbsp', category: 'pantry' };

check('pantry matching ignores casing and simple plurals', () => {
  assert.equal(isIngredientInPantry(broccoli, []), false);
  assert.equal(isIngredientInPantry(broccoli, [{ name: 'BROCCOLI', qty: 2, unit: 'cup', inStock: true }]), true);
  assert.equal(isIngredientInPantry({ name: 'Tomatoes', qty: 2, unit: 'each' }, [{ name: 'tomato', qty: 2, unit: 'each', inStock: true }]), true);
  assert.equal(isIngredientInPantry(chicken, [{ name: 'Chicken breast', qty: 0.25, unit: 'lb', inStock: true }]), false);
  assert.equal(isIngredientInPantry(soy, [{ name: 'Soy sauce', qty: 1, unit: 'tbsp', inStock: false }]), false);
  assert.equal(isIngredientInPantry(soy, [{ name: 'Soy sauce', alwaysOnHand: true, inStock: true }]), true);
});

check('already in pantry adds a missing ingredient and covers the recipe amount', () => {
  const pantry = [];
  const first = addIngredientToPantry(pantry, broccoli, () => 'pan_broccoli');
  assert.equal(first.added, true);
  assert.equal(pantry.length, 1);
  assert.equal(isIngredientInPantry(broccoli, pantry), true);

  const again = addIngredientToPantry(pantry, { name: 'broccoli', qty: 2, unit: 'cup' }, () => 'pan_dup');
  assert.equal(again.added, false);
  assert.equal(pantry.length, 1);
});

check('already in pantry refreshes out-of-stock or short pantry rows', () => {
  const pantry = [{ id: 'pan_chicken', name: 'Chicken Breast', qty: 0.2, unit: 'lb', inStock: true }];
  addIngredientToPantry(pantry, chicken, () => 'pan_new');
  assert.equal(pantry.length, 1);
  assert.equal(isIngredientInPantry(chicken, pantry), true);

  const soyPantry = [{ id: 'pan_soy', name: 'Soy sauce', qty: 3, unit: 'tbsp', inStock: false }];
  addIngredientToPantry(soyPantry, soy, () => 'pan_soy_new');
  assert.equal(soyPantry[0].inStock, true);
  assert.equal(isIngredientInPantry(soy, soyPantry), true);
});

check('add to shopping list avoids duplicates across casing and plurals', () => {
  const list = [];
  const first = addIngredientToShoppingList(list, broccoli, 'Stir Fry');
  assert.equal(first.added, true);
  assert.equal(list.length, 1);
  assert.equal(list[0].source, 'recipe');
  assert.equal(isIngredientOnShoppingList({ name: 'BROCCOLI' }, list), true);

  const dup = addIngredientToShoppingList(list, { name: 'broccoli', qty: 1, unit: 'cup' }, 'Stir Fry');
  assert.equal(dup.added, false);
  assert.equal(dup.alreadyPresent, true);
  assert.equal(list.length, 1);

  addIngredientToShoppingList(list, { name: 'Tomatoes', qty: 2, unit: 'each' }, 'Salad');
  const tomatoDup = addIngredientToShoppingList(list, { name: 'tomato', qty: 1, unit: 'each' }, 'Salad');
  assert.equal(tomatoDup.alreadyPresent, true);
  assert.equal(list.length, 2);
});

check('post-cook restock with no checked ingredients leaves pantry and list unchanged', () => {
  const state = {
    pantry: [{ id: 'pan_1', name: 'Broccoli', qty: 2, unit: 'cup', inStock: true }],
    shoppingList: []
  };
  const recipe = { name: 'Stir Fry', ingredients: [broccoli, chicken] };
  const result = applyPostCookRestock(state, recipe, []);
  assert.equal(result.checkedCount, 0);
  assert.equal(result.addedCount, 0);
  assert.equal(state.pantry.length, 1);
  assert.equal(state.shoppingList.length, 0);
});

check('post-cook restock adds checked items, skips duplicates, and removes them from the pantry', () => {
  const state = {
    pantry: [
      { id: 'pan_broc', name: 'broccoli', qty: 2, unit: 'cup', inStock: true },
      { id: 'pan_soy', name: 'Soy sauce', qty: 8, unit: 'tbsp', inStock: true }
    ],
    shoppingList: []
  };
  addIngredientToShoppingList(state.shoppingList, chicken, 'Stir Fry');
  const recipe = { name: 'Stir Fry', ingredients: [chicken, broccoli, soy] };
  const result = applyPostCookRestock(state, recipe, [0, 1]);
  assert.equal(result.checkedCount, 2);
  assert.equal(result.addedCount, 1);
  assert.equal(result.alreadyListedCount, 1);
  assert.equal(state.shoppingList.length, 2);
  assert.equal(state.pantry.length, 1);
  assert.equal(state.pantry[0].name, 'Soy sauce');
  assert.equal(isIngredientOnShoppingList(chicken, state.shoppingList), true);
  assert.equal(isIngredientOnShoppingList(broccoli, state.shoppingList), true);
  assert.equal(isIngredientInPantry(broccoli, state.pantry), false);
});

check('markRecipeMade records lastMadeAt and increments madeCount', () => {
  const recipe = { id: 'rec_1', name: 'Stir Fry' };
  markRecipeMade(recipe, new Date('2026-12-28T04:00:00.000Z'));
  assert.equal(recipe.madeCount, 1);
  assert.equal(recipe.lastMadeAt, '2026-12-28T04:00:00.000Z');
  markRecipeMade(recipe, new Date('2026-12-28T05:00:00.000Z'));
  assert.equal(recipe.madeCount, 2);
});

console.log('All pantry quick-fill tests passed.');
