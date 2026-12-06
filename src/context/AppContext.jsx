/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  collection,
  doc,
  onSnapshot,
  addDoc,
  updateDoc,
  setDoc,
  deleteDoc,
  getDocs
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { mockRecipes } from '../data/mockRecipes';
import { checkPantryExpirations } from '../lib/notificationService';
import {
  normalizeUnitId,
  GRAMS_PER_OZ,
  ML_PER_FL_OZ,
  OZ_PER_LB,
  FL_OZ_PER_CUP,
  FL_OZ_PER_PINT
} from '../lib/unitConverter';
import {
  normalizeShoppingList,
  normalizeShoppingGroups,
  resolveCatalogIngredient,
  buildHistoryTripPayload,
  copyTripItemsForActiveList,
  stripUndefinedDeep,
  generateTripId
} from '../lib/shoppingListUtils';

const AppContext = createContext();

function isPlainRecord(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function parsePositiveQuantity(rawQty, fallback = 1) {
  const parsed =
    typeof rawQty === 'string'
      ? Number(rawQty.trim().replace(',', '.'))
      : Number(rawQty);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readLocalArray(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPlainRecord);
  } catch (err) {
    console.warn(`Failed to load ${key} from localStorage:`, err);
    return [];
  }
}

function sortHistoryDesc(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter(isPlainRecord)
    .sort((a, b) =>
      String(b?.completedAt || '').localeCompare(String(a?.completedAt || ''))
    );
}

