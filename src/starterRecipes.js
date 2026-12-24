// Larder — Practical, budget-friendly starter recipes & default pantry staples

export const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

export const INGREDIENT_CATEGORIES = [
  "produce",
  "meat",
  "dairy",
  "pantry",
  "bakery",
  "frozen",
  "household"
];

export const STARTER_RECIPES = [
  {
    id: "rec_taco_night",
    isStarter: true,
    isFavorite: false,
    name: "Weeknight Ground Beef Tacos",
    servings: 4,
    prepMinutes: 20,
    tags: ["quick", "family"],
    notes: "Brown beef with taco seasoning and 1/2 cup water; warm tortillas and top.",
    ingredients: [
      { name: "Ground Beef", qty: 1, unit: "lb", category: "meat" },
      { name: "Taco Seasoning", qty: 1, unit: "pkg", category: "pantry" },
      { name: "Flour Tortillas", qty: 1, unit: "pkg", category: "bakery" },
      { name: "Shredded Cheddar Cheese", qty: 1.5, unit: "cup", category: "dairy" },
      { name: "Yellow Onion", qty: 0.5, unit: "each", category: "produce" },
      { name: "Roma Tomatoes", qty: 2, unit: "each", category: "produce" },
      { name: "Sour Cream", qty: 0.5, unit: "cup", category: "dairy" }
    ]
  },
  {
    id: "rec_garlic_butter_chicken_pasta",
    isStarter: true,
    isFavorite: false,
    name: "Garlic Butter Chicken Pasta",
    servings: 4,
    prepMinutes: 25,
    tags: ["comfort", "family"],
    notes: "Sear diced chicken in butter and garlic, toss with al dente pasta and parmesan.",
    ingredients: [
      { name: "Chicken Breast", qty: 1.5, unit: "lb", category: "meat" },
      { name: "Penne Pasta", qty: 1, unit: "box", category: "pantry" },
      { name: "Butter", qty: 4, unit: "tbsp", category: "dairy" },
      { name: "Garlic", qty: 4, unit: "clove", category: "produce" },
      { name: "Parmesan Cheese", qty: 0.75, unit: "cup", category: "dairy" },
      { name: "Broccoli Florets", qty: 3, unit: "cup", category: "produce" },
      { name: "Salt", qty: 1, unit: "tsp", category: "pantry" },
      { name: "Black Pepper", qty: 0.5, unit: "tsp", category: "pantry" }
    ]
  },
  {
    id: "rec_sheet_pan_sausage",
    isStarter: true,
    isFavorite: false,
    name: "Sheet-Pan Sausage & Roasted Veggies",
    servings: 4,
    prepMinutes: 35,
    tags: ["easy-cleanup", "budget"],
    notes: "Roast sliced sausage, diced potatoes, carrots, and onion at 400°F for 25–30 min.",
    ingredients: [
      { name: "Smoked Sausage", qty: 1, unit: "lb", category: "meat" },
      { name: "Russet Potatoes", qty: 1.5, unit: "lb", category: "produce" },
      { name: "Bell Pepper", qty: 2, unit: "each", category: "produce" },
      { name: "Yellow Onion", qty: 1, unit: "each", category: "produce" },
      { name: "Olive Oil", qty: 2, unit: "tbsp", category: "pantry" },
      { name: "Garlic Powder", qty: 1, unit: "tsp", category: "pantry" },
      { name: "Salt", qty: 1, unit: "tsp", category: "pantry" }
    ]
  },
  {
    id: "rec_slow_cooker_chili",
    isStarter: true,
    isFavorite: false,
    name: "Hearty Weeknight Chili",
    servings: 6,
    prepMinutes: 40,
    tags: ["leftovers", "budget"],
    notes: "Simmer browned beef, onion, beans, diced tomatoes, and spices for 30+ minutes.",
    ingredients: [
      { name: "Ground Beef", qty: 1, unit: "lb", category: "meat" },
      { name: "Kidney Beans", qty: 2, unit: "can", category: "pantry" },
      { name: "Diced Tomatoes", qty: 2, unit: "can", category: "pantry" },
      { name: "Tomato Paste", qty: 1, unit: "can", category: "pantry" },
      { name: "Yellow Onion", qty: 1, unit: "each", category: "produce" },
      { name: "Shredded Cheddar Cheese", qty: 1, unit: "cup", category: "dairy" },
      { name: "Chili Powder", qty: 2, unit: "tbsp", category: "pantry" }
    ]
  },
  {
    id: "rec_stir_fry_rice",
    isStarter: true,
    isFavorite: false,
    name: "Chicken & Veggie Stir-Fry Bowls",
    servings: 4,
    prepMinutes: 25,
    tags: ["quick", "pantry-friendly"],
    notes: "Stir-fry chicken and frozen veggies over steamed white rice with soy-garlic glaze.",
    ingredients: [
      { name: "Chicken Breast", qty: 1, unit: "lb", category: "meat" },
      { name: "White Rice", qty: 2, unit: "cup", category: "pantry" },
      { name: "Frozen Stir-Fry Vegetables", qty: 1, unit: "bag", category: "frozen" },
      { name: "Soy Sauce", qty: 0.25, unit: "cup", category: "pantry" },
      { name: "Garlic", qty: 3, unit: "clove", category: "produce" },
      { name: "Olive Oil", qty: 1, unit: "tbsp", category: "pantry" }
    ]
  },
  {
    id: "rec_breakfast_for_dinner",
    isStarter: true,
    isFavorite: false,
    name: "Breakfast-for-Dinner Scramble & Toast",
    servings: 3,
    prepMinutes: 15,
    tags: ["quick", "budget"],
    notes: "Fluffy scrambled eggs with cheddar, crispy hashbrowns, and buttered toast.",
    ingredients: [
      { name: "Eggs", qty: 8, unit: "each", category: "dairy" },
      { name: "Shredded Cheddar Cheese", qty: 0.5, unit: "cup", category: "dairy" },
      { name: "Bread", qty: 6, unit: "slice", category: "bakery" },
      { name: "Butter", qty: 2, unit: "tbsp", category: "dairy" },
      { name: "Frozen Hashbrowns", qty: 1, unit: "bag", category: "frozen" },
      { name: "Salt", qty: 0.5, unit: "tsp", category: "pantry" }
    ]
  }
];

export const STARTER_PANTRY = [
  { id: "pan_salt", name: "Salt", qty: 1, unit: "each", category: "pantry", alwaysOnHand: true, inStock: true },
  { id: "pan_pepper", name: "Black Pepper", qty: 1, unit: "each", category: "pantry", alwaysOnHand: true, inStock: true },
  { id: "pan_olive_oil", name: "Olive Oil", qty: 1, unit: "bottle", category: "pantry", alwaysOnHand: true, inStock: true },
  { id: "pan_garlic_powder", name: "Garlic Powder", qty: 1, unit: "jar", category: "pantry", alwaysOnHand: true, inStock: true },
  { id: "pan_rice", name: "White Rice", qty: 4, unit: "cup", category: "pantry", alwaysOnHand: false, inStock: true },
  { id: "pan_butter", name: "Butter", qty: 8, unit: "tbsp", category: "dairy", alwaysOnHand: false, inStock: true },
  { id: "pan_onion", name: "Yellow Onion", qty: 1, unit: "each", category: "produce", alwaysOnHand: false, inStock: true },
  { id: "pan_soy_sauce", name: "Soy Sauce", qty: 1, unit: "cup", category: "pantry", alwaysOnHand: false, inStock: true }
];
