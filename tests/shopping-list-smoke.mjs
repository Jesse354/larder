import assert from 'node:assert/strict';
import {
  applyShoppingItemQuantity,
  calculateCartTotals,
  createDefaultTaxSettings,
  createShoppingItem,
  finishShoppingTrip,
  formatPriceInput,
  formatShoppingQty,
  sanitizeShoppingQty
} from '../src/cartTax.js';
import {
  applyCurrencyKey,
  applyCurrencyPaste,
  createCurrencyEditState,
  currencyCaretIndex,
  currencyDisplay,
  currencyStateToPrice,
  focusCurrencyState,
  formatTypedPrice,
  reconcileCurrencyInput
} from '../src/currencyInput.js';

function typeKeys(start, keys) {
  let state = start;
  for (const key of keys) state = applyCurrencyKey(state, key);
  return state;
}

function check(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (err) {
    console.error(`not ok  ${name}`);
    throw err;
  }
}

check('format typed prices as USD', () => {
  assert.equal(formatPriceInput('5'), '$5.00');
  assert.equal(formatPriceInput('5.5'), '$5.50');
  assert.equal(formatPriceInput('12.34'), '$12.34');
  assert.equal(formatPriceInput('.75'), '$0.75');
  assert.equal(formatPriceInput('$5.00'), '$5.00');
  assert.equal(formatPriceInput(''), '');
  assert.equal(formatTypedPrice('5'), '$5.00');
  assert.equal(formatTypedPrice('5.5'), '$5.50');
  assert.equal(formatTypedPrice('12.34'), '$12.34');
  assert.equal(formatTypedPrice('.75'), '$0.75');
  assert.equal(formatTypedPrice(''), '');
});

check('focusing an empty price shows $0.00 with caret before the decimal', () => {
  const state = focusCurrencyState('');
  assert.equal(currencyDisplay(state, { focused: true }), '$0.00');
  assert.equal(currencyDisplay(state, { focused: false }), '');
  const display = currencyDisplay(state, { focused: true });
  assert.equal(currencyCaretIndex(state), display.indexOf('.'));
  assert.equal(currencyStateToPrice(state), null);
});

check('typing dollars then cents matches grocery keypad flow', () => {
  let state = focusCurrencyState('');
  state = applyCurrencyKey(state, '5');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.00');
  assert.equal(currencyCaretIndex(state), '$5.00'.indexOf('.'));
  assert.equal(currencyStateToPrice(state), 5);

  state = applyCurrencyKey(state, '2');
  assert.equal(currencyDisplay(state, { focused: true }), '$52.00');
  assert.equal(currencyCaretIndex(state), '$52.00'.indexOf('.'));

  state = applyCurrencyKey(state, '.');
  assert.equal(currencyDisplay(state, { focused: true }), '$52.00');
  assert.equal(currencyCaretIndex(state), '$52.00'.indexOf('.') + 1);

  state = applyCurrencyKey(state, '5');
  assert.equal(currencyDisplay(state, { focused: true }), '$52.50');
  state = applyCurrencyKey(state, '9');
  assert.equal(currencyDisplay(state, { focused: true }), '$52.59');
  assert.equal(currencyStateToPrice(state), 52.59);
});

check('decimal-first typing builds $0.75', () => {
  const state = typeKeys(focusCurrencyState(''), ['.', '7', '5']);
  assert.equal(currencyDisplay(state, { focused: true }), '$0.75');
  assert.equal(currencyStateToPrice(state), 0.75);
});

