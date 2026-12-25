// Shared recipe-photo parse, validation, and normalization for Larder.
// Used by the Cloudflare Worker, the PWA, and unit tests.

import { normalizeUnit as normalizeLarderUnit, roundClean } from './units.js';

export const MAX_IMAGE_DATA_URL_CHARS = 5_500_000;
export const MAX_IMAGE_BYTES = 4_000_000;
export const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
export const RECIPE_CATEGORY_IDS = new Set([
  'produce', 'meat', 'dairy', 'bakery', 'pantry', 'frozen', 'household', 'other'
]);

const UNICODE_FRACTIONS = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875
};

const UNIT_WORDS = new Set([
  'tsp', 'teaspoon', 'teaspoons', 'tbsp', 'tablespoon', 'tablespoons', 'tbs', 't',
  'cup', 'cups', 'c', 'pt', 'pint', 'pints', 'qt', 'quart', 'quarts',
  'gal', 'gallon', 'gallons', 'ml', 'milliliter', 'milliliters', 'l', 'liter', 'liters',
  'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds', 'g', 'gram', 'grams',
  'kg', 'kilogram', 'kilograms', 'fl', 'floz',
  'each', 'ea', 'whole', 'item', 'items', 'clove', 'cloves', 'can', 'cans', 'jar', 'jars',
  'box', 'boxes', 'bag', 'bags', 'pkg', 'pack', 'packs', 'package', 'packages',
  'bunch', 'bunches', 'head', 'heads', 'slice', 'slices', 'stalk', 'stalks',
  'sprig', 'sprigs', 'bottle', 'bottles', 'loaf', 'loaves', 'dozen',
  'pinch', 'dash', 'stick', 'sticks'
]);

const PACKAGE_UNITS = new Set([
  'can', 'cans', 'jar', 'jars', 'box', 'boxes', 'bag', 'bags',
  'pkg', 'pack', 'packs', 'package', 'packages', 'bottle', 'bottles'
]);

const SIZE_UNITS = new Set([
  'oz', 'ounce', 'ounces', 'fl', 'floz', 'lb', 'lbs', 'g', 'gram', 'grams',
  'kg', 'ml', 'l', 'liter', 'liters'
]);

function cleanText(value, maxLen = 240) {
  return String(value == null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanUnitToken(value) {
  return String(value || '').trim().toLowerCase().replace(/\./g, '');
}

export function displayUnit(unit) {
  const normalized = normalizeLarderUnit(unit);
  return normalized === 'fl_oz' ? 'fl oz' : normalized;
}

export function parseQuantity(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? roundClean(raw) : null;
  }
  let text = String(raw == null ? '' : raw).trim();
  if (!text) return null;

  for (const [glyph, amount] of Object.entries(UNICODE_FRACTIONS)) {
    if (text === glyph || text.includes(glyph)) {
      const wholeMatch = text.match(/^(\d+)\s*/);
      const whole = wholeMatch && text !== glyph ? Number(wholeMatch[1]) : 0;
      const onlyGlyph = text.replace(/^\d+\s*/, '') === glyph || text === glyph;
      if (onlyGlyph || text.includes(glyph)) return roundClean(whole + amount);
    }
  }

  text = text.replace(/,/g, '').replace(/-/g, ' ');
  const mixed = text.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const denom = Number(mixed[3]);
    if (denom) return roundClean(Number(mixed[1]) + Number(mixed[2]) / denom);
  }
  const fraction = text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const denom = Number(fraction[2]);
    if (denom) return roundClean(Number(fraction[1]) / denom);
  }
  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric > 0) return roundClean(numeric);
  return null;
}

function consumeLeadingQuantity(tokens) {
  if (!tokens.length) return { qty: null, rest: tokens };
  if (tokens.length >= 2 && parseQuantity(`${tokens[0]} ${tokens[1]}`) != null && /\//.test(tokens[1])) {
    return { qty: parseQuantity(`${tokens[0]} ${tokens[1]}`), rest: tokens.slice(2) };
  }
  if (tokens.length >= 2 && UNICODE_FRACTIONS[tokens[1]] && /^\d+$/.test(tokens[0])) {
    return { qty: roundClean(Number(tokens[0]) + UNICODE_FRACTIONS[tokens[1]]), rest: tokens.slice(2) };
  }
  const first = parseQuantity(tokens[0]);
  if (first != null) return { qty: first, rest: tokens.slice(1) };
  return { qty: null, rest: tokens };
}

function looksLikeSizePhrase(text) {
  return /\d/.test(text) && /(oz|ounce|lb|pound|g|gram|kg|ml|liter|cups?|tbsp|tsp|fl)/i.test(text);
}

