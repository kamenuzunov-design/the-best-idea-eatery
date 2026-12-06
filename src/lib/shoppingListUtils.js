import { findBestIngredientMatch, scoreIngredientMatch } from './ingredientMatcher.js';

export const SYSTEM_GROUP_GENERAL = {
  id: 'general',
  name: '',
  isSystem: true,
  presetKey: 'general',
  color: '#d4af35',
  icon: 'shopping_basket',
  order: 0,
  collapsed: false
};

export const STORE_PRESETS = [
  { presetKey: 'lidl', color: '#0050aa', icon: 'storefront', defaultName: 'Lidl' },
  { presetKey: 'kaufland', color: '#e10915', icon: 'local_mall', defaultName: 'Kaufland' },
  { presetKey: 'billa', color: '#f59e0b', icon: 'shopping_bag', defaultName: 'Billa' },
  { presetKey: 'fantastiko', color: '#ef4444', icon: 'store', defaultName: 'Fantastiko' },
  { presetKey: 'market', color: '#10b981', icon: 'eco', defaultName: 'Market' },
  { presetKey: 'pharmacy', color: '#06b6d4', icon: 'local_pharmacy', defaultName: 'Pharmacy' }
];

export const GROUP_COLOR_PALETTE = [
  '#d4af35',
  '#0050aa',
  '#e10915',
  '#f59e0b',
  '#ef4444',
  '#10b981',
  '#06b6d4',
  '#8b5cf6',
  '#ec4899',
  '#64748b'
];

export const GROUP_ICON_OPTIONS = [
  'shopping_basket',
  'storefront',
  'local_mall',
  'shopping_bag',
  'store',
  'eco',
  'local_pharmacy',
  'bakery_dining',
  'local_bar',
  'pets',
  'home'
];

const SUPPORTED_LANGS = ['bg', 'en', 'es', 'it', 'fr', 'de'];

export function generateShoppingItemUid() {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateGroupId() {
  return `grp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateTripId() {
  return `trip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function stripUndefinedDeep(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item));
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const cleaned = {};
      for (const [key, val] of Object.entries(value)) {
        if (val !== undefined) {
          cleaned[key] = stripUndefinedDeep(val);
        }
      }
      return cleaned;
    }
  }
  return value;
}

function cleanStr(val) {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '[object Object]' ? '' : trimmed;
  }
  return '';
}