export const AppProvider = ({ children }) => {
  const { user } = useAuth();
  const { t } = useTranslation();

  const [pantry, setPantry] = useState([]);
  const [shoppingList, setShoppingListState] = useState([]);
  const [shoppingGroups, setShoppingGroupsState] = useState(() => normalizeShoppingGroups([]));
  const [shoppingHistory, setShoppingHistoryState] = useState([]);
  const [ingredientsList, setIngredientsList] = useState([]);
  const [measurementsList, setMeasurementsList] = useState([]);

  const pantryRef = useRef([]);
  const shoppingListRef = useRef([]);
  const shoppingGroupsRef = useRef(normalizeShoppingGroups([]));
  const shoppingHistoryRef = useRef([]);
  const ingredientsListRef = useRef([]);
  const ingredientsLoadedRef = useRef(false);
  const ingredientsLoadPromiseRef = useRef(null);
  const pantryTransferInFlightRef = useRef(false);
  const tripCompletionInFlightRef = useRef(false);

  const ensureIngredientsLoaded = useCallback(async () => {
    if (ingredientsLoadedRef.current) {
      return ingredientsListRef.current;
    }
    if (!ingredientsLoadPromiseRef.current) {
      ingredientsLoadPromiseRef.current = getDocs(collection(db, 'ingredients'))
        .then((snap) => {
          const active = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((ing) => ing.is_active !== false && ing.is_deleted !== true);
          ingredientsListRef.current = active;
          ingredientsLoadedRef.current = true;
          setIngredientsList(active);

          if (shoppingListRef.current.length > 0) {
            const validGroupIds = new Set((shoppingGroupsRef.current || []).map((g) => g.id));
            const enriched = normalizeShoppingList(shoppingListRef.current, validGroupIds, active, {
              deterministicUid: true
            });
            shoppingListRef.current = enriched;
            setShoppingListState(enriched);
          }

          return active;
        })
        .catch((err) => {
          console.warn('Failed to load ingredients catalog:', err);
          ingredientsLoadPromiseRef.current = null;
          return ingredientsListRef.current;
        });
    }
    return ingredientsLoadPromiseRef.current;
  }, []);

  // Load ingredients & measurements catalogs once on mount
  useEffect(() => {
    ensureIngredientsLoaded();
    getDocs(collection(db, 'measurements'))
      .then((snap) => {
        setMeasurementsList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
      .catch((err) => {
        console.warn('Failed to load measurements catalog:', err);
      });
  }, [ensureIngredientsLoaded]);

  // Sync shopping_list and shopping_groups from Firestore (or localStorage for guests)
  useEffect(() => {
    if (!user || user.role === 'guest') {
      const timer = setTimeout(() => {
        const localGroups = normalizeShoppingGroups(readLocalArray('shopping_groups'));
        const validGroupIds = new Set(localGroups.map((g) => g.id));
        const localList = normalizeShoppingList(
          readLocalArray('shopping_list'),
          validGroupIds,
          ingredientsListRef.current,
          { deterministicUid: true }
        );
        const localHistory = sortHistoryDesc(readLocalArray('shopping_history'));

        shoppingGroupsRef.current = localGroups;
        shoppingListRef.current = localList;
        shoppingHistoryRef.current = localHistory;

        setShoppingGroupsState(localGroups);
        setShoppingListState(localList);
        setShoppingHistoryState(localHistory);
      }, 0);
      return () => clearTimeout(timer);
    }

    const userRef = doc(db, 'users', user.uid);
    const unsubscribeUser = onSnapshot(
      userRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const groups = normalizeShoppingGroups(data.shopping_groups);
          const validGroupIds = new Set(groups.map((g) => g.id));
          const list = normalizeShoppingList(
            Array.isArray(data.shopping_list) ? data.shopping_list : [],
            validGroupIds,
            ingredientsListRef.current,
            { deterministicUid: true }
          );

          shoppingGroupsRef.current = groups;
          shoppingListRef.current = list;
          setShoppingGroupsState(groups);
          setShoppingListState(list);
        } else {
          const defaultGroups = normalizeShoppingGroups([]);
          shoppingGroupsRef.current = defaultGroups;
          shoppingListRef.current = [];
          setShoppingGroupsState(defaultGroups);
          setShoppingListState([]);
        }
      },
      (error) => {
        console.error('Error fetching shopping list from Firestore:', error);
      }
    );

    const historyRef = collection(db, 'users', user.uid, 'shopping_history');
    const unsubscribeHistory = onSnapshot(
      historyRef,
      (snapshot) => {
        const items = sortHistoryDesc(
          snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))
        );
        shoppingHistoryRef.current = items;
        setShoppingHistoryState(items);
      },
      (error) => {
        console.error('Error fetching shopping history from Firestore:', error);
      }
    );

    return () => {
      unsubscribeUser();
      unsubscribeHistory();
    };
  }, [user]);

  const setShoppingList = useCallback(
    async (newListOrFn) => {
      const baseList = shoppingListRef.current || [];
      const rawNext = typeof newListOrFn === 'function' ? newListOrFn(baseList) : newListOrFn;
      const validGroupIds = new Set((shoppingGroupsRef.current || []).map((g) => g.id));
      const normalized = normalizeShoppingList(rawNext, validGroupIds, ingredientsListRef.current, {
        deterministicUid: false
      });
      const cleaned = stripUndefinedDeep(normalized);

      shoppingListRef.current = cleaned;
      setShoppingListState(cleaned);

      if (!user || user.role === 'guest') {
        try {
          localStorage.setItem('shopping_list', JSON.stringify(cleaned));
        } catch (err) {
          console.warn('Failed to save shopping list to localStorage:', err);
        }
        return cleaned;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        await setDoc(userRef, { shopping_list: cleaned }, { merge: true });
        return cleaned;
      } catch (err) {
        console.error('Error saving shopping list to Firestore:', err);
        throw err;
      }
    },
    [user]
  );

  const setShoppingGroups = useCallback(
    async (newGroupsOrFn) => {
      const baseGroups = shoppingGroupsRef.current || normalizeShoppingGroups([]);
      const rawNext =
        typeof newGroupsOrFn === 'function' ? newGroupsOrFn(baseGroups) : newGroupsOrFn;
      const normalized = normalizeShoppingGroups(rawNext);
      const cleaned = stripUndefinedDeep(normalized);

      shoppingGroupsRef.current = cleaned;
      setShoppingGroupsState(cleaned);

      if (!user || user.role === 'guest') {
        try {
          localStorage.setItem('shopping_groups', JSON.stringify(cleaned));
        } catch (err) {
          console.warn('Failed to save shopping groups to localStorage:', err);
        }
        return cleaned;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        await setDoc(userRef, { shopping_groups: cleaned }, { merge: true });
        return cleaned;
      } catch (err) {
        console.error('Error saving shopping groups to Firestore:', err);
        throw err;
      }
    },
    [user]
  );

  const deleteShoppingGroup = useCallback(
    async (groupId) => {
      if (!groupId || groupId === 'general') return;
      const currentGroups = shoppingGroupsRef.current || normalizeShoppingGroups([]);
      const targetGroup = currentGroups.find((g) => g.id === groupId);
      if (!targetGroup || targetGroup.isSystem) return;

      const nextGroups = stripUndefinedDeep(
        normalizeShoppingGroups(currentGroups.filter((g) => g.id !== groupId))
      );
      const validGroupIds = new Set(nextGroups.map((g) => g.id));
      const nextList = stripUndefinedDeep(
        normalizeShoppingList(
          (shoppingListRef.current || []).map((item) =>
            item.groupId === groupId ? { ...item, groupId: 'general' } : item
          ),
          validGroupIds,
          ingredientsListRef.current,
          { deterministicUid: true }
        )
      );

      shoppingGroupsRef.current = nextGroups;
      shoppingListRef.current = nextList;
      setShoppingGroupsState(nextGroups);
      setShoppingListState(nextList);

      if (!user || user.role === 'guest') {
        try {
          localStorage.setItem('shopping_groups', JSON.stringify(nextGroups));
          localStorage.setItem('shopping_list', JSON.stringify(nextList));
        } catch (err) {
          console.warn('Failed to update localStorage after deleting group:', err);
        }
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        await setDoc(
          userRef,
          { shopping_groups: nextGroups, shopping_list: nextList },
          { merge: true }
        );
      } catch (err) {
        console.error('Error deleting shopping group in Firestore:', err);
        throw err;
      }
    },
    [user]
  );

  // Sync pantry from Firestore
  useEffect(() => {
    if (!user || user.role === 'guest') {
      const timer = setTimeout(() => {
        pantryRef.current = [];
        setPantry([]);
      }, 0);
      return () => clearTimeout(timer);
    }

    const pantryRefCol = collection(db, 'users', user.uid, 'pantry');
    const unsubscribe = onSnapshot(
      pantryRefCol,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        pantryRef.current = items;
        setPantry(items);
      },
      (error) => {
        console.error('Error fetching pantry:', error);
      }
    );

    return () => unsubscribe();
  }, [user]);

  // Smart Pantry Expiration Detector (Checks expiring items <= 2 days once a day)
  useEffect(() => {
    if (pantry && pantry.length > 0) {
      checkPantryExpirations(pantry, user?.uid, t);
    }
  }, [pantry, user, t]);

  const addPantryItem = useCallback(
    async (item) => {
      if (!user || user.role === 'guest') return null;
      try {
        const pantryColRef = collection(db, 'users', user.uid, 'pantry');
        const payload = stripUndefinedDeep({
          ...item,
          addedAt: new Date().toISOString()
        });
        return await addDoc(pantryColRef, payload);
      } catch (err) {
        console.error('Error adding pantry item:', err);
        throw err;
      }
    },
    [user]
  );

  const updatePantryItem = useCallback(
    async (id, data) => {
      if (!user || user.role === 'guest') return;
      try {
        const itemRef = doc(db, 'users', user.uid, 'pantry', id);
        await updateDoc(itemRef, stripUndefinedDeep(data));
      } catch (err) {
        console.error('Error updating pantry item:', err);
        throw err;
      }
    },
    [user]
  );

  const removePantryItem = useCallback(
    async (id) => {
      if (!user || user.role === 'guest') return;
      try {
        const itemRef = doc(db, 'users', user.uid, 'pantry', id);
        await deleteDoc(itemRef);
      } catch (err) {
        console.error('Error deleting pantry item:', err);
      }
    },
    [user]
  );

  // Helper to convert between compatible units (metric, imperial, and normalized discrete aliases)
  const convertToTargetUnit = (qty, fromUnit, toUnit) => {
    const amount = Number(qty) || 0;
    const f = normalizeUnitId(fromUnit || 'g');
    const target = normalizeUnitId(toUnit || 'g');
    if (f === target) return amount;

    const massUnits = ['g', 'kg', 'oz', 'lb'];
    if (massUnits.includes(f) && massUnits.includes(target)) {
      let grams = amount;
      if (f === 'kg') grams = amount * 1000;
      else if (f === 'oz') grams = amount * GRAMS_PER_OZ;
      else if (f === 'lb') grams = amount * OZ_PER_LB * GRAMS_PER_OZ;

      if (target === 'g') return grams;
      if (target === 'kg') return grams / 1000;
      if (target === 'oz') return grams / GRAMS_PER_OZ;
      if (target === 'lb') return grams / (OZ_PER_LB * GRAMS_PER_OZ);
    }

    const volumeUnits = ['ml', 'l', 'fl_oz', 'cup', 'pint'];
    if (volumeUnits.includes(f) && volumeUnits.includes(target)) {
      let ml = amount;
      if (f === 'l') ml = amount * 1000;
      else if (f === 'fl_oz') ml = amount * ML_PER_FL_OZ;
      else if (f === 'cup') ml = amount * FL_OZ_PER_CUP * ML_PER_FL_OZ;
      else if (f === 'pint') ml = amount * FL_OZ_PER_PINT * ML_PER_FL_OZ;

      if (target === 'ml') return ml;
      if (target === 'l') return ml / 1000;
      if (target === 'fl_oz') return ml / ML_PER_FL_OZ;
      if (target === 'cup') return ml / (FL_OZ_PER_CUP * ML_PER_FL_OZ);
      if (target === 'pint') return ml / (FL_OZ_PER_PINT * ML_PER_FL_OZ);
    }

    return null; // incompatible units
  };

  // Smart Upsert: merges quantity if item already exists in Pantry, or adds with full metadata & shelf life
  const upsertPantryItem = useCallback(
    async (itemPayload, dbIngredient = null, workingPantry = null) => {
      if (!user || user.role === 'guest') return null;

      const ingId =
        dbIngredient?.id ||
        itemPayload.ingredientId ||
        itemPayload.ingredient_id ||
        itemPayload.id ||
        '';
      const shelfDays = Number(
        dbIngredient?.meta?.average_shelf_life_days || itemPayload.shelfLifeDays || 7
      );
      const defaultExpDate = new Date();
      defaultExpDate.setDate(defaultExpDate.getDate() + shelfDays);
      const expDateStr = itemPayload.expirationDate || defaultExpDate.toISOString().split('T')[0];

      const nameBg =
        dbIngredient?.name_bg ||
        dbIngredient?.name?.bg ||
        itemPayload.nameBg ||
        itemPayload.name_bg ||
        (typeof itemPayload.name === 'string' ? itemPayload.name : itemPayload.name?.bg) ||
        '';
      const nameEn =
        dbIngredient?.name_en ||
        dbIngredient?.name?.en ||
        itemPayload.nameEn ||
        itemPayload.name_en ||
        (typeof itemPayload.name === 'string' ? itemPayload.name : itemPayload.name?.en) ||
        nameBg;
      const nameEs =
        dbIngredient?.name_es ||
        dbIngredient?.name?.es ||
        itemPayload.nameEs ||
        itemPayload.name_es ||
        itemPayload.name?.es ||
        nameEn;
      const nameIt =
        dbIngredient?.name_it ||
        dbIngredient?.name?.it ||
        itemPayload.nameIt ||
        itemPayload.name_it ||
        itemPayload.name?.it ||
        nameEn;
      const nameFr =
        dbIngredient?.name_fr ||
        dbIngredient?.name?.fr ||
        itemPayload.nameFr ||
        itemPayload.name_fr ||
        itemPayload.name?.fr ||
        nameEn;
      const nameDe =
        dbIngredient?.name_de ||
        dbIngredient?.name?.de ||
        itemPayload.nameDe ||
        itemPayload.name_de ||
        itemPayload.name?.de ||
        nameEn;

      const incomingQty = parsePositiveQuantity(
        itemPayload.quantity ?? itemPayload.quantityToBuy ?? itemPayload.amount ?? 1,
        1
      );
      const incomingUnit =
        itemPayload.unit ||
        itemPayload.unit_id ||
        dbIngredient?.units_mapping?.[0]?.unit_id ||
        'pcs';
      const category = dbIngredient?.classification?.main_group || itemPayload.category || 'other';

      const pantrySnapshot = Array.isArray(workingPantry)
        ? workingPantry
        : pantryRef.current || [];

      const existing = pantrySnapshot.find((p) => {
        if (ingId && p.ingredientId && String(p.ingredientId) === String(ingId)) return true;
        const pBg = String(p.nameBg || p.name?.bg || '')
          .toLowerCase()
          .trim();
        const pEn = String(p.nameEn || p.name?.en || '')
          .toLowerCase()
          .trim();
        if (nameBg && pBg && pBg === nameBg.toLowerCase().trim()) return true;
        if (nameEn && pEn && pEn === nameEn.toLowerCase().trim()) return true;
        return false;
      });

      if (existing) {
        const converted = convertToTargetUnit(incomingQty, incomingUnit, existing.unit);
        if (converted !== null) {
          const nextQty = Number(((Number(existing.quantity) || 0) + converted).toFixed(2));
          const nextCategory =
            existing.category && existing.category !== 'other' ? existing.category : category;
          await updatePantryItem(existing.id, {
            quantity: nextQty,
            expirationDate: expDateStr,
            category: nextCategory
          });
          if (Array.isArray(workingPantry)) {
            existing.quantity = nextQty;
            existing.expirationDate = expDateStr;
            existing.category = nextCategory;
          }
          return { action: 'updated', id: existing.id };
        }
      }

      const newDocPayload = {
        ingredientId: ingId || `custom_${Date.now()}`,
        nameBg: nameBg || nameEn,
        nameEn: nameEn || nameBg,
        nameEs,
        nameIt,
        nameFr,
        nameDe,
        name: {
          bg: nameBg || nameEn,
          en: nameEn || nameBg,
          es: nameEs || nameEn,
          it: nameIt || nameEn,
          fr: nameFr || nameEn,
          de: nameDe || nameEn
        },
        category,
        quantity: Number(incomingQty.toFixed(2)),
        unit: incomingUnit,
        expirationDate: expDateStr
      };

      const docRef = await addPantryItem(newDocPayload);
      if (Array.isArray(workingPantry)) {
        workingPantry.push({
          id: docRef?.id || `pending_${Date.now()}_${workingPantry.length}`,
          ...newDocPayload
        });
      }
      return { action: 'added', id: docRef?.id };
    },
    [user, addPantryItem, updatePantryItem]
  );

  // Catalog-only smart transfer from Shopping List to Pantry (never mutates shoppingList)
  const addShoppingItemsToPantry = useCallback(
    async (itemsToAdd = [], catalogOverride = null) => {
      const isGuestUser = !user || user.role === 'guest';
      if (pantryTransferInFlightRef.current) {
        return {
          addedCount: 0,
          skippedCount: 0,
          failedCount: 0,
          addedUids: [],
          skippedUids: [],
          requiresAuth: isGuestUser,
          inFlight: true
        };
      }

      pantryTransferInFlightRef.current = true;
      try {
        const catalog = Array.isArray(catalogOverride)
          ? catalogOverride
          : await ensureIngredientsLoaded();

        const candidates = Array.isArray(itemsToAdd) ? itemsToAdd : [];
        const catalogMatches = [];
        const skippedUids = [];

        candidates.forEach((item) => {
          if (!isPlainRecord(item)) return;
          const uid = item.uid || item.itemId || item.id || '';
          const dbIng = resolveCatalogIngredient(item, catalog);
          if (!dbIng) {
            if (uid) skippedUids.push(uid);
          } else {
            catalogMatches.push({ item, dbIng, uid });
          }
        });

        if (isGuestUser) {
          return {
            addedCount: 0,
            skippedCount: skippedUids.length,
            failedCount: 0,
            addedUids: [],
            skippedUids,
            requiresAuth: true
          };
        }

        // Aggregate compatible quantities per dbIng.id to prevent duplicate pantry writes
        const bucketsByIngId = new Map();
        catalogMatches.forEach(({ item, dbIng, uid }) => {
          const ingKey = String(dbIng.id);
          const qty = parsePositiveQuantity(item.quantityToBuy ?? item.amount ?? item.quantity ?? 1, 1);
          const unit = item.unit || item.unit_id || dbIng?.units_mapping?.[0]?.unit_id || 'pcs';

          if (!bucketsByIngId.has(ingKey)) {
            bucketsByIngId.set(ingKey, [
              {
                payload: item,
                dbIng,
                uids: uid ? [uid] : [],
                qty,
                unit
              }
            ]);
            return;
          }

          const existingBuckets = bucketsByIngId.get(ingKey);
          let merged = false;
          for (const bucket of existingBuckets) {
            const converted = convertToTargetUnit(qty, unit, bucket.unit);
            if (converted !== null) {
              bucket.qty += converted;
              if (uid) bucket.uids.push(uid);
              merged = true;
              break;
            }
          }
          if (!merged) {
            existingBuckets.push({
              payload: item,
              dbIng,
              uids: uid ? [uid] : [],
              qty,
              unit
            });
          }
        });

        const workingPantry = (pantryRef.current || []).map((p) => ({ ...p }));
        const addedUids = [];
        let failedCount = 0;

        for (const buckets of bucketsByIngId.values()) {
          for (const bucket of buckets) {
            try {
              await upsertPantryItem(
                {
                  ...bucket.payload,
                  ingredientId: bucket.dbIng.id,
                  ingredient_id: bucket.dbIng.id,
                  quantity: Number(bucket.qty.toFixed(2)),
                  unit: bucket.unit,
                  unit_id: bucket.unit
                },
                bucket.dbIng,
                workingPantry
              );
              addedUids.push(...bucket.uids);
            } catch (err) {
              console.error('Failed adding shopping item to pantry:', err);
              failedCount += Math.max(1, bucket.uids.length);
            }
          }
        }

        return {
          addedCount: addedUids.length,
          skippedCount: skippedUids.length,
          failedCount,
          addedUids,
          skippedUids,
          requiresAuth: false
        };
      } finally {
        pantryTransferInFlightRef.current = false;
      }
    },
    [user, ensureIngredientsLoaded, upsertPantryItem]
  );

  // Archive active shopping trip into immutable shopping_history and clear active shoppingList
  const completeShoppingTrip = useCallback(
    async ({
      addCheckedCatalogToPantry = true,
      note = '',
      totalAmount = null,
      catalogOverride = null
    } = {}) => {
      if (tripCompletionInFlightRef.current) return null;
      const rawList = shoppingListRef.current || [];
      if (rawList.length === 0) return null;

      tripCompletionInFlightRef.current = true;
      try {
        const catalog = Array.isArray(catalogOverride)
          ? catalogOverride
          : await ensureIngredientsLoaded();

        const currentGroups = normalizeShoppingGroups(shoppingGroupsRef.current);
        const validGroupIds = new Set(currentGroups.map((g) => g.id));
        const currentList = normalizeShoppingList(rawList, validGroupIds, catalog, {
          deterministicUid: true
        });
        const checkedItems = currentList.filter((item) => item.checked);

        let addedToPantryCount = 0;
        let skippedNonCatalogCount = 0;

        const isAuthUser = Boolean(user && user.role !== 'guest');
        if (addCheckedCatalogToPantry && checkedItems.length > 0 && isAuthUser) {
          const transferResult = await addShoppingItemsToPantry(checkedItems, catalog);
          addedToPantryCount = transferResult.addedCount || 0;
          skippedNonCatalogCount = transferResult.skippedCount || 0;
        }

        const tripPayload = stripUndefinedDeep(
          buildHistoryTripPayload({
            shoppingList: currentList,
            shoppingGroups: currentGroups,
            note,
            totalAmount,
            addedToPantryCount,
            skippedNonCatalogCount,
            ingredientsList: catalog
          })
        );

        let tripId;
        if (isAuthUser) {
          try {
            const historyColRef = collection(db, 'users', user.uid, 'shopping_history');
            const docRef = await addDoc(historyColRef, tripPayload);
            tripId = docRef.id;
          } catch (err) {
            console.error('Error archiving shopping trip to Firestore:', err);
            throw err;
          }
        } else {
          tripId = generateTripId();
          const guestTrip = { id: tripId, ...tripPayload };
          const nextHistory = sortHistoryDesc([guestTrip, ...(shoppingHistoryRef.current || [])]);
          shoppingHistoryRef.current = nextHistory;
          setShoppingHistoryState(nextHistory);
          try {
            localStorage.setItem('shopping_history', JSON.stringify(nextHistory));
          } catch (err) {
            console.warn('Failed to save shopping history to localStorage:', err);
          }
        }

        // Clear active shoppingList only after archive write succeeded (preserving shoppingGroups)
        await setShoppingList([]);

        return {
          tripId,
          trip: { id: tripId, ...tripPayload },
          addedToPantryCount,
          skippedNonCatalogCount
        };
      } finally {
        tripCompletionInFlightRef.current = false;
      }
    },
    [user, ensureIngredientsLoaded, addShoppingItemsToPantry, setShoppingList]
  );

  const copyHistoryTripToShoppingList = useCallback(
    async (trip) => {
      if (!trip || !Array.isArray(trip.itemsSnapshot) || trip.itemsSnapshot.length === 0) {
        return [];
      }
      const copied = copyTripItemsForActiveList(
        trip,
        shoppingGroupsRef.current,
        ingredientsListRef.current
      );
      if (copied.length === 0) return [];

      await setShoppingList((prev) => {
        const base = Array.isArray(prev) ? prev : [];
        const offset = base.length;
        const appended = copied.map((item, idx) => ({
          ...item,
          order: offset + idx
        }));
        return [...base, ...appended];
      });

      return copied;
    },
    [setShoppingList]
  );

  // Automatically deduct used recipe ingredients from Pantry after finishing cooking
  const deductRecipeFromPantry = async (recipeIngredients = [], scaleFactor = 1) => {
    if (!user || user.role === 'guest' || !Array.isArray(pantry) || pantry.length === 0) {
      return { deductedCount: 0, depletedCount: 0 };
    }
    let deductedCount = 0;
    let depletedCount = 0;

    for (const rIng of recipeIngredients) {
      if (!rIng || rIng.sub_recipe_id) continue;
      const rId = rIng.ingredient_id || rIng.id || '';
      const rNameBg = String(rIng.ingredient_bg || rIng.name_bg || rIng.name || '')
        .toLowerCase()
        .trim();
      const rNameEn = String(rIng.ingredient_en || rIng.name_en || rIng.name || '')
        .toLowerCase()
        .trim();

      const matchedPantryItem = pantry.find((p) => {
        if (rId && p.ingredientId && String(p.ingredientId) === String(rId)) return true;
        const pBg = String(p.nameBg || p.name?.bg || '')
          .toLowerCase()
          .trim();
        const pEn = String(p.nameEn || p.name?.en || '')
          .toLowerCase()
          .trim();
        if (rNameBg && pBg && pBg === rNameBg) return true;
        if (rNameEn && pEn && pEn === rNameEn) return true;
        return false;
      });

      if (!matchedPantryItem) continue;

      const rawUsed = (Number(rIng.amount ?? rIng.quantity ?? 0) || 0) * (Number(scaleFactor) || 1);
      if (rawUsed <= 0) continue;

      const rUnit = rIng.unit_id || rIng.unit || matchedPantryItem.unit;
      const convertedUsed = convertToTargetUnit(rawUsed, rUnit, matchedPantryItem.unit);

      if (convertedUsed !== null) {
        const currentQty = Number(matchedPantryItem.quantity) || 0;
        const remaining = Number((currentQty - convertedUsed).toFixed(2));
        if (remaining <= 0.01) {
          await removePantryItem(matchedPantryItem.id);
          depletedCount++;
          deductedCount++;
        } else {
          await updatePantryItem(matchedPantryItem.id, { quantity: remaining });
          deductedCount++;
        }
      }
    }

    return { deductedCount, depletedCount };
  };

  const generateShoppingList = (missingItems) => {
    const items = Array.isArray(missingItems) ? missingItems : [];
    setShoppingList((prev) => [...(Array.isArray(prev) ? prev : []), ...items]);
    alert(`Added ${items.length} items to your shopping list!`);
  };

  return (
    <AppContext.Provider
      value={{
        pantry,
        addPantryItem,
        upsertPantryItem,
        deductRecipeFromPantry,
        updatePantryItem,
        removePantryItem,
        recipes: mockRecipes,
        ingredientsList,
        measurementsList,
        ensureIngredientsLoaded,
        shoppingList,
        setShoppingList,
        generateShoppingList,
        shoppingGroups,
        setShoppingGroups,
        deleteShoppingGroup,
        shoppingHistory,
        addShoppingItemsToPantry,
        completeShoppingTrip,
        copyHistoryTripToShoppingList
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => useContext(AppContext);