function stripParentheticalSizes(text) {
  return String(text || '')
    .replace(/\(([^)]*)\)/g, (full, inner) => (looksLikeSizePhrase(inner) ? ' ' : full))
    .replace(/\s+/g, ' ')
    .trim();
}

function readUnit(tokens) {
  if (!tokens.length) return { unit: '', rest: tokens };
  const first = cleanUnitToken(tokens[0]);
  const second = cleanUnitToken(tokens[1] || '');
  if ((first === 'fl' && (second === 'oz' || second === 'ounce' || second === 'ounces')) || first === 'floz') {
    return { unit: 'fl oz', rest: tokens.slice(first === 'floz' ? 1 : 2) };
  }
  if (first === 'fluid' && (second === 'ounce' || second === 'ounces' || second === 'oz')) {
    return { unit: 'fl oz', rest: tokens.slice(2) };
  }
  if (UNIT_WORDS.has(first)) return { unit: first, rest: tokens.slice(1) };
  return { unit: '', rest: tokens };
}

function applyPackageSizePattern(qty, unit, rest) {
  const nextUnit = readUnit(rest);
  const nextIsPackage = PACKAGE_UNITS.has(cleanUnitToken(nextUnit.unit));
  const currentIsSize = SIZE_UNITS.has(cleanUnitToken(unit)) || unit === 'fl oz';
  if (currentIsSize && nextIsPackage) {
    return {
      qty: qty != null && qty > 0 && qty < 12 && Number.isInteger(qty) ? qty : 1,
      unit: nextUnit.unit,
      rest: nextUnit.rest
    };
  }
  return { qty, unit, rest };
}

export function normalizeScannedIngredient(raw) {
  if (raw == null) return null;

  let category = 'pantry';
  let qty = null;
  let unit = '';
  let name = '';
  let sourceText = '';

  if (typeof raw === 'string') {
    sourceText = raw;
  } else if (typeof raw === 'object') {
    category = raw.category || raw.aisle || 'pantry';
    qty = raw.qty ?? raw.quantity ?? raw.amount ?? null;
    unit = raw.unit || raw.units || '';
    name = raw.name || raw.ingredient || raw.item || raw.title || '';
    const qtyText = String(qty == null ? '' : qty);
    const unitText = String(unit || '');
    if (/[a-zA-Z(]/.test(qtyText) || /\(/.test(unitText) || /\(/.test(String(name))) {
      sourceText = [qtyText, unitText, name].filter(Boolean).join(' ');
    }
  } else {
    return null;
  }

  if (sourceText) {
    const parsed = parseIngredientLine(sourceText);
    if (!parsed) return null;
    parsed.category = normalizeCategory(category);
    return parsed;
  }

  name = stripParentheticalSizes(cleanText(name, 160));
  unit = stripParentheticalSizes(cleanText(unit, 48));
  if (!name) return null;

  const unitTokens = unit.split(/\s+/).filter(Boolean);
  const unitRead = readUnit(unitTokens);
  const packaged = applyPackageSizePattern(parseQuantity(qty), unitRead.unit || unit, unitRead.rest);
  const parsedQty = packaged.qty == null ? 1 : packaged.qty;
  const parsedUnit = displayUnit(packaged.unit || unit || 'each');

  return {
    name,
    qty: parsedQty,
    unit: parsedUnit || 'each',
    category: normalizeCategory(category)
  };
}

export function parseModelJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(unfenced);
  } catch (_) {}
  const match = unfenced.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch (_) {
    return null;
  }
}

export function extractChatText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (Array.isArray(content)) {
    const parts = content.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      if (part && typeof part.output_text === 'string') return part.output_text;
      return '';
    }).filter(Boolean);
    if (parts.length) return parts.join('\n');
  }
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text;
  }
  return '';
}

function estimateBase64Bytes(b64) {
  const cleaned = String(b64 || '').replace(/\s+/g, '');
  if (!cleaned) return 0;
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

export function validateImageDataUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return { ok: false, error: 'Send a recipe photo as { imageDataUrl } with a JPEG, PNG, or WebP data URL.' };
  }
  if (raw.length > MAX_IMAGE_DATA_URL_CHARS) {
    return { ok: false, error: 'That photo is too large. Try a closer crop or a smaller picture.' };
  }
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { ok: false, error: 'Recipe photos must be a JPEG, PNG, or WebP data URL.' };
  }
  const mime = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    return { ok: false, error: 'Recipe photos must be JPEG, PNG, or WebP.' };
  }
  const bytes = estimateBase64Bytes(match[2]);
  if (bytes < 32) {
    return { ok: false, error: 'That photo looks empty or unreadable. Try another picture.' };
  }
  if (bytes > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'That photo is too large. Try a closer crop or a smaller picture.' };
  }
  return {
    ok: true,
    mime: mime === 'image/jpg' ? 'image/jpeg' : mime,
    dataUrl: `data:${mime === 'image/jpg' ? 'image/jpeg' : mime};base64,${match[2].replace(/\s+/g, '')}`,
    bytes
  };
}