function normalizeMatchText(val) {
  return cleanStr(val)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parsePositiveQuantity(rawQty, fallback = 1) {
  const parsedQty =
    typeof rawQty === 'string'
      ? Number(rawQty.trim().replace(',', '.'))
      : Number(rawQty);
  return Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : fallback;
}

function stripParentheticalNotes(val) {
  return normalizeMatchText(val).replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

function getActiveCatalog(ingredientsList) {
  if (!Array.isArray(ingredientsList)) return [];
  return ingredientsList.filter((ing) => ing && ing.is_active !== false && ing.is_deleted !== true);
}

function isSyntheticCatalogId(rawId) {
  if (!rawId) return true;
  const lower = String(rawId).trim().toLowerCase();
  return (
    !lower ||
    lower.startsWith('custom_') ||
    lower.startsWith('fallback_') ||
    lower.startsWith('wine-')
  );
}

function extractLocalizedCandidates(ing) {
  if (!ing) return [];
  const candidates = [];
  if (typeof ing.name === 'string') {
    candidates.push(ing.name);
  } else if (ing.name && typeof ing.name === 'object') {
    for (const lang of SUPPORTED_LANGS) {
      if (ing.name[lang]) candidates.push(ing.name[lang]);
    }
  }
  for (const lang of SUPPORTED_LANGS) {
    if (ing[`name_${lang}`]) candidates.push(ing[`name_${lang}`]);
  }
  return candidates.map(normalizeMatchText).filter(Boolean);
}

/**
 * Exact/normalized localized name lookup against active ingredientsList.
 * Used by Add form & inline rename for live Catalog vs Free-form matching.
 */
export function matchCatalogByExactName(name, ingredientsList = []) {
  const needle = normalizeMatchText(name);
  if (!needle) return null;
  const active = getActiveCatalog(ingredientsList);
  if (active.length === 0) return null;

  for (const ing of active) {
    const candidates = extractLocalizedCandidates(ing);
    if (candidates.includes(needle)) {
      return ing;
    }
  }

  for (const ing of active) {
    const candidates = extractLocalizedCandidates(ing).map(stripParentheticalNotes).filter(Boolean);
    if (candidates.includes(needle)) {
      return ing;
    }
  }

  return null;
}

/**
 * Resolves a shopping list item to an active catalog ingredient, or null if non-catalog / wine.
 */
export function resolveCatalogIngredient(item, ingredientsList = []) {
  if (!item || !Array.isArray(ingredientsList) || ingredientsList.length === 0) {
    return null;
  }

  const rawIdCandidate = item.ingredient_id || item.ingredientId || item.id || '';
  if (
    item.isWine === true ||
    String(rawIdCandidate).trim().toLowerCase().startsWith('wine-') ||
    item.isCatalogItem === false
  ) {
    return null;
  }

  const activeCatalog = getActiveCatalog(ingredientsList);
  if (activeCatalog.length === 0) return null;

  // 1. Direct ID / slug match (ignoring synthetic prefixes)
  const rawId = cleanStr(item.ingredient_id) || cleanStr(item.ingredientId) || cleanStr(item.id);
  if (rawId && !isSyntheticCatalogId(rawId)) {
    const idMatch = activeCatalog.find(
      (ing) => String(ing.id) === rawId || (ing.slug && String(ing.slug) === rawId)
    );
    if (idMatch) return idMatch;
  }

  // 2. Prefer exact/normalized localized match (including diacritic folding and name_es)
  const nameObj = item.name && typeof item.name === 'object' ? item.name : null;
  const plainName = typeof item.name === 'string' ? cleanStr(item.name) : '';

  const qBg = cleanStr(item.name_bg) || cleanStr(item.nameBg) || cleanStr(item.ingredient_bg) || cleanStr(nameObj?.bg);
  const qEn = cleanStr(item.name_en) || cleanStr(item.nameEn) || cleanStr(item.ingredient_en) || cleanStr(nameObj?.en);
  const qEs = cleanStr(item.name_es) || cleanStr(item.nameEs) || cleanStr(item.ingredient_es) || cleanStr(nameObj?.es);
  const qIt = cleanStr(item.name_it) || cleanStr(item.nameIt) || cleanStr(item.ingredient_it) || cleanStr(nameObj?.it);
  const qFr = cleanStr(item.name_fr) || cleanStr(item.nameFr) || cleanStr(item.ingredient_fr) || cleanStr(nameObj?.fr);
  const qDe = cleanStr(item.name_de) || cleanStr(item.nameDe) || cleanStr(item.ingredient_de) || cleanStr(nameObj?.de);

  const exactCandidates = [qBg, qEn, qEs, qIt, qFr, qDe, plainName].filter(Boolean);
  if (exactCandidates.length === 0) {
    return null;
  }

  for (const candidateName of exactCandidates) {
    const exactMatch = matchCatalogByExactName(candidateName, activeCatalog);
    if (exactMatch) return exactMatch;
  }

  // 3. Fallback to intelligent ingredient matcher for strong matches only (>= 800: exact/parenthetical/plural)
  const queryObj = {
    name: plainName || qEn || qBg || qEs || qIt || qFr || qDe,
    name_bg: qBg || plainName,
    name_en: qEn || plainName,
    name_it: qIt || plainName,
    name_fr: qFr || plainName,
    name_de: qDe || plainName
  };

  const bestMatch = findBestIngredientMatch(queryObj, activeCatalog);
  if (bestMatch && scoreIngredientMatch(bestMatch, queryObj) >= 800) {
    return bestMatch;
  }

  return null;
}

function makeDeterministicUid(raw, index, seenUids) {
  const seed = cleanStr(raw.ingredient_id) ||
    cleanStr(raw.id) ||
    cleanStr(raw.nameBg) ||
    cleanStr(raw.nameEn) ||
    (typeof raw.name === 'string' ? cleanStr(raw.name) : '') ||
    'item';
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04ff]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'item';
  let candidate = `legacy_${index}_${slug}`;
  let suffix = 1;
  while (seenUids.has(candidate)) {
    candidate = `legacy_${index}_${slug}_${suffix++}`;
  }
  return candidate;
}

export function normalizeShoppingItem(raw = {}, index = 0, ingredientsList = [], options = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const { deterministicUid = false, seenUids = null } = options;

  let uid = cleanStr(source.uid) || cleanStr(source.itemId);
  if (!uid) {
    uid = deterministicUid
      ? makeDeterministicUid(source, index, seenUids || new Set())
      : generateShoppingItemUid();
  }
  if (seenUids) {
    if (seenUids.has(uid)) {
      uid = deterministicUid ? `${uid}_${index}` : generateShoppingItemUid();
    }
    seenUids.add(uid);
  }

  const rawGroupId = cleanStr(source.groupId);
  const groupId = rawGroupId || 'general';

  const parsedOrder = Number(source.order);
  const order = Number.isFinite(parsedOrder) ? parsedOrder : index;

  const checked = Boolean(source.checked);
  const note = typeof source.note === 'string' ? source.note : (source.note == null ? '' : String(source.note));

  const rawQty = source.quantityToBuy ?? source.amount ?? source.quantity ?? 1;
  const quantityToBuy = parsePositiveQuantity(rawQty, 1);

  const resolvedUnit = cleanStr(source.unit) || cleanStr(source.unit_id) || 'pcs';

  const rawId = cleanStr(source.ingredient_id) || cleanStr(source.ingredientId) || cleanStr(source.id);
  const isWine = source.isWine === true || rawId.toLowerCase().startsWith('wine-');

  let matchedIng = null;
  let isCatalogItem = false;

  if (!isWine && source.isCatalogItem !== false) {
    if (Array.isArray(ingredientsList) && ingredientsList.length > 0) {
      matchedIng = resolveCatalogIngredient(source, ingredientsList);
      isCatalogItem = Boolean(matchedIng);
    } else if (typeof source.isCatalogItem === 'boolean') {
      isCatalogItem = source.isCatalogItem;
    } else {
      isCatalogItem = Boolean(rawId && !isSyntheticCatalogId(rawId));
    }
  }

  const nameObj = source.name && typeof source.name === 'object' ? source.name : null;
  const plainName = typeof source.name === 'string' ? cleanStr(source.name) : '';

  const nameBg =
    cleanStr(source.nameBg) ||
    cleanStr(source.name_bg) ||
    cleanStr(source.ingredient_bg) ||
    cleanStr(nameObj?.bg) ||
    cleanStr(matchedIng?.name_bg) ||
    cleanStr(matchedIng?.name?.bg) ||
    plainName ||
    '';

  const nameEn =
    cleanStr(source.nameEn) ||
    cleanStr(source.name_en) ||
    cleanStr(source.ingredient_en) ||
    cleanStr(nameObj?.en) ||
    cleanStr(matchedIng?.name_en) ||
    cleanStr(matchedIng?.name?.en) ||
    plainName ||
    nameBg ||
    '';

  const ingredientId = isWine
    ? (cleanStr(source.ingredient_id) || rawId || null)
    : source.isCatalogItem === false
      ? null
      : (matchedIng ? matchedIng.id : (cleanStr(source.ingredient_id) || cleanStr(source.ingredientId) || null));

  const normalized = {
    ...source,
    uid,
    groupId,
    order,
    checked,
    note,
    quantityToBuy,
    unit: resolvedUnit,
    unit_id: resolvedUnit,
    ingredient_id: ingredientId,
    isCatalogItem,
    name: source.name ?? (nameBg || nameEn || ''),
    nameBg,
    nameEn
  };

  if (isWine) {
    normalized.isWine = true;
  }

  return stripUndefinedDeep(normalized);
}

export function normalizeShoppingList(list, validGroupIds = null, ingredientsList = [], options = {}) {
  if (!Array.isArray(list)) return [];

  let validSet = null;
  if (validGroupIds instanceof Set) {
    validSet = new Set(validGroupIds);
    validSet.add('general');
  } else if (Array.isArray(validGroupIds)) {
    validSet = new Set(validGroupIds);
    validSet.add('general');
  }

  const seenUids = new Set();
  return list
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map((item, idx) => {
      const normalized = normalizeShoppingItem(item, idx, ingredientsList, {
        ...options,
        seenUids
      });
      if (validSet && !validSet.has(normalized.groupId)) {
        normalized.groupId = 'general';
      }
      return normalized;
    });
}

export function normalizeShoppingGroups(groups) {
  const input = Array.isArray(groups) ? groups : [];
  const seen = new Set();
  const normalized = [];

  input.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const id = cleanStr(raw.id);
    if (!id || seen.has(id)) return;
    seen.add(id);

    const parsedOrder = Number(raw.order);
    const order = Number.isFinite(parsedOrder) ? parsedOrder : idx;

    if (id === 'general') {
      normalized.push({
        id: 'general',
        name: typeof raw.name === 'string' ? raw.name : '',
        isSystem: true,
        presetKey: 'general',
        color: cleanStr(raw.color) || SYSTEM_GROUP_GENERAL.color,
        icon: cleanStr(raw.icon) || SYSTEM_GROUP_GENERAL.icon,
        order,
        collapsed: Boolean(raw.collapsed)
      });
    } else {
      normalized.push({
        id,
        name: typeof raw.name === 'string' ? raw.name : '',
        isSystem: false,
        presetKey: raw.presetKey ? cleanStr(raw.presetKey) : null,
        color: cleanStr(raw.color) || '#d4af35',
        icon: cleanStr(raw.icon) || 'storefront',
        order,
        collapsed: Boolean(raw.collapsed)
      });
    }
  });

  if (!seen.has('general')) {
    normalized.unshift({ ...SYSTEM_GROUP_GENERAL });
  }

  normalized.sort((a, b) => a.order - b.order);
  return normalized.map((grp, idx) => ({
    ...grp,
    order: idx
  }));
}

