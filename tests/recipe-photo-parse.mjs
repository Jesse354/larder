import assert from 'node:assert/strict';
import {
  coercePrepMinutes,
  extractChatText,
  formatIngredientLines,
  formatInstructionLines,
  normalizeParsedRecipe,
  normalizeScannedIngredient,
  parseIngredientEditorText,
  parseIngredientLine,
  parseInstructionEditorText,
  parseModelJson,
  parseQuantity,
  validateImageDataUrl
} from '../src/recipeParse.js';
import { recipeScanErrorMessage, recipeToEditorFields } from '../src/recipePhoto.js';
import { computeRecipeAvailability } from '../src/pantryDiff.js';
import { normalizeUnit } from '../src/units.js';

function check(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (err) {
    console.error(`not ok  ${name}`);
    throw err;
  }
}

const TINY_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

check('parses quantities, mixed numbers, and unicode fractions', () => {
  assert.equal(parseQuantity(1.5), 1.5);
  assert.equal(parseQuantity('2'), 2);
  assert.equal(parseQuantity('1/2'), 0.5);
  assert.equal(parseQuantity('1 1/2'), 1.5);
  assert.equal(parseQuantity('1-1/2'), 1.5);
  assert.equal(parseQuantity('½'), 0.5);
  assert.equal(parseQuantity('1½'), 1.5);
  assert.equal(parseQuantity('.5'), 0.5);
  assert.equal(parseQuantity('0'), null);
  assert.equal(parseQuantity('abc'), null);
});

