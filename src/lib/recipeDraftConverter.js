import { callGemini, getGeminiApiKey, getRemoteAIConfig } from './geminiClient';
import { translateRecipeTo5Languages, slugifyRecipeTitle } from './communityUtils';
import { calculateNutritionFromIngredients, findDbIngredient } from './recipeNutrition';
import { getRecipeTags } from './recipeMetaUtils';
import { RECIPE_CATEGORIES } from '../data/recipe_categories';
import { CUISINES } from '../data/cuisines';

export const QUICK_RECIPE_TEMPLATES = {
  bg: {
    titleLabel: 'Име на рецептата (задължително):',
    descLabel: 'Кратко описание (не е задължително):',
    servingsLabel: 'Брой порции (задължително):',
    ingredientsLabel: 'Необходими съставки (задължително):',
    stepsLabel: 'Инструкции за приготвяне (задължително):'
  },
  en: {
    titleLabel: 'Recipe name (required):',
    descLabel: 'Short description (optional):',
    servingsLabel: 'Number of servings (required):',
    ingredientsLabel: 'Required ingredients (required):',
    stepsLabel: 'Preparation instructions (required):'
  },
  es: {
    titleLabel: 'Nombre de la receta (obligatorio):',
    descLabel: 'Descripción breve (opcional):',
    servingsLabel: 'Número de porciones (obligatorio):',
    ingredientsLabel: 'Ingredientes necesarios (obligatorio):',
    stepsLabel: 'Instrucciones de preparación (obligatorio):'
  },
  it: {
    titleLabel: 'Nome della ricetta (obbligatorio):',
    descLabel: 'Breve descrizione (opzionale):',
    servingsLabel: 'Numero di porzioni (obbligatorio):',
    ingredientsLabel: 'Ingredienti necessari (obbligatorio):',
    stepsLabel: 'Istruzioni di preparazione (obbligatorio):'
  },
  fr: {
    titleLabel: 'Nom de la recette (obligatoire) :',
    descLabel: 'Courte description (facultatif) :',
    servingsLabel: 'Nombre de portions (obligatoire) :',
    ingredientsLabel: 'Ingrédients nécessaires (obligatoire) :',
    stepsLabel: 'Instructions de préparation (obligatoire) :'
  },
  de: {
    titleLabel: 'Name des Rezepts (erforderlich):',
    descLabel: 'Kurze Beschreibung (optional):',
    servingsLabel: 'Anzahl der Portionen (erforderlich):',
    ingredientsLabel: 'Benötigte Zutaten (erforderlich):',
    stepsLabel: 'Zubereitungsanleitung (erforderlich):'
  }
};

export function buildQuickRecipeTemplateHtml(lang = 'bg') {
  const tpl = QUICK_RECIPE_TEMPLATES[lang] || QUICK_RECIPE_TEMPLATES.bg;
  return [
    `<p><strong>${tpl.titleLabel}</strong></p>`,
    '<p><br></p>',
    `<p><strong>${tpl.descLabel}</strong></p>`,
    '<p><br></p>',
    `<p><strong>${tpl.servingsLabel}</strong></p>`,
    '<p><br></p>',
    `<p><strong>${tpl.ingredientsLabel}</strong></p>`,
    '<p><br></p>',
    '<p><br></p>',
    `<p><strong>${tpl.stepsLabel}</strong></p>`,
    '<p><br></p>'
  ].join('');
}

