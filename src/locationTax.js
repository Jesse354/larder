// Larder — location permission, reverse geocode, and sales-tax lookup flow.

import { LarderStore } from './store.js';
import { markTaxVerified, sanitizeTaxRatePercent } from './cartTax.js';

const GEO_TIMEOUT_MS = 8000;
const GROCERY_AISLES = ['produce', 'dairy', 'meat', 'pantry', 'frozen', 'bakery'];
const ALWAYS_TAXABLE_AISLES = ['household', 'other'];
const LOCATION_CHANGED_PROMPT = 'It looks like your location has changed. Would you like to update your location?';

let sheetEl = null;
let toastEl = null;
let toastTimer = 0;
let flowBusy = false;
let pendingLocation = null;

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizePlace(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[.]/g, '')
    .replace(/\s+/g, ' ');
}

function locationKey(loc) {
  if (!loc) return '';
  return `${normalizePlace(loc.city)}|${normalizePlace(loc.state)}`;
}

function locationsDiffer(a, b) {
  return Boolean(locationKey(a) && locationKey(b) && locationKey(a) !== locationKey(b));
}

function locationLabel(loc) {
  if (!loc) return '';
  const city = String(loc.city || '').trim();
  const state = String(loc.state || '').trim();
  if (city && state) return `${city}, ${state}`;
  return city || state || String(loc.label || '').trim();
}

function makeSavedLocation(loc) {
  const city = String(loc.city || '').trim();
  const state = String(loc.state || '').trim();
  const postalCode = String(loc.postalCode || '').trim();
  return {
    city,
    state,
    postalCode,
    label: locationLabel({ city, state })
  };
}

function applyGroceryTaxable(categoryTaxable, groceryTaxable) {
  const next = { ...(categoryTaxable || {}) };
  const groceryOn = Boolean(groceryTaxable);
  for (const id of GROCERY_AISLES) next[id] = groceryOn;
  for (const id of ALWAYS_TAXABLE_AISLES) next[id] = true;
  return next;
}

