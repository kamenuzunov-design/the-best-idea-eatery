import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { callGemini, getGeminiApiKey, getRemoteAIConfig } from './geminiClient';

const BATCH_SIZE = 15;
const META_STORAGE_KEY = 'price_update_meta';

/**
 * Checks whether a Gemini/Google API key is currently configured (remotely or locally).
 */
export async function hasConfiguredGoogleApiKey() {
  try {
    await getRemoteAIConfig();
  } catch {
    // Fallback to local key if remote fetch fails
  }
  return Boolean(getGeminiApiKey()?.trim());
}

/**
 * Fetches all active ingredients from Firestore if not already provided.
 */
export async function loadIngredientsForPriceUpdate() {
  const snap = await getDocs(collection(db, 'ingredients'));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((ing) => ing.is_deleted !== true);
}

/**
 * Persists metadata about the last AI price update in Firestore and localStorage.
 */
export async function savePriceUpdateMeta(meta) {
  const payload = {
    lastUpdatedAt: meta.lastUpdatedAt || new Date().toISOString(),
    updatedCount: Number(meta.updatedCount) || 0,
    totalCount: Number(meta.totalCount) || 0,
    mode: meta.mode || 'all',
    partial: Boolean(meta.partial)
  };
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
  try {
    await setDoc(doc(db, 'campaigns', 'price_update_meta'), payload, { merge: true });
  } catch {
    // Non-fatal if rules disallow meta doc write
  }
  return payload;
}

/**
 * Loads the last AI price update metadata from Firestore (with localStorage fallback).
 */
export async function loadPriceUpdateMeta() {
  try {
    const snap = await getDoc(doc(db, 'campaigns', 'price_update_meta'));
    if (snap.exists()) {
      const data = snap.data();
      try {
        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(data));
      } catch {
        // ignore
      }
      return data;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Requests current average European retail prices (EUR per 100g / 100ml) from Gemini AI
 * for a batch of ingredients and persists valid prices to Firestore.
 */
export async function updateEuropeanPricesWithAI({
  ingredients = [],
  mode = 'all', // 'all' | 'missing'
  signal = null,
  onProgress = null
}) {
  await getRemoteAIConfig();
  const apiKey = getGeminiApiKey()?.trim();
  if (!apiKey) {
    throw new Error('NO_API_KEY');
  }

  const targets = (ingredients || []).filter((ing) => {
    if (!ing?.id || ing.is_deleted === true) return false;
    if (mode === 'missing') {
      return !(Number(ing.price_per_100) > 0);
    }
    return true;
  });

  const total = targets.length;
  if (total === 0) {
    return { total: 0, processed: 0, updated: 0, skipped: 0, failedBatches: 0, lastError: '', changes: [], aborted: false };
  }

  let processed = 0;
  let updated = 0;
  let skipped = 0;
  let failedBatches = 0;
  let lastError = '';
  const changes = [];
  let aborted = false;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }

    const chunk = targets.slice(i, i + BATCH_SIZE);
    const payload = chunk.map((ing) => ({
      id: ing.id,
      name_en: ing.name?.en || ing.name_en || ing.name?.bg || ing.name_bg || ing.id,
      name_bg: ing.name?.bg || ing.name_bg || '',
      unit: ing.is_liquid ? '100ml' : '100g'
    }));

    const prompt = `You are a European grocery retail pricing analyst.
Estimate the current average European consumer retail price in EUR (€) per 100g (or per 100ml if unit is "100ml") for each culinary ingredient below.
Use realistic EU supermarket averages (e.g., 0.15 to 3.50 EUR for common produce/dairy/grains/meats, higher for saffron/pine nuts/truffles/spices).

Ingredients JSON:
${JSON.stringify(payload)}

Return ONLY valid JSON mapping each ingredient "id" to a positive numeric price in EUR (rounded to 2 decimals), with this exact structure:
{
  "prices": {
    "<id>": 0.45
  }
}`;

    let priceMap = {};
    let batchSucceeded = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) break;
      try {
        const res = await callGemini({
          apiKey,
          prompt,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1
          },
          timeoutMs: 25000
        });

        if (res?.data?.prices && typeof res.data.prices === 'object') {
          priceMap = res.data.prices;
          batchSucceeded = true;
          break;
        } else if (res?.data && typeof res.data === 'object') {
          priceMap = res.data;
          batchSucceeded = true;
          break;
        }
      } catch (err) {
        lastError = err?.message || 'AI request failed';
        console.warn(`AI price batch ${i}-${i + chunk.length} attempt ${attempt + 1} failed:`, lastError);
        if (attempt === 0) {
          await delay(1200);
        }
      }
    }

    if (signal?.aborted) {
      aborted = true;
      break;
    }

    if (!batchSucceeded) {
      failedBatches += 1;
      skipped += chunk.length;
    } else {
      const batch = writeBatch(db);
      let batchWrites = 0;
      const nowIso = new Date().toISOString();

      chunk.forEach((ing) => {
        const rawVal = priceMap[ing.id];
        const parsed = typeof rawVal === 'number' ? rawVal : parseFloat(rawVal);

        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 150) {
          const nextPrice = Number(parsed.toFixed(2));
          const prevPrice = Number(ing.price_per_100) || 0;

          batch.update(doc(db, 'ingredients', ing.id), {
            price_per_100: nextPrice,
            price_updated_at: nowIso,
            price_source: 'ai_europe_avg'
          });
          batchWrites += 1;
          updated += 1;

          changes.push({
            id: ing.id,
            name_bg: ing.name?.bg || ing.name_bg || ing.name_en || ing.id,
            name_en: ing.name?.en || ing.name_en || ing.name_bg || ing.id,
            is_liquid: Boolean(ing.is_liquid),
            prevPrice,
            nextPrice
          });
        } else {
          skipped += 1;
        }
      });

      if (batchWrites > 0) {
        try {
          await batch.commit();
        } catch (commitErr) {
          lastError = commitErr?.message || 'Firestore commit failed';
          failedBatches += 1;
          updated -= batchWrites;
          skipped += batchWrites;
        }
      }
    }

    processed += chunk.length;
    if (onProgress) {
      onProgress({
        total,
        processed,
        updated,
        skipped,
        failedBatches,
        lastError,
        recentChanges: changes.slice(-8)
      });
    }

    if (i + BATCH_SIZE < targets.length && !signal?.aborted) {
      await delay(400);
    }
  }

  let savedMeta = null;
  if (updated > 0) {
    savedMeta = await savePriceUpdateMeta({
      lastUpdatedAt: new Date().toISOString(),
      updatedCount: updated,
      totalCount: total,
      mode,
      partial: aborted || failedBatches > 0
    });
  }

  return { total, processed, updated, skipped, failedBatches, lastError, changes, aborted, savedMeta };
}