/**
 * Moves an item up or down strictly within its own store group,
 * swapping with the adjacent item in the same groupId and reassigning sequential order values.
 */
export function moveItemInGroup(list, uid, direction) {
  if (!Array.isArray(list) || !uid || (direction !== 'up' && direction !== 'down')) {
    return Array.isArray(list) ? list : [];
  }

  const ordered = list
    .map((item, idx) => ({
      item,
      sortOrder: Number.isFinite(Number(item?.order)) ? Number(item.order) : idx,
      idx
    }))
    .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.idx - b.idx))
    .map((entry) => ({ ...entry.item }));

  const targetArrayIdx = ordered.findIndex((item) => item.uid === uid);
  if (targetArrayIdx === -1) return list;

  const targetGroupId = ordered[targetArrayIdx].groupId || 'general';
  const groupIndices = [];
  ordered.forEach((item, idx) => {
    if ((item.groupId || 'general') === targetGroupId) {
      groupIndices.push(idx);
    }
  });

  const posInGroup = groupIndices.indexOf(targetArrayIdx);
  if (posInGroup === -1) return list;

  const neighborPos = direction === 'up' ? posInGroup - 1 : posInGroup + 1;
  if (neighborPos < 0 || neighborPos >= groupIndices.length) {
    return ordered.map((item, idx) => ({ ...item, order: idx }));
  }

  const swapArrayIdx = groupIndices[neighborPos];
  const temp = ordered[targetArrayIdx];
  ordered[targetArrayIdx] = ordered[swapArrayIdx];
  ordered[swapArrayIdx] = temp;

  return ordered.map((item, idx) => ({
    ...item,
    order: idx
  }));
}

