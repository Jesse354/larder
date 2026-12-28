import { LarderStore, promoteExperimentToRecipe } from './store.js';
import {
  buildWeekPlanSummary,
  downloadWeekPlanIcs,
  shareWeekPlan
} from './ics.js';
import { diffMealPlanAgainstPantry, computeRecipeAvailability, suggestRecipesFromPantry } from './pantryDiff.js';
import {
  isIngredientInPantry,
  isIngredientOnShoppingList,
  addIngredientToPantry,
  addIngredientToShoppingList,
  recipeIngredientEntries,
  applyPostCookRestock,
  markRecipeMade
} from './pantryQuickFill.js';
import {
  AISLE_CATEGORIES,
  isTaxVerificationDue,
  markTaxVerified,
  calculateCartTotals,
  formatCents,
  formatPriceInput,
  formatShoppingQty,
  sanitizeShoppingQty,
  applyShoppingItemQuantity,
  createShoppingItem,
  mergeMissingIntoShoppingList,
  groupShoppingListByCategory,
  finishShoppingTrip,
  sanitizeTaxRatePercent
} from './cartTax.js';
import { Icons } from './icons.js';
import {
  initLocationTaxFlow,
  startLocationTaxCheck,
  renderSavedLocationSummary
} from './locationTax.js';
import {
  applyCurrencyKey,
  applyCurrencyPaste,
  currencyCaretIndex,
  currencyDisplay,
  currencyStateToPrice,
  focusCurrencyState,
  formatCurrencyFromState,
  reconcileCurrencyInput
} from './currencyInput.js';
import {
  parseIngredientEditorText,
  parseInstructionEditorText,
  normalizeTagsFromEditor,
  coercePrepMinutes
} from './recipeParse.js';
import {
  abortRecipeScan,
  compressRecipeImage,
  parseRecipePhoto,
  recipeScanErrorMessage,
  recipeToEditorFields
} from './recipePhoto.js';
import {
  canvasToJpegFile,
  captureVideoFrame,
  startRecipeCamera,
  stopMediaStream
} from './recipeCamera.js';

const DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday']
];

const TABS = ['plan', 'recipes', 'pantry', 'shop', 'settings'];
let currentTab = 'plan';
// "What Can I Make?" suggestions UI state (kept across re-renders)
let suggestFilter = 'all'; // 'all' | 'ready' | 'missing12'
let suggestDay = 'first-open'; // 'first-open' or a DAYS key
let suggestNotice = '';
const SUGGEST_TOP_N = 5;
let shopAddDraft = { name: '', category: '' };
let livePriceEdit = null;
let liveQtyEdit = null;
let shopRenderLock = false;
let recipeScanBusy = false;
let recipeScanToken = 0;
let recipeToastTimer = 0;
let restockRecipeId = null;
let restockStep = 'ask'; // 'ask' | 'checklist'

/** Day "Add to Plan" targets: the chosen day, or the first day with no meals (else Monday). */
function resolveSuggestDay(state) {
  if (suggestDay !== 'first-open' && DAYS.some(([k]) => k === suggestDay)) return suggestDay;
  const days = (state.mealPlan && state.mealPlan.days) || {};
  const open = DAYS.find(([k]) => !Array.isArray(days[k]) || days[k].length === 0);
  return open ? open[0] : DAYS[0][0];
}

function dayLabel(key) {
  const d = DAYS.find(([k]) => k === key);
  return d ? d[1] : key;
}

function renderSuggestions(state) {
  const ranked = suggestRecipesFromPantry(state.recipes, state.pantry);
  const readyCount = ranked.filter((x) => x.availability.missingCount === 0).length;
  const missing12Count = ranked.filter((x) => x.availability.missingCount >= 1 && x.availability.missingCount <= 2).length;

  let shown = ranked;
  if (suggestFilter === 'ready') shown = ranked.filter((x) => x.availability.missingCount === 0);
  else if (suggestFilter === 'missing12') shown = ranked.filter((x) => x.availability.missingCount >= 1 && x.availability.missingCount <= 2);
  shown = shown.slice(0, SUGGEST_TOP_N);

  const targetDay = resolveSuggestDay(state);
  const dayOpts = [`<option value="first-open" ${suggestDay === 'first-open' ? 'selected' : ''}>First open day (${esc(dayLabel(targetDay))})</option>`]
    .concat(DAYS.map(([k, label]) => `<option value="${k}" ${suggestDay === k ? 'selected' : ''}>${label}</option>`))
    .join('');

  const pill = (id, label, count) => `<button type="button" class="filter-pill${suggestFilter === id ? ' active' : ''}" data-action="suggest-filter" data-filter="${id}" aria-pressed="${suggestFilter === id}">${label} (${count})</button>`;

  const cards = shown.map(({ recipe: r, availability: a }) => {
    const ready = a.missingCount === 0;
    const badge = ready
      ? `<span class="avail-badge ready">Ready to cook</span>`
      : `<span class="avail-badge missing">Missing ${a.missingCount}: ${esc(a.missingNames.join(', '))}</span>`;
    return `<div class="suggest-item">
      <div class="suggest-info">
        <div class="suggest-name">${esc(r.name)}</div>
        ${badge}
        <div class="muted suggest-meta">${a.inPantryCount}/${a.totalCount} in pantry · ${a.matchPercent}% match</div>
      </div>
      <div class="suggest-actions">
        <button type="button" class="fav-btn${r.isFavorite === true ? ' on' : ''}" data-action="toggle-favorite" data-id="${esc(r.id)}" aria-pressed="${r.isFavorite === true}" aria-label="${r.isFavorite === true ? 'Remove ' : 'Add '}${esc(r.name)}${r.isFavorite === true ? ' from' : ' to'} favorites" title="Favorite">${r.isFavorite === true ? '★' : '☆'}</button>
        <button type="button" class="btn accent sm" data-action="suggest-add-plan" data-id="${esc(r.id)}" aria-label="Add ${esc(r.name)} to ${esc(dayLabel(targetDay))}">+ Add to Plan</button>
      </div>
    </div>`;
  }).join('') || `<p class="muted">${state.recipes.length === 0 ? 'Add some recipes to get suggestions.' : (suggestFilter === 'ready' ? 'No recipes are fully covered by your pantry yet.' : (suggestFilter === 'missing12' ? 'No recipes are missing just 1–2 ingredients.' : 'No suggestions yet.'))}</p>`;

  return `<div class="card suggest-card">
    <div class="row">
      <div>
        <h2>Suggested from Your Pantry</h2>
        <div class="muted">What Can I Make? · ${readyCount} ready to cook</div>
      </div>
      <label class="suggest-day-label">Add to
        <select id="suggest-day" data-action="suggest-day" class="suggest-day" aria-label="Day to add suggested recipes to">${dayOpts}</select>
      </label>
    </div>
    <div class="filter-pills" role="group" aria-label="Filter suggestions">
      ${pill('all', 'All', ranked.length)}
      ${pill('ready', 'Ready Now', readyCount)}
      ${pill('missing12', 'Missing 1–2', missing12Count)}
    </div>
    ${suggestNotice ? `<div class="suggest-notice" role="status">${esc(suggestNotice)}</div>` : ''}
    ${cards}
  </div>`;
}

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMealPlanEntries(mealPlan) {
  const entries = [];
  for (const [dayKey, ids] of Object.entries((mealPlan && mealPlan.days) || {})) {
    for (const recipeId of ids || []) {
      entries.push({ day: dayKey, recipeId, servingsScale: 1 });
    }
  }
  return entries;
}

function syncMissingToShoppingList() {
  const st = LarderStore.getState();
  const entries = getMealPlanEntries(st.mealPlan);
  const diff = diffMealPlanAgainstPantry(entries, st.recipes, st.pantry);
  LarderStore.update((s) => {
    const merged = mergeMissingIntoShoppingList(s.shoppingList, diff.missingForShoppingList);
    s.shoppingList = merged.items;
  });
}

function renderPlan(state) {
  const recipeOpts = state.recipes.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
  const recipeMap = new Map(state.recipes.map((r) => [r.id, r]));
  const diff = diffMealPlanAgainstPantry(getMealPlanEntries(state.mealPlan), state.recipes, state.pantry);

  const weekHasMeals = DAYS.some(([key]) => ((state.mealPlan.days && state.mealPlan.days[key]) || []).length > 0);
  const dayCards = DAYS.map(([key, label]) => {
    const ids = (state.mealPlan.days && state.mealPlan.days[key]) || [];
    const items = ids.map((id, idx) => {
      const r = recipeMap.get(id);
      return `<div class="list-item plan-meal-row">
        <span>${esc(r ? r.name : id)}</span>
        <div class="plan-meal-actions">
          ${r ? `<button type="button" class="btn accent recipe-made-btn" data-action="mark-made" data-id="${esc(r.id)}">Made This</button>` : ''}
          <button class="btn ghost sm" data-action="remove-meal" data-day="${key}" data-idx="${idx}">Remove</button>
        </div>
      </div>`;
    }).join('') || `<p class="muted">No meal planned yet.</p>`;

    const picker = state.recipes.length
      ? `<select id="pick-${key}" class="plan-recipe-pick">${recipeOpts}</select>
          <button class="btn sm" data-action="add-meal" data-day="${key}">+ Add</button>`
      : `<span class="muted">Add a recipe first</span>`;

    return `<div class="card">
      <div class="row">
        <h3>${label}</h3>
        <div class="row">
          ${picker}
        </div>
      </div>
      ${items}
    </div>`;
  }).join('');

  const weekEmpty = weekHasMeals ? '' : `<div class="card empty-state">
      <h3>Nothing on the menu yet</h3>
      <p>Add a recipe, then drop dinners onto the week to build your pantry check and shopping list.</p>
    </div>`;

  return `
    <div class="card">
      <div class="row">
        <div>
          <h2>Weekly Meal Plan</h2>
          <div class="muted">Week of ${esc(state.mealPlan.weekStartIso)} · ${diff.missingForShoppingList.length} missing item(s)</div>
        </div>
        <div class="row">
          <button class="btn accent sm" data-action="sync-cart">Send Missing to Shop</button>
          <button class="btn ghost sm" data-action="invite-calendar">${Icons.invite(15)} Invite to Meal Calendar</button>
        </div>
      </div>
    </div>
    ${weekEmpty}
    ${dayCards}
  `;
}


