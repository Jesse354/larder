// Client-side recipe photo capture: compress, then parse via the background Worker.

import {
  coercePrepMinutes,
  formatIngredientLines,
  formatInstructionLines,
  normalizeParsedRecipe,
  validateImageDataUrl
} from './recipeParse.js';

export const RECIPE_PARSE_ENDPOINT = 'https://larder.curtis-jesse22.workers.dev/parse-recipe';
export const MAX_IMAGE_SIDE = 1400;
export const JPEG_QUALITY = 0.82;
export const MIN_IMAGE_PIXELS = 512;
export const RECIPE_PARSE_TIMEOUT_MS = 30000;

let activeScanController = null;

export function abortRecipeScan() {
  if (activeScanController) {
    activeScanController.abort();
    activeScanController = null;
  }
}

export function recipeScanErrorMessage(err) {
  if (!err) return 'Could not scan that recipe photo. Try a clearer picture, or add the recipe by hand.';
  if (err.name === 'AbortError' || err.code === 'SCAN_TIMEOUT') {
    return err.code === 'SCAN_CANCELED'
      ? 'Scan canceled.'
      : 'Recipe scan timed out. Check your connection and try again.';
  }
  return err.message ? String(err.message) : 'Could not scan that recipe photo. Try a clearer picture, or add the recipe by hand.';
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not open that photo. Try a JPEG, PNG, or WebP image.'));
    };
    img.src = url;
  });
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) {
      try {
        return await createImageBitmap(file);
      } catch (_) {}
    }
  }
  return loadImageElement(file);
}

export async function compressRecipeImage(file, { maxSide = MAX_IMAGE_SIDE, quality = JPEG_QUALITY } = {}) {
  if (!file) throw new Error('Choose a recipe photo first.');
  const type = String(file.type || '');
  if (type && !type.startsWith('image/')) {
    throw new Error('Please choose a photo of the recipe.');
  }

  let source;
  try {
    source = await decodeImage(file);
  } catch (err) {
    throw new Error((err && err.message) || 'Could not open that photo. Try a JPEG, PNG, or WebP image.');
  }
  const width = source.width || source.naturalWidth;
  const height = source.height || source.naturalHeight;
  if (!width || !height) {
    throw new Error('Could not read that photo. Try another picture.');
  }
  if (width * height < MIN_IMAGE_PIXELS) {
    if (typeof source.close === 'function') source.close();
    throw new Error('That photo is too small to read. Move closer and fill the frame with the recipe.');
  }

  const longest = Math.max(width, height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare that photo for scanning.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (typeof source.close === 'function') source.close();

  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (dataUrl.length > 1_800_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  }
  const checked = validateImageDataUrl(dataUrl);
  if (!checked.ok) throw new Error(checked.error);
  return checked.dataUrl;
}

export async function parseRecipePhoto(imageDataUrl) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You appear to be offline. Connect to scan a recipe photo, or add the recipe by hand.');
  }

  const checked = validateImageDataUrl(imageDataUrl);
  if (!checked.ok) throw new Error(checked.error);

  abortRecipeScan();
  const controller = new AbortController();
  activeScanController = controller;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, RECIPE_PARSE_TIMEOUT_MS);

  let resp;
  try {
    resp = await fetch(RECIPE_PARSE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: checked.dataUrl }),
      signal: controller.signal
    });
  } catch (err) {
    if ((err && err.name === 'AbortError') || timedOut) {
      const timeoutErr = new Error(timedOut
        ? 'Recipe scan timed out. Check your connection and try again.'
        : 'Scan canceled.');
      timeoutErr.name = 'AbortError';
      timeoutErr.code = timedOut ? 'SCAN_TIMEOUT' : 'SCAN_CANCELED';
      throw timeoutErr;
    }
    throw new Error('Could not scan that recipe photo right now. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
    if (activeScanController === controller) activeScanController = null;
  }

  let data = null;
  try {
    data = await resp.json();
  } catch (_) {
    data = null;
  }

  if (!resp.ok) {
    const message = data && (data.error || data.detail);
    throw new Error(message ? String(message) : 'Could not scan that recipe photo right now.');
  }

  const normalized = normalizeParsedRecipe(data && data.recipe ? data.recipe : data);
  if (!normalized.ok) throw new Error(normalized.error);
  return normalized.recipe;
}

export function normalizeRecipeForEditor(recipe) {
  const normalized = normalizeParsedRecipe(recipe);
  return normalized.ok ? normalized.recipe : recipe;
}

export function recipeToEditorFields(recipe) {
  const next = normalizeRecipeForEditor(recipe || {}) || {};
  return {
    name: next.name || '',
    servings: next.servings || 4,
    prepMinutes: coercePrepMinutes(next.prepMinutes, 25),
    cookMinutes: next.cookMinutes || '',
    ingredients: formatIngredientLines(next.ingredients),
    instructions: formatInstructionLines(next.instructions),
    notes: next.notes || '',
    tags: Array.isArray(next.tags) ? next.tags.join(', ') : (next.tags || '')
  };
}