function resolveSnapshotNameString(item) {
  if (typeof item.name === 'string' && cleanStr(item.name)) {
    return cleanStr(item.name);
  }
  if (item.name && typeof item.name === 'object') {
    const first = cleanStr(item.name.bg) || cleanStr(item.name.en) || Object.values(item.name).map(cleanStr).find(Boolean);
    if (first) return first;
  }
  return cleanStr(item.nameBg) || cleanStr(item.nameEn) || cleanStr(item.ingredient_id) || '';
}

export function buildHistoryTripPayload({
  shoppingList = [],
  shoppingGroups = [],
  note = '',
  totalAmount = null,
  addedToPantryCount = 0,
  skippedNonCatalogCount = 0,
  ingredientsList = []
}) {
  const groups = normalizeShoppingGroups(shoppingGroups);
  const validGroupIds = new Set(groups.map((g) => g.id));
  const items = normalizeShoppingList(shoppingList, validGroupIds, ingredientsList, {
    deterministicUid: true
  });

  let parsedAmount = null;
  if (totalAmount !== null && totalAmount !== undefined && totalAmount !== '') {
    const num =
      typeof totalAmount === 'string'
        ? Number(totalAmount.trim().replace(',', '.'))
        : Number(totalAmount);
    if (Number.isFinite(num) && num >= 0) {
      parsedAmount = Number(num.toFixed(2));
    }
  }

  const groupsSnapshot = groups.map((g) => ({
    id: g.id,
    name: g.name || '',
    isSystem: Boolean(g.isSystem),
    presetKey: g.presetKey ?? null,
    color: g.color || '#d4af35',
    icon: g.icon || 'shopping_basket',
    order: Number(g.order) || 0
  }));

  const itemsSnapshot = items.map((item) => ({
    uid: item.uid,
    groupId: item.groupId || 'general',
    name: resolveSnapshotNameString(item),
    nameBg: item.nameBg || '',
    nameEn: item.nameEn || '',
    quantityToBuy: Number(item.quantityToBuy ?? 1),
    unit: item.unit || item.unit_id || 'pcs',
    unit_id: item.unit_id || item.unit || 'pcs',
    note: item.note || '',
    checked: Boolean(item.checked),
    ingredient_id: item.ingredient_id ?? null,
    isCatalogItem: Boolean(item.isCatalogItem),
    isWine: Boolean(item.isWine)
  }));

  return stripUndefinedDeep({
    completedAt: new Date().toISOString(),
    note: typeof note === 'string' ? note.trim() : '',
    totalAmount: parsedAmount,
    currency: 'EUR',
    addedToPantryCount: Math.max(0, Number(addedToPantryCount) || 0),
    skippedNonCatalogCount: Math.max(0, Number(skippedNonCatalogCount) || 0),
    totalItemsCount: itemsSnapshot.length,
    boughtItemsCount: itemsSnapshot.filter((i) => i.checked).length,
    groupsSnapshot,
    itemsSnapshot
  });
}

export function copyTripItemsForActiveList(trip, shoppingGroups = [], ingredientsList = []) {
  if (!trip || !Array.isArray(trip.itemsSnapshot) || trip.itemsSnapshot.length === 0) {
    return [];
  }

  const groups = normalizeShoppingGroups(shoppingGroups);
  const validGroupIds = new Set(groups.map((g) => g.id));

  return trip.itemsSnapshot
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map((item, idx) => {
      const targetGroupId = item.groupId && validGroupIds.has(item.groupId) ? item.groupId : 'general';
      return normalizeShoppingItem(
        {
          ...item,
          uid: generateShoppingItemUid(),
          checked: false,
          groupId: targetGroupId,
          order: idx
        },
        idx,
        ingredientsList,
        { deterministicUid: false }
      );
    });
}