export function htmlToPlainText(html = '') {
  if (!html) return '';
  if (typeof document !== 'undefined') {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(html)
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '</$1>\n')
      .replace(/<br\s*\/?>/gi, '\n');
    return (tmp.innerText || tmp.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Validates that required template sections in the quick recipe text have content.
 */
export function validateQuickRecipeContent(rawText = '', lang = 'bg') {
  const tpl = QUICK_RECIPE_TEMPLATES[lang] || QUICK_RECIPE_TEMPLATES.bg;
  const text = String(rawText || '').trim();
  if (!text) {
    return { valid: false, missingField: 'title' };
  }

  const orderedLabels = [
    { key: 'title', label: tpl.titleLabel, required: true },
    { key: 'description', label: tpl.descLabel, required: false },
    { key: 'servings', label: tpl.servingsLabel, required: true },
    { key: 'ingredients', label: tpl.ingredientsLabel, required: true },
    { key: 'steps', label: tpl.stepsLabel, required: true }
  ];

  const lowerText = text.toLowerCase();
  const positions = orderedLabels
    .map(item => ({
      ...item,
      idx: lowerText.indexOf(item.label.toLowerCase())
    }))
    .filter(item => item.idx !== -1)
    .sort((a, b) => a.idx - b.idx);

  // If user deleted template labels completely, fall back to minimum overall length check
  if (positions.length === 0) {
    return text.length >= 20 ? { valid: true } : { valid: false, missingField: 'title' };
  }

  for (let i = 0; i < positions.length; i += 1) {
    const current = positions[i];
    if (!current.required) continue;
    const start = current.idx + current.label.length;
    const end = i + 1 < positions.length ? positions[i + 1].idx : text.length;
    const sectionContent = text.slice(start, end).trim();
    if (!sectionContent) {
      return { valid: false, missingField: current.key };
    }
  }

  // Ensure all required labels that were present weren't empty, and at least title + ingredients + steps exist
  const missingLabel = orderedLabels.find(
    item => item.required && !positions.some(p => p.key === item.key)
  );
  if (missingLabel && text.length < 30) {
    return { valid: false, missingField: missingLabel.key };
  }

  return { valid: true };
}

function normalizeUnitMatch(rawUnit = '', measurementsList = []) {
  const clean = String(rawUnit || '').trim().toLowerCase();
  if (!clean) return measurementsList[0]?.id || 'gram';

  const aliases = {
    g: 'gram',
    gr: 'gram',
    г: 'gram',
    гр: 'gram',
    грам: 'gram',
    грама: 'gram',
    kg: 'kilogram',
    кг: 'kilogram',
    килограм: 'kilogram',
    килограма: 'kilogram',
    ml: 'milliliter',
    мл: 'milliliter',
    милилитра: 'milliliter',
    l: 'liter',
    л: 'liter',
    литър: 'liter',
    литра: 'liter',
    tbsp: 'tablespoon',
    'с.л.': 'tablespoon',
    'супена лъжица': 'tablespoon',
    'супени лъжици': 'tablespoon',
    tsp: 'teaspoon',
    'ч.л.': 'teaspoon',
    'чаена лъжица': 'teaspoon',
    'чаени лъжици': 'teaspoon',
    cup: 'cup',
    чч: 'cup',
    'ч.ч.': 'cup',
    'чаена чаша': 'cup',
    pcs: 'piece',
    pc: 'piece',
    бр: 'piece',
    'бр.': 'piece',
    брой: 'piece',
    броя: 'piece',
    pinch: 'pinch',
    щипка: 'pinch',
    щипки: 'pinch',
    clove: 'clove',
    скилидка: 'clove',
    скилидки: 'clove'
  };

  if (aliases[clean]) {
    const aliasExists = measurementsList.find(m => m.id === aliases[clean]);
    if (aliasExists) return aliasExists.id;
  }

  const exact = measurementsList.find(m => {
    const idLower = String(m.id || '').toLowerCase();
    const bgName = String(m.name?.bg || m.name_bg || '').toLowerCase();
    const enName = String(m.name?.en || m.name_en || '').toLowerCase();
    const bgShort = String(m.short_name?.bg || '').toLowerCase();
    const enShort = String(m.short_name?.en || '').toLowerCase();
    return (
      idLower === clean ||
      bgName === clean ||
      enName === clean ||
      bgShort === clean ||
      enShort === clean
    );
  });
  if (exact) return exact.id;

  const partial = measurementsList.find(m => {
    const bgName = String(m.name?.bg || m.name_bg || '').toLowerCase();
    const enName = String(m.name?.en || m.name_en || '').toLowerCase();
    return (bgName && (bgName.includes(clean) || clean.includes(bgName))) ||
      (enName && (enName.includes(clean) || clean.includes(enName)));
  });
  if (partial) return partial.id;

  return measurementsList.find(m => m.id === 'piece')?.id || measurementsList[0]?.id || 'piece';
}

/**
 * Uses Gemini AI to validate, structure, match ingredients/units, and translate a quick text recipe
 * into the standard 6-language Firestore `recipes` format.
 */
export async function convertRecipeDraftWithAI({
  draft,
  ingredientsList = [],
  measurementsList = []
}) {
  await getRemoteAIConfig();
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }

  const sourceLang = draft?.sourceLang || 'bg';
  const rawText = (draft?.editedText ?? draft?.rawText ?? htmlToPlainText(draft?.rawHtml || '')).trim();
  if (!rawText) {
    throw new Error('EMPTY_DRAFT_TEXT');
  }

  const compactIngredients = ingredientsList.slice(0, 500).map(ing => ({
    id: ing.id,
    en: ing.name?.en || ing.name_en || '',
    bg: ing.name?.bg || ing.name_bg || '',
    local: ing.name?.[sourceLang] || ''
  }));

  const compactUnits = measurementsList.map(m => ({
    id: m.id,
    en: m.name?.en || m.name_en || '',
    bg: m.name?.bg || m.name_bg || ''
  }));

  const rootCats = RECIPE_CATEGORIES.filter(c => !c.parent_id).map(c => ({
    id: c.id,
    en: c.name_en,
    bg: c.name_bg
  }));

  const cuisinesRef = CUISINES.slice(0, 60).map(c => ({
    id: c.id,
    en: c.name_en,
    bg: c.name_bg
  }));

  const parsePrompt = `You are an expert culinary data architect.
Parse and validate the following user-submitted recipe written in "${sourceLang}" into structured JSON.

USER RECIPE TEXT:
"""
${rawText}
"""

AVAILABLE CATEGORIES:
${JSON.stringify(rootCats)}

AVAILABLE CUISINES:
${JSON.stringify(cuisinesRef)}

AVAILABLE MEASUREMENT UNITS:
${JSON.stringify(compactUnits)}

KNOWN INGREDIENTS CATALOG (match "ingredient_id" to one of these IDs if the ingredient exists; if not found, set "ingredient_id" to "" and keep "raw_name"):
${JSON.stringify(compactIngredients)}

RULES:
1. Keep "title", "description", ingredient "notes", and step "instruction" in the original source language "${sourceLang}".
2. "servings" must be a positive integer matching "<Брой порции>" / servings in the text (default 2 if unclear).
3. Estimate realistic "prep_time_minutes", "cook_time_minutes", and "difficulty" ("easy" | "medium" | "hard") if not explicitly stated.
4. Pick the closest "category_id" from AVAILABLE CATEGORIES and "cuisine_id" from AVAILABLE CUISINES (or "" if international/unclear).
5. For every ingredient:
   - "ingredient_id": exact id from KNOWN INGREDIENTS CATALOG, or "" if missing.
   - "raw_name": clean ingredient name in "${sourceLang}".
   - "amount": numeric value as written in the recipe for the whole batch of "servings" (do NOT divide by servings; e.g. 200, 1.5; default 1 if "to taste").
   - "unit_id": exact id from AVAILABLE MEASUREMENT UNITS, or "" if unclear.
   - "raw_unit": original unit text.
   - "notes": preparation note (e.g. "ситно нарязан", "на вкус") or "".
6. For every preparation step:
   - "instruction": clear step text in "${sourceLang}".
   - "timer_minutes": integer minutes if a cooking/baking/resting time is mentioned in that step, else 0.
7. NEVER use unescaped double quotes (") inside string values.

Return ONLY valid JSON:
{
  "title": "...",
  "description": "...",
  "servings": 4,
  "prep_time_minutes": 15,
  "cook_time_minutes": 30,
  "difficulty": "medium",
  "category_id": "main_dishes",
  "cuisine_id": "bulgarian",
  "ingredients": [
    { "ingredient_id": "", "raw_name": "...", "amount": 100, "unit_id": "gram", "raw_unit": "г", "notes": "" }
  ],
  "steps": [
    { "instruction": "...", "timer_minutes": 0 }
  ]
}`;

  const parseRes = await callGemini({
    apiKey,
    prompt: parsePrompt,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.15
    },
    timeoutMs: 45000
  });

  const parsed = parseRes?.data;
  if (!parsed || typeof parsed !== 'object' || !parsed.title) {
    throw new Error('AI_PARSE_FAILED');
  }

  const parsedTitle = String(parsed.title || '').trim();
  const parsedDesc = String(parsed.description || '').trim();
  const rawIngs = Array.isArray(parsed.ingredients) ? parsed.ingredients : [];
  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];

  const notesList = rawIngs.map(i => String(i.notes || '').trim());
  const stepsList = rawSteps.map(s => String(s.instruction || s.text || '').trim());

  const aiTranslated = await translateRecipeTo5Languages({
    title: parsedTitle,
    description: parsedDesc,
    notesList,
    stepsList,
    sourceLang
  });

  const servingsNum = Math.max(1, parseInt(parsed.servings, 10) || 2);

  const missingProductsSummary = [];
  const finalIngredients = rawIngs.map((ing, idx) => {
    let matchedDb = ing.ingredient_id
      ? ingredientsList.find(d => d.id === ing.ingredient_id)
      : null;

    if (!matchedDb && ing.raw_name) {
      matchedDb = findDbIngredient({ custom_name: ing.raw_name }, ingredientsList);
    }

    if (!matchedDb && ing.raw_name) {
      missingProductsSummary.push(String(ing.raw_name).trim());
    }

    const resolvedUnitId =
      (ing.unit_id && measurementsList.some(m => m.id === ing.unit_id) ? ing.unit_id : '') ||
      normalizeUnitMatch(ing.raw_unit || '', measurementsList);

    const noteMap = aiTranslated.notes[idx] || {
      bg: notesList[idx] || '',
      en: notesList[idx] || '',
      es: notesList[idx] || '',
      it: notesList[idx] || '',
      fr: notesList[idx] || '',
      de: notesList[idx] || ''
    };

    const amountNum = Number(ing.amount);
    const totalAmount = Number.isFinite(amountNum) && amountNum > 0 ? amountNum : 1;
    // Recipes in Firestore store ingredient amounts per 1 serving (RecipeDetail multiplies by currentServings)
    const perServingAmount = Math.round((totalAmount / servingsNum) * 1000) / 1000;
    return {
      type: 'ingredient',
      ingredient_id: matchedDb ? matchedDb.id : '',
      custom_name: matchedDb ? '' : String(ing.raw_name || '').trim(),
      amount: perServingAmount > 0 ? perServingAmount : totalAmount,
      unit_id: resolvedUnitId,
      notes_bg: noteMap.bg || '',
      notes_en: noteMap.en || '',
      notes_es: noteMap.es || '',
      notes_it: noteMap.it || '',
      notes_fr: noteMap.fr || '',
      notes_de: noteMap.de || '',
      notes: noteMap
    };
  });

  const finalSteps = rawSteps.map((st, idx) => {
    const stepMap = aiTranslated.steps[idx] || {
      bg: stepsList[idx] || '',
      en: stepsList[idx] || '',
      es: stepsList[idx] || '',
      it: stepsList[idx] || '',
      fr: stepsList[idx] || '',
      de: stepsList[idx] || ''
    };
    const timer = parseInt(st.timer_minutes, 10);
    return {
      step_number: idx + 1,
      instruction_bg: stepMap.bg || '',
      instruction_en: stepMap.en || '',
      instruction_es: stepMap.es || '',
      instruction_it: stepMap.it || '',
      instruction_fr: stepMap.fr || '',
      instruction_de: stepMap.de || '',
      instruction: stepMap,
      timer_minutes: Number.isFinite(timer) && timer > 0 ? timer : 0
    };
  });

  const prepNum = Math.max(0, parseInt(parsed.prep_time_minutes, 10) || 15);
  const cookNum = Math.max(0, parseInt(parsed.cook_time_minutes, 10) || 20);
  const validDifficulty = ['easy', 'medium', 'hard'].includes(parsed.difficulty)
    ? parsed.difficulty
    : 'medium';

  const validCategory = RECIPE_CATEGORIES.find(c => !c.parent_id && c.id === parsed.category_id)?.id || 'main_dishes';
  const validCuisine = CUISINES.find(c => c.id === parsed.cuisine_id)?.id || '';

  const timestamp = Date.now();
  const baseSlug = slugifyRecipeTitle(aiTranslated.title?.en || parsedTitle) || `recipe-${timestamp}`;
  const finalSlug = `${baseSlug}-${String(timestamp).slice(-4)}`;

  const draftImages = Array.isArray(draft?.images) ? draft.images.filter(Boolean).slice(0, 3) : [];
  const mainImg = draftImages[0] || '';
  const extraImgs = draftImages.slice(1);

  const nutrition = calculateNutritionFromIngredients({
    ingredients: finalIngredients,
    servings: 1,
    ingredientsList,
    measurements: measurementsList,
    subRecipes: []
  });

  const uniqueMissing = Array.from(new Set(missingProductsSummary.filter(Boolean)));

  const recipePayload = {
    title_bg: aiTranslated.title.bg || parsedTitle,
    title_en: aiTranslated.title.en || parsedTitle,
    title_es: aiTranslated.title.es || parsedTitle,
    title_it: aiTranslated.title.it || parsedTitle,
    title_fr: aiTranslated.title.fr || parsedTitle,
    title_de: aiTranslated.title.de || parsedTitle,
    title: aiTranslated.title,
    description_bg: aiTranslated.description.bg || parsedDesc,
    description_en: aiTranslated.description.en || parsedDesc,
    description_es: aiTranslated.description.es || parsedDesc,
    description_it: aiTranslated.description.it || parsedDesc,
    description_fr: aiTranslated.description.fr || parsedDesc,
    description_de: aiTranslated.description.de || parsedDesc,
    description: aiTranslated.description,
    slug: finalSlug,
    cuisine_id: validCuisine,
    category_id: validCategory,
    category_ids: [validCategory],
    sub_category_id: '',
    prep_time_minutes: prepNum,
    cook_time_minutes: cookNum,
    servings: servingsNum,
    difficulty: validDifficulty,
    video_url: '',
    original_author: draft?.authorName || '',
    source_link: '',
    image_url: mainImg,
    extra_images: extraImgs,
    images: draftImages,
    ingredients: finalIngredients,
    steps: finalSteps,
    nutrition,
    calories_per_serving: nutrition?.calories || 0,
    protein: nutrition?.protein || 0,
    fat: nutrition?.fat || 0,
    carbs: nutrition?.carbs || 0,
    needs_translation: !aiTranslated.translatedAll,
    translation_reason: aiTranslated.translatedAll ? null : 'pending',
    needs_product_review: uniqueMissing.length > 0,
    missing_products_summary: uniqueMissing,
    missing_products_count: uniqueMissing.length,
    publisher_id: draft?.authorId || '',
    publisher_name: draft?.authorName || draft?.authorEmail || 'Chef',
    source_draft_id: draft?.id || null,
    source_lang: sourceLang,
    created_at: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  recipePayload.tags = getRecipeTags(recipePayload, ingredientsList);

  return {
    recipeData: recipePayload,
    slug: finalSlug,
    missingProductsSummary: uniqueMissing,
    translatedAll: aiTranslated.translatedAll
  };
}