function normalizeCategory(value) {
  const id = cleanText(value, 40).toLowerCase();
  if (RECIPE_CATEGORY_IDS.has(id)) return id;
  if (id.includes('produce') || id.includes('vegetable') || id.includes('fruit')) return 'produce';
  if (id.includes('meat') || id.includes('poultry') || id.includes('seafood') || id.includes('fish')) return 'meat';
  if (id.includes('dairy') || id.includes('egg') || id.includes('cheese') || id.includes('milk')) return 'dairy';
  if (id.includes('bakery') || id.includes('bread')) return 'bakery';
  if (id.includes('frozen')) return 'frozen';
  if (id.includes('house')) return 'household';
  return 'pantry';
}

export function parseIngredientLine(line) {
  const raw = stripParentheticalSizes(cleanText(line, 220));
  if (!raw) return null;

  let tokens = raw.split(/\s+/).filter(Boolean);
  const leading = consumeLeadingQuantity(tokens);
  let qty = leading.qty;
  tokens = leading.rest;

  // "14.5-oz can tomatoes" becomes tokens like ["14.5-oz", "can", ...]
  if (qty == null && tokens[0] && /^\d/.test(tokens[0])) {
    const packed = tokens[0].match(/^(\d+(?:\.\d+)?)-([a-zA-Z]+)$/);
    if (packed) {
      tokens = [packed[1], packed[2], ...tokens.slice(1)];
      const again = consumeLeadingQuantity(tokens);
      qty = again.qty;
      tokens = again.rest;
    }
  }

  let unitRead = readUnit(tokens);
  let unit = unitRead.unit;
  tokens = unitRead.rest;

  if (!unit && qty != null && tokens.length >= 3) {
    const sizeQty = parseQuantity(tokens[0]);
    const sizeUnit = readUnit(tokens.slice(1));
    const packageUnit = readUnit(sizeUnit.rest);
    if (sizeQty != null && sizeUnit.unit && PACKAGE_UNITS.has(cleanUnitToken(packageUnit.unit))) {
      unit = packageUnit.unit;
      tokens = packageUnit.rest;
    }
  }

  const packaged = applyPackageSizePattern(qty, unit, tokens);
  qty = packaged.qty;
  unit = packaged.unit;
  tokens = packaged.rest;

  // Drop a leftover size token pair after a package unit: "1 can 14.5 oz tomatoes"
  if (PACKAGE_UNITS.has(cleanUnitToken(unit)) && tokens.length >= 2) {
    const sizeQty = parseQuantity(tokens[0]);
    const sizeUnit = readUnit(tokens.slice(1));
    if (sizeQty != null && (SIZE_UNITS.has(cleanUnitToken(sizeUnit.unit)) || sizeUnit.unit === 'fl oz')) {
      tokens = sizeUnit.rest;
    }
  }

  const name = stripParentheticalSizes(tokens.join(' ')).trim() || raw;
  return {
    name,
    qty: qty == null ? 1 : qty,
    unit: displayUnit(unit || 'each'),
    category: 'pantry'
  };
}

function normalizeIngredient(raw) {
  return normalizeScannedIngredient(raw);
}

function normalizeInstructions(raw) {
  const steps = [];
  const pushStep = (value) => {
    const text = cleanText(value, 500);
    if (text) steps.push(text);
  };

  if (Array.isArray(raw)) {
    for (const step of raw) {
      if (typeof step === 'string') pushStep(step.replace(/^\s*\d+[\).\-\:]\s*/, ''));
      else if (step && typeof step === 'object') pushStep(step.text || step.step || step.instruction || step.body);
    }
  } else if (typeof raw === 'string') {
    raw.split(/\n+/).forEach((line) => pushStep(line.replace(/^\s*\d+[\).\-\:]\s*/, '')));
  }
  return steps.slice(0, 40);
}

