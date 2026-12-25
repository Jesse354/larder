import {
  extractChatText,
  normalizeParsedRecipe,
  parseModelJson as parseRecipeModelJson,
  validateImageDataUrl
} from '../../../src/recipeParse.js';

const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const ALLOWED_GITHUB_ORIGIN = 'https://jesse354.github.io';
// grok-4.3 is the current vision-capable chat model (Text, Image → Text).
// grok-4-fast-non-reasoning, the tax lookup model, redirects to grok-4.3.
// grok-2-vision-1212 and grok-4 are retired / not current vision IDs.
const DEFAULT_VISION_MODEL = 'grok-4.3';
const XAI_VISION_TIMEOUT_MS = 25000;

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders
    }
  });
}

function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  if (String(env.CORS_ALLOW_ORIGIN || '') === '*') return true;
  if (origin === ALLOWED_GITHUB_ORIGIN) return true;
  try {
    const url = new URL(origin);
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return true;
    }
  } catch (_) {}
  return false;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
  if (String(env.CORS_ALLOW_ORIGIN || '') === '*') {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (isAllowedOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function withCors(response, request, env) {
  const headers = new Headers(response.headers);
  const cors = corsHeaders(request, env);
  for (const [key, value] of Object.entries(cors)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function normalizeKeyPart(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function cacheRequestFor(city, state) {
  const key = `${normalizeKeyPart(city)}|${normalizeKeyPart(state)}`;
  return new Request(`https://larder-tax-lookup.cache/${encodeURIComponent(key)}`);
}

function extractOutputText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text;
  }
  const chunks = [];
  const output = Array.isArray(payload.output) ? payload.output : [];
  for (const item of output) {
    if (!item) continue;
    if (typeof item.text === 'string') chunks.push(item.text);
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content) {
      if (!part) continue;
      if (typeof part.text === 'string') chunks.push(part.text);
      else if (typeof part.output_text === 'string') chunks.push(part.output_text);
    }
  }
  if (chunks.length) return chunks.join('\n');
  if (typeof payload.choices?.[0]?.message?.content === 'string') {
    return payload.choices[0].message.content;
  }
  return '';
}

function parseModelJson(text) {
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

function validateTaxPayload(data) {
  if (!data || typeof data !== 'object') return null;
  const taxRatePercent = Number(data.taxRatePercent);
  if (!Number.isFinite(taxRatePercent) || taxRatePercent < 0 || taxRatePercent > 25) return null;
  const groceryTaxable = data.groceryTaxable === true || data.groceryTaxable === 'true';
  const note = typeof data.note === 'string' ? data.note.trim() : '';
  return {
    taxRatePercent: Math.round(taxRatePercent * 1000) / 1000,
    groceryTaxable: Boolean(groceryTaxable),
    note
  };
}

async function lookupWithGrok(env, city, state, postalCode) {
  const model = env.XAI_MODEL || 'grok-4-fast-non-reasoning';
  const locationBits = [city, state, postalCode].filter(Boolean).join(', ');
  const prompt = [
    `Look up the current combined sales tax rate for ${locationBits} in the United States.`,
    'Include state + county + city (and any local district) sales tax as one combined percentage.',
    'Also determine whether ordinary unprepared grocery food is taxable in that city/state.',
    'Use web search to confirm current official or widely cited rates.',
    'Return ONLY strict JSON with this exact shape and no markdown:',
    '{"taxRatePercent": number, "groceryTaxable": boolean, "note": string}',
    'taxRatePercent must be a number between 0 and 25. groceryTaxable is true if unprepared groceries are taxed. note should be a short human-readable summary.'
  ].join(' ');

  const resp = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.XAI_API_KEY}`
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: 'system',
          content: 'You are a sales-tax lookup assistant. Reply with only strict JSON and no extra text.'
        },
        { role: 'user', content: prompt }
      ],
      tools: [{ type: 'web_search' }]
    })
  });

  const payload = await resp.json().catch(() => null);
  if (!resp.ok) {
    const detail = payload && (payload.error?.message || payload.error || payload.message);
    throw new Error(detail ? String(detail) : `xAI request failed (${resp.status})`);
  }

  const parsed = validateTaxPayload(parseModelJson(extractOutputText(payload)));
  if (!parsed) {
    throw new Error('xAI returned an invalid tax payload');
  }
  return parsed;
}

async function parseRecipeWithGrok(env, imageDataUrl) {
  const model = String(env.XAI_VISION_MODEL || DEFAULT_VISION_MODEL).trim() || DEFAULT_VISION_MODEL;
  const prompt = [
    'Read the recipe in this photo. It may be printed or handwritten.',
    'Extract only what is visible. Do not invent ingredients or steps.',
    'If the photo is not a recipe or is too blurry to read, return {"unreadable":true}.',
    'Otherwise return ONLY strict JSON with this exact shape and no markdown:',
    '{"name": string, "servings": number, "prepMinutes": number|null, "cookMinutes": number|null, "ingredients": [{"qty": number, "unit": string, "name": string, "category": string}], "instructions": [string], "notes": string, "tags": [string]}',
    'Use Larder ingredient units such as each, lb, oz, cup, tbsp, tsp, can, pkg, bag, clove.',
    'Convert handwritten fractions to decimals, for example 1/2 -> 0.5 and 1 1/2 -> 1.5.',
    'For compound package sizes like "1 can (14.5 oz)", keep qty 1 and unit can, and put only the food in name.',
    'category must be one of: produce, meat, dairy, bakery, pantry, frozen, household, other.',
    'If a quantity is missing, use 1. If a unit is missing, use each.',
    'instructions should be an ordered list of short steps. notes and tags may be empty.'
  ].join(' ');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), XAI_VISION_TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.XAI_API_KEY}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content: 'You extract structured recipes from photos. Reply with only strict JSON and no extra text.'
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } }
            ]
          }
        ]
      })
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Vision request timed out.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const payload = await resp.json().catch(() => null);
  if (!resp.ok) {
    const detail = payload && (payload.error?.message || payload.error || payload.message);
    throw new Error(detail ? String(detail) : `xAI request failed (${resp.status})`);
  }

  const parsed = parseRecipeModelJson(extractChatText(payload) || extractOutputText(payload));
  const normalized = normalizeParsedRecipe(parsed);
  if (!normalized.ok) {
    const err = new Error(normalized.error);
    err.code = 'UNREADABLE';
    throw err;
  }
  return normalized.recipe;
}

async function handleParseRecipe(request, env) {
  if (!env.XAI_API_KEY) {
    return jsonResponse({ error: 'Recipe scanning is not configured on this worker. XAI_API_KEY is missing.' }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: 'Request body must be JSON with { imageDataUrl }.' }, 400);
  }

  const checked = validateImageDataUrl(body && body.imageDataUrl);
  if (!checked.ok) {
    return jsonResponse({ error: checked.error }, 400);
  }

  try {
    const recipe = await parseRecipeWithGrok(env, checked.dataUrl);
    return jsonResponse({ recipe }, 200);
  } catch (err) {
    if (err && err.code === 'UNREADABLE') {
      return jsonResponse({ error: err.message }, 422);
    }
    const timedOut = err && /timed out/i.test(String(err.message || ''));
    return jsonResponse({
      error: timedOut
        ? 'Recipe scan timed out. Try again with a clearer photo.'
        : 'Could not scan that recipe photo. The vision service failed or the image was unreadable.',
      detail: err && err.message ? String(err.message) : 'Upstream request failed.'
    }, timedOut ? 504 : 502);
  }
}

async function handleTaxRate(request, env) {
  if (!env.XAI_API_KEY) {
    return jsonResponse({ error: 'XAI_API_KEY is not configured on this worker.' }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: 'Request body must be JSON with city, state, and optional postalCode.' }, 400);
  }

  const city = String(body?.city || '').trim();
  const state = String(body?.state || '').trim();
  const postalCode = String(body?.postalCode || '').trim();
  if (!city || !state) {
    return jsonResponse({ error: 'city and state are required.' }, 400);
  }

  const cache = caches.default;
  const cacheKey = cacheRequestFor(city, state);
  const cached = await cache.match(cacheKey);
  if (cached) {
    const cachedBody = await cached.json().catch(() => null);
    if (cachedBody && typeof cachedBody.taxRatePercent === 'number') {
      return jsonResponse(cachedBody, 200, { 'X-Larder-Cache': 'HIT' });
    }
  }

  try {
    const lookedUp = await lookupWithGrok(env, city, state, postalCode);
    const result = {
      city,
      state,
      taxRatePercent: lookedUp.taxRatePercent,
      groceryTaxable: lookedUp.groceryTaxable,
      note: lookedUp.note,
      verifiedAt: new Date().toISOString()
    };
    const cacheResponse = new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`
      }
    });
    await cache.put(cacheKey, cacheResponse);
    return jsonResponse(result, 200, { 'X-Larder-Cache': 'MISS' });
  } catch (err) {
    return jsonResponse({
      error: 'Tax lookup failed.',
      detail: err && err.message ? String(err.message) : 'Upstream request failed.'
    }, 502);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const isTaxPath = url.pathname === '/' || url.pathname === '/tax-rate' || url.pathname.endsWith('/tax-rate');
    const isParsePath = url.pathname === '/parse-recipe' || url.pathname.endsWith('/parse-recipe');

    if (request.method === 'POST' && isParsePath) {
      const response = await handleParseRecipe(request, env);
      return withCors(response, request, env);
    }

    if (request.method === 'POST' && isTaxPath) {
      const response = await handleTaxRate(request, env);
      return withCors(response, request, env);
    }

    return withCors(jsonResponse({ error: 'Use POST /tax-rate with { city, state, postalCode } or POST /parse-recipe with { imageDataUrl }.' }, 405), request, env);
  }
};