// ---------------------------------------------------------------------------
// Test Kitchen (Experimenter's Lab) — log experiments on the fly, tweak notes
// while cooking, rate the outcome, and promote winners into saved recipes.
// ---------------------------------------------------------------------------
const EXP_RATINGS = [
  ['winner', 'Winner'],
  ['tweak', 'Needs tweaking'],
  ['skip', 'Skip next time']
];
let recipesView = 'saved'; // 'saved' | 'favorites' | 'kitchen'
let expDraft = { name: '', notes: '', rating: '', ingredients: [] };
let expNotice = '';

function expRatingLabel(id) {
  const r = EXP_RATINGS.find(([k]) => k === id);
  return r ? r[1] : '';
}

function formatExpIngredient(i) {
  return [i.qty, i.unit, i.name].filter((v) => v !== '' && v != null).join(' ');
}

/** Keep unsaved typing in the "Start an Experiment" form across re-renders. */
function captureExpDraft() {
  const name = document.getElementById('exp-name');
  const notes = document.getElementById('exp-notes');
  if (name) expDraft.name = name.value;
  if (notes) expDraft.notes = notes.value;
}

function resetExpDraft() {
  expDraft = { name: '', notes: '', rating: '', ingredients: [] };
}

function renderRatingPills(current, action, id) {
  return '<div class="rating-pills" role="group" aria-label="Outcome rating">' + EXP_RATINGS.map(([k, label]) =>
    '<button type="button" class="filter-pill rating-' + k + (current === k ? ' active' : '') + '" data-action="' + action + '"' +
    (id ? ' data-id="' + esc(id) + '"' : '') + ' data-rating="' + k + '" aria-pressed="' + (current === k) + '">' + label + '</button>'
  ).join('') + '</div>';
}

function renderTestKitchen(state) {
  const experiments = Array.isArray(state.experiments) ? state.experiments : [];
  const pantryPills = (state.pantry || []).map((p) => {
    const used = expDraft.ingredients.some((i) => i.name.toLowerCase() === String(p.name).toLowerCase());
    return '<button type="button" class="filter-pill pantry-pill' + (used ? ' active' : '') + '" data-action="exp-add-pantry" data-id="' + esc(p.id) + '" aria-pressed="' + used + '">' +
      (used ? '✓ ' : '+ ') + esc(p.name) + '</button>';
  }).join('') || '<span class="muted">Your pantry is empty — add ingredients below.</span>';

  const draftIngs = expDraft.ingredients.map((i, idx) =>
    '<span class="ing-chip">' + esc(formatExpIngredient(i)) +
    ' <button type="button" class="chip-x" data-action="exp-remove-ing" data-idx="' + idx + '" aria-label="Remove ' + esc(i.name) + '">×</button></span>'
  ).join('') || '<span class="muted">No ingredients added yet. Tap pantry items or add your own.</span>';

  const cards = experiments.slice().reverse().map((x) => {
    const ings = (x.ingredients || []).map(formatExpIngredient).map(esc).join(', ');
    const rating = x.rating ? '<span class="avail-badge rating-' + esc(x.rating) + '">' + esc(expRatingLabel(x.rating)) + '</span>' : '';
    const promoted = x.promoted
      ? '<span class="avail-badge ready">✓ Promoted to Recipes</span>'
      : '<button type="button" class="btn accent sm" data-action="exp-promote" data-id="' + esc(x.id) + '">Promote to Recipe</button>';
    return '<div class="card exp-card">' +
      '<div class="row"><h3>' + esc(x.name) + '</h3><div class="row exp-badges">' + rating + (x.promoted ? '<span class="avail-badge ready">✓ Promoted to Recipes</span>' : '') + '</div></div>' +
      '<div class="muted">' + esc((x.createdAt || '').slice(0, 10)) + ' · ' + (x.ingredients || []).length + ' ingredient(s)</div>' +
      '<p class="exp-ings">' + (ings || 'No ingredients listed.') + '</p>' +
      '<label for="exp-notes-' + esc(x.id) + '">Cooking notes / steps</label>' +
      '<textarea id="exp-notes-' + esc(x.id) + '" rows="3" data-action="exp-notes" data-id="' + esc(x.id) + '" placeholder="What did you do? What would you change?">' + esc(x.notes || '') + '</textarea>' +
      '<label>Outcome</label>' +
      renderRatingPills(x.rating, 'exp-rate', x.id) +
      '<div class="row exp-actions">' + promoted +
        '<button type="button" class="btn ghost sm" data-action="exp-delete" data-id="' + esc(x.id) + '">' + Icons.trash(14) + ' Delete</button>' +
      '</div>' +
    '</div>';
  }).join('') || '<div class="card"><p class="muted">No experiments yet. Start one above while you cook.</p></div>';

  return '<div class="card exp-form">' +
    '<h2>Test Kitchen</h2>' +
    '<div class="muted">Experimenter\'s Lab — try something new, jot notes as you cook, then promote the winners.</div>' +
    (expNotice ? '<div class="suggest-notice" role="status">' + esc(expNotice) + '</div>' : '') +
    '<label for="exp-name">Dish Name</label>' +
    '<input id="exp-name" placeholder="e.g., Crispy Butter Rice Skillet" value="' + esc(expDraft.name) + '"/>' +
    '<label>From Your Pantry (tap to add)</label>' +
    '<div class="filter-pills">' + pantryPills + '</div>' +
    '<label>Add Another Ingredient (rough amount is fine)</label>' +
    '<div class="row exp-custom-row">' +
      '<input id="exp-ing-qty" placeholder="amt" style="width:64px" aria-label="Amount"/>' +
      '<input id="exp-ing-unit" placeholder="unit" style="width:80px" aria-label="Unit"/>' +
      '<input id="exp-ing-name" placeholder="Ingredient" style="flex:1;min-width:110px" aria-label="Ingredient name"/>' +
      '<button type="button" class="btn sm" data-action="exp-add-custom">' + Icons.plus(14) + ' Add</button>' +
    '</div>' +
    '<div class="ing-chips">' + draftIngs + '</div>' +
    '<label for="exp-notes">Quick Cooking Notes / Steps</label>' +
    '<textarea id="exp-notes" rows="3" placeholder="e.g., Toasted rice in butter 3 min, added broth, simmered 18 min">' + esc(expDraft.notes) + '</textarea>' +
    '<label>Outcome (optional)</label>' +
    renderRatingPills(expDraft.rating, 'exp-draft-rate') +
    '<div class="row exp-actions">' +
      '<button type="button" class="btn" data-action="exp-save">' + Icons.plus(15) + ' Save Experiment</button>' +
      '<button type="button" class="btn ghost sm" data-action="exp-clear-draft">Clear</button>' +
    '</div>' +
  '</div>' + cards;
}

function formatRecipeIngredient(ingredient) {
  return [ingredient.qty, ingredient.unit, ingredient.name].filter((v) => v !== '' && v != null).join(' ');
}

function renderRecipeIngredientRows(recipe, state) {
  const entries = recipeIngredientEntries(recipe);
  if (!entries.length) return `<p class="muted recipe-ings-empty">No ingredients listed.</p>`;

  const rows = entries.map(({ ingredient, idx }) => {
    const inPantry = isIngredientInPantry(ingredient, state.pantry);
    const onList = isIngredientOnShoppingList(ingredient, state.shoppingList);
    const label = formatRecipeIngredient(ingredient);
    if (inPantry) {
      return `<li class="recipe-ing-row is-in-pantry">
        <div class="recipe-ing-main">
          <span class="recipe-ing-label">${esc(label)}</span>
          <span class="avail-badge ready">In pantry</span>
        </div>
      </li>`;
    }
    const shopBtn = onList
      ? `<span class="recipe-ing-status" role="status">On shopping list</span>`
      : `<button type="button" class="btn recipe-ing-btn" data-action="ing-add-shop" data-id="${esc(recipe.id)}" data-idx="${idx}">Add to shopping list</button>`;
    return `<li class="recipe-ing-row is-missing">
      <div class="recipe-ing-main">
        <span class="recipe-ing-label">${esc(label)}</span>
      </div>
      <div class="recipe-ing-actions">
        ${shopBtn}
        <button type="button" class="btn ghost recipe-ing-btn" data-action="ing-add-pantry" data-id="${esc(recipe.id)}" data-idx="${idx}">Already in pantry</button>
      </div>
    </li>`;
  }).join('');

  return `<ul class="recipe-ing-list">${rows}</ul>`;
}