check('parses ingredient lines into qty, unit, and name', () => {
  assert.deepEqual(parseIngredientLine('1 lb Chicken breast'), {
    name: 'Chicken breast', qty: 1, unit: 'lb', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('1/2 cup Broccoli'), {
    name: 'Broccoli', qty: 0.5, unit: 'cup', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('Salt'), {
    name: 'Salt', qty: 1, unit: 'each', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('1 1/2 cups flour'), {
    name: 'flour', qty: 1.5, unit: 'cup', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('½ cup milk'), {
    name: 'milk', qty: 0.5, unit: 'cup', category: 'pantry'
  });
});

check('normalizes aliases and compound can sizes against units.js', () => {
  assert.equal(normalizeUnit('Tablespoons'), 'tbsp');
  assert.deepEqual(normalizeScannedIngredient({
    qty: 2, unit: 'Tablespoons', name: 'Butter', category: 'dairy'
  }), { name: 'Butter', qty: 2, unit: 'tbsp', category: 'dairy' });

  assert.deepEqual(parseIngredientLine('1 can (14.5 oz) diced tomatoes'), {
    name: 'diced tomatoes', qty: 1, unit: 'can', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('2 (15-ounce) cans black beans'), {
    name: 'black beans', qty: 2, unit: 'can', category: 'pantry'
  });
  assert.deepEqual(parseIngredientLine('14.5 oz can crushed tomatoes'), {
    name: 'crushed tomatoes', qty: 1, unit: 'can', category: 'pantry'
  });
  assert.deepEqual(normalizeScannedIngredient({
    qty: 1, unit: 'can (14.5 oz)', name: 'diced tomatoes', category: 'pantry'
  }), { name: 'diced tomatoes', qty: 1, unit: 'can', category: 'pantry' });
  assert.deepEqual(normalizeScannedIngredient({
    quantity: '1/2', unit: 'C.', name: 'chopped onion (about 1 cup)', category: 'produce'
  }), { name: 'chopped onion', qty: 0.5, unit: 'cup', category: 'produce' });
});

check('scanned normalized ingredients match pantryDiff unit families', () => {
  const parsed = normalizeParsedRecipe({
    name: 'Tomato Pasta',
    ingredients: [
      '1/2 cup milk',
      '1 can (14.5 oz) diced tomatoes',
      { qty: '2', unit: 'Tablespoons', name: 'olive oil' }
    ]
  });
  assert.equal(parsed.ok, true);
  const recipe = { id: 'rec_scan', name: parsed.recipe.name, ingredients: parsed.recipe.ingredients };
  const pantry = [
    { name: 'Milk', qty: 8, unit: 'tbsp', inStock: true },
    { name: 'Diced tomatoes', qty: 1, unit: 'cans', inStock: true },
    { name: 'Olive oil', qty: 2, unit: 'tbsp', inStock: true }
  ];
  const availability = computeRecipeAvailability(recipe, pantry);
  assert.equal(availability.missingCount, 0);
  assert.equal(availability.readyToCook, true);
});

check('normalizes a vision payload onto the Larder recipe model', () => {
  const result = normalizeParsedRecipe({
    title: 'Garlic Butter Chicken Pasta',
    servings: '4',
    prepTime: '15 min',
    cookMinutes: 20,
    ingredients: [
      { quantity: '1', unit: 'lb', name: 'Chicken breast', category: 'Meat & Seafood' },
      '2 tbsp Butter',
      { qty: '1/2', unit: 'cup', name: 'Parmesan', category: 'dairy' }
    ],
    steps: ['1. Cook the pasta', { text: 'Sear the chicken' }, 'Toss with garlic butter'],
    notes: 'Save pasta water.',
    tags: 'weeknight, pasta'
  });
  assert.equal(result.ok, true);
  assert.equal(result.recipe.name, 'Garlic Butter Chicken Pasta');
  assert.equal(result.recipe.servings, 4);
  assert.equal(result.recipe.prepMinutes, 15);
  assert.equal(result.recipe.cookMinutes, 20);
  assert.equal(result.recipe.ingredients.length, 3);
  assert.deepEqual(result.recipe.ingredients[0], {
    name: 'Chicken breast', qty: 1, unit: 'lb', category: 'meat'
  });
  assert.equal(result.recipe.ingredients[1].name, 'Butter');
  assert.equal(result.recipe.ingredients[1].unit, 'tbsp');
  assert.equal(result.recipe.ingredients[2].qty, 0.5);
  assert.equal(result.recipe.ingredients[2].unit, 'cup');
  assert.deepEqual(result.recipe.instructions, [
    'Cook the pasta',
    'Sear the chicken',
    'Toss with garlic butter'
  ]);
  assert.equal(result.recipe.notes, 'Save pasta water.');
  assert.deepEqual(result.recipe.tags, ['weeknight', 'pasta']);
});

check('unwraps a nested recipe object and fenced model JSON', () => {
  const parsed = parseModelJson('```json\n{"recipe":{"name":"Chili","ingredients":[{"name":"Beans","qty":2,"unit":"can"}]}}\n```');
  const result = normalizeParsedRecipe(parsed);
  assert.equal(result.ok, true);
  assert.equal(result.recipe.name, 'Chili');
  assert.equal(result.recipe.ingredients[0].unit, 'can');
  assert.equal(result.recipe.prepMinutes, 25);
});

check('rejects unreadable or empty recipe payloads with a clear error', () => {
  const unreadable = normalizeParsedRecipe({ unreadable: true });
  assert.equal(unreadable.ok, false);
  assert.match(unreadable.error, /hard to read|clearer picture/i);

  const empty = normalizeParsedRecipe({ name: '', ingredients: [], instructions: [] });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /Could not read a recipe/i);

  const missing = normalizeParsedRecipe(null);
  assert.equal(missing.ok, false);
});

check('validates JPEG/PNG/WebP data URLs and rejects bad photos', () => {
  const ok = validateImageDataUrl(TINY_JPEG);
  assert.equal(ok.ok, true);
  assert.equal(ok.mime, 'image/jpeg');

  const missing = validateImageDataUrl('');
  assert.equal(missing.ok, false);

  const gif = validateImageDataUrl('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==');
  assert.equal(gif.ok, false);
  assert.match(gif.error, /JPEG, PNG, or WebP/);

  const notData = validateImageDataUrl('https://example.com/recipe.jpg');
  assert.equal(notData.ok, false);

  const huge = validateImageDataUrl(`data:image/png;base64,${'A'.repeat(5_500_100)}`);
  assert.equal(huge.ok, false);
  assert.match(huge.error, /too large/);
});

check('extracts chat completion text from string or content parts', () => {
  assert.equal(extractChatText({ choices: [{ message: { content: '{"name":"Soup"}' } }] }), '{"name":"Soup"}');
  assert.equal(
    extractChatText({ choices: [{ message: { content: [{ type: 'text', text: '{"name":"Soup"}' }] } }] }),
    '{"name":"Soup"}'
  );
});

check('preserves 0 prep minutes instead of falling back to 25', () => {
  assert.equal(coercePrepMinutes(0, 25), 0);
  assert.equal(coercePrepMinutes('0', 25), 0);
  assert.equal(coercePrepMinutes('', 25), 25);
  assert.equal(coercePrepMinutes(null, 25), 25);
  const parsed = normalizeParsedRecipe({
    name: 'No-cook salsa',
    prepMinutes: 0,
    ingredients: ['1 cup tomato']
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.recipe.prepMinutes, 0);
  assert.equal(recipeToEditorFields(parsed.recipe).prepMinutes, 0);
});

check('maps timeout and cancel abort errors to clear scan messages', () => {
  const timeout = new Error('Recipe scan timed out. Check your connection and try again.');
  timeout.name = 'AbortError';
  timeout.code = 'SCAN_TIMEOUT';
  assert.match(recipeScanErrorMessage(timeout), /timed out/i);

  const canceled = new Error('Scan canceled.');
  canceled.name = 'AbortError';
  canceled.code = 'SCAN_CANCELED';
  assert.equal(recipeScanErrorMessage(canceled), 'Scan canceled.');
});

check('round-trips editor ingredient and instruction text', () => {
  const lines = formatIngredientLines([
    { qty: 1, unit: 'lb', name: 'Chicken breast' },
    { qty: 2, unit: 'cup', name: 'Broccoli' }
  ]);
  assert.equal(lines, '1 lb Chicken breast\n2 cup Broccoli');
  const parsed = parseIngredientEditorText(lines);
  assert.equal(parsed[1].name, 'Broccoli');
  assert.equal(formatInstructionLines(['Boil water', 'Add pasta']), '1. Boil water\n2. Add pasta');
  assert.deepEqual(parseInstructionEditorText('1. Boil water\n2. Add pasta'), ['Boil water', 'Add pasta']);
});

console.log('All recipe photo parse tests passed.');