function ensureUi() {
  if (!sheetEl) {
    sheetEl = document.createElement('div');
    sheetEl.id = 'location-tax-sheet';
    sheetEl.className = 'sheet-backdrop location-tax-sheet';
    sheetEl.hidden = true;
    sheetEl.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="location-tax-title">
      <div id="location-tax-body"></div>
    </div>`;
    document.body.appendChild(sheetEl);
    sheetEl.addEventListener('click', onSheetClick);
  }
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'tax-toast';
    toastEl.className = 'tax-toast';
    toastEl.hidden = true;
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
  }
}

function showToast(message) {
  ensureUi();
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 4200);
}

function closeSheet() {
  if (sheetEl) sheetEl.hidden = true;
  pendingLocation = null;
}

function openSheet(html) {
  ensureUi();
  const body = sheetEl.querySelector('#location-tax-body');
  if (body) body.innerHTML = html;
  sheetEl.hidden = false;
}

function actionButtons(buttons) {
  return `<div class="location-tax-actions">${buttons.map((b) =>
    `<button type="button" class="btn${b.ghost ? ' ghost' : ''}${b.accent ? ' accent' : ''}" data-location-action="${esc(b.action)}">${esc(b.label)}</button>`
  ).join('')}</div>`;
}

function showFirstLaunchPrompt() {
  openSheet(`
    <h2 id="location-tax-title">Local sales tax</h2>
    <p>Allow location access so Larder can automatically look up your local sales tax rate. Location is used only to find your city and tax rate.</p>
    ${actionButtons([
      { action: 'allow-location', label: 'Allow Location', accent: true },
      { action: 'enter-city', label: 'Enter City Manually' },
      { action: 'not-now', label: 'Not Now', ghost: true }
    ])}
  `);
}

function showLocationChangedPrompt() {
  openSheet(`
    <h2 id="location-tax-title">Location update</h2>
    <p id="location-changed-prompt">${esc(LOCATION_CHANGED_PROMPT)}</p>
    ${actionButtons([
      { action: 'update-location', label: 'Yes, Update', accent: true },
      { action: 'keep-location', label: 'No, Keep Current', ghost: true }
    ])}
  `);
}

function showConfirmLocation(loc) {
  pendingLocation = loc;
  const city = esc(loc.city);
  const state = esc(loc.state);
  openSheet(`
    <h2 id="location-tax-title">Confirm location</h2>
    <p id="location-confirm-prompt">We found your location as <strong>${city}, ${state}</strong>. Is that correct?</p>
    ${actionButtons([
      { action: 'confirm-location', label: "Yes, That's Right", accent: true },
      { action: 'reject-location', label: 'No, Enter My City', ghost: true }
    ])}
  `);
}

function showManualCityForm(prefill = {}) {
  const city = esc(prefill.city || '');
  const state = esc(prefill.state || '');
  openSheet(`
    <h2 id="location-tax-title">Enter your city</h2>
    <p class="muted">Larder will look up the sales tax rate for this city and state.</p>
    <label for="location-city">City</label>
    <input id="location-city" name="city" autocomplete="address-level2" placeholder="e.g., Boise" value="${city}"/>
    <label for="location-state">State</label>
    <input id="location-state" name="state" autocomplete="address-level1" placeholder="e.g., Idaho" value="${state}"/>
    <p id="location-form-error" class="location-form-error" hidden></p>
    ${actionButtons([
      { action: 'submit-city', label: 'Look Up Tax Rate', accent: true },
      { action: 'cancel-city', label: 'Cancel', ghost: true }
    ])}
  `);
  const cityInput = document.getElementById('location-city');
  if (cityInput) cityInput.focus();
}

function showBusy(message) {
  openSheet(`
    <h2 id="location-tax-title">Looking up tax rate</h2>
    <p class="muted">${esc(message)}</p>
  `);
}

function showMissingWorker(loc) {
  pendingLocation = loc;
  openSheet(`
    <h2 id="location-tax-title">Tax lookup not configured</h2>
    <p>Saved <strong>${esc(locationLabel(loc))}</strong>. The xAI Grok tax worker URL hasn't been added in Settings yet, so Larder cannot look up the rate automatically.</p>
    <p class="muted">Paste your deployed Cloudflare Worker URL in Settings, or enter your sales tax rate manually.</p>
    <label for="location-manual-rate">Sales Tax Rate (%)</label>
    <input id="location-manual-rate" type="number" inputmode="decimal" step="0.01" min="0" max="25" value="${esc(Number(LarderStore.getState().settings.taxRatePercent ?? 6).toFixed(2))}"/>
    ${actionButtons([
      { action: 'save-manual-rate', label: 'Save Rate', accent: true },
      { action: 'keep-manual-rate', label: 'Keep Current Rate', ghost: true }
    ])}
  `);
}

function showLookupError(message, loc) {
  pendingLocation = loc;
  openSheet(`
    <h2 id="location-tax-title">Could not look up tax rate</h2>
    <p>${esc(message)}</p>
    <p class="muted">You can enter the city again or set the rate manually in Settings.</p>
    ${actionButtons([
      { action: 'enter-city', label: 'Enter City Manually', accent: true },
      { action: 'cancel-city', label: 'Close', ghost: true }
    ])}
  `);
}

function markPermissionAsked(optOut) {
  LarderStore.update((s) => {
    s.settings.locationPermissionAsked = true;
    if (optOut) s.settings.locationOptOut = true;
  });
}

function saveConfirmedLocation(loc) {
  const saved = makeSavedLocation(loc);
  LarderStore.update((s) => {
    s.settings.savedLocation = saved;
    s.settings.locationPermissionAsked = true;
    s.settings.locationOptOut = false;
    if (saved.postalCode) s.settings.zipOrLabel = saved.postalCode;
    else if (saved.label) s.settings.zipOrLabel = saved.label;
  });
  return saved;
}

function getCurrentPosition(timeoutMs = GEO_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
      reject(new Error('Geolocation is not available'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      (err) => reject(err || new Error('Geolocation failed')),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 }
    );
  });
}

async function reverseGeocode(lat, lon) {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Reverse geocode failed');
  const data = await resp.json();
  const city = String(data.city || data.locality || '').trim();
  const state = String(data.principalSubdivision || '').trim();
  const postalCode = String(data.postcode || '').trim();
  if (!city || !state) throw new Error('Could not determine city and state');
  return makeSavedLocation({ city, state, postalCode });
}

async function detectLocationFromGps({ silent } = {}) {
  if (!navigator.onLine) {
    if (silent) return null;
    throw new Error('You appear to be offline. Enter your city manually or try again later.');
  }
  const pos = await getCurrentPosition(GEO_TIMEOUT_MS);
  const lat = pos && pos.coords && pos.coords.latitude;
  const lon = pos && pos.coords && pos.coords.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Could not read GPS coordinates');
  }
  return reverseGeocode(lat, lon);
}

async function lookupTaxRate(loc) {
  const endpoint = String(LarderStore.getState().settings.taxLookupEndpoint || '').trim();
  if (!endpoint) {
    saveConfirmedLocation(loc);
    showMissingWorker(loc);
    return { skipped: true };
  }

  showBusy(`Looking up the sales tax rate for ${locationLabel(loc)}…`);
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      city: loc.city,
      state: loc.state,
      postalCode: loc.postalCode || ''
    })
  });

  let data = null;
  try {
    data = await resp.json();
  } catch (_) {
    data = null;
  }

  if (!resp.ok || !data || typeof data !== 'object') {
    const errMsg = (data && (data.error || data.message)) || `Tax lookup failed (${resp.status})`;
    throw new Error(errMsg);
  }

  const taxRatePercent = sanitizeTaxRatePercent(data.taxRatePercent);
  if (!Number.isFinite(Number(data.taxRatePercent))) {
    throw new Error('Tax lookup returned an invalid rate');
  }

  const saved = saveConfirmedLocation({
    city: data.city || loc.city,
    state: data.state || loc.state,
    postalCode: loc.postalCode || ''
  });

  LarderStore.update((s) => {
    s.settings.taxRatePercent = taxRatePercent;
    s.settings.categoryTaxable = applyGroceryTaxable(s.settings.categoryTaxable, data.groceryTaxable);
    s.settings = markTaxVerified(s.settings);
    s.settings.savedLocation = saved;
  });

  closeSheet();
  const groceryNote = data.groceryTaxable ? 'groceries taxable' : 'groceries exempt';
  const extra = data.note ? ` ${data.note}` : '';
  showToast(`Applied ${taxRatePercent}% sales tax for ${locationLabel(saved)} (${groceryNote}).${extra}`);
  return { taxRatePercent, saved };
}

async function confirmThenLookup(loc) {
  if (!loc || !loc.city || !loc.state) {
    showManualCityForm(loc || {});
    return;
  }
  showConfirmLocation(loc);
}

async function runGpsThenConfirm({ silent } = {}) {
  try {
    if (!silent) showBusy('Finding your city…');
    const loc = await detectLocationFromGps({ silent });
    if (!loc) return;
    await confirmThenLookup(loc);
  } catch (err) {
    if (silent) return;
    showManualCityForm();
    const errorEl = document.getElementById('location-form-error');
    if (errorEl) {
      errorEl.hidden = false;
      errorEl.textContent = (err && err.message) || 'Could not detect your location. Enter your city and state.';
    }
  }
}

async function onSheetClick(e) {
  const btn = e.target.closest('[data-location-action]');
  if (!btn) {
    if (e.target === sheetEl) {
      // Keep the first-launch prompt until the user chooses an option.
    }
    return;
  }
  const action = btn.getAttribute('data-location-action');

  if (action === 'allow-location') {
    markPermissionAsked(false);
    await runGpsThenConfirm({ silent: false });
    return;
  }
  if (action === 'enter-city') {
    markPermissionAsked(false);
    showManualCityForm(LarderStore.getState().settings.savedLocation || {});
    return;
  }
  if (action === 'not-now') {
    markPermissionAsked(true);
    closeSheet();
    return;
  }
  if (action === 'update-location') {
    if (pendingLocation) showConfirmLocation(pendingLocation);
    else await runGpsThenConfirm({ silent: false });
    return;
  }
  if (action === 'keep-location') {
    closeSheet();
    return;
  }
  if (action === 'confirm-location') {
    const loc = pendingLocation;
    if (!loc) return;
    try {
      await lookupTaxRate(loc);
    } catch (err) {
      showLookupError((err && err.message) || 'Tax lookup failed', loc);
    }
    return;
  }
  if (action === 'reject-location') {
    showManualCityForm(pendingLocation || {});
    return;
  }
  if (action === 'submit-city') {
    const city = ((document.getElementById('location-city') || {}).value || '').trim();
    const state = ((document.getElementById('location-state') || {}).value || '').trim();
    const errorEl = document.getElementById('location-form-error');
    if (!city || !state) {
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = 'Enter both a city and a state.';
      }
      return;
    }
    const loc = makeSavedLocation({ city, state, postalCode: '' });
    try {
      await lookupTaxRate(loc);
    } catch (err) {
      showLookupError((err && err.message) || 'Tax lookup failed', loc);
    }
    return;
  }
  if (action === 'cancel-city') {
    closeSheet();
    return;
  }
  if (action === 'save-manual-rate') {
    const rateEl = document.getElementById('location-manual-rate');
    const taxRatePercent = sanitizeTaxRatePercent(rateEl ? rateEl.value : LarderStore.getState().settings.taxRatePercent);
    LarderStore.update((s) => {
      s.settings.taxRatePercent = taxRatePercent;
      s.settings = markTaxVerified(s.settings);
    });
    closeSheet();
    showToast(`Saved ${taxRatePercent}% sales tax. Add the tax worker URL in Settings to look up rates automatically.`);
    return;
  }
  if (action === 'keep-manual-rate') {
    closeSheet();
    showToast('Location saved. You can enter the tax rate manually in Settings.');
  }
}

export function renderSavedLocationSummary(settings) {
  const loc = settings && settings.savedLocation;
  if (loc && (loc.label || loc.city)) return locationLabel(loc);
  return 'No location saved yet';
}

export async function startLocationTaxCheck() {
  if (flowBusy) return;
  flowBusy = true;
  try {
    LarderStore.update((s) => {
      s.settings.locationPermissionAsked = true;
      s.settings.locationOptOut = false;
    });
    if (navigator.geolocation) {
      await runGpsThenConfirm({ silent: false });
    } else {
      showManualCityForm(LarderStore.getState().settings.savedLocation || {});
    }
  } finally {
    flowBusy = false;
  }
}

export async function initLocationTaxFlow() {
  ensureUi();
  const settings = LarderStore.getState().settings || {};
  const saved = settings.savedLocation;
  const asked = settings.locationPermissionAsked === true;
  const optedOut = settings.locationOptOut === true;

  if (!asked && !saved) {
    showFirstLaunchPrompt();
    return;
  }

  if (!saved || optedOut) return;
  if (!navigator.geolocation) return;
  if (!navigator.onLine) return;

  try {
    const detected = await detectLocationFromGps({ silent: true });
    if (!detected) return;
    if (locationsDiffer(saved, detected)) {
      pendingLocation = detected;
      showLocationChangedPrompt();
    }
  } catch (_) {
    // Offline, denied, or timed out: keep the app fully usable.
  }
}

export { LOCATION_CHANGED_PROMPT, locationLabel, locationsDiffer };