check('backspace, delete, paste, and clearing stay editable', () => {
  let state = typeKeys(focusCurrencyState(''), ['5', '.', '5', '9']);
  assert.equal(currencyDisplay(state, { focused: true }), '$5.59');

  state = applyCurrencyKey(state, 'Backspace');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.50');
  state = applyCurrencyKey(state, 'Backspace');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.00');
  state = applyCurrencyKey(state, 'Backspace');
  assert.equal(state.inCents, false);
  assert.equal(currencyCaretIndex(state), '$5.00'.indexOf('.'));

  state = applyCurrencyKey(state, 'Backspace');
  assert.equal(currencyDisplay(state, { focused: true }), '$0.00');
  assert.equal(currencyStateToPrice(state), null);
  assert.equal(currencyDisplay(state, { focused: false }), '');

  state = applyCurrencyPaste(state, '$12.34');
  assert.equal(currencyDisplay(state, { focused: true }), '$12.34');
  assert.equal(currencyStateToPrice(state), 12.34);

  state = applyCurrencyKey(state, 'Clear');
  assert.equal(currencyDisplay(state, { focused: true }), '$0.00');
  assert.equal(currencyStateToPrice(state), null);

  state = applyCurrencyPaste(focusCurrencyState(''), '.75');
  assert.equal(formatTypedPrice('.75'), '$0.75');
  assert.equal(currencyStateToPrice(state), 0.75);
});

check('raw input fallback still formats 5, 5.5, and pasted values', () => {
  let state = reconcileCurrencyInput(focusCurrencyState(''), '5');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.00');
  state = reconcileCurrencyInput(state, '$5.00');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.00');
  state = reconcileCurrencyInput(focusCurrencyState(''), '5.5');
  assert.equal(currencyDisplay(state, { focused: true }), '$5.50');
  state = reconcileCurrencyInput(focusCurrencyState(''), '$12.34');
  assert.equal(currencyDisplay(state, { focused: true }), '$12.34');
});

check('manual shopping items keep whole and decimal quantities', () => {
  assert.equal(sanitizeShoppingQty('2'), 2);
  assert.equal(sanitizeShoppingQty('1.5'), 1.5);
  assert.equal(sanitizeShoppingQty('0.25'), 0.25);
  assert.equal(sanitizeShoppingQty(''), 1);
  assert.equal(sanitizeShoppingQty('0'), 1);
  assert.equal(formatShoppingQty(1.5), '1.5');

  const item = createShoppingItem({ name: 'Paper towels', qty: 2.5, unit: 'each', category: 'household', source: 'manual' });
  assert.equal(item.qty, 2.5);
  assert.equal(item.quantity, 2.5);
  assert.equal(item.cartQty, 2.5);
  assert.equal(item.source, 'manual');

  applyShoppingItemQuantity(item, '3.25');
  assert.equal(item.qty, 3.25);
  assert.equal(item.quantity, 3.25);

  const recipeItem = createShoppingItem({ name: 'Milk', qty: 1, unit: 'gal', source: 'planner' });
  applyShoppingItemQuantity(recipeItem, '2');
  assert.equal(recipeItem.quantity, 2);
});

check('cart totals stay based on entered shelf price, then pantry uses quantity', () => {
  const settings = createDefaultTaxSettings();
  const item = createShoppingItem({
    name: 'Paper towels',
    qty: 2,
    unit: 'each',
    category: 'household',
    source: 'manual',
    inCart: true,
    unitPrice: 5
  });
  const totals = calculateCartTotals([item], settings);
  assert.equal(totals.subtotalCents, 500);
  assert.equal(totals.taxCents, 30);
  assert.equal(totals.totalCents, 530);

  applyShoppingItemQuantity(item, 4);
  const afterQty = calculateCartTotals([item], settings);
  assert.equal(afterQty.subtotalCents, 500);

  const trip = finishShoppingTrip([item], [], { moveToPantry: true });
  assert.equal(trip.boughtCount, 1);
  assert.equal(trip.updatedPantry[0].qty, 4);
});

check('stored prices round-trip through the editor', () => {
  const state = createCurrencyEditState(5.5);
  assert.equal(currencyDisplay(state, { focused: false }), '$5.50');
  assert.equal(currencyStateToPrice(state), 5.5);
});

console.log('All shopping list smoke tests passed.');
