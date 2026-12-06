import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getLocalizedField } from '../lib/localeUtils';
import {
  normalizeUnitId,
  convertQuantityToSystem,
  formatQuantity
} from '../lib/unitConverter';
import {
  STORE_PRESETS,
  GROUP_COLOR_PALETTE,
  GROUP_ICON_OPTIONS,
  generateShoppingItemUid,
  generateGroupId,
  normalizeShoppingItem,
  moveItemInGroup,
  matchCatalogByExactName,
  resolveCatalogIngredient
} from '../lib/shoppingListUtils';

const STANDARD_UNITS = ['pcs', 'g', 'kg', 'ml', 'l', 'oz', 'fl_oz', 'lb'];

const ShoppingList = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const { templateId } = useTheme();
  const {
    shoppingList = [],
    setShoppingList,
    shoppingGroups = [],
    setShoppingGroups,
    deleteShoppingGroup,
    shoppingHistory = [],
    ingredientsList = [],
    measurementsList = [],
    addShoppingItemsToPantry,
    completeShoppingTrip,
    copyHistoryTripToShoppingList
  } = useAppContext();

  const currentLang = i18n.language || 'bg';
  const unitSystem = user?.preferences?.unit_system || 'metric';

  const containerLayoutClass =
    templateId === 'artisan-gold'
      ? 'lg:max-w-[1000px] lg:px-12'
      : 'lg:max-w-[1200px] lg:px-8 xl:px-10';

  // Top-level tabs: 'list' | 'history'
  const [activeTab, setActiveTab] = useState('list');

  // Focus Mode ("Режим Пазаруване / Цял екран")
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [focusFilter, setFocusFilter] = useState('all'); // 'all' | 'remaining'
  const [focusGroupFilter, setFocusGroupFilter] = useState('all'); // 'all' | groupId

  // Add Product Form state
  const [addName, setAddName] = useState('');
  const [addQty, setAddQty] = useState('1');
  const [addUnit, setAddUnit] = useState('pcs');
  const [addGroupId, setAddGroupId] = useState('general');
  const [addNote, setAddNote] = useState('');
  const [showAddNote, setShowAddNote] = useState(false);
  const [selectedCatalogIng, setSelectedCatalogIng] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedSuggestionIdx, setHighlightedSuggestionIdx] = useState(-1);
  const addWrapperRef = useRef(null);

  // Inline Edit state
  const [editingUid, setEditingUid] = useState(null);
  const [editDraft, setEditDraft] = useState({
    name: '',
    quantityToBuy: '1',
    unit: 'pcs',
    note: '',
    groupId: 'general',
    originalDisplayName: ''
  });

  // Drag-and-Drop state
  const [draggedUid, setDraggedUid] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null); // { type: 'item' | 'group', uid?, groupId }

  // Modals state (z-[90])
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [groupFormId, setGroupFormId] = useState(null); // null = create, string = edit
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormColor, setGroupFormColor] = useState(GROUP_COLOR_PALETTE[0]);
  const [groupFormIcon, setGroupFormIcon] = useState('storefront');

  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [completeAddToPantry, setCompleteAddToPantry] = useState(!isGuest);
  const [completeNote, setCompleteNote] = useState('');
  const [completeAmount, setCompleteAmount] = useState('');
  const [isCompletingTrip, setIsCompletingTrip] = useState(false);

  // Smart Pantry transfer loading state
  const [isAddingToPantry, setIsAddingToPantry] = useState(false);

  // History Tab state
  const [historySearch, setHistorySearch] = useState('');
  const [expandedTrips, setExpandedTrips] = useState({});

  // Toast feedback state (z-[95])
  const [toast, setToast] = useState(null); // { id, type: 'success'|'info'|'warning'|'error', message, actionLabel?, onAction?, actionLink? }
  const toastTimerRef = useRef(null);

  const showToast = useCallback((nextToast) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, ...nextToast });
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 6500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (addWrapperRef.current && !addWrapperRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Body scroll lock & Escape key handling for Focus Mode & Modals
  useEffect(() => {
    if (isFocusMode) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          if (showCompleteModal) {
            setShowCompleteModal(false);
          } else if (showGroupsModal) {
            setShowGroupsModal(false);
          } else {
            setIsFocusMode(false);
          }
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
    return undefined;
  }, [isFocusMode, showCompleteModal, showGroupsModal]);

  // Escape handler for modals when not in Focus Mode
  useEffect(() => {
    if (isFocusMode || (!showCompleteModal && !showGroupsModal)) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showCompleteModal) setShowCompleteModal(false);
        else if (showGroupsModal) setShowGroupsModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocusMode, showCompleteModal, showGroupsModal]);

  // Localized helpers
  const getGroupDisplayName = useCallback(
    (group) => {
      if (!group) return t('shopping_list.groups.general', 'General / Unassigned');
      if (group.id === 'general' || group.isSystem) {
        return t('shopping_list.groups.general', 'General / Unassigned');
      }
      if (group.name && group.name.trim()) return group.name.trim();
      if (group.presetKey) {
        return t(`shopping_list.presets.${group.presetKey}`, group.presetKey);
      }
      return t('shopping_list.groups.general', 'General / Unassigned');
    },
    [t]
  );

  const getItemDisplayName = useCallback(
    (item) => {
      if (!item) return '';
      if (typeof item.name === 'object' && item.name !== null) {
        const fromObj = getLocalizedField(item, 'name', currentLang);
        if (fromObj) return fromObj;
      }
      const camelKey = `name${currentLang.charAt(0).toUpperCase()}${currentLang.slice(1)}`;
      const flatVal =
        item[`name_${currentLang}`] ||
        item[camelKey] ||
        item[`ingredient_${currentLang}`];
      if (typeof flatVal === 'string' && flatVal.trim() && flatVal !== '[object Object]') {
        return flatVal.trim();
      }
      return (
        getLocalizedField(item, 'name', currentLang) ||
        getLocalizedField(item, 'ingredient', currentLang) ||
        item.nameBg ||
        item.nameEn ||
        (typeof item.name === 'string' ? item.name : '') ||
        item.ingredient_id ||
        ''
      );
    },
    [currentLang]
  );

  const getCatalogIngDisplayName = useCallback(
    (ing) => {
      if (!ing) return '';
      return (
        getLocalizedField(ing, 'name', currentLang) ||
        ing.name_bg ||
        ing.name_en ||
        (typeof ing.name === 'string' ? ing.name : '') ||
        ''
      );
    },
    [currentLang]
  );

  const getDisplayUnitLabel = useCallback(
    (unitId) => {
      if (!unitId) return '';
      const norm = normalizeUnitId(unitId);
      const pantryKey = `pantry.units.${norm}`;
      if (i18n.exists && i18n.exists(pantryKey)) {
        return t(pantryKey);
      }
      const dbUnit = measurementsList.find(
        (m) =>
          m.unit_id === unitId ||
          m.id === unitId ||
          normalizeUnitId(m.unit_id || m.id || m.slug) === norm
      );
      if (dbUnit) {
        return (
          getLocalizedField(dbUnit, 'short_name', currentLang) ||
          getLocalizedField(dbUnit, 'name', currentLang) ||
          dbUnit.name_bg ||
          dbUnit.name_en ||
          dbUnit.name ||
          norm
        );
      }
      return unitId;
    },
    [t, i18n, measurementsList, currentLang]
  );

  // Build unit options combining standard units + localized measurementsList
  const unitOptions = useMemo(() => {
    const seenNorms = new Set();
    const result = [];

    const addOption = (val) => {
      if (!val) return;
      const norm = normalizeUnitId(val);
      // Avoid duplicating 'piece' when 'pcs' is already added
      if (seenNorms.has(norm)) return;
      seenNorms.add(norm);
      result.push({ value: val, label: getDisplayUnitLabel(val) });
    };

    STANDARD_UNITS.forEach(addOption);
    measurementsList.forEach((m) => {
      const val = m.unit_id || m.id || m.slug;
      if (val) addOption(val);
    });

    return result;
  }, [measurementsList, getDisplayUnitLabel]);

  const resolveUnitOptionValue = useCallback(
    (rawUnit) => {
      if (!rawUnit) return 'pcs';
      const exact = unitOptions.find((u) => u.value === rawUnit);
      if (exact) return exact.value;
      const norm = normalizeUnitId(rawUnit);
      const byNorm = unitOptions.find((u) => normalizeUnitId(u.value) === norm);
      return byNorm ? byNorm.value : rawUnit;
    },
    [unitOptions]
  );

  // Ensure addGroupId stays valid if a group is deleted
  const effectiveAddGroupId = useMemo(() => {
    return shoppingGroups.some((g) => g.id === addGroupId) ? addGroupId : 'general';
  }, [shoppingGroups, addGroupId]);

  // Autocomplete suggestions across all 6 languages
  const autocompleteSuggestions = useMemo(() => {
    const q = addName.trim().toLowerCase();
    if (!q || !Array.isArray(ingredientsList) || ingredientsList.length === 0) return [];

    const prefixMatches = [];
    const substringMatches = [];

    for (const ing of ingredientsList) {
      if (!ing || ing.is_active === false || ing.is_deleted === true) continue;
      const candidates = [
        ing.name_bg,
        ing.name_en,
        ing.name_es,
        ing.name_it,
        ing.name_fr,
        ing.name_de,
        typeof ing.name === 'string' ? ing.name : null,
        ing.name?.bg,
        ing.name?.en,
        ing.name?.es,
        ing.name?.it,
        ing.name?.fr,
        ing.name?.de
      ]
        .filter((v) => typeof v === 'string' && v.trim())
        .map((v) => v.trim().toLowerCase());

      if (candidates.some((c) => c.startsWith(q))) {
        prefixMatches.push(ing);
      } else if (candidates.some((c) => c.includes(q))) {
        substringMatches.push(ing);
      }
    }

    return [...prefixMatches, ...substringMatches].slice(0, 8);
  }, [addName, ingredientsList]);

  // Live Catalog vs Free-form match for the Add Product input
  const liveAddCatalogMatch = useMemo(() => {
    if (!addName.trim()) return null;
    if (selectedCatalogIng) return selectedCatalogIng;
    return matchCatalogByExactName(addName, ingredientsList);
  }, [addName, selectedCatalogIng, ingredientsList]);

  // Sorted list & stats
  const sortedList = useMemo(() => {
    return [...shoppingList].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  }, [shoppingList]);

  const totalCount = sortedList.length;
  const checkedItems = useMemo(() => sortedList.filter((i) => i.checked), [sortedList]);
  const checkedCount = checkedItems.length;
  const remainingCount = totalCount - checkedCount;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;
  const allChecked = totalCount > 0 && checkedCount === totalCount;

  const eligibleCatalogCheckedCount = useMemo(() => {
    return checkedItems.filter((item) => Boolean(resolveCatalogIngredient(item, ingredientsList))).length;
  }, [checkedItems, ingredientsList]);

  // Group items by shoppingGroups
  const itemsByGroup = useMemo(() => {
    const map = new Map();
    shoppingGroups.forEach((g) => map.set(g.id, []));
    if (!map.has('general')) map.set('general', []);
    sortedList.forEach((item) => {
      const gid = map.has(item.groupId) ? item.groupId : 'general';
      map.get(gid).push(item);
    });
    return map;
  }, [shoppingGroups, sortedList]);

  // Format displayed quantity + localized unit respecting user unit_system
  const formatItemQtyDisplay = useCallback(
    (item) => {
      const rawQty = Number(item.quantityToBuy ?? 1) || 0;
      const rawUnit = item.unit || item.unit_id || 'pcs';
      const catalogIng = item.isCatalogItem
        ? ingredientsList.find((i) => i.id === item.ingredient_id)
        : null;
      const isLiquid = catalogIng?.meta?.is_liquid === true;

      const converted = convertQuantityToSystem({
        amount: rawQty,
        unitId: rawUnit,
        targetSystem: unitSystem,
        isLiquid,
        preferLargeUnits: true
      });

      return `${formatQuantity(converted.amount)} ${getDisplayUnitLabel(converted.unit)}`;
    },
    [ingredientsList, unitSystem, getDisplayUnitLabel]
  );

  // Build catalog metadata fields for an item
  const buildCatalogFields = useCallback((ing) => {
    const nameBg = ing.name_bg || ing.name?.bg || ing.name_en || '';
    const nameEn = ing.name_en || ing.name?.en || nameBg || '';
    const nameEs = ing.name_es || ing.name?.es || nameEn;
    const nameIt = ing.name_it || ing.name?.it || nameEn;
    const nameFr = ing.name_fr || ing.name?.fr || nameEn;
    const nameDe = ing.name_de || ing.name?.de || nameEn;
    return {
      ingredient_id: ing.id,
      isCatalogItem: true,
      name: {
        bg: nameBg,
        en: nameEn,
        es: nameEs,
        it: nameIt,
        fr: nameFr,
        de: nameDe
      },
      nameBg,
      nameEn,
      nameEs,
      nameIt,
      nameFr,
      nameDe,
      name_bg: nameBg,
      name_en: nameEn,
      name_es: nameEs,
      name_it: nameIt,
      name_fr: nameFr,
      name_de: nameDe
    };
  }, []);

  const handleSelectSuggestion = (ing) => {
    const display = getCatalogIngDisplayName(ing);
    setSelectedCatalogIng(ing);
    setAddName(display);
    setShowSuggestions(false);
    setHighlightedSuggestionIdx(-1);

    // Suggest sensible default unit from ingredient if available
    const mappedUnit = ing.units_mapping?.[0]?.unit_id;
    if (mappedUnit) {
      setAddUnit(resolveUnitOptionValue(mappedUnit));
    } else if (ing.meta?.is_liquid) {
      setAddUnit(unitSystem === 'imperial' ? 'fl_oz' : 'ml');
    }
  };

  const handleAddNameChange = (val) => {
    setAddName(val);
    if (selectedCatalogIng) {
      const selectedDisplay = getCatalogIngDisplayName(selectedCatalogIng).toLowerCase();
      if (val.trim().toLowerCase() !== selectedDisplay) {
        setSelectedCatalogIng(null);
      }
    }
    setShowSuggestions(true);
    setHighlightedSuggestionIdx(-1);
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    const trimmed = addName.trim();
    if (!trimmed) return;

    const qtyNum = Number(addQty);
    const quantityToBuy = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
    const matchedIng = selectedCatalogIng || matchCatalogByExactName(trimmed, ingredientsList);

    const rawNewItem = matchedIng
      ? {
          uid: generateShoppingItemUid(),
          groupId: effectiveAddGroupId,
          order: shoppingList.length,
          checked: false,
          note: addNote.trim(),
          quantityToBuy,
          unit: addUnit || 'pcs',
          unit_id: addUnit || 'pcs',
          ...buildCatalogFields(matchedIng)
        }
      : {
          uid: generateShoppingItemUid(),
          groupId: effectiveAddGroupId,
          order: shoppingList.length,
          checked: false,
          note: addNote.trim(),
          quantityToBuy,
          unit: addUnit || 'pcs',
          unit_id: addUnit || 'pcs',
          ingredient_id: null,
          isCatalogItem: false,
          name: trimmed,
          nameBg: trimmed,
          nameEn: trimmed
        };

    const normalized = normalizeShoppingItem(rawNewItem, shoppingList.length, ingredientsList);

    try {
      await setShoppingList((prev) => [...(Array.isArray(prev) ? prev : []), normalized]);
      setAddName('');
      setAddQty('1');
      setAddNote('');
      setShowAddNote(false);
      setSelectedCatalogIng(null);
      setShowSuggestions(false);
      setHighlightedSuggestionIdx(-1);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleToggleItemChecked = async (uid) => {
    try {
      await setShoppingList((prev) =>
        (Array.isArray(prev) ? prev : []).map((item) =>
          item.uid === uid ? { ...item, checked: !item.checked } : item
        )
      );
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleSelectAllToggle = async () => {
    const nextChecked = !allChecked;
    try {
      await setShoppingList((prev) =>
        (Array.isArray(prev) ? prev : []).map((item) => ({ ...item, checked: nextChecked }))
      );
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleDeleteItem = async (uid) => {
    try {
      await setShoppingList((prev) =>
        (Array.isArray(prev) ? prev : [])
          .filter((item) => item.uid !== uid)
          .map((item, idx) => ({ ...item, order: idx }))
      );
      if (editingUid === uid) setEditingUid(null);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleClearList = async () => {
    if (shoppingList.length === 0) return;
    if (!window.confirm(t('shopping_list.confirm_clear', 'Clear all items from the shopping list?'))) {
      return;
    }
    try {
      await setShoppingList([]);
      setEditingUid(null);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleMoveItemDirection = async (uid, direction) => {
    const reordered = moveItemInGroup(sortedList, uid, direction);
    try {
      await setShoppingList(reordered);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleMoveItemToGroup = async (uid, targetGroupId) => {
    const validTarget = shoppingGroups.some((g) => g.id === targetGroupId)
      ? targetGroupId
      : 'general';
    const currentItem = sortedList.find((i) => i.uid === uid);
    if (!currentItem || currentItem.groupId === validTarget) return;

    const withoutItem = sortedList.filter((i) => i.uid !== uid);
    const updatedItem = { ...currentItem, groupId: validTarget };
    const nextList = [...withoutItem, updatedItem].map((item, idx) => ({
      ...item,
      order: idx
    }));

    try {
      await setShoppingList(nextList);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  // HTML5 Drag-and-Drop handlers (within same group AND across groups)
  const handleItemDragStart = (e, uid) => {
    setDraggedUid(uid);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', uid);
    } catch {
      // ignore
    }
  };

  const handleItemDragOver = (e, targetUid, targetGroupId) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (
      dragOverTarget?.type !== 'item' ||
      dragOverTarget?.uid !== targetUid ||
      dragOverTarget?.groupId !== targetGroupId
    ) {
      setDragOverTarget({ type: 'item', uid: targetUid, groupId: targetGroupId });
    }
  };

  const handleGroupDragOver = (e, groupId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTarget?.type !== 'group' || dragOverTarget?.groupId !== groupId) {
      setDragOverTarget({ type: 'group', groupId });
    }
  };

  const handleDropOnItem = async (e, targetUid, targetGroupId) => {
    e.preventDefault();
    e.stopPropagation();
    const sourceUid = draggedUid || e.dataTransfer.getData('text/plain');
    setDraggedUid(null);
    setDragOverTarget(null);

    if (!sourceUid || sourceUid === targetUid) return;
    const sourceItem = sortedList.find((i) => i.uid === sourceUid);
    if (!sourceItem) return;

    const withoutSource = sortedList.filter((i) => i.uid !== sourceUid);
    const insertIdx = withoutSource.findIndex((i) => i.uid === targetUid);
    if (insertIdx === -1) return;

    const updatedSource = { ...sourceItem, groupId: targetGroupId || 'general' };
    const nextList = [
      ...withoutSource.slice(0, insertIdx),
      updatedSource,
      ...withoutSource.slice(insertIdx)
    ].map((item, idx) => ({ ...item, order: idx }));

    try {
      await setShoppingList(nextList);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleDropOnGroup = async (e, targetGroupId) => {
    e.preventDefault();
    const sourceUid = draggedUid || e.dataTransfer.getData('text/plain');
    setDraggedUid(null);
    setDragOverTarget(null);

    if (!sourceUid) return;
    const sourceItem = sortedList.find((i) => i.uid === sourceUid);
    if (!sourceItem) return;

    const withoutSource = sortedList.filter((i) => i.uid !== sourceUid);
    const updatedSource = { ...sourceItem, groupId: targetGroupId || 'general' };
    const nextList = [...withoutSource, updatedSource].map((item, idx) => ({
      ...item,
      order: idx
    }));

    try {
      await setShoppingList(nextList);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleDragEnd = () => {
    setDraggedUid(null);
    setDragOverTarget(null);
  };

  // Inline Edit handlers
  const startInlineEdit = (item) => {
    const displayName = getItemDisplayName(item);
    setEditingUid(item.uid);
    setEditDraft({
      name: displayName,
      quantityToBuy: String(item.quantityToBuy ?? 1),
      unit: resolveUnitOptionValue(item.unit || item.unit_id || 'pcs'),
      note: item.note || '',
      groupId: item.groupId || 'general',
      originalDisplayName: displayName
    });
  };

  const saveInlineEdit = async (item) => {
    const trimmedName = editDraft.name.trim();
    if (!trimmedName) return;

    const parsedQty = Number(editDraft.quantityToBuy);
    const nextQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    const nextUnit = editDraft.unit || 'pcs';
    const nextGroupId = shoppingGroups.some((g) => g.id === editDraft.groupId)
      ? editDraft.groupId
      : 'general';

    const nameChanged =
      trimmedName.toLowerCase() !== (editDraft.originalDisplayName || '').trim().toLowerCase();
    const exactMatch = matchCatalogByExactName(trimmedName, ingredientsList);

    let updatedFields;
    if (exactMatch) {
      updatedFields = {
        ...buildCatalogFields(exactMatch),
        id: exactMatch.id,
        ingredientId: exactMatch.id,
        isWine: undefined
      };
    } else if (!nameChanged && item.isCatalogItem && item.ingredient_id) {
      updatedFields = {
        ingredient_id: item.ingredient_id,
        isCatalogItem: true
      };
    } else {
      // Name changed and does not match any catalog item -> clear stale wine/catalog linkage
      updatedFields = {
        id: undefined,
        ingredientId: undefined,
        isWine: undefined,
        ingredient_id: null,
        isCatalogItem: false,
        name: trimmedName,
        nameBg: trimmedName,
        nameEn: trimmedName,
        nameEs: undefined,
        nameIt: undefined,
        nameFr: undefined,
        nameDe: undefined,
        name_bg: undefined,
        name_en: undefined,
        name_es: undefined,
        name_it: undefined,
        name_fr: undefined,
        name_de: undefined,
        ingredient_bg: undefined,
        ingredient_en: undefined
      };
    }

    try {
      await setShoppingList((prev) =>
        (Array.isArray(prev) ? prev : []).map((entry) => {
          if (entry.uid !== item.uid) return entry;
          const merged = {
            ...entry,
            ...updatedFields,
            quantityToBuy: nextQty,
            unit: nextUnit,
            unit_id: nextUnit,
            note: editDraft.note.trim(),
            groupId: nextGroupId
          };
          return normalizeShoppingItem(merged, entry.order ?? 0, ingredientsList);
        })
      );
      setEditingUid(null);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  // Group accordion collapse toggle
  const handleToggleGroupCollapsed = async (groupId) => {
    try {
      await setShoppingGroups((prev) =>
        (Array.isArray(prev) ? prev : []).map((g) =>
          g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
        )
      );
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  // Store Group Management handlers
  const resetGroupForm = () => {
    setGroupFormId(null);
    setGroupFormName('');
    setGroupFormColor(GROUP_COLOR_PALETTE[0]);
    setGroupFormIcon('storefront');
  };

  const handleQuickAddPreset = async (preset) => {
    const existing = shoppingGroups.find((g) => g.presetKey === preset.presetKey);
    if (existing) {
      setGroupFormId(existing.id);
      setGroupFormName(getGroupDisplayName(existing));
      setGroupFormColor(existing.color);
      setGroupFormIcon(existing.icon);
      return;
    }

    const localizedName = t(`shopping_list.presets.${preset.presetKey}`, preset.defaultName);
    const newGroup = {
      id: generateGroupId(),
      name: localizedName,
      isSystem: false,
      presetKey: preset.presetKey,
      color: preset.color,
      icon: preset.icon,
      order: shoppingGroups.length,
      collapsed: false
    };

    try {
      await setShoppingGroups((prev) => [...(Array.isArray(prev) ? prev : []), newGroup]);
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleSaveGroupForm = async (e) => {
    e.preventDefault();
    const isEditingSystem = groupFormId === 'general';
    const trimmed = groupFormName.trim();
    if (!isEditingSystem && !trimmed) return;

    try {
      if (groupFormId) {
        await setShoppingGroups((prev) =>
          (Array.isArray(prev) ? prev : []).map((g) =>
            g.id === groupFormId
              ? {
                  ...g,
                  name: isEditingSystem ? g.name : trimmed,
                  color: groupFormColor,
                  icon: groupFormIcon
                }
              : g
          )
        );
      } else {
        const newGroup = {
          id: generateGroupId(),
          name: trimmed,
          isSystem: false,
          presetKey: null,
          color: groupFormColor,
          icon: groupFormIcon,
          order: shoppingGroups.length,
          collapsed: false
        };
        await setShoppingGroups((prev) => [...(Array.isArray(prev) ? prev : []), newGroup]);
      }
      resetGroupForm();
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleEditGroupInModal = (group) => {
    setGroupFormId(group.id);
    setGroupFormName(getGroupDisplayName(group));
    setGroupFormColor(group.color || GROUP_COLOR_PALETTE[0]);
    setGroupFormIcon(group.icon || 'storefront');
  };

  const handleReorderGroup = async (groupId, direction) => {
    const idx = shoppingGroups.findIndex((g) => g.id === groupId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= shoppingGroups.length) return;

    const copy = [...shoppingGroups];
    const tmp = copy[idx];
    copy[idx] = copy[swapIdx];
    copy[swapIdx] = tmp;

    try {
      await setShoppingGroups(copy.map((g, order) => ({ ...g, order })));
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const handleDeleteGroup = async (group) => {
    if (!group || group.id === 'general' || group.isSystem) return;
    const msg = t('shopping_list.groups.delete_confirm', {
      name: getGroupDisplayName(group),
      defaultValue: `Delete "${getGroupDisplayName(group)}"? Items will be moved to General.`
    });
    if (!window.confirm(msg)) return;

    try {
      await deleteShoppingGroup(group.id);
      if (groupFormId === group.id) resetGroupForm();
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  // Smart Add Checked Items to Pantry
  const handleAddCheckedToPantry = async () => {
    if (checkedItems.length === 0 || isAddingToPantry) return;
    setIsAddingToPantry(true);
    try {
      const result = await addShoppingItemsToPantry(checkedItems);
      if (result.inFlight) return;

      if (result.requiresAuth) {
        showToast({
          type: 'warning',
          message: t(
            'shopping_list.pantry_requires_login',
            'Sign in to save catalog items directly to your Pantry.'
          ),
          actionLabel: t('nav.login', 'Login'),
          actionLink: '/login'
        });
        return;
      }

      const addedSet = new Set(result.addedUids || []);
      if (addedSet.size > 0) {
        await setShoppingList((prev) =>
          (Array.isArray(prev) ? prev : [])
            .filter((item) => !addedSet.has(item.uid))
            .map((item, idx) => ({
              ...item,
              checked: false,
              order: idx
            }))
        );
      }

      const added = result.addedCount || 0;
      const skipped = result.skippedCount || 0;
      const failed = result.failedCount || 0;

      let message;
      if (added > 0 && skipped === 0 && failed === 0) {
        message = t('shopping_list.pantry_result_added_only', {
          added,
          defaultValue: `Added ${added} catalog items to your Pantry.`
        });
      } else if (added > 0) {
        message = t('shopping_list.pantry_result_mixed', {
          added,
          skipped,
          defaultValue: `Added ${added} catalog items to Pantry. Skipped ${skipped} non-catalog items.`
        });
      } else {
        message = t('shopping_list.pantry_result_none', {
          skipped,
          defaultValue: `No catalog items to add. Skipped ${skipped} non-catalog items.`
        });
      }

      if (failed > 0) {
        message += ` (${failed} failed)`;
      }

      showToast({
        type: added > 0 ? 'success' : 'info',
        message,
        actionLabel: added > 0 ? t('shopping_list.open_pantry', 'Open Pantry') : undefined,
        actionLink: added > 0 ? '/pantry' : undefined
      });
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    } finally {
      setIsAddingToPantry(false);
    }
  };

  // Complete Shopping Modal
  const openCompleteModal = () => {
    if (shoppingList.length === 0) return;
    setCompleteAddToPantry(!isGuest);
    setCompleteNote('');
    setCompleteAmount('');
    setShowCompleteModal(true);
  };

  const handleConfirmCompleteTrip = async (e) => {
    e.preventDefault();
    if (isCompletingTrip || shoppingList.length === 0) return;

    setIsCompletingTrip(true);
    try {
      const parsedAmount =
        completeAmount.trim() !== '' && Number.isFinite(Number(completeAmount))
          ? Math.max(0, Number(completeAmount))
          : null;

      const result = await completeShoppingTrip({
        addCheckedCatalogToPantry: !isGuest && completeAddToPantry,
        note: completeNote.trim(),
        totalAmount: parsedAmount
      });

      setShowCompleteModal(false);
      setIsFocusMode(false);

      showToast({
        type: 'success',
        message: t('shopping_list.complete_modal.success_toast', {
          added: result?.addedToPantryCount || 0,
          defaultValue: 'Shopping trip archived! Active list cleared.'
        }),
        actionLabel: t('shopping_list.history_tab', 'History'),
        onAction: () => {
          setActiveTab('history');
          setToast(null);
        }
      });
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    } finally {
      setIsCompletingTrip(false);
    }
  };

  // History formatting & filtering
  const formatTripDate = useCallback(
    (iso) => {
      if (!iso) return '';
      try {
        return new Intl.DateTimeFormat(currentLang, {
          dateStyle: 'medium',
          timeStyle: 'short'
        }).format(new Date(iso));
      } catch {
        return String(iso).slice(0, 16).replace('T', ' ');
      }
    },
    [currentLang]
  );

  const safeShoppingHistory = useMemo(() => {
    if (!Array.isArray(shoppingHistory)) return [];
    return shoppingHistory.filter(
      (trip) => trip && typeof trip === 'object' && !Array.isArray(trip)
    );
  }, [shoppingHistory]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return safeShoppingHistory;
    return safeShoppingHistory.filter((trip) => {
      const dateMatch = formatTripDate(trip.completedAt).toLowerCase().includes(q);
      const isoMatch = String(trip.completedAt || '').toLowerCase().includes(q);
      const noteMatch = String(trip.note || '').toLowerCase().includes(q);
      const groupMatch = Array.isArray(trip.groupsSnapshot)
        ? trip.groupsSnapshot.some((g) => getGroupDisplayName(g).toLowerCase().includes(q))
        : false;
      const itemMatch = Array.isArray(trip.itemsSnapshot)
        ? trip.itemsSnapshot.some((item) => {
            const localized = getItemDisplayName(item).toLowerCase();
            const raw = String(item.name || '').toLowerCase();
            const bg = String(item.nameBg || '').toLowerCase();
            const en = String(item.nameEn || '').toLowerCase();
            return (
              localized.includes(q) || raw.includes(q) || bg.includes(q) || en.includes(q)
            );
          })
        : false;
      return dateMatch || isoMatch || noteMatch || groupMatch || itemMatch;
    });
  }, [safeShoppingHistory, historySearch, formatTripDate, getGroupDisplayName, getItemDisplayName]);

  const handleCopyTripToList = async (trip) => {
    try {
      const copied = await copyHistoryTripToShoppingList(trip);
      if (copied.length > 0) {
        setActiveTab('list');
        showToast({
          type: 'success',
          message: t('shopping_list.history.copied_toast', {
            count: copied.length,
            defaultValue: `Copied ${copied.length} items to your active shopping list.`
          })
        });
      }
    } catch {
      showToast({
        type: 'error',
        message: t('common.status.error', 'An error occurred')
      });
    }
  };

  const toggleTripExpanded = (tripId) => {
    setExpandedTrips((prev) => ({ ...prev, [tripId]: !prev[tripId] }));
  };

  // Focus Mode filtered items
  const focusGroupsWithItems = useMemo(() => {
    return shoppingGroups.filter((g) => (itemsByGroup.get(g.id) || []).length > 0);
  }, [shoppingGroups, itemsByGroup]);

  const focusFilteredItems = useMemo(() => {
    return sortedList.filter((item) => {
      if (focusFilter === 'remaining' && item.checked) return false;
      if (focusGroupFilter !== 'all') {
        const itemGid = shoppingGroups.some((g) => g.id === item.groupId)
          ? item.groupId
          : 'general';
        if (itemGid !== focusGroupFilter) return false;
      }
      return true;
    });
  }, [sortedList, focusFilter, focusGroupFilter, shoppingGroups]);

  return (
    <div
      className={`flex-1 w-full min-w-0 overflow-x-hidden ${containerLayoutClass} mx-auto px-4 py-5 pb-12 space-y-5`}
    >
      {/* Page Header & Top Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-brand-border pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="size-10 rounded-xl bg-primary/15 border border-primary/30 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-xl">shopping_cart</span>
            </span>
            <div className="min-w-0">
              <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight truncate">
                {t('shopping_list.title', 'Shopping List')}
              </h1>
              <p className="text-xs sm:text-sm text-brand-muted truncate">
                {t(
                  'shopping_list.subtitle',
                  'Organize by store, shop hands-free, and sync to Pantry'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Active List / History Tabs */}
        <div className="flex items-center gap-1.5 bg-surface-dark border border-brand-border p-1 tpl-card self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`px-3.5 py-2 tpl-btn text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'list'
                ? 'bg-primary text-on-primary shadow-sm'
                : 'text-brand-cream hover:bg-brand-surfaceMuted'
            }`}
          >
            <span className="material-symbols-outlined text-base">checklist</span>
            <span>{t('shopping_list.active_tab', 'Active List')}</span>
            {totalCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'list'
                    ? 'bg-background-dark/20 text-on-primary'
                    : 'bg-primary/15 text-primary'
                }`}
              >
                {totalCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 tpl-btn text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'bg-primary text-on-primary shadow-sm'
                : 'text-brand-cream hover:bg-brand-surfaceMuted'
            }`}
          >
            <span className="material-symbols-outlined text-base">history</span>
            <span>{t('shopping_list.history_tab', 'History')}</span>
            {safeShoppingHistory.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'history'
                    ? 'bg-background-dark/20 text-on-primary'
                    : 'bg-primary/15 text-primary'
                }`}
              >
                {safeShoppingHistory.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ==================== ACTIVE LIST TAB ==================== */}
      {activeTab === 'list' && (
        <div className="space-y-5 min-w-0">
          {/* Header Actions & Progress Summary */}
          <div className="tpl-card bg-surface-dark border border-brand-border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Primary CTAs: Focus Mode + Complete Shopping */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFocusMode(true)}
                  className="tpl-btn px-4 py-2.5 bg-primary hover:bg-brand-amberHover text-on-primary font-extrabold text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all active:scale-95 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">fullscreen</span>
                  <span>{t('shopping_list.focus_mode_btn', 'Focus Mode')}</span>
                </button>

                {totalCount > 0 && (
                  <button
                    type="button"
                    onClick={openCompleteModal}
                    className="tpl-btn px-4 py-2.5 bg-brand-emeraldBg border border-brand-emerald/40 text-brand-emerald hover:brightness-110 font-extrabold text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">task_alt</span>
                    <span>{t('shopping_list.complete_btn', 'Complete Shopping')}</span>
                  </button>
                )}
              </div>

              {/* Secondary Header Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/scanner?mode=receipt"
                  className="tpl-btn px-3 py-2 bg-brand-surfaceMuted border border-brand-border hover:border-primary/50 text-brand-cream text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <span className="material-symbols-outlined text-base text-primary">
                    receipt_long
                  </span>
                  <span>{t('shopping_list.scan_receipt', 'Scan Receipt')}</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    resetGroupForm();
                    setShowGroupsModal(true);
                  }}
                  className="tpl-btn px-3 py-2 bg-brand-surfaceMuted border border-brand-border hover:border-primary/50 text-brand-cream text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base text-primary">storefront</span>
                  <span>{t('shopping_list.groups.manage_title', 'Manage Stores')}</span>
                </button>

                {totalCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleSelectAllToggle}
                      className="tpl-btn px-3 py-2 bg-brand-surfaceMuted border border-brand-border hover:border-primary/50 text-brand-cream text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base text-primary">
                        {allChecked ? 'deselect' : 'select_all'}
                      </span>
                      <span>
                        {allChecked
                          ? t('shopping_list.deselect_all', 'Deselect All')
                          : t('shopping_list.select_all', 'Select All')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleClearList}
                      className="tpl-btn px-3 py-2 bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-rose-400 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      title={t('shopping_list.clear_list', 'Clear List')}
                    >
                      <span className="material-symbols-outlined text-base">delete_sweep</span>
                      <span className="hidden sm:inline">
                        {t('shopping_list.clear_list', 'Clear List')}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Smart Add Checked to Pantry Banner */}
            {checkedCount > 0 && (
              <div className="pt-3 border-t border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-brand-cream font-semibold">
                  <span className="material-symbols-outlined text-primary text-lg">kitchen</span>
                  <span>
                    {t('shopping_list.progress_label', {
                      bought: checkedCount,
                      total: totalCount,
                      percent: progressPct,
                      defaultValue: `${checkedCount} / ${totalCount} (${progressPct}%)`
                    })}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isAddingToPantry}
                  onClick={handleAddCheckedToPantry}
                  className="tpl-btn px-4 py-2 bg-primary hover:bg-brand-amberHover disabled:opacity-60 text-on-primary font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">
                    {isAddingToPantry ? 'hourglass_top' : 'kitchen'}
                  </span>
                  <span>
                    {isAddingToPantry
                      ? t('shopping_list.adding_to_pantry', 'Adding...')
                      : t('shopping_list.add_to_pantry_btn', {
                          count: checkedCount,
                          defaultValue: `Add Checked to Pantry (${checkedCount})`
                        })}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Add Product Bar with Ingredients Autocomplete */}
          <form
            ref={addWrapperRef}
            onSubmit={handleAddSubmit}
            className="tpl-card bg-surface-dark border border-brand-border p-4 space-y-3 relative z-20"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
              {/* Product Name + Autocomplete */}
              <div className="lg:col-span-5 relative min-w-0">
                <div className="relative">
                  <span className="material-symbols-outlined text-brand-muted text-lg absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    add_shopping_cart
                  </span>
                  <input
                    type="text"
                    value={addName}
                    onChange={(e) => handleAddNameChange(e.target.value)}
                    onFocus={() => {
                      if (addName.trim()) setShowSuggestions(true);
                    }}
                    onKeyDown={(e) => {
                      if (!showSuggestions || autocompleteSuggestions.length === 0) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setHighlightedSuggestionIdx((prev) =>
                          prev < autocompleteSuggestions.length - 1 ? prev + 1 : 0
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setHighlightedSuggestionIdx((prev) =>
                          prev > 0 ? prev - 1 : autocompleteSuggestions.length - 1
                        );
                      } else if (e.key === 'Enter' && highlightedSuggestionIdx >= 0) {
                        e.preventDefault();
                        handleSelectSuggestion(autocompleteSuggestions[highlightedSuggestionIdx]);
                      } else if (e.key === 'Escape') {
                        setShowSuggestions(false);
                      }
                    }}
                    placeholder={t(
                      'shopping_list.add_placeholder',
                      'Add product (e.g. Tomatoes, Dish soap...)'
                    )}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100 placeholder:text-brand-muted"
                  />
                </div>

                {/* Live Catalog vs Free-form status indicator */}
                {addName.trim().length > 0 && (
                  <div className="mt-1.5 flex items-center gap-1.5 px-1">
                    {liveAddCatalogMatch ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-brand-emeraldBg text-brand-emerald border border-brand-emerald/30">
                        <span className="material-symbols-outlined text-[12px]">verified</span>
                        {t('shopping_list.badge_catalog', 'Catalog')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-surfaceMuted text-brand-muted border border-brand-border">
                        <span className="material-symbols-outlined text-[12px]">edit_note</span>
                        {t('shopping_list.badge_freeform', 'Free-form')}
                      </span>
                    )}
                  </div>
                )}

                {/* Autocomplete Dropdown */}
                {showSuggestions && autocompleteSuggestions.length > 0 && (
                  <ul
                    role="listbox"
                    className="absolute left-0 right-0 top-[44px] z-30 bg-surface-dark border border-brand-border rounded-xl shadow-2xl max-h-64 overflow-y-auto divide-y divide-brand-border/60"
                  >
                    {autocompleteSuggestions.map((ing, idx) => {
                      const label = getCatalogIngDisplayName(ing);
                      const isHighlighted = idx === highlightedSuggestionIdx;
                      return (
                        <li key={ing.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectSuggestion(ing);
                            }}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-sm transition-colors cursor-pointer ${
                              isHighlighted
                                ? 'bg-primary/15 text-primary'
                                : 'text-slate-100 hover:bg-brand-surfaceMuted'
                            }`}
                          >
                            <span className="truncate font-medium">{label}</span>
                            <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-brand-emeraldBg text-brand-emerald border border-brand-emerald/30">
                              {t('shopping_list.badge_catalog', 'Catalog')}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Quantity + Unit */}
              <div className="lg:col-span-3 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={addQty}
                  onChange={(e) => setAddQty(e.target.value)}
                  aria-label={t('shopping_list.qty_placeholder', 'Qty')}
                  placeholder={t('shopping_list.qty_placeholder', 'Qty')}
                  className="w-full px-3 py-2.5 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                />
                <select
                  value={addUnit}
                  onChange={(e) => setAddUnit(e.target.value)}
                  className="w-full px-2.5 py-2.5 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                >
                  {addUnit && !unitOptions.some((u) => u.value === addUnit) && (
                    <option value={addUnit} className="bg-surface-dark">
                      {getDisplayUnitLabel(addUnit)}
                    </option>
                  )}
                  {unitOptions.map((u) => (
                    <option key={u.value} value={u.value} className="bg-surface-dark">
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Store Group Select */}
              <div className="lg:col-span-2">
                <select
                  value={effectiveAddGroupId}
                  onChange={(e) => setAddGroupId(e.target.value)}
                  aria-label={t('shopping_list.select_store', 'Store')}
                  className="w-full px-2.5 py-2.5 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                >
                  {shoppingGroups.map((g) => (
                    <option key={g.id} value={g.id} className="bg-surface-dark">
                      {getGroupDisplayName(g)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Note Toggle + Add Submit */}
              <div className="lg:col-span-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddNote((prev) => !prev)}
                  className={`p-2.5 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                    showAddNote || addNote.trim()
                      ? 'bg-primary/15 border-primary/40 text-primary'
                      : 'bg-background-dark border-brand-border text-brand-muted hover:text-slate-100'
                  }`}
                  title={t('shopping_list.note_placeholder', 'Optional note...')}
                >
                  <span className="material-symbols-outlined text-lg leading-none">sticky_note_2</span>
                </button>

                <button
                  type="submit"
                  disabled={!addName.trim()}
                  className="tpl-btn flex-1 px-4 py-2.5 bg-primary hover:bg-brand-amberHover disabled:opacity-50 text-on-primary font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">add</span>
                  <span>{t('shopping_list.add_btn', 'Add')}</span>
                </button>
              </div>
            </div>

            {showAddNote && (
              <div>
                <input
                  type="text"
                  value={addNote}
                  onChange={(e) => setAddNote(e.target.value)}
                  placeholder={t('shopping_list.note_placeholder', 'Optional note (brand, ripeness...)')}
                  className="w-full px-3 py-2 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-xs sm:text-sm text-slate-100 placeholder:text-brand-muted"
                />
              </div>
            )}
          </form>

          {/* Empty State or Store Group Accordions */}
          {totalCount === 0 ? (
            <div className="tpl-card bg-surface-dark border border-dashed border-brand-border p-10 text-center space-y-4">
              <span className="material-symbols-outlined text-5xl text-primary/40">
                shopping_basket
              </span>
              <div className="space-y-1">
                <p className="text-base font-bold text-slate-100">
                  {t('saved.empty_list', 'Your shopping list is empty.')}
                </p>
                <p className="text-xs sm:text-sm text-brand-muted">
                  {t(
                    'shopping_list.empty_hint',
                    'Add products above or generate missing ingredients from any recipe.'
                  )}
                </p>
              </div>
              {safeShoppingHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className="tpl-btn px-4 py-2 bg-brand-surfaceMuted border border-brand-border hover:border-primary/50 text-brand-cream text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base text-primary">history</span>
                  <span>{t('shopping_list.history_tab', 'History')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {shoppingGroups.map((group) => {
                const groupItems = itemsByGroup.get(group.id) || [];
                // Always display 'general' if it has items, and always display custom/preset groups so users can drop items onto them!
                if (group.id === 'general' && groupItems.length === 0 && shoppingGroups.length > 1) {
                  // Still render general if user might drag into it, or show compact empty drop zone
                }

                const groupCheckedCount = groupItems.filter((i) => i.checked).length;
                const isGroupDropTarget =
                  dragOverTarget?.type === 'group' && dragOverTarget?.groupId === group.id;

                return (
                  <section
                    key={group.id}
                    onDragOver={(e) => handleGroupDragOver(e, group.id)}
                    onDrop={(e) => handleDropOnGroup(e, group.id)}
                    className={`tpl-card bg-surface-dark border transition-colors overflow-hidden ${
                      isGroupDropTarget
                        ? 'border-primary ring-2 ring-primary/30'
                        : 'border-brand-border'
                    }`}
                  >
                    {/* Group Header Accordion */}
                    <div
                      className="flex items-center justify-between gap-3 px-4 py-3 bg-brand-surfaceMuted/60 border-b border-brand-border/70"
                      style={{ borderLeft: `4px solid ${group.color || '#d4af35'}` }}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleGroupCollapsed(group.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className="size-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `${group.color || '#d4af35'}22`,
                            color: group.color || '#d4af35'
                          }}
                        >
                          <span className="material-symbols-outlined text-lg">
                            {group.icon || 'storefront'}
                          </span>
                        </span>
                        <span className="font-heading font-bold text-sm sm:text-base text-slate-100 truncate">
                          {getGroupDisplayName(group)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-background-dark border border-brand-border text-brand-cream shrink-0">
                          {groupCheckedCount} / {groupItems.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleGroupCollapsed(group.id)}
                        aria-label={group.collapsed ? 'Expand' : 'Collapse'}
                        className="p-1.5 rounded-lg text-brand-muted hover:text-slate-100 hover:bg-background-dark/50 transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-xl">
                          {group.collapsed ? 'expand_more' : 'expand_less'}
                        </span>
                      </button>
                    </div>

                    {/* Group Items */}
                    {!group.collapsed && (
                      <div className="divide-y divide-brand-border/60">
                        {groupItems.length === 0 ? (
                          <div className="px-4 py-4 text-xs text-brand-muted italic text-center">
                            {t(
                              'shopping_list.groups.empty_group_drop_hint',
                              'No items in this store yet. Drag items here or use "Move to...".'
                            )}
                          </div>
                        ) : (
                          groupItems.map((item, idxInGroup) => {
                            const isEditing = editingUid === item.uid;
                            const isDragged = draggedUid === item.uid;
                            const isItemDropTarget =
                              dragOverTarget?.type === 'item' &&
                              dragOverTarget?.uid === item.uid;
                            const displayName = getItemDisplayName(item);
                            const catalogResolved = Boolean(
                              item.isCatalogItem && item.ingredient_id && !item.isWine
                            );

                            return (
                              <div
                                key={item.uid}
                                draggable={!isEditing}
                                onDragStart={(e) => handleItemDragStart(e, item.uid)}
                                onDragOver={(e) => handleItemDragOver(e, item.uid, group.id)}
                                onDrop={(e) => handleDropOnItem(e, item.uid, group.id)}
                                onDragEnd={handleDragEnd}
                                className={`px-3 sm:px-4 py-3 transition-colors ${
                                  isDragged ? 'opacity-40' : ''
                                } ${
                                  isItemDropTarget
                                    ? 'bg-primary/10 border-t-2 border-t-primary'
                                    : item.checked
                                      ? 'bg-background-dark/40'
                                      : 'hover:bg-brand-surfaceMuted/30'
                                }`}
                              >
                                {isEditing ? (
                                  /* Inline Edit Mode */
                                  <div className="space-y-2.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                      <input
                                        type="text"
                                        value={editDraft.name}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            name: e.target.value
                                          }))
                                        }
                                        className="sm:col-span-5 px-3 py-2 rounded-lg bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                                      />
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0.01"
                                        value={editDraft.quantityToBuy}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            quantityToBuy: e.target.value
                                          }))
                                        }
                                        className="sm:col-span-2 px-3 py-2 rounded-lg bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                                      />
                                      <select
                                        value={editDraft.unit}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            unit: e.target.value
                                          }))
                                        }
                                        className="sm:col-span-2 px-2.5 py-2 rounded-lg bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                                      >
                                        {editDraft.unit &&
                                          !unitOptions.some((u) => u.value === editDraft.unit) && (
                                            <option
                                              value={editDraft.unit}
                                              className="bg-surface-dark"
                                            >
                                              {getDisplayUnitLabel(editDraft.unit)}
                                            </option>
                                          )}
                                        {unitOptions.map((u) => (
                                          <option
                                            key={u.value}
                                            value={u.value}
                                            className="bg-surface-dark"
                                          >
                                            {u.label}
                                          </option>
                                        ))}
                                      </select>
                                      <select
                                        value={editDraft.groupId}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            groupId: e.target.value
                                          }))
                                        }
                                        className="sm:col-span-3 px-2.5 py-2 rounded-lg bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100"
                                      >
                                        {shoppingGroups.map((g) => (
                                          <option key={g.id} value={g.id} className="bg-surface-dark">
                                            {getGroupDisplayName(g)}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                      <input
                                        type="text"
                                        value={editDraft.note}
                                        onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            note: e.target.value
                                          }))
                                        }
                                        placeholder={t(
                                          'shopping_list.note_placeholder',
                                          'Optional note...'
                                        )}
                                        className="flex-1 px-3 py-1.5 rounded-lg bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-xs text-slate-100 placeholder:text-brand-muted"
                                      />
                                      <div className="flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => saveInlineEdit(item)}
                                          className="tpl-btn px-3 py-1.5 bg-primary text-on-primary font-bold text-xs flex items-center gap-1 cursor-pointer"
                                        >
                                          <span className="material-symbols-outlined text-sm">
                                            check
                                          </span>
                                          <span>{t('shopping_list.save', 'Save')}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingUid(null)}
                                          className="tpl-btn px-3 py-1.5 bg-brand-surfaceMuted border border-brand-border text-brand-cream font-bold text-xs cursor-pointer"
                                        >
                                          {t('shopping_list.cancel', 'Cancel')}
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  /* Display Row */
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                                      {/* Drag Handle */}
                                      <span
                                        className="material-symbols-outlined text-brand-muted hover:text-primary cursor-grab active:cursor-grabbing text-lg shrink-0 mt-1 sm:mt-0 select-none"
                                        title={t('shopping_list.drag_hint', 'Drag to reorder or move')}
                                      >
                                        drag_indicator
                                      </span>

                                      {/* Checkbox */}
                                      <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={Boolean(item.checked)}
                                        onClick={() => handleToggleItemChecked(item.uid)}
                                        className={`size-6 rounded-lg border-2 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition-all cursor-pointer ${
                                          item.checked
                                            ? 'bg-primary border-primary text-on-primary'
                                            : 'border-brand-borderLight bg-background-dark hover:border-primary'
                                        }`}
                                      >
                                        {item.checked && (
                                          <span className="material-symbols-outlined text-base font-black">
                                            check
                                          </span>
                                        )}
                                      </button>

                                      {/* Name, Badges, Recipe tag & Note */}
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span
                                            className={`text-sm sm:text-base font-bold break-words ${
                                              item.checked
                                                ? 'line-through text-brand-muted'
                                                : 'text-slate-100'
                                            }`}
                                          >
                                            {displayName}
                                          </span>

                                          {catalogResolved ? (
                                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-brand-emeraldBg text-brand-emerald border border-brand-emerald/30">
                                              {t('shopping_list.badge_catalog', 'Catalog')}
                                            </span>
                                          ) : (
                                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-brand-surfaceMuted text-brand-muted border border-brand-border">
                                              {t('shopping_list.badge_freeform', 'Free-form')}
                                            </span>
                                          )}

                                          {item.fromRecipe && (
                                            <span className="px-1.5 py-0.5 rounded bg-primary/10 border border-primary/25 text-primary text-[10px] font-semibold truncate max-w-[180px]">
                                              {item.fromRecipe}
                                            </span>
                                          )}
                                        </div>

                                        {item.note && (
                                          <p className="text-xs text-brand-muted mt-0.5 break-words">
                                            {item.note}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    {/* Right Controls: Qty pill, Move-to select, ▲/▼, Edit, Delete */}
                                    <div className="flex flex-wrap items-center justify-end gap-1.5 pl-8 sm:pl-0 shrink-0">
                                      <span className="px-2.5 py-1 rounded-lg bg-background-dark border border-brand-border text-xs font-extrabold text-primary whitespace-nowrap">
                                        {formatItemQtyDisplay(item)}
                                      </span>

                                      {shoppingGroups.length > 1 && (
                                        <select
                                          value={group.id}
                                          onChange={(e) =>
                                            handleMoveItemToGroup(item.uid, e.target.value)
                                          }
                                          aria-label={t('shopping_list.groups.move_to', 'Move to...')}
                                          title={t('shopping_list.groups.move_to', 'Move to...')}
                                          className="px-2 py-1 rounded-lg bg-background-dark border border-brand-border text-[11px] font-semibold text-brand-cream focus:border-primary focus:outline-none max-w-[120px]"
                                        >
                                          {shoppingGroups.map((g) => (
                                            <option
                                              key={g.id}
                                              value={g.id}
                                              className="bg-surface-dark"
                                            >
                                              {getGroupDisplayName(g)}
                                            </option>
                                          ))}
                                        </select>
                                      )}

                                      <div className="flex items-center border border-brand-border rounded-lg overflow-hidden bg-background-dark">
                                        <button
                                          type="button"
                                          disabled={idxInGroup === 0}
                                          onClick={() => handleMoveItemDirection(item.uid, 'up')}
                                          title={t('shopping_list.move_up', 'Move up')}
                                          className="px-1.5 py-1 text-xs text-brand-cream hover:text-primary disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                        >
                                          ▲
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idxInGroup === groupItems.length - 1}
                                          onClick={() => handleMoveItemDirection(item.uid, 'down')}
                                          title={t('shopping_list.move_down', 'Move down')}
                                          className="px-1.5 py-1 text-xs text-brand-cream hover:text-primary disabled:opacity-30 border-l border-brand-border cursor-pointer disabled:cursor-default"
                                        >
                                          ▼
                                        </button>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => startInlineEdit(item)}
                                        title={t('shopping_list.edit', 'Edit')}
                                        className="p-1.5 rounded-lg text-brand-muted hover:text-primary hover:bg-background-dark transition-colors cursor-pointer"
                                      >
                                        <span className="material-symbols-outlined text-lg leading-none">
                                          edit
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleDeleteItem(item.uid)}
                                        title={t('shopping_list.delete', 'Delete')}
                                        className="p-1.5 rounded-lg text-brand-muted hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                      >
                                        <span className="material-symbols-outlined text-lg leading-none">
                                          delete
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== HISTORY TAB (STRICTLY READ-ONLY) ==================== */}
      {activeTab === 'history' && (
        <div className="space-y-4 min-w-0">
          {/* Search Bar & Read-only Indicator */}
          <div className="tpl-card bg-surface-dark border border-brand-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined text-brand-muted text-lg absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t(
                  'shopping_list.history.search_placeholder',
                  'Search history by date, store, note, or product...'
                )}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100 placeholder:text-brand-muted"
              />
            </div>

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-surfaceMuted border border-brand-border text-[11px] font-bold text-brand-muted self-start sm:self-auto shrink-0">
              <span className="material-symbols-outlined text-sm text-primary">lock</span>
              <span>{t('shopping_list.history.readonly_badge', 'Immutable Archive')}</span>
            </span>
          </div>

          {safeShoppingHistory.length === 0 ? (
            <div className="tpl-card bg-surface-dark border border-dashed border-brand-border p-10 text-center space-y-3">
              <span className="material-symbols-outlined text-5xl text-primary/40">history</span>
              <p className="text-sm sm:text-base font-semibold text-brand-muted">
                {t('shopping_list.history.empty', 'No completed shopping trips archived yet.')}
              </p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="tpl-card bg-surface-dark border border-brand-border p-8 text-center">
              <p className="text-sm font-semibold text-brand-muted">
                {t('shopping_list.history.no_matches', 'No trips match your search.')}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredHistory.map((trip) => {
                const tripKey = trip.id || trip.completedAt;
                const isExpanded = Boolean(expandedTrips[tripKey]);
                const tripGroups = Array.isArray(trip.groupsSnapshot) && trip.groupsSnapshot.length > 0
                  ? trip.groupsSnapshot
                  : [{ id: 'general', name: '', isSystem: true, color: '#d4af35', icon: 'shopping_basket' }];
                const tripItems = Array.isArray(trip.itemsSnapshot) ? trip.itemsSnapshot : [];

                const groupMap = new Map();
                tripGroups.forEach((g) => groupMap.set(g.id, { group: g, items: [] }));
                if (!groupMap.has('general')) {
                  groupMap.set('general', {
                    group: { id: 'general', isSystem: true, color: '#d4af35', icon: 'shopping_basket' },
                    items: []
                  });
                }
                tripItems.forEach((item) => {
                  const gid = groupMap.has(item.groupId) ? item.groupId : 'general';
                  groupMap.get(gid).items.push(item);
                });

                return (
                  <article
                    key={tripKey}
                    className="tpl-card bg-surface-dark border border-brand-border overflow-hidden"
                  >
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-heading text-base font-bold text-slate-100">
                            {formatTripDate(trip.completedAt)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-background-dark border border-brand-border text-brand-cream">
                            {t('shopping_list.history.bought_count', {
                              bought: trip.boughtItemsCount ?? 0,
                              total: trip.totalItemsCount ?? tripItems.length,
                              defaultValue: `${trip.boughtItemsCount ?? 0} / ${trip.totalItemsCount ?? tripItems.length} bought`
                            })}
                          </span>
                          {(trip.addedToPantryCount || 0) > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-brand-emeraldBg text-brand-emerald border border-brand-emerald/30 inline-flex items-center gap-1">
                              <span className="material-symbols-outlined text-[13px]">kitchen</span>
                              {t('shopping_list.history.pantry_added_badge', {
                                count: trip.addedToPantryCount,
                                defaultValue: `+${trip.addedToPantryCount} Pantry`
                              })}
                            </span>
                          )}
                          {trip.totalAmount !== null && trip.totalAmount !== undefined && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-primary/15 text-primary border border-primary/30">
                              {t('shopping_list.history.total_spent', {
                                amount: Number(trip.totalAmount).toFixed(2),
                                defaultValue: `${Number(trip.totalAmount).toFixed(2)} EUR`
                              })}
                            </span>
                          )}
                        </div>

                        {trip.note && (
                          <p className="text-xs sm:text-sm text-brand-muted break-words">
                            {trip.note}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyTripToList(trip)}
                          className="tpl-btn px-3.5 py-2 bg-primary hover:bg-brand-amberHover text-on-primary font-extrabold text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-base">content_copy</span>
                          <span>{t('shopping_list.history.copy_to_list', 'Copy to new list')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleTripExpanded(tripKey)}
                          className="tpl-btn px-3 py-2 bg-brand-surfaceMuted border border-brand-border hover:border-primary/50 text-brand-cream text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-base">
                            {isExpanded ? 'expand_less' : 'expand_more'}
                          </span>
                          <span>
                            {isExpanded
                              ? t('common.buttons.close', 'Close')
                              : `${tripItems.length}`}
                          </span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-brand-border bg-background-dark/40 p-4 space-y-3">
                        {Array.from(groupMap.values())
                          .filter((entry) => entry.items.length > 0)
                          .map(({ group: snapGroup, items: snapItems }) => (
                            <div
                              key={snapGroup.id}
                              className="rounded-xl border border-brand-border bg-surface-dark overflow-hidden"
                            >
                              <div
                                className="px-3 py-2 bg-brand-surfaceMuted/50 border-b border-brand-border/60 flex items-center gap-2"
                                style={{ borderLeft: `4px solid ${snapGroup.color || '#d4af35'}` }}
                              >
                                <span
                                  className="material-symbols-outlined text-base"
                                  style={{ color: snapGroup.color || '#d4af35' }}
                                >
                                  {snapGroup.icon || 'storefront'}
                                </span>
                                <span className="text-xs font-bold text-slate-100">
                                  {getGroupDisplayName(snapGroup)}
                                </span>
                              </div>

                              <ul className="divide-y divide-brand-border/50">
                                {snapItems.map((sItem) => (
                                  <li
                                    key={sItem.uid || `${sItem.name}_${sItem.unit}`}
                                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs sm:text-sm"
                                  >
                                    <div className="flex items-start gap-2 min-w-0">
                                      <span
                                        className={`material-symbols-outlined text-base shrink-0 mt-0.5 ${
                                          sItem.checked ? 'text-brand-emerald' : 'text-brand-muted'
                                        }`}
                                        title={
                                          sItem.checked
                                            ? t('shopping_list.history.status_bought', 'Bought')
                                            : t('shopping_list.history.status_unbought', 'Unbought')
                                        }
                                      >
                                        {sItem.checked ? 'check_circle' : 'radio_button_unchecked'}
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span
                                            className={`font-semibold ${
                                              sItem.checked ? 'text-slate-100' : 'text-brand-muted'
                                            }`}
                                          >
                                            {getItemDisplayName(sItem)}
                                          </span>
                                          {sItem.isCatalogItem && !sItem.isWine ? (
                                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase bg-brand-emeraldBg text-brand-emerald border border-brand-emerald/30">
                                              {t('shopping_list.badge_catalog', 'Catalog')}
                                            </span>
                                          ) : (
                                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase bg-brand-surfaceMuted text-brand-muted border border-brand-border">
                                              {t('shopping_list.badge_freeform', 'Free-form')}
                                            </span>
                                          )}
                                        </div>
                                        {sItem.note && (
                                          <p className="text-[11px] text-brand-muted">{sItem.note}</p>
                                        )}
                                      </div>
                                    </div>

                                    <span className="shrink-0 font-bold text-primary whitespace-nowrap">
                                      {formatQuantity(sItem.quantityToBuy ?? 1)}{' '}
                                      {getDisplayUnitLabel(sItem.unit || sItem.unit_id || 'pcs')}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== FOCUS MODE OVERLAY (z-[80]) ==================== */}
      {isFocusMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('shopping_list.focus_mode_btn', 'Focus Mode')}
          className="fixed inset-0 z-[80] bg-background-dark flex flex-col overflow-hidden"
        >
          {/* Sticky Top Bar */}
          <div className="shrink-0 bg-surface-dark border-b border-brand-border px-4 py-3 space-y-3">
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsFocusMode(false)}
                  className="size-11 rounded-xl bg-brand-surfaceMuted border border-brand-border hover:border-primary text-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label={t('shopping_list.exit_focus_mode', 'Exit Focus Mode')}
                >
                  <span className="material-symbols-outlined text-2xl">close</span>
                </button>
                <div className="min-w-0">
                  <h2 className="font-heading text-lg sm:text-xl font-extrabold text-slate-100 truncate">
                    {t('shopping_list.focus_mode_btn', 'Focus Mode')}
                  </h2>
                  <p className="text-xs font-bold text-primary">
                    {t('shopping_list.progress_label', {
                      bought: checkedCount,
                      total: totalCount,
                      percent: progressPct,
                      defaultValue: `${checkedCount} / ${totalCount} (${progressPct}%)`
                    })}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsFocusMode(false)}
                className="tpl-btn px-3 py-2 bg-brand-surfaceMuted border border-brand-border text-xs font-bold text-brand-cream shrink-0 cursor-pointer"
              >
                {t('shopping_list.exit_focus_mode', 'Exit')}
              </button>
            </div>

            {/* Progress Bar */}
            <div className="max-w-3xl mx-auto w-full space-y-2.5">
              <div className="w-full h-3 rounded-full bg-background-dark border border-brand-border overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Filter Pills: All / To Buy + Store Chips */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setFocusFilter('all')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap border transition-colors cursor-pointer ${
                    focusFilter === 'all'
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-background-dark text-brand-cream border-brand-border'
                  }`}
                >
                  {t('shopping_list.filter_all', 'All')} ({totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFocusFilter('remaining')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap border transition-colors cursor-pointer ${
                    focusFilter === 'remaining'
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-background-dark text-brand-cream border-brand-border'
                  }`}
                >
                  {t('shopping_list.filter_remaining', 'To Buy')} ({remainingCount})
                </button>

                {focusGroupsWithItems.length > 1 && (
                  <>
                    <span className="h-4 w-px bg-brand-border shrink-0 mx-0.5" />
                    <button
                      type="button"
                      onClick={() => setFocusGroupFilter('all')}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                        focusGroupFilter === 'all'
                          ? 'bg-brand-emeraldBg text-brand-emerald border-brand-emerald/40'
                          : 'bg-background-dark text-brand-muted border-brand-border'
                      }`}
                    >
                      {t('shopping_list.filter_all', 'All')}
                    </button>
                    {focusGroupsWithItems.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setFocusGroupFilter(g.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border flex items-center gap-1.5 transition-colors cursor-pointer ${
                          focusGroupFilter === g.id
                            ? 'bg-brand-emeraldBg text-brand-emerald border-brand-emerald/40'
                            : 'bg-background-dark text-brand-cream border-brand-border'
                        }`}
                      >
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: g.color || '#d4af35' }}
                        />
                        <span>{getGroupDisplayName(g)}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Scrollable Large Tap-Target Item List */}
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <div className="max-w-3xl mx-auto space-y-2.5">
              {focusFilteredItems.length === 0 ? (
                <div className="tpl-card bg-surface-dark border border-brand-border p-10 text-center space-y-2">
                  <span className="material-symbols-outlined text-5xl text-brand-emerald">
                    check_circle
                  </span>
                  <p className="text-base font-bold text-slate-100">
                    {totalCount === 0
                      ? t('saved.empty_list', 'Your shopping list is empty.')
                      : t('shopping_list.focus_all_done', 'All items in this view are checked!')}
                  </p>
                </div>
              ) : (
                focusFilteredItems.map((item) => {
                  const group =
                    shoppingGroups.find((g) => g.id === item.groupId) ||
                    shoppingGroups.find((g) => g.id === 'general');
                  return (
                    <button
                      key={item.uid}
                      type="button"
                      onClick={() => handleToggleItemChecked(item.uid)}
                      className={`w-full min-h-[68px] p-4 tpl-card border text-left flex items-center gap-4 transition-all active:scale-[0.99] cursor-pointer ${
                        item.checked
                          ? 'bg-surface-dark/50 border-brand-border/60 opacity-65'
                          : 'bg-surface-dark border-brand-border hover:border-primary/60'
                      }`}
                    >
                      <span
                        className={`size-9 min-w-[44px] min-h-[44px] rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors ${
                          item.checked
                            ? 'bg-primary border-primary text-on-primary'
                            : 'bg-background-dark border-brand-borderLight text-transparent'
                        }`}
                      >
                        <span className="material-symbols-outlined text-2xl font-black">check</span>
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-base sm:text-lg font-extrabold leading-snug break-words ${
                              item.checked ? 'line-through text-brand-muted' : 'text-slate-100'
                            }`}
                          >
                            {getItemDisplayName(item)}
                          </span>
                          {group && focusGroupFilter === 'all' && focusGroupsWithItems.length > 1 && (
                            <span
                              className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-brand-border bg-background-dark text-brand-cream"
                              style={{ borderLeftColor: group.color || '#d4af35', borderLeftWidth: 3 }}
                            >
                              {getGroupDisplayName(group)}
                            </span>
                          )}
                        </div>
                        {item.note && (
                          <p className="text-xs sm:text-sm text-brand-muted mt-0.5 break-words">
                            {item.note}
                          </p>
                        )}
                      </div>

                      <span className="px-3 py-1.5 rounded-xl bg-background-dark border border-brand-border text-sm sm:text-base font-extrabold text-primary shrink-0 whitespace-nowrap">
                        {formatItemQtyDisplay(item)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Sticky Bottom One-Handed Thumb Bar */}
          <div className="shrink-0 bg-surface-dark border-t border-brand-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="max-w-3xl mx-auto flex flex-col sm:flex-row gap-2.5">
              {checkedCount > 0 && (
                <button
                  type="button"
                  disabled={isAddingToPantry}
                  onClick={handleAddCheckedToPantry}
                  className="tpl-btn flex-1 min-h-[48px] px-4 py-3 bg-brand-surfaceMuted border border-primary/40 text-slate-100 hover:border-primary font-extrabold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-lg text-primary">kitchen</span>
                  <span>
                    {isAddingToPantry
                      ? t('shopping_list.adding_to_pantry', 'Adding...')
                      : t('shopping_list.add_to_pantry_btn', {
                          count: checkedCount,
                          defaultValue: `Add to Pantry (${checkedCount})`
                        })}
                  </span>
                </button>
              )}

              {totalCount > 0 && (
                <button
                  type="button"
                  onClick={openCompleteModal}
                  className="tpl-btn flex-1 min-h-[48px] px-4 py-3 bg-primary hover:bg-brand-amberHover text-on-primary font-extrabold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                >
                  <span className="material-symbols-outlined text-lg">task_alt</span>
                  <span>{t('shopping_list.complete_btn', 'Complete Shopping')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MANAGE STORES MODAL (z-[90]) ==================== */}
      {showGroupsModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setShowGroupsModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto tpl-card bg-surface-dark border border-brand-border p-5 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-brand-border pb-3">
              <h2 className="font-heading text-lg font-extrabold text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">storefront</span>
                <span>{t('shopping_list.groups.manage_title', 'Manage Store Groups')}</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowGroupsModal(false)}
                className="p-1.5 rounded-lg text-brand-muted hover:text-slate-100 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Quick-Add Store Presets */}
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-brand-muted">
                {t('shopping_list.presets.quick_add_title', 'Quick Store Presets')}
              </p>
              <div className="flex flex-wrap gap-2">
                {STORE_PRESETS.map((preset) => {
                  const exists = shoppingGroups.some((g) => g.presetKey === preset.presetKey);
                  return (
                    <button
                      key={preset.presetKey}
                      type="button"
                      onClick={() => handleQuickAddPreset(preset)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 transition-all cursor-pointer ${
                        exists
                          ? 'bg-primary/15 border-primary/50 text-primary'
                          : 'bg-background-dark border-brand-border text-brand-cream hover:border-primary/50'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined text-sm"
                        style={{ color: preset.color }}
                      >
                        {preset.icon}
                      </span>
                      <span>{t(`shopping_list.presets.${preset.presetKey}`, preset.defaultName)}</span>
                      <span className="material-symbols-outlined text-xs">
                        {exists ? 'check' : 'add'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Create / Edit Store Group Form */}
            <form
              onSubmit={handleSaveGroupForm}
              className="p-3.5 rounded-xl bg-background-dark/60 border border-brand-border space-y-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">
                  {groupFormId
                    ? t('shopping_list.groups.rename', 'Edit Store Group')
                    : t('shopping_list.groups.create_btn', 'Create Custom Group')}
                </p>
                {groupFormId && (
                  <button
                    type="button"
                    onClick={resetGroupForm}
                    className="text-xs font-bold text-brand-muted hover:text-slate-100 cursor-pointer"
                  >
                    {t('shopping_list.cancel', 'Cancel')}
                  </button>
                )}
              </div>

              {groupFormId !== 'general' && (
                <input
                  type="text"
                  value={groupFormName}
                  onChange={(e) => setGroupFormName(e.target.value)}
                  placeholder={t('shopping_list.groups.name_placeholder', 'Store or category name...')}
                  className="w-full px-3 py-2 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100 placeholder:text-brand-muted"
                />
              )}

              {/* Color Swatches */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-brand-muted">
                  {t('shopping_list.groups.color_label', 'Color')}
                </span>
                <div className="flex flex-wrap gap-2">
                  {GROUP_COLOR_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setGroupFormColor(hex)}
                      aria-label={hex}
                      className={`size-7 rounded-full border-2 transition-transform cursor-pointer ${
                        groupFormColor === hex
                          ? 'border-slate-100 scale-110'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              {/* Icon Picker */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-brand-muted">
                  {t('shopping_list.groups.icon_label', 'Icon')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {GROUP_ICON_OPTIONS.map((iconName) => (
                    <button
                      key={iconName}
                      type="button"
                      onClick={() => setGroupFormIcon(iconName)}
                      className={`size-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                        groupFormIcon === iconName
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-background-dark border-brand-border text-brand-muted hover:text-slate-100'
                      }`}
                    >
                      <span className="material-symbols-outlined text-lg">{iconName}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={groupFormId !== 'general' && !groupFormName.trim()}
                className="tpl-btn w-full py-2.5 bg-primary hover:bg-brand-amberHover disabled:opacity-50 text-on-primary font-extrabold text-xs uppercase tracking-wider cursor-pointer"
              >
                {groupFormId
                  ? t('shopping_list.save', 'Save')
                  : t('shopping_list.groups.create_btn', 'Create Group')}
              </button>
            </form>

            {/* Existing Store Groups List (Reorder / Edit / Delete) */}
            <div className="space-y-2">
              {shoppingGroups.map((group, idx) => {
                const isSystem = group.id === 'general' || group.isSystem;
                return (
                  <div
                    key={group.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-background-dark border border-brand-border"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="size-7 rounded-lg flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${group.color || '#d4af35'}22`,
                          color: group.color || '#d4af35'
                        }}
                      >
                        <span className="material-symbols-outlined text-base">
                          {group.icon || 'storefront'}
                        </span>
                      </span>
                      <span className="text-sm font-bold text-slate-100 truncate">
                        {getGroupDisplayName(group)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleReorderGroup(group.id, 'up')}
                        className="px-2 py-1 rounded bg-surface-dark border border-brand-border text-xs text-brand-cream hover:text-primary disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={idx === shoppingGroups.length - 1}
                        onClick={() => handleReorderGroup(group.id, 'down')}
                        className="px-2 py-1 rounded bg-surface-dark border border-brand-border text-xs text-brand-cream hover:text-primary disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      >
                        ▼
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditGroupInModal(group)}
                        className="p-1.5 rounded text-brand-muted hover:text-primary cursor-pointer"
                        title={t('shopping_list.edit', 'Edit')}
                      >
                        <span className="material-symbols-outlined text-lg leading-none">edit</span>
                      </button>
                      {!isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDeleteGroup(group)}
                          className="p-1.5 rounded text-brand-muted hover:text-rose-400 cursor-pointer"
                          title={t('shopping_list.groups.delete', 'Delete group')}
                        >
                          <span className="material-symbols-outlined text-lg leading-none">
                            delete
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== COMPLETE SHOPPING MODAL (z-[90]) ==================== */}
      {showCompleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => !isCompletingTrip && setShowCompleteModal(false)}
        >
          <form
            onSubmit={handleConfirmCompleteTrip}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md tpl-card bg-surface-dark border border-brand-border p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-brand-border pb-3">
              <h2 className="font-heading text-lg font-extrabold text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-brand-emerald">task_alt</span>
                <span>{t('shopping_list.complete_modal.title', 'Complete Shopping Trip')}</span>
              </h2>
              <button
                type="button"
                disabled={isCompletingTrip}
                onClick={() => setShowCompleteModal(false)}
                className="p-1.5 rounded-lg text-brand-muted hover:text-slate-100 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <p className="text-xs sm:text-sm text-brand-cream leading-relaxed bg-background-dark/60 border border-brand-border rounded-xl p-3">
              {t('shopping_list.complete_modal.summary', {
                total: totalCount,
                bought: checkedCount,
                unbought: remainingCount,
                eligible: eligibleCatalogCheckedCount,
                defaultValue: `Total: ${totalCount} items (${checkedCount} bought, ${remainingCount} remaining). ${eligibleCatalogCheckedCount} checked catalog items eligible for Pantry.`
              })}
            </p>

            {/* Default-checked Pantry transfer option */}
            <label
              className={`flex items-start gap-3 p-3 rounded-xl border border-brand-border bg-background-dark/40 ${
                isGuest ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                checked={!isGuest && completeAddToPantry}
                disabled={isGuest}
                onChange={(e) => setCompleteAddToPantry(e.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <div className="space-y-0.5 text-xs sm:text-sm">
                <span className="font-bold text-slate-100 block">
                  {t(
                    'shopping_list.complete_modal.add_catalog_to_pantry',
                    'Add checked catalog items to Pantry'
                  )}
                </span>
                {isGuest && (
                  <span className="text-[11px] text-brand-muted block">
                    {t(
                      'shopping_list.complete_modal.guest_pantry_note',
                      'Sign in to sync catalog items to Pantry.'
                    )}
                  </span>
                )}
              </div>
            </label>

            {/* Optional Note & Spent Amount */}
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-brand-muted block">
                  {t('shopping_list.complete_modal.note_label', 'Trip Note (optional)')}
                </label>
                <input
                  type="text"
                  value={completeNote}
                  onChange={(e) => setCompleteNote(e.target.value)}
                  placeholder={t(
                    'shopping_list.complete_modal.note_placeholder',
                    'e.g. Weekend groceries'
                  )}
                  className="w-full px-3 py-2 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100 placeholder:text-brand-muted"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-brand-muted block">
                  {t('shopping_list.complete_modal.amount_label', 'Spent Amount (EUR, optional)')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={completeAmount}
                  onChange={(e) => setCompleteAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 rounded-xl bg-background-dark border border-brand-border focus:border-primary focus:outline-none text-sm text-slate-100 placeholder:text-brand-muted"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isCompletingTrip}
                onClick={() => setShowCompleteModal(false)}
                className="tpl-btn flex-1 py-2.5 bg-brand-surfaceMuted border border-brand-border text-brand-cream font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                {t('shopping_list.cancel', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={isCompletingTrip}
                className="tpl-btn flex-1 py-2.5 bg-primary hover:bg-brand-amberHover disabled:opacity-60 text-on-primary font-extrabold text-xs uppercase tracking-wider shadow-md cursor-pointer"
              >
                {isCompletingTrip
                  ? t('common.status.loading', 'Loading...')
                  : t('shopping_list.complete_modal.confirm_btn', 'Archive & Clear List')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== FEEDBACK TOAST (z-[95]) ==================== */}
      {toast && (
        <div
          role="status"
          className="fixed top-5 right-4 left-4 sm:left-auto sm:max-w-md z-[95] tpl-card bg-surface-dark border border-primary/50 shadow-2xl p-3.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`material-symbols-outlined text-xl shrink-0 ${
                toast.type === 'error'
                  ? 'text-rose-400'
                  : toast.type === 'warning'
                    ? 'text-primary'
                    : 'text-brand-emerald'
              }`}
            >
              {toast.type === 'error'
                ? 'error'
                : toast.type === 'warning'
                  ? 'info'
                  : 'check_circle'}
            </span>
            <p className="text-xs sm:text-sm font-semibold text-slate-100 break-words">
              {toast.message}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {toast.actionLabel && toast.actionLink && (
              <button
                type="button"
                onClick={() => {
                  const target = toast.actionLink;
                  setToast(null);
                  setIsFocusMode(false);
                  navigate(target);
                }}
                className="px-2.5 py-1 rounded-lg bg-primary text-on-primary text-xs font-extrabold cursor-pointer"
              >
                {toast.actionLabel}
              </button>
            )}
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={toast.onAction}
                className="px-2.5 py-1 rounded-lg bg-primary text-on-primary text-xs font-extrabold cursor-pointer"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 text-brand-muted hover:text-slate-100 cursor-pointer"
              aria-label="Close"
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShoppingList;