function normalizeTags(raw) {
  const tags = [];
  const pushTag = (value) => {
    const tag = cleanText(value, 32).toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
  };
  if (Array.isArray(raw)) raw.forEach(pushTag);
  else if (typeof raw === 'string') raw.split(/[,#]/).forEach(pushTag);
  return tags.slice(0, 12);
}

function normalizeMinutes(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    const hourMatch = raw.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)/i);
    const minMatch = raw.match(/(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)?/i);
    let total = 0;
    let matched = false;
    if (hourMatch) {
      total += Number(hourMatch[1]) * 60;
      matched = true;
    }
    if (minMatch && !hourMatch) {
      total += Number(minMatch[1]);
      matched = true;
    } else if (minMatch && hourMatch && /min/i.test(raw)) {
      total += Number(minMatch[1]);
      matched = true;
    }
    if (matched) return Math.min(24 * 60, Math.max(0, Math.round(total)));
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(24 * 60, Math.round(n));
}

export function coercePrepMinutes(val, fallback = 25) {
  if (val === '' || val == null) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

function looksUnreadable(data) {
  if (!data || typeof data !== 'object') return true;
  if (data.unreadable === true || data.readable === false) return true;
  const error = cleanText(data.error || data.reason, 200).toLowerCase();
  if (error && /(unreadable|cannot read|can't read|no recipe|not a recipe|blurry)/.test(error)) return true;
  return false;
}

/**
 * Normalize a vision-model recipe payload into Larder's recipe fields.
 * Store recipes use `name` (not title), `qty` (not quantity), plus optional
 * servings, prepMinutes, cookMinutes, ingredients, instructions, notes, tags.
 *
 * @returns {{ ok: true, recipe: object } | { ok: false, error: string }}
 */
export function normalizeParsedRecipe(raw) {
  const data = raw && typeof raw === 'object' ? (raw.recipe && typeof raw.recipe === 'object' ? raw.recipe : raw) : null;
  if (!data) {
    return { ok: false, error: 'Could not read a recipe from that photo. Try a clearer picture of the title, ingredients, and steps.' };
  }
  if (looksUnreadable(data) || looksUnreadable(raw)) {
    return { ok: false, error: 'That photo was too hard to read. Try better lighting, or type the recipe in by hand.' };
  }

  const name = cleanText(data.name || data.title || data.recipeName || data.dish, 120);
  const ingredientSource = Array.isArray(data.ingredients)
    ? data.ingredients
    : (typeof data.ingredients === 'string' ? data.ingredients.split(/\n+/) : []);
  const ingredients = ingredientSource.map(normalizeIngredient).filter(Boolean).slice(0, 80);
  const instructions = normalizeInstructions(data.instructions || data.steps || data.directions || data.method);
  const notes = cleanText(data.notes || data.note || data.tips || '', 800);
  const tags = normalizeTags(data.tags || data.tag);
  const servingsRaw = parseQuantity(data.servings ?? data.yield ?? data.serves);
  const servings = servingsRaw == null ? 4 : Math.min(48, Math.max(1, Math.round(servingsRaw)));
  const prepMinutes = normalizeMinutes(data.prepMinutes ?? data.prepTime ?? data.prep ?? data.prep_minutes);
  const cookMinutes = normalizeMinutes(data.cookMinutes ?? data.cookTime ?? data.cook ?? data.cook_minutes);

  if (!name && ingredients.length === 0 && instructions.length === 0) {
    return { ok: false, error: 'Could not read a recipe from that photo. Try a clearer picture of the title, ingredients, and steps.' };
  }

  return {
    ok: true,
    recipe: {
      name: name || 'Scanned Recipe',
      servings,
      prepMinutes: prepMinutes == null ? 25 : prepMinutes,
      cookMinutes,
      ingredients,
      instructions,
      notes,
      tags
    }
  };
}

export function formatIngredientLines(ingredients) {
  return (Array.isArray(ingredients) ? ingredients : [])
    .map((item) => normalizeScannedIngredient(item))
    .filter(Boolean)
    .map((item) => {
      const qty = item.qty == null || item.qty === '' ? '' : String(item.qty);
      const unit = item.unit && item.unit !== 'each' ? displayUnit(item.unit) : (item.unit === 'each' ? 'each' : '');
      return [qty, unit, item.name].filter(Boolean).join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

export function formatInstructionLines(instructions) {
  return (Array.isArray(instructions) ? instructions : [])
    .map((step, idx) => `${idx + 1}. ${String(step || '').trim()}`)
    .filter((line) => line.length > 3)
    .join('\n');
}

export function parseIngredientEditorText(raw) {
  return String(raw || '')
    .split('\n')
    .map((line) => parseIngredientLine(line))
    .filter(Boolean);
}

export function parseInstructionEditorText(raw) {
  return String(raw || '')
    .split('\n')
    .map((line) => String(line || '').replace(/^\s*\d+[\).\-\:]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 40);
}

export function normalizeTagsFromEditor(raw) {
  return String(raw || '')
    .split(/[,#]/)
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 12);
}