function renderRecipes(state) {
  const recipeCard = (r) => {
    const avail = computeRecipeAvailability(r, state.pantry);
    const prepLabel = r.prepMinutes === '' || r.prepMinutes == null ? 20 : r.prepMinutes;
    const timeBits = [`${esc(r.servings || 4)} servings`, `${esc(prepLabel)} min prep`];
    if (Number(r.cookMinutes) > 0) timeBits.push(`${esc(r.cookMinutes)} min cook`);
    const steps = Array.isArray(r.instructions) ? r.instructions.filter(Boolean) : [];
    const stepText = steps.length
      ? `<ol class="recipe-steps">${steps.slice(0, 4).map((step) => `<li>${esc(step)}</li>`).join('')}${steps.length > 4 ? `<li class="muted">+${steps.length - 4} more step(s)</li>` : ''}</ol>`
      : '';
    const notesText = r.notes ? `<p class="muted recipe-notes">${esc(r.notes)}</p>` : '';
    return `<div class="card recipe-card">
      <div class="row">
        <h3>${esc(r.name)}</h3>
        <div class="row recipe-head-actions">
          <button type="button" class="fav-btn${r.isFavorite === true ? ' on' : ''}" data-action="toggle-favorite" data-id="${esc(r.id)}" aria-pressed="${r.isFavorite === true}" aria-label="${r.isFavorite === true ? 'Remove ' : 'Add '}${esc(r.name)}${r.isFavorite === true ? ' from' : ' to'} favorites" title="Favorite">${r.isFavorite === true ? '★' : '☆'}</button>
          <span class="status-pill" style="background:var(--surface-alt);color:var(--ink)">${avail.inPantryCount ?? avail.coveredCount}/${avail.totalCount ?? (avail.coveredCount + avail.missingCount)} in pantry</span>
        </div>
      </div>
      <div class="muted">${timeBits.join(' · ')}</div>
      ${renderRecipeIngredientRows(r, state)}
      ${stepText}
      ${notesText}
      <div class="row recipe-card-actions">
        <button type="button" class="btn accent recipe-made-btn" data-action="mark-made" data-id="${esc(r.id)}">Made This</button>
        <button class="btn ghost sm" data-action="delete-recipe" data-id="${esc(r.id)}">${Icons.trash(14)} Delete</button>
      </div>
    </div>`;
  };
  const list = state.recipes.length
    ? state.recipes.map(recipeCard).join('')
    : `<div class="card empty-state">
        <h3>Your recipe box is empty</h3>
        <p>Add a go-to dinner with its ingredients, or take a photo of a printed or handwritten recipe.</p>
      </div>`;
  const favoriteRecipes = state.recipes.filter((r) => r.isFavorite === true);

  const experiments = Array.isArray(state.experiments) ? state.experiments : [];
  const toggle = `<div class="sub-toggle" role="tablist" aria-label="Recipes view">
      <button type="button" role="tab" class="sub-toggle-btn${recipesView === 'saved' ? ' active' : ''}" data-action="recipes-view" data-view="saved" aria-selected="${recipesView === 'saved'}">Saved Recipes (${state.recipes.length})</button>
      <button type="button" role="tab" class="sub-toggle-btn${recipesView === 'favorites' ? ' active' : ''}" data-action="recipes-view" data-view="favorites" aria-selected="${recipesView === 'favorites'}">★ Favorites (${favoriteRecipes.length})</button>
      <button type="button" role="tab" class="sub-toggle-btn${recipesView === 'kitchen' ? ' active' : ''}" data-action="recipes-view" data-view="kitchen" aria-selected="${recipesView === 'kitchen'}">Test Kitchen (${experiments.length})</button>
    </div>`;

  if (recipesView === 'kitchen') {
    return `
    ${toggle}
    ${renderTestKitchen(state)}
  `;
  }

  if (recipesView === 'favorites') {
    const favList = favoriteRecipes.map(recipeCard).join('') ||
      `<div class="card"><p class="muted">No favorites yet. Tap the ☆ on any recipe to add it here — favorites also show first in "Suggested from Your Pantry".</p></div>`;
    return `
    ${toggle}
    <div class="card">
      <h2>Favorite Recipes</h2>
      <div class="muted">${favoriteRecipes.length} favorite recipe(s). Favorites are suggested first.</div>
    </div>
    ${favList}
  `;
  }

  return `
    ${toggle}
    ${renderSuggestions(state)}
    <div class="card recipe-library-head">
      <div class="row">
        <div>
          <h2>Recipe Library</h2>
          <div class="muted">Add a dinner by hand, or take a photo of a printed or handwritten recipe.</div>
        </div>
        <div class="recipe-library-actions">
          <button type="button" class="btn sm" data-action="open-add-recipe">${Icons.plus(15)} Add Recipe</button>
          <button type="button" class="btn accent sm" data-action="take-recipe-photo">${Icons.camera(15)} Take Photo</button>
          <button type="button" class="btn ghost sm" data-action="upload-recipe-photo">Upload Photo</button>
        </div>
      </div>
    </div>
    ${list}
  `;
}

function renderPantry(state) {
  const diff = diffMealPlanAgainstPantry(getMealPlanEntries(state.mealPlan), state.recipes, state.pantry);
  const items = state.pantry.map((p) => `
    <div class="list-item">
      <label style="display:flex;align-items:center;gap:8px;margin:0;color:var(--ink);font-weight:500">
        <input type="checkbox" style="width:auto" data-action="toggle-pantry" data-id="${esc(p.id)}" ${p.inStock ? 'checked' : ''}/>
        <span>${esc(p.qty)} ${esc(p.unit)} ${esc(p.name)}${p.alwaysOnHand ? ' (staple)' : ''}</span>
      </label>
      <button class="btn ghost sm" data-action="delete-pantry" data-id="${esc(p.id)}">Remove</button>
    </div>
  `).join('') || `<div class="empty-state">
      <h3>Your pantry is empty</h3>
      <p>Add staples you already have on hand so Larder stops putting them on your shopping list.</p>
    </div>`;

  return `
    <div class="card">
      <div class="row">
        <div>
          <h2>Pantry Stock</h2>
          <div class="muted">${diff.missingForShoppingList.length} missing ingredient(s) for this week's plan.</div>
        </div>
        <button class="btn accent sm" data-action="sync-cart">Update Shopping List</button>
      </div>
    </div>
    <div class="card">
      <h3>Add On-Hand Item</h3>
      <div class="row">
        <input id="pan-qty" type="number" step="0.25" value="1" style="width:74px" aria-label="Qty"/>
        <input id="pan-unit" placeholder="unit" value="each" style="width:88px" aria-label="Unit"/>
        <input id="pan-name" placeholder="Ingredient name" style="flex:1" aria-label="Name"/>
        <button class="btn sm" data-action="add-pantry">Add</button>
      </div>
    </div>
    <div class="card">${items}</div>
  `;
}

