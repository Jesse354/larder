// Larder — Ingredient name normalization & unit conversion engine (zero-dependency ES module)

const UNIT_ALIASES = {
  // Volume (base: ml)
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", t: "tsp",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", tbs: "tbsp",
  "fl oz": "fl_oz", floz: "fl_oz", "fluid ounce": "fl_oz", "fluid ounces": "fl_oz",
  cup: "cup", cups: "cup", c: "cup",
  pt: "pint", pint: "pint", pints: "pint",
  qt: "quart", quart: "quart", quarts: "quart",
  gal: "gallon", gallon: "gallon", gallons: "gallon",
  ml: "ml", milliliter: "ml", milliliters: "ml",
  l: "l", liter: "l", liters: "l",

  // Weight (base: g)
  oz: "oz", ounce: "oz", ounces: "oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  g: "g", gram: "g", grams: "g",
  kg: "kg", kilogram: "kg", kilograms: "kg",

  // Discrete / package counts (each family only merges with itself)
  "": "each", each: "each", ea: "each", whole: "each", item: "each", items: "each",
  clove: "clove", cloves: "clove",
  can: "can", cans: "can",
  jar: "jar", jars: "jar",
  box: "box", boxes: "box",
  bag: "bag", bags: "bag",
  pkg: "pkg", pack: "pkg", packs: "pkg", package: "pkg", packages: "pkg",
  bunch: "bunch", bunches: "bunch",
  head: "head", heads: "head",
  slice: "slice", slices: "slice",
  stalk: "stalk", stalks: "stalk",
  sprig: "sprig", sprigs: "sprig",
  bottle: "bottle", bottles: "bottle",
  loaf: "loaf", loaves: "loaf",
  dozen: "dozen"
};

const VOLUME_TO_ML = {
  tsp: 4.92892,
  tbsp: 14.7868,
  fl_oz: 29.5735,
  cup: 236.588,
  pint: 473.176,
  quart: 946.353,
  gallon: 3785.41,
  ml: 1,
  l: 1000
};

const WEIGHT_TO_G = {
  oz: 28.3495,
  lb: 453.592,
  g: 1,
  kg: 1000
};

const COUNT_TO_EACH = {
  each: 1,
  dozen: 12
};

const IRREGULAR_SINGULARS = {
  tomatoes: "tomato",
  potatoes: "potato",
  onions: "onion",
  berries: "berry",
  strawberries: "strawberry",
  blueberries: "blueberry",
  cherries: "cherry",
  loaves: "loaf",
  halves: "half",
  leaves: "leaf",
  tortillas: "tortilla",
  buns: "bun",
  eggs: "egg",
  carrots: "carrot",
  peppers: "pepper",
  cloves: "clove",
  breasts: "breast",
  thighs: "thigh"
};

export function normalizeUnit(rawUnit) {
  if (rawUnit == null) return "each";
  const cleaned = String(rawUnit).trim().toLowerCase().replace(/\./g, "");
  return UNIT_ALIASES[cleaned] || cleaned || "each";
}

export function getUnitFamily(rawUnit) {
  const u = normalizeUnit(rawUnit);
  if (u in VOLUME_TO_ML) return "volume";
  if (u in WEIGHT_TO_G) return "weight";
  if (u in COUNT_TO_EACH) return "count";
  return `discrete:${u}`;
}

export function toBaseQuantity(qty, rawUnit) {
  const amount = Number(qty) || 0;
  const u = normalizeUnit(rawUnit);
  if (u in VOLUME_TO_ML) return { family: "volume", baseUnit: "ml", baseQty: amount * VOLUME_TO_ML[u] };
  if (u in WEIGHT_TO_G) return { family: "weight", baseUnit: "g", baseQty: amount * WEIGHT_TO_G[u] };
  if (u in COUNT_TO_EACH) return { family: "count", baseUnit: "each", baseQty: amount * COUNT_TO_EACH[u] };
  return { family: `discrete:${u}`, baseUnit: u, baseQty: amount };
}

export function fromBaseQuantity(baseQty, family, preferredUnit = null) {
  const pref = preferredUnit ? normalizeUnit(preferredUnit) : null;

  if (family === "volume") {
    if (pref && pref in VOLUME_TO_ML) {
      return { qty: roundClean(baseQty / VOLUME_TO_ML[pref]), unit: pref };
    }
    if (baseQty >= VOLUME_TO_ML.cup * 0.25) return { qty: roundClean(baseQty / VOLUME_TO_ML.cup), unit: "cup" };
    if (baseQty >= VOLUME_TO_ML.tbsp) return { qty: roundClean(baseQty / VOLUME_TO_ML.tbsp), unit: "tbsp" };
    return { qty: roundClean(baseQty / VOLUME_TO_ML.tsp), unit: "tsp" };
  }

  if (family === "weight") {
    if (pref && pref in WEIGHT_TO_G) {
      return { qty: roundClean(baseQty / WEIGHT_TO_G[pref]), unit: pref };
    }
    if (baseQty >= WEIGHT_TO_G.lb) return { qty: roundClean(baseQty / WEIGHT_TO_G.lb), unit: "lb" };
    return { qty: roundClean(baseQty / WEIGHT_TO_G.oz), unit: "oz" };
  }

  if (family === "count") {
    if (pref === "dozen" && baseQty >= 12) {
      return { qty: roundClean(baseQty / 12), unit: "dozen" };
    }
    return { qty: roundClean(baseQty), unit: "each" };
  }

  const unit = family.startsWith("discrete:") ? family.slice("discrete:".length) : (pref || "each");
  return { qty: roundClean(baseQty), unit };
}

export function normalizeIngredientName(rawName) {
  if (!rawName) return "";
  const tokens = String(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (IRREGULAR_SINGULARS[word]) return IRREGULAR_SINGULARS[word];
      if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
      if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) {
        return word.slice(0, -1);
      }
      return word;
    });
  return tokens.join(" ");
}

export function roundClean(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 1e-6) return 0;
  return Math.round(n * 100) / 100;
}

export function formatQuantity(qty, unit) {
  const q = roundClean(qty);
  const u = normalizeUnit(unit);
  if (u === "each") return `${q}`;
  const label = u === "fl_oz" ? "fl oz" : u;
  return `${q} ${label}`;
}

export const COMMON_UNITS = [
  "each", "lb", "oz", "cup", "tbsp", "tsp", "can", "pkg", "bag", "box", "jar", "bottle", "bunch", "clove", "slice", "dozen"
];