function renderShop(state) {
  const totals = calculateCartTotals(state.shoppingList, state.settings);
  const reminderDue = isTaxVerificationDue(state.settings);
  const groups = groupShoppingListByCategory(state.shoppingList);
  const ratePct = Number(state.settings.taxRatePercent ?? 6).toFixed(2).replace(/\.00$/, '');

  const groupCards = groups.map((g) => {
    const rows = g.items.map((item) => {
      const qtyValue = liveQtyEdit && liveQtyEdit.id === item.id
        ? liveQtyEdit.value
        : formatShoppingQty(item.quantity ?? item.qty);
      const priceValue = livePriceEdit && livePriceEdit.id === item.id
        ? currencyDisplay(livePriceEdit.state, { focused: true })
        : formatPriceInput(item.unitPrice);
      return `
      <div class="list-item shop-row">
        <label class="shop-item-main">
          <input type="checkbox" style="width:auto" data-action="toggle-cart" data-id="${esc(item.id)}" ${item.inCart ? 'checked' : ''}/>
          <span class="shop-item-label" style="${item.inCart ? 'text-decoration:line-through;opacity:.7' : ''}">
            <span class="shop-item-name">${esc(item.name)}</span>
            ${item.unit ? `<span class="shop-item-unit">${esc(item.unit)}</span>` : ''}
          </span>
        </label>
        <div class="shop-item-controls">
          <input
            class="qty-input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            enterkeyhint="done"
            value="${esc(qtyValue)}"
            data-action="qty-cart"
            data-id="${esc(item.id)}"
            aria-label="Quantity for ${esc(item.name)}"
          />
          <input
            class="price-input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            enterkeyhint="done"
            placeholder="$0.00"
            value="${esc(priceValue)}"
            data-action="price-cart"
            data-price-input="1"
            data-id="${esc(item.id)}"
            aria-label="Price for ${esc(item.name)}"
          />
          <button class="btn ghost sm" data-action="delete-shop" data-id="${esc(item.id)}">×</button>
        </div>
      </div>
    `;
    }).join('');

    return `<div class="card"><h3>${esc(g.label)}</h3>${rows}</div>`;
  }).join('') || `<div class="card empty-state">
      <h3>Your shopping list is empty</h3>
      <p>Sync missing ingredients from this week's meal plan, or add items manually before you head out.</p>
    </div>`;

  const catOpts = AISLE_CATEGORIES.map((c) => `<option value="${esc(c.id)}" ${shopAddDraft.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('');

  return `
    ${reminderDue ? `<div class="reminder-banner">Yearly reminder: verify your local sales tax rate in Settings. <button class="btn ghost sm" data-action="mark-tax-verified" style="margin-left:8px">Verified</button></div>` : ''}
    <div class="cart-banner">
      <div class="row">
        <div>
          <div style="font-size:.76rem;opacity:.85">CART TOTAL (${totals.inCartCount}/${state.shoppingList.length} in cart)</div>
          <div class="cart-total">${formatCents(totals.totalCents)}</div>
        </div>
        <div style="text-align:right;font-size:.82rem">
          <div>Subtotal: ${formatCents(totals.subtotalCents)}</div>
          <div>Est. Tax (${ratePct}%): ${formatCents(totals.taxCents)}</div>
        </div>
      </div>
      ${totals.inCartCount > 0 ? `<div style="margin-top:10px"><button class="btn accent sm" data-action="finish-trip">Finish Trip &amp; Move Bought to Pantry</button></div>` : ''}
    </div>
    <div class="card">
      <div class="row shop-add-row">
        <input id="shop-name" placeholder="Add manual item (e.g., Paper towels)" value="${esc(shopAddDraft.name)}" style="flex:1"/>
        <select id="shop-cat" aria-label="Aisle category">${catOpts}</select>
        <button class="btn sm" data-action="add-shop">Add</button>
      </div>
    </div>
    ${groupCards}
  `;
}

function renderSettings(state) {
  const s = state.settings;
  const ratePct = Number(s.taxRatePercent ?? 6).toFixed(2);
  const catChecks = AISLE_CATEGORIES.map((c) => `
    <label style="display:flex;align-items:center;gap:6px;margin:4px 10px 4px 0">
      <input type="checkbox" class="tax-cat-box" data-cat="${esc(c.id)}" style="width:auto" ${(s.categoryTaxable && s.categoryTaxable[c.id]) !== false ? 'checked' : ''}/>
      ${esc(c.label)}
    </label>
  `).join('');

  const savedLocationLabel = renderSavedLocationSummary(s);
  return `
    <div class="card">
      <h2>Sales Tax &amp; Store Settings</h2>
      <p class="muted">Look up your local sales tax from your city, or keep editing the rate and taxable categories by hand. Default example: Idaho flat 6.00% including groceries.</p>
      <div class="location-settings-summary">
        <div>
          <div class="muted">Saved location</div>
          <strong id="saved-location-label">${esc(savedLocationLabel)}</strong>
        </div>
        <button type="button" class="btn accent sm" data-action="check-location-tax">Check Location &amp; Tax Rate</button>
      </div>
      <label>Sales Tax Rate (%)</label>
      <input id="set-tax" type="number" inputmode="decimal" step="0.01" min="0" max="25" value="${esc(ratePct)}"/>
      <label>ZIP Code or Store Label (optional reference only)</label>
      <input id="set-zip" placeholder="e.g., 83702" value="${esc(s.zipOrLabel || '')}"/>
      <label>Taxable Categories</label>
      <div class="row" style="justify-content:flex-start;margin:6px 0 12px">${catChecks}</div>
      <div class="muted" style="margin:8px 0">Last tax check: ${esc((s.lastVerifiedAt || '').slice(0, 10) || 'Never')} (yearly reminder)</div>
      <button class="btn" data-action="save-settings">Save &amp; Mark Tax Verified</button>
    </div>
    <div class="card">
      <h3>Offline Data Backup</h3>
      <div class="row">
        <button class="btn ghost sm" data-action="export-json">Export JSON Backup</button>
        <button class="btn ghost sm" data-action="reset-app">Reset App Data</button>
      </div>
    </div>
  `;
}

function isPriceInput(el) {
  return Boolean(el && el.dataset && el.dataset.priceInput === '1');
}

function captureShopAddDraft() {
  const name = document.getElementById('shop-name');
  const cat = document.getElementById('shop-cat');
  if (name) shopAddDraft.name = name.value;
  if (cat) shopAddDraft.category = cat.value;
}

function focusedShopFieldDraft() {
  const el = document.activeElement;
  if (!el) return null;
  if (isPriceInput(el) && el.dataset.id) {
    return { kind: 'price', id: el.dataset.id };
  }
  if (el.dataset && el.dataset.action === 'qty-cart' && el.dataset.id) {
    return {
      kind: 'qty',
      id: el.dataset.id,
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd
    };
  }
  if (el.id === 'shop-name' || el.id === 'shop-cat') {
    return {
      kind: 'add',
      id: el.id,
      start: el.selectionStart,
      end: el.selectionEnd
    };
  }
  return null;
}

function paintCurrencyInput(el, state, { focused = false } = {}) {
  if (!el || !state) return;
  el.value = currencyDisplay(state, { focused });
  if (!focused) return;
  const caret = currencyCaretIndex(state);
  try {
    el.setSelectionRange(caret, caret);
  } catch (_) {}
}

function restoreFocusedShopField(draft) {
  if (!draft) return;
  if (draft.kind === 'price') {
    const input = document.querySelector(`[data-action="price-cart"][data-id="${CSS.escape(draft.id)}"]`);
    if (!input || !livePriceEdit || livePriceEdit.id !== draft.id) return;
    paintCurrencyInput(input, livePriceEdit.state, { focused: true });
    input.focus();
    paintCurrencyInput(input, livePriceEdit.state, { focused: true });
    return;
  }
  if (draft.kind === 'qty') {
    const input = document.querySelector(`[data-action="qty-cart"][data-id="${CSS.escape(draft.id)}"]`);
    if (!input) return;
    input.value = draft.value;
    input.focus();
    try {
      if (draft.start != null && draft.end != null) input.setSelectionRange(draft.start, draft.end);
    } catch (_) {}
    return;
  }
  if (draft.kind === 'add') {
    const input = document.getElementById(draft.id);
    if (!input) return;
    input.focus();
    try {
      if (draft.start != null && draft.end != null && input.setSelectionRange) {
        input.setSelectionRange(draft.start, draft.end);
      }
    } catch (_) {}
  }
}

function applyCartPriceFromState(el, state, { commit = false } = {}) {
  const parsed = currencyStateToPrice(state);
  if (commit) {
    livePriceEdit = null;
    el.value = parsed === null ? '' : formatCurrencyFromState(state);
  } else {
    livePriceEdit = { id: el.dataset.id, state };
  }
  LarderStore.update((s) => {
    const item = s.shoppingList.find((i) => i.id === el.dataset.id);
    if (!item) return;
    item.unitPrice = parsed;
    if (parsed !== null) item.inCart = true;
  });
}

function beginPriceEdit(el) {
  if (livePriceEdit && livePriceEdit.id === el.dataset.id) {
    paintCurrencyInput(el, livePriceEdit.state, { focused: true });
    return;
  }
  const item = LarderStore.getState().shoppingList.find((i) => i.id === el.dataset.id);
  const raw = item && item.unitPrice != null ? item.unitPrice : '';
  const state = focusCurrencyState(raw);
  livePriceEdit = { id: el.dataset.id, state };
  paintCurrencyInput(el, state, { focused: true });
}

function commitPriceEdit(el) {
  const state = (livePriceEdit && livePriceEdit.id === el.dataset.id)
    ? livePriceEdit.state
    : focusCurrencyState(el.value);
  applyCartPriceFromState(el, state, { commit: true });
}

function handlePriceBeforeInput(e) {
  const el = e.target;
  if (!isPriceInput(el)) return;
  const type = e.inputType || '';
  let state = (livePriceEdit && livePriceEdit.id === el.dataset.id)
    ? livePriceEdit.state
    : focusCurrencyState(el.value);

  const selectedAll = el.selectionStart === 0 && el.selectionEnd === String(el.value || '').length && el.value;

  if (type === 'insertText' || type === 'insertCompositionText') {
    e.preventDefault();
    if (selectedAll) state = focusCurrencyState('');
    for (const ch of String(e.data || '')) {
      if (ch === '$' || ch === ' ' || ch === ',') {
        if (ch === ',') state = applyCurrencyKey(state, '.');
        continue;
      }
      state = applyCurrencyKey(state, ch);
    }
  } else if (type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertReplacementText') {
    e.preventDefault();
    state = applyCurrencyPaste(state, e.data || '');
  } else if (type === 'deleteContentBackward' || type === 'deleteWordBackward' || type === 'deleteSoftLineBackward' || type === 'deleteHardLineBackward') {
    e.preventDefault();
    state = selectedAll ? applyCurrencyKey(state, 'Clear') : applyCurrencyKey(state, 'Backspace');
  } else if (type === 'deleteContentForward' || type === 'deleteWordForward') {
    e.preventDefault();
    state = selectedAll ? applyCurrencyKey(state, 'Clear') : applyCurrencyKey(state, 'Delete');
  } else if (type === 'deleteByCut' || type === 'deleteContent' || type === 'deleteEntireSoftLine') {
    e.preventDefault();
    state = applyCurrencyKey(state, 'Clear');
  } else {
    return;
  }

  el.dataset.currencyHandled = '1';
  livePriceEdit = { id: el.dataset.id, state };
  paintCurrencyInput(el, state, { focused: true });
  applyCartPriceFromState(el, state);
}

function handlePriceInputFallback(el) {
  if (el.dataset.currencyHandled === '1') {
    delete el.dataset.currencyHandled;
    return;
  }
  const prev = (livePriceEdit && livePriceEdit.id === el.dataset.id)
    ? livePriceEdit.state
    : focusCurrencyState('');
  const state = reconcileCurrencyInput(prev, el.value);
  livePriceEdit = { id: el.dataset.id, state };
  paintCurrencyInput(el, state, { focused: true });
  applyCartPriceFromState(el, state);
}

function isLiveShoppingQty(raw) {
  if (raw === '' || raw === null || raw === undefined) return false;
  const n = Number(String(raw).trim());
  return Number.isFinite(n) && n > 0;
}

function applyCartQty(el, { commit = false } = {}) {
  const raw = el.value;
  if (!commit) {
    liveQtyEdit = { id: el.dataset.id, value: raw };
    if (!isLiveShoppingQty(raw)) return;
    LarderStore.update((s) => {
      const item = s.shoppingList.find((i) => i.id === el.dataset.id);
      if (item) applyShoppingItemQuantity(item, raw, item.quantity ?? item.qty ?? 1);
    });
    return;
  }
  liveQtyEdit = null;
  const qty = sanitizeShoppingQty(raw, 1);
  el.value = formatShoppingQty(qty);
  LarderStore.update((s) => {
    const item = s.shoppingList.find((i) => i.id === el.dataset.id);
    if (item) applyShoppingItemQuantity(item, qty, 1);
  });
}

function render() {
  const view = document.getElementById('app-view');
  if (!view) return;
  const state = LarderStore.getState();
  shopRenderLock = true;
  if (currentTab === 'shop') captureShopAddDraft();
  const fieldDraft = focusedShopFieldDraft();

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });

  if (currentTab === 'plan') view.innerHTML = renderPlan(state);
  else if (currentTab === 'recipes') view.innerHTML = renderRecipes(state);
  else if (currentTab === 'pantry') view.innerHTML = renderPantry(state);
  else if (currentTab === 'shop') view.innerHTML = renderShop(state);
  else if (currentTab === 'settings') view.innerHTML = renderSettings(state);

  restoreFocusedShopField(fieldDraft);
  shopRenderLock = false;
}

function appUrl() {
  try {
    return new URL('./', location.href).href;
  } catch (_) {
    return location.href;
  }
}

function recipeSheetEl() {
  return document.getElementById('recipe-sheet');
}

function recipePhotoInput() {
  return document.getElementById('recipe-photo-input');
}

function recipeCameraFallbackInput() {
  return document.getElementById('recipe-camera-fallback-input');
}

function recipeCameraSheetEl() {
  return document.getElementById('recipe-camera-sheet');
}

function recipeCameraVideo() {
  return document.getElementById('recipe-camera-video');
}

function showRecipeToast(message) {
  const toast = document.getElementById('recipe-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(recipeToastTimer);
  recipeToastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4600);
}

function setRecipeFormError(message) {
  const errorEl = document.getElementById('recipe-form-error');
  if (!errorEl) return;
  if (!message) {
    errorEl.hidden = true;
    errorEl.textContent = '';
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = message;
}

function setRecipeScanStatus(busy, message) {
  const status = document.getElementById('recipe-scan-status');
  const form = document.getElementById('recipe-sheet-form');
  recipeScanBusy = Boolean(busy);
  if (status) {
    status.hidden = !busy;
    status.textContent = message || 'Scanning recipe photo…';
  }
  if (form) form.classList.toggle('is-scanning', Boolean(busy));
  document.querySelectorAll('[data-action="scan-recipe-photo"], [data-action="take-recipe-photo"], [data-action="upload-recipe-photo"], [data-action="create-recipe"], [data-action="open-add-recipe"]').forEach((btn) => {
    btn.disabled = Boolean(busy);
  });
}

function fillRecipeEditor(fields = {}) {
  const setVal = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value == null ? '' : String(value);
  };
  setVal('rec-name', fields.name || '');
  setVal('rec-servings', fields.servings || 4);
  setVal('rec-prep', coercePrepMinutes(fields.prepMinutes, 25));
  setVal('rec-cook', fields.cookMinutes || '');
  setVal('rec-ings', fields.ingredients || '');
  setVal('rec-steps', fields.instructions || '');
  setVal('rec-notes', fields.notes || '');
  setVal('rec-tags', fields.tags || '');
  setRecipeFormError('');
}

function openRecipeSheet({ title, lead, fields } = {}) {
  const sheet = recipeSheetEl();
  if (!sheet) return;
  const titleEl = document.getElementById('recipe-sheet-title');
  const leadEl = document.getElementById('recipe-sheet-lead');
  if (titleEl) titleEl.textContent = title || 'Add Recipe';
  if (leadEl) leadEl.textContent = lead || 'Review the details, then save this recipe to your library.';
  fillRecipeEditor(fields || {});
  setRecipeScanStatus(false);
  const toast = document.getElementById('recipe-toast');
  if (toast) toast.hidden = true;
  sheet.hidden = false;
  const name = document.getElementById('rec-name');
  if (name) name.focus();
}

function setRecipeScanRetryVisible(visible) {
  const retry = document.getElementById('recipe-scan-retry');
  if (retry) retry.hidden = !visible;
}

function closeRecipeSheet() {
  const sheet = recipeSheetEl();
  if (sheet) sheet.hidden = true;
  setRecipeScanStatus(false);
  setRecipeFormError('');
  setRecipeScanRetryVisible(false);
}

function cancelRecipeScanAndClose() {
  recipeScanToken += 1;
  abortRecipeScan();
  closeRecipeSheet();
}

let recipeCameraStream = null;

function recipeCameraIsOpen() {
  const sheet = recipeCameraSheetEl();
  return Boolean(sheet && !sheet.hidden);
}

function stopRecipeCamera() {
  stopMediaStream(recipeCameraStream);
  recipeCameraStream = null;
  const video = recipeCameraVideo();
  if (video) video.srcObject = null;
}

function showRecipeCameraFallback(message) {
  const live = document.getElementById('recipe-camera-live');
  const fallback = document.getElementById('recipe-camera-fallback');
  const errorEl = document.getElementById('recipe-camera-error');
  const lead = document.getElementById('recipe-camera-lead');
  const footer = document.querySelector('#recipe-camera-sheet .recipe-camera-footer');
  if (live) live.hidden = true;
  if (fallback) fallback.hidden = false;
  if (footer) footer.hidden = true;
  if (errorEl) errorEl.textContent = message;
  if (lead) lead.textContent = 'The in-app camera could not start. Use the device camera or upload a photo.';
}

function showRecipeCameraLive() {
  const live = document.getElementById('recipe-camera-live');
  const fallback = document.getElementById('recipe-camera-fallback');
  const lead = document.getElementById('recipe-camera-lead');
  const footer = document.querySelector('#recipe-camera-sheet .recipe-camera-footer');
  if (live) live.hidden = false;
  if (fallback) fallback.hidden = true;
  if (footer) footer.hidden = false;
  if (lead) lead.textContent = 'Point the camera at the recipe, then tap Snap Photo.';
}

function closeRecipeCamera() {
  stopRecipeCamera();
  const sheet = recipeCameraSheetEl();
  if (sheet) sheet.hidden = true;
}

async function openRecipeCamera() {
  if (recipeScanBusy) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const message = 'You appear to be offline. Connect to scan a recipe photo, or add the recipe by hand.';
    if (recipeSheetIsOpen()) {
      setRecipeFormError(message);
      setRecipeScanRetryVisible(true);
    }
    showRecipeToast(message);
    return;
  }
  const sheet = recipeCameraSheetEl();
  if (!sheet) return;
  stopRecipeCamera();
  showRecipeCameraLive();
  sheet.hidden = false;
  try {
    recipeCameraStream = await startRecipeCamera();
    const video = recipeCameraVideo();
    if (video) {
      video.srcObject = recipeCameraStream;
      const play = video.play && video.play();
      if (play && typeof play.catch === 'function') play.catch(() => {});
    }
  } catch (err) {
    stopRecipeCamera();
    showRecipeCameraFallback((err && err.message) || 'Could not open the in-app camera.');
  }
}

function startRecipePhotoPick() {
  openRecipeCamera();
}

function startRecipePhotoUpload() {
  if (recipeScanBusy) return;
  const input = recipePhotoInput();
  if (!input) return;
  input.value = '';
  input.click();
}

function startDeviceCameraFallback() {
  if (recipeScanBusy) return;
  const input = recipeCameraFallbackInput();
  if (!input) return;
  input.value = '';
  input.click();
}

async function snapRecipePhoto() {
  const video = recipeCameraVideo();
  try {
    const canvas = captureVideoFrame(video);
    const file = await canvasToJpegFile(canvas);
    closeRecipeCamera();
    await handleRecipePhotoSelected(file);
  } catch (err) {
    showRecipeToast((err && err.message) || 'Could not capture that photo. Try Snap Photo again.');
  }
}

function recipeSheetIsOpen() {
  const sheet = recipeSheetEl();
  return Boolean(sheet && !sheet.hidden);
}

async function handleRecipePhotoSelected(file) {
  if (!file) return;
  const token = ++recipeScanToken;
  const sheetWasOpen = recipeSheetIsOpen();
  if (!sheetWasOpen) {
    openRecipeSheet({
      title: 'Scan Recipe Photo',
      lead: 'Reading the recipe from your photo…',
      fields: {}
    });
  } else {
    const titleEl = document.getElementById('recipe-sheet-title');
    const leadEl = document.getElementById('recipe-sheet-lead');
    if (titleEl) titleEl.textContent = 'Scan Recipe Photo';
    if (leadEl) leadEl.textContent = 'Reading the recipe from your photo…';
    setRecipeFormError('');
    setRecipeScanRetryVisible(false);
  }
  setRecipeScanStatus(true, 'Scanning recipe photo…');
  try {
    const imageDataUrl = await compressRecipeImage(file);
    if (token !== recipeScanToken) return;
    const recipe = await parseRecipePhoto(imageDataUrl);
    if (token !== recipeScanToken) return;
    fillRecipeEditor(recipeToEditorFields(recipe));
    const titleEl = document.getElementById('recipe-sheet-title');
    const leadEl = document.getElementById('recipe-sheet-lead');
    if (titleEl) titleEl.textContent = 'Review Scanned Recipe';
    if (leadEl) leadEl.textContent = 'Check each line, edit anything that looks off, then tap Save Recipe.';
    setRecipeScanRetryVisible(false);
  } catch (err) {
    if (token !== recipeScanToken) return;
    if (err && err.code === 'SCAN_CANCELED') return;
    const message = recipeScanErrorMessage(err);
    if (!recipeSheetIsOpen()) {
      openRecipeSheet({
        title: 'Add Recipe',
        lead: 'The photo could not be read. Your typed details are still here if you had any, or retry the scan.',
        fields: {}
      });
    }
    const leadEl = document.getElementById('recipe-sheet-lead');
    if (leadEl) leadEl.textContent = 'The photo could not be read. Your edits are still here — retry the scan or finish typing the recipe.';
    setRecipeFormError(message);
    setRecipeScanRetryVisible(true);
    showRecipeToast(message);
  } finally {
    if (token === recipeScanToken) setRecipeScanStatus(false);
    const input = recipePhotoInput();
    if (input) input.value = '';
    const fallback = recipeCameraFallbackInput();
    if (fallback) fallback.value = '';
  }
}

function restockSheetEl() {
  return document.getElementById('restock-sheet');
}

function restockSheetIsOpen() {
  const sheet = restockSheetEl();
  return Boolean(sheet && !sheet.hidden);
}

function findRecipeById(recipeId) {
  return (LarderStore.getState().recipes || []).find((r) => r && r.id === recipeId) || null;
}

function findRecipeIngredient(recipeId, idx) {
  const recipe = findRecipeById(recipeId);
  if (!recipe || !Array.isArray(recipe.ingredients)) return { recipe: null, ingredient: null };
  const ingredient = recipe.ingredients[Number(idx)] || null;
  return { recipe, ingredient };
}

function closeRestockSheet() {
  const sheet = restockSheetEl();
  if (sheet) sheet.hidden = true;
  restockRecipeId = null;
  restockStep = 'ask';
}

function renderRestockChecklist(recipe) {
  const list = document.getElementById('restock-checklist-items');
  if (!list) return;
  const rows = recipeIngredientEntries(recipe).map(({ ingredient, idx }) => {
    const label = formatRecipeIngredient(ingredient);
    return `<label class="restock-check-row">
      <input type="checkbox" data-restock-idx="${idx}" />
      <span>${esc(label)}</span>
    </label>`;
  }).join('') || `<p class="muted">This recipe has no ingredients listed.</p>`;
  list.innerHTML = rows;
}

function paintRestockSheet() {
  const recipe = findRecipeById(restockRecipeId);
  const ask = document.getElementById('restock-ask');
  const checklist = document.getElementById('restock-checklist');
  const title = document.getElementById('restock-sheet-title');
  const lead = document.getElementById('restock-sheet-lead');
  if (!recipe) {
    closeRestockSheet();
    return;
  }
  if (title) title.textContent = 'Did you use the rest of any ingredients?';
  if (lead) lead.textContent = `After making ${recipe.name}`;
  if (ask) ask.hidden = restockStep !== 'ask';
  if (checklist) checklist.hidden = restockStep !== 'checklist';
  if (restockStep === 'checklist') renderRestockChecklist(recipe);
}

function openRestockSheet(recipeId) {
  const recipe = findRecipeById(recipeId);
  const sheet = restockSheetEl();
  if (!recipe || !sheet) return;
  restockRecipeId = recipe.id;
  restockStep = 'ask';
  paintRestockSheet();
  sheet.hidden = false;
  const noBtn = document.getElementById('restock-no');
  if (noBtn) noBtn.focus();
}

function markDishMade(recipeId) {
  const recipe = findRecipeById(recipeId);
  if (!recipe) return;
  LarderStore.update((s) => {
    const target = (s.recipes || []).find((r) => r.id === recipeId);
    if (target) markRecipeMade(target);
  });
  openRestockSheet(recipeId);
}

function confirmRestockChecklist() {
  const recipe = findRecipeById(restockRecipeId);
  if (!recipe) {
    closeRestockSheet();
    return;
  }
  const checked = Array.from(document.querySelectorAll('#restock-checklist-items input[data-restock-idx]:checked'))
    .map((el) => Number(el.getAttribute('data-restock-idx')))
    .filter((idx) => Number.isInteger(idx) && idx >= 0);

  let result = { addedCount: 0, alreadyListedCount: 0, checkedCount: 0 };
  if (checked.length) {
    LarderStore.update((s) => {
      result = applyPostCookRestock(s, recipe, checked);
    });
  }
  closeRestockSheet();
  if (!checked.length) {
    showRecipeToast('No ingredients added. Your pantry and shopping list are unchanged.');
    return;
  }
  if (result.addedCount && result.alreadyListedCount) {
    showRecipeToast(`Added ${result.addedCount} ingredient(s) to your shopping list. ${result.alreadyListedCount} already listed.`);
  } else if (result.addedCount) {
    showRecipeToast(`Added ${result.addedCount} ingredient(s) to your shopping list.`);
  } else {
    showRecipeToast('Those ingredients are already on your shopping list.');
  }
}

function inviteSheetEl() {
  return document.getElementById('invite-sheet');
}

function closeInviteSheet() {
  const sheet = inviteSheetEl();
  if (sheet) sheet.hidden = true;
}

function fillInviteIcons() {
  const map = {
    sms: Icons.sms(20),
    email: Icons.email(20),
    download: Icons.download(20),
    share: Icons.share(20)
  };
  document.querySelectorAll('[data-invite-icon]').forEach((el) => {
    const key = el.getAttribute('data-invite-icon');
    if (map[key]) el.innerHTML = map[key];
  });
}

function openInviteSheet() {
  const st = LarderStore.getState();
  const url = appUrl();
  const smsBody = buildWeekPlanSummary(st.mealPlan, st.recipes, { includeIngredients: false, appUrl: url });
  const emailBody = buildWeekPlanSummary(st.mealPlan, st.recipes, { includeIngredients: true, appUrl: url });
  const week = st.mealPlan.weekStartIso || '';
  const sms = document.getElementById('invite-sms');
  const email = document.getElementById('invite-email');
  const shareBtn = document.getElementById('invite-share');

  if (sms) sms.setAttribute('href', `sms:?&body=${encodeURIComponent(smsBody)}`);
  if (email) {
    email.setAttribute(
      'href',
      `mailto:?subject=${encodeURIComponent(`Larder meal plan${week ? ` — week of ${week}` : ''}`)}&body=${encodeURIComponent(emailBody)}`
    );
  }
  if (shareBtn) shareBtn.hidden = typeof navigator.share !== 'function';

  const sheet = inviteSheetEl();
  if (sheet) sheet.hidden = false;
}

function navigate(tab) {
  if (!TABS.includes(tab)) tab = 'plan';
  currentTab = tab;
  closeInviteSheet();
  closeRestockSheet();
  closeRecipeCamera();
  cancelRecipeScanAndClose();
  if (location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
  render();
}

function handleClick(e) {
  const cameraSheet = recipeCameraSheetEl();
  if (cameraSheet && !cameraSheet.hidden && e.target === cameraSheet) {
    closeRecipeCamera();
    return;
  }

  const recipeSheet = recipeSheetEl();
  if (recipeSheet && !recipeSheet.hidden && e.target === recipeSheet) {
    cancelRecipeScanAndClose();
    return;
  }

  const restockSheet = restockSheetEl();
  if (restockSheet && !restockSheet.hidden && e.target === restockSheet) {
    closeRestockSheet();
    return;
  }

  const sheet = inviteSheetEl();
  if (sheet && !sheet.hidden && e.target === sheet) {
    closeInviteSheet();
    return;
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'close-invite') {
    closeInviteSheet();
    return;
  }
  if (action === 'close-restock') {
    closeRestockSheet();
    return;
  }
  if (action === 'restock-no') {
    closeRestockSheet();
    return;
  }
  if (action === 'restock-yes') {
    restockStep = 'checklist';
    paintRestockSheet();
    return;
  }
  if (action === 'restock-confirm') {
    confirmRestockChecklist();
    return;
  }
  if (action === 'mark-made') {
    markDishMade(btn.dataset.id);
    return;
  }
  if (action === 'ing-add-shop') {
    const { recipe, ingredient } = findRecipeIngredient(btn.dataset.id, btn.dataset.idx);
    if (!recipe || !ingredient) return;
    let result = { added: false, alreadyPresent: false };
    LarderStore.update((s) => {
      result = addIngredientToShoppingList(s.shoppingList, ingredient, recipe.name);
      s.shoppingList = result.items;
    });
    showRecipeToast(result.alreadyPresent
      ? `${ingredient.name} is already on your shopping list.`
      : `Added ${ingredient.name} to your shopping list.`);
    return;
  }
  if (action === 'ing-add-pantry') {
    const { recipe, ingredient } = findRecipeIngredient(btn.dataset.id, btn.dataset.idx);
    if (!recipe || !ingredient) return;
    LarderStore.update((s) => {
      const result = addIngredientToPantry(s.pantry, ingredient, (prefix) => LarderStore.uid(prefix));
      s.pantry = result.pantry;
    });
    showRecipeToast(`Marked ${ingredient.name} as already in your pantry.`);
    return;
  }
  if (action === 'close-recipe-sheet') {
    cancelRecipeScanAndClose();
    return;
  }
  if (action === 'open-add-recipe') {
    openRecipeSheet();
    return;
  }
  if (action === 'scan-recipe-photo' || action === 'retry-recipe-scan' || action === 'take-recipe-photo') {
    startRecipePhotoPick();
    return;
  }
  if (action === 'upload-recipe-photo') {
    closeRecipeCamera();
    startRecipePhotoUpload();
    return;
  }
  if (action === 'use-device-camera') {
    startDeviceCameraFallback();
    return;
  }
  if (action === 'close-recipe-camera') {
    closeRecipeCamera();
    return;
  }
  if (action === 'snap-recipe-photo') {
    snapRecipePhoto();
    return;
  }
  if (action === 'invite-calendar') {
    openInviteSheet();
    return;
  }
  if (action === 'invite-sms' || action === 'invite-email') {
    // Native sms:/mailto: links handle the navigation; close the sheet after tap.
    setTimeout(closeInviteSheet, 50);
    return;
  }
  if (action === 'invite-download') {
    const st = LarderStore.getState();
    downloadWeekPlanIcs(st.mealPlan, st.recipes);
    return;
  }
  if (action === 'invite-share') {
    const st = LarderStore.getState();
    shareWeekPlan(st.mealPlan, st.recipes, appUrl());
    return;
  }

  if (action === 'toggle-favorite') {
    LarderStore.update((s) => {
      const r = (s.recipes || []).find((x) => x.id === btn.dataset.id);
      if (r) r.isFavorite = !(r.isFavorite === true);
    });
  } else if (action === 'recipes-view') {
    if (recipesView === 'kitchen') captureExpDraft();
    recipesView = ['saved', 'favorites', 'kitchen'].includes(btn.dataset.view) ? btn.dataset.view : 'saved';
    expNotice = '';
    render();
  } else if (action === 'exp-add-pantry') {
    captureExpDraft();
    const st = LarderStore.getState();
    const item = (st.pantry || []).find((x) => x.id === btn.dataset.id);
    if (!item) return;
    const idx = expDraft.ingredients.findIndex((i) => i.name.toLowerCase() === String(item.name).toLowerCase());
    if (idx >= 0) expDraft.ingredients.splice(idx, 1);
    else expDraft.ingredients.push({ name: item.name, qty: item.alwaysOnHand ? '' : (item.qty ?? ''), unit: item.alwaysOnHand ? '' : (item.unit || ''), category: item.category || 'pantry', fromPantry: true });
    render();
  } else if (action === 'exp-add-custom') {
    captureExpDraft();
    const nameEl = document.getElementById('exp-ing-name');
    const qtyEl = document.getElementById('exp-ing-qty');
    const unitEl = document.getElementById('exp-ing-unit');
    const name = ((nameEl && nameEl.value) || '').trim();
    if (!name) return;
    const rawQty = ((qtyEl && qtyEl.value) || '').trim();
    const qtyNum = parseFloat(rawQty);
    expDraft.ingredients.push({
      name,
      qty: rawQty === '' ? '' : (Number.isFinite(qtyNum) && String(qtyNum) === rawQty ? qtyNum : rawQty),
      unit: ((unitEl && unitEl.value) || '').trim(),
      category: 'pantry'
    });
    render();
  } else if (action === 'exp-remove-ing') {
    captureExpDraft();
    expDraft.ingredients.splice(Number(btn.dataset.idx), 1);
    render();
  } else if (action === 'exp-draft-rate') {
    captureExpDraft();
    expDraft.rating = expDraft.rating === btn.dataset.rating ? '' : btn.dataset.rating;
    render();
  } else if (action === 'exp-clear-draft') {
    resetExpDraft();
    expNotice = '';
    render();
  } else if (action === 'exp-save') {
    captureExpDraft();
    const name = (expDraft.name || '').trim();
    if (!name) {
      expNotice = 'Give your experiment a dish name first.';
      render();
      return;
    }
    const now = new Date().toISOString();
    const exp = {
      id: LarderStore.uid('exp'),
      name,
      ingredients: expDraft.ingredients.map((i) => ({ ...i })),
      notes: (expDraft.notes || '').trim(),
      rating: expDraft.rating || '',
      promoted: false,
      promotedRecipeId: null,
      createdAt: now,
      updatedAt: now
    };
    LarderStore.update((s) => {
      if (!Array.isArray(s.experiments)) s.experiments = [];
      s.experiments.push(exp);
    });
    resetExpDraft();
    expNotice = 'Saved experiment: ' + name + '.';
    render();
  } else if (action === 'exp-rate') {
    captureExpDraft();
    LarderStore.update((s) => {
      const x = (s.experiments || []).find((e) => e.id === btn.dataset.id);
      if (x) {
        x.rating = x.rating === btn.dataset.rating ? '' : btn.dataset.rating;
        x.updatedAt = new Date().toISOString();
      }
    });
  } else if (action === 'exp-promote') {
    captureExpDraft();
    let result = null;
    LarderStore.update((s) => {
      result = promoteExperimentToRecipe(s, btn.dataset.id);
    });
    expNotice = !result ? 'Could not find that experiment.'
      : (result.alreadyPromoted ? result.recipe.name + ' is already in your saved recipes.' : 'Promoted ' + result.recipe.name + ' to your saved recipes.');
    render();
  } else if (action === 'exp-delete') {
    captureExpDraft();
    if (!confirm('Delete this experiment?')) return;
    LarderStore.update((s) => {
      s.experiments = (s.experiments || []).filter((e) => e.id !== btn.dataset.id);
    });
  } else if (action === 'suggest-filter') {
    const f = btn.dataset.filter;
    suggestFilter = ['all', 'ready', 'missing12'].includes(f) ? f : 'all';
    render();
  } else if (action === 'suggest-add-plan') {
    const st = LarderStore.getState();
    const recipe = st.recipes.find((r) => r.id === btn.dataset.id);
    if (!recipe) return;
    const day = resolveSuggestDay(st);
    LarderStore.update((s) => {
      s.mealPlan.days[day] = s.mealPlan.days[day] || [];
      s.mealPlan.days[day].push(recipe.id);
    });
    suggestNotice = `Added ${recipe.name} to ${dayLabel(day)}.`;
    render();
  } else if (action === 'add-meal') {
    const day = btn.dataset.day;
    const sel = document.getElementById(`pick-${day}`);
    if (!sel || !sel.value) return;
    LarderStore.update((s) => {
      s.mealPlan.days[day] = s.mealPlan.days[day] || [];
      s.mealPlan.days[day].push(sel.value);
    });
  } else if (action === 'remove-meal') {
    const day = btn.dataset.day;
    const idx = Number(btn.dataset.idx);
    LarderStore.update((s) => {
      if (s.mealPlan.days[day]) s.mealPlan.days[day].splice(idx, 1);
    });
  } else if (action === 'sync-cart') {
    syncMissingToShoppingList();
    navigate('shop');
  } else if (action === 'create-recipe') {
    if (recipeScanBusy) return;
    const name = ((document.getElementById('rec-name') || {}).value || '').trim();
    const rawIngs = ((document.getElementById('rec-ings') || {}).value || '').trim();
    if (!name) {
      setRecipeFormError('Add a recipe name before saving.');
      return;
    }
    const servings = Math.max(1, Math.round(Number((document.getElementById('rec-servings') || {}).value) || 4));
    const prepMinutes = coercePrepMinutes((document.getElementById('rec-prep') || {}).value, 25);
    const cookRaw = ((document.getElementById('rec-cook') || {}).value || '').trim();
    const cookMinutes = cookRaw === '' ? null : Math.max(0, Math.round(Number(cookRaw) || 0));
    const ingredients = parseIngredientEditorText(rawIngs);
    const instructions = parseInstructionEditorText((document.getElementById('rec-steps') || {}).value || '');
    const notes = ((document.getElementById('rec-notes') || {}).value || '').trim();
    const tags = normalizeTagsFromEditor((document.getElementById('rec-tags') || {}).value || '');
    LarderStore.update((s) => {
      const recipe = {
        id: LarderStore.uid('rec'),
        name,
        servings,
        prepMinutes,
        notes,
        ingredients,
        instructions,
        tags,
        isStarter: false,
        isFavorite: false
      };
      if (cookMinutes) recipe.cookMinutes = cookMinutes;
      s.recipes.push(recipe);
    });
    closeRecipeSheet();
    showRecipeToast(`Saved ${name} to your Recipe Library.`);
  } else if (action === 'delete-recipe') {
    LarderStore.update((s) => {
      s.recipes = s.recipes.filter((r) => r.id !== btn.dataset.id);
    });
  } else if (action === 'add-pantry') {
    const qty = parseFloat(document.getElementById('pan-qty').value) || 1;
    const unit = (document.getElementById('pan-unit').value || 'each').trim();
    const name = (document.getElementById('pan-name').value || '').trim();
    if (!name) return;
    LarderStore.update((s) => {
      s.pantry.push({ id: LarderStore.uid('pan'), name, qty, unit, category: 'pantry', alwaysOnHand: false, inStock: true });
    });
  } else if (action === 'delete-pantry') {
    LarderStore.update((s) => {
      s.pantry = s.pantry.filter((p) => p.id !== btn.dataset.id);
    });
  } else if (action === 'add-shop') {
    captureShopAddDraft();
    const name = (shopAddDraft.name || '').trim();
    const category = shopAddDraft.category || document.getElementById('shop-cat')?.value || 'other';
    if (!name) return;
    shopAddDraft = { name: '', category };
    const nameEl = document.getElementById('shop-name');
    if (nameEl) nameEl.value = '';
    LarderStore.update((s) => {
      s.shoppingList.push(createShoppingItem({ name, qty: 1, unit: 'each', category, source: 'manual' }));
    });
  } else if (action === 'delete-shop') {
    LarderStore.update((s) => {
      s.shoppingList = s.shoppingList.filter((i) => i.id !== btn.dataset.id);
    });
  } else if (action === 'finish-trip') {
    LarderStore.update((s) => {
      const res = finishShoppingTrip(s.shoppingList, s.pantry, { moveToPantry: true });
      s.shoppingList = res.remainingList;
      s.pantry = res.updatedPantry;
    });
  } else if (action === 'mark-tax-verified') {
    LarderStore.update((s) => {
      s.settings = markTaxVerified(s.settings);
    });
  } else if (action === 'check-location-tax') {
    startLocationTaxCheck();
  } else if (action === 'save-settings') {
    const taxRatePercent = sanitizeTaxRatePercent(document.getElementById('set-tax').value);
    const zipOrLabel = (document.getElementById('set-zip').value || '').trim();
    const categoryTaxable = {};
    document.querySelectorAll('.tax-cat-box').forEach((cb) => {
      categoryTaxable[cb.dataset.cat] = cb.checked;
    });
    LarderStore.update((s) => {
      const next = markTaxVerified({
        ...s.settings,
        taxRatePercent,
        zipOrLabel,
        categoryTaxable
      });
      delete next.partnerName;
      delete next.taxLookupEndpoint;
      s.settings = next;
    });
  } else if (action === 'export-json') {
    const blob = new Blob([LarderStore.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'larder-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (action === 'reset-app') {
    if (confirm('Clear all recipes, pantry items, shopping list, and meal plan?')) {
      LarderStore.reset();
    }
  }
}

function handleChange(e) {
  const el = e.target;
  if (shopRenderLock || (el && el.isConnected === false)) return;
  const action = el.dataset && el.dataset.action;
  if (!action) return;

  if (action === 'exp-notes') {
    // Save notes while cooking without re-rendering, so typing isn't interrupted.
    captureExpDraft();
    const st = LarderStore.getState();
    const x = (st.experiments || []).find((e) => e.id === el.dataset.id);
    if (x) {
      LarderStore.update((s) => {
        const t = (s.experiments || []).find((e) => e.id === el.dataset.id);
        if (t) {
          t.notes = el.value;
          t.updatedAt = new Date().toISOString();
        }
      });
    }
  } else if (action === 'suggest-day') {
    suggestDay = el.value || 'first-open';
    suggestNotice = '';
    render();
  } else if (action === 'toggle-pantry') {
    LarderStore.update((s) => {
      const item = s.pantry.find((p) => p.id === el.dataset.id);
      if (item) item.inStock = el.checked;
    });
  } else if (action === 'toggle-cart') {
    LarderStore.update((s) => {
      const item = s.shoppingList.find((i) => i.id === el.dataset.id);
      if (item) item.inCart = el.checked;
    });
  } else if (action === 'price-cart') {
    commitPriceEdit(el);
  } else if (action === 'qty-cart') {
    applyCartQty(el, { commit: true });
  }
}

function handleInput(e) {
  const el = e.target;
  if (!el) return;
  if (el.id === 'shop-name' || el.id === 'shop-cat') {
    captureShopAddDraft();
    return;
  }
  if (isPriceInput(el)) {
    handlePriceInputFallback(el);
    return;
  }
  if (el.dataset && el.dataset.action === 'qty-cart') {
    applyCartQty(el);
  }
}

function handleFocusIn(e) {
  const el = e.target;
  if (isPriceInput(el)) beginPriceEdit(el);
}

function handleFocusOut(e) {
  const el = e.target;
  if (shopRenderLock || (el && el.isConnected === false)) return;
  if (isPriceInput(el)) commitPriceEdit(el);
  else if (el && el.dataset && el.dataset.action === 'qty-cart') applyCartQty(el, { commit: true });
}

function handleShopKeyDown(e) {
  const el = e.target;
  if (!el) return;
  if (e.key === 'Enter' && (isPriceInput(el) || (el.dataset && el.dataset.action === 'qty-cart') || el.id === 'shop-name')) {
    e.preventDefault();
    el.blur();
    if (el.id === 'shop-name') {
      const addBtn = document.querySelector('[data-action="add-shop"]');
      if (addBtn) addBtn.click();
    }
  }
}

function bootstrap() {
  const iconMap = {
    plan: Icons.plan(20),
    recipes: Icons.recipes(20),
    pantry: Icons.pantry(20),
    shop: Icons.shop(20),
    settings: Icons.settings(20)
  };
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const iconSlot = btn.querySelector('.nav-icon');
    if (iconSlot && iconMap[btn.dataset.tab]) iconSlot.innerHTML = iconMap[btn.dataset.tab];
    btn.addEventListener('click', () => navigate(btn.dataset.tab));
  });

  const view = document.getElementById('app-view');
  view.addEventListener('click', handleClick);
  view.addEventListener('change', handleChange);
  view.addEventListener('input', handleInput);
  view.addEventListener('focusin', handleFocusIn);
  view.addEventListener('focusout', handleFocusOut);
  view.addEventListener('beforeinput', handlePriceBeforeInput);
  view.addEventListener('keydown', handleShopKeyDown);

  fillInviteIcons();
  const sheet = inviteSheetEl();
  if (sheet) sheet.addEventListener('click', handleClick);
  const restockSheet = restockSheetEl();
  if (restockSheet) restockSheet.addEventListener('click', handleClick);
  const recipeSheet = recipeSheetEl();
  if (recipeSheet) recipeSheet.addEventListener('click', handleClick);
  const scanBtn = document.getElementById('recipe-sheet-scan-btn');
  if (scanBtn) scanBtn.innerHTML = `${Icons.camera(15)} Take Photo`;
  const cameraSheet = recipeCameraSheetEl();
  if (cameraSheet) cameraSheet.addEventListener('click', handleClick);
  const photoInput = recipePhotoInput();
  if (photoInput) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      handleRecipePhotoSelected(file);
    });
  }
  const cameraFallback = recipeCameraFallbackInput();
  if (cameraFallback) {
    cameraFallback.addEventListener('change', () => {
      const file = cameraFallback.files && cameraFallback.files[0];
      closeRecipeCamera();
      handleRecipePhotoSelected(file);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeInviteSheet();
      if (restockSheetIsOpen()) {
        closeRestockSheet();
        return;
      }
      if (recipeCameraIsOpen()) {
        closeRecipeCamera();
        return;
      }
      cancelRecipeScanAndClose();
    }
  });

  LarderStore.subscribe(render);

  navigate((location.hash || '#plan').replace('#', ''));
  initLocationTaxFlow();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);

// Keep the Test Kitchen draft text in memory while typing (no re-render).
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id === 'exp-name') expDraft.name = t.value;
  else if (t.id === 'exp-notes') expDraft.notes = t.value;
});
