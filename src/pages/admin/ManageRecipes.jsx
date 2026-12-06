import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { collection, query, where, onSnapshot, setDoc, updateDoc, doc, writeBatch, deleteDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { resizeImage, getRecipeImageUrl } from '../../lib/imageUtils';
import { logActivity } from '../../lib/activityLogger';
import { archiveVersion } from '../../lib/archiveUtils';
import { checkImageSafety } from '../../lib/moderationUtils';
import { CUISINES, getCuisineById, getLocalizedCuisine } from '../../data/cuisines';
import { ROLES } from '../../constants/roles';
import { getRootCategories, getSubCategories } from '../../data/recipe_categories';
import { REPUTATION_POINTS } from '../../lib/reputationUtils';
import { getRecipeTags } from '../../lib/recipeMetaUtils';
import { getLocalizedText, getLocalizedField, extractLocalizedNote, matchesRecipeSearch } from '../../lib/localeUtils';
import { seedCleanRecipesToFirestore, CLEAN_RECIPES_COUNT } from '../../lib/recipeMigration';
import { parseCSV, formatCSV, downloadCSV } from '../../lib/csvUtils';
import {
  publishNewRecipeAnnouncement,
  syncRecipeCommunityPost,
  translateRecipeTo5Languages,
  slugifyRecipeTitle
} from '../../lib/communityUtils';
import { calculateNutritionFromIngredients, findDbIngredient } from '../../lib/recipeNutrition';
import { getGeminiApiKey } from '../../lib/geminiClient';
import { hasConfiguredGoogleApiKey } from '../../lib/priceUpdater';
import PriceUpdateModal from '../../components/admin/PriceUpdateModal';
import SunEditorField from '../../components/SunEditorField';
import {
  buildQuickRecipeTemplateHtml,
  htmlToPlainText,
  validateQuickRecipeContent
} from '../../lib/recipeDraftConverter';

const ManageRecipes = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const editIdFromUrl = searchParams.get('edit');
  const isNewFromUrl = searchParams.get('new') === 'true';
  const { user, isAdmin, isOwner, awardPoints } = useAuth();
  const currentLang = ['bg', 'en', 'es', 'it', 'fr', 'de'].includes(i18n.language) ? i18n.language : 'bg';
  const isEn = currentLang === 'en';
  const localLangMeta = {
    bg: { code: 'bg', label: 'Български', flag: '🇧🇬' },
    es: { code: 'es', label: 'Español', flag: '🇪🇸' },
    it: { code: 'it', label: 'Italiano', flag: '🇮🇹' },
    fr: { code: 'fr', label: 'Français', flag: '🇫🇷' },
    de: { code: 'de', label: 'Deutsch', flag: '🇩🇪' }
  }[currentLang] || { code: 'bg', label: 'Български', flag: '🇧🇬' };
  const isPowerUser = isAdmin || isOwner;
  const isModerator = user?.role === ROLES.MODERATOR;

  const csvImportRef = useRef(null);
  const [csvStatus, setCsvStatus] = useState(''); // '' | 'parsing' | 'saving' | 'done' | 'error'
  const [csvPreview, setCsvPreview] = useState(null); // { newRows, duplicateRows } | null

  const [recipes, setRecipes] = useState([]);
  const [ingredientsList, setIngredientsList] = useState([]);
  const [measurementsList, setMeasurementsList] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Views
  const [viewMode, setViewMode] = useState('grid');
  const [statusFilter, setStatusFilter] = useState('active');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'oldest' | 'no_image_first' | 'only_no_image' | 'alphabetical' | 'needs_translation' | 'top_rated'
  const [selectedCategory, setSelectedCategory] = useState(null);

  // Form State
  const [showForm, setShowForm] = useState(() => isNewFromUrl && !editIdFromUrl);
  const [editingId, setEditingId] = useState(null);
  const [activeTab, setActiveTab] = useState('basic'); // basic, media, ingredients, steps
  const [isSavingRecipe, setIsSavingRecipe] = useState(false);
  const [isTranslatingAndSaving, setIsTranslatingAndSaving] = useState(false);
  const lastOpenedEditIdRef = useRef(null);
  const [hasRemoteApiKey, setHasRemoteApiKey] = useState(() => Boolean(getGeminiApiKey()?.trim()));
  const hasApiKey = hasRemoteApiKey || Boolean(getGeminiApiKey()?.trim());
  const [isPriceModalOpen, setIsPriceModalOpen] = useState(false);

  // Quick Editor (SunEditor) State
  const isRegularUser = user?.role === ROLES.USER;
  const preferredEntryMode = user?.preferences?.recipe_entry_mode;
  const defaultEditorMode =
    preferredEntryMode === 'quick' || preferredEntryMode === 'detailed'
      ? preferredEntryMode
      : (isRegularUser ? 'quick' : 'detailed');
  const [editorModeOverride, setEditorModeOverride] = useState(null);
  const editorMode = editorModeOverride ?? defaultEditorMode;
  const [quickDraftHtml, setQuickDraftHtml] = useState(() => buildQuickRecipeTemplateHtml(currentLang));
  const [quickDraftText, setQuickDraftText] = useState(() => htmlToPlainText(buildQuickRecipeTemplateHtml(currentLang)));
  const [quickDraftImages, setQuickDraftImages] = useState([]);
  const [editingDraftId, setEditingDraftId] = useState(null);
  const [userDrafts, setUserDrafts] = useState([]);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const quickImageInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    hasConfiguredGoogleApiKey().then((ok) => {
      if (active) setHasRemoteApiKey(ok);
    });
    return () => { active = false; };
  }, []);

  // Basic Info - Reactive 6-language map
  const [titlesByLang, setTitlesByLang] = useState({ bg: '', en: '', es: '', it: '', fr: '', de: '' });
  const [descsByLang, setDescsByLang] = useState({ bg: '', en: '', es: '', it: '', fr: '', de: '' });
  const currentLocalTitle = isEn ? titlesByLang.en : (titlesByLang[currentLang] || '');
  const currentEnTitle = titlesByLang.en || '';
  const currentLocalDesc = isEn ? descsByLang.en : (descsByLang[currentLang] || '');
  const currentEnDesc = descsByLang.en || '';

  // Seed / Migration State (Archived/Hidden by default; accessible via ?seed=true if needed)
  const [seedStatus, setSeedStatus] = useState('idle'); // 'idle' | 'running' | 'done' | 'error'
  const [seedProgress, setSeedProgress] = useState({ current: 0, total: 0, percentage: 0, currentItem: '' });
  const [showSeedBanner, setShowSeedBanner] = useState(() => searchParams.get('seed') === 'true');

  const [slug, setSlug] = useState('');
  const [cuisineId, setCuisineId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categoryIds, setCategoryIds] = useState([]);
  const [subCategoryId, setSubCategoryId] = useState('');
  const [prepTime, setPrepTime] = useState('');
  const [cookTime, setCookTime] = useState('');
  const [servings, setServings] = useState('1');
  const [difficulty, setDifficulty] = useState('medium');

  // Media & Sources
  const [videoUrl, setVideoUrl] = useState('');
  const [originalAuthor, setOriginalAuthor] = useState('');
  const [sourceLink, setSourceLink] = useState('');
  
  // Image files (for upload) and URLs (for preview/existing)
  const [mainImageFile, setMainImageFile] = useState(null);
  const [mainImageUrl, setMainImageUrl] = useState('');
  const [extra1File, setExtra1File] = useState(null);
  const [extra1Url, setExtra1Url] = useState('');
  const [extra2File, setExtra2File] = useState(null);
  const [extra2Url, setExtra2Url] = useState('');

  // Dynamic Lists
  const [recipeIngredients, setRecipeIngredients] = useState([]); // {id, ingredient_id, amount, unit_id, notes_local, notes_en, notes}
  const [recipeSteps, setRecipeSteps] = useState([]); // {id, instruction_local, instruction_en, timer_minutes}

  // Ingredient & Sub-Recipe Search Modal State
  const [isIngModalOpen, setIsIngModalOpen] = useState(false);
  const [ingSearchTerm, setIngSearchTerm] = useState('');
  const [activeTargetRowId, setActiveTargetRowId] = useState(null);
  const [isSubRecipeModalOpen, setIsSubRecipeModalOpen] = useState(false);
  const [subRecipeSearchTerm, setSubRecipeSearchTerm] = useState('');

  // Missing Products Audit Modal State
  const [missingAuditModal, setMissingAuditModal] = useState({
    isOpen: false,
    results: [],
    isGenerating: false
  });

  useEffect(() => {
    const unsubRecipes = onSnapshot(query(collection(db, 'recipes')), (snapshot) => {
      setRecipes(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
    const unsubIng = onSnapshot(query(collection(db, 'ingredients')), (snapshot) => {
      setIngredientsList(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubMeas = onSnapshot(query(collection(db, 'measurements')), (snapshot) => {
      setMeasurementsList(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    return () => { unsubRecipes(); unsubIng(); unsubMeas(); };
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      return undefined;
    }
    const qDrafts = query(collection(db, 'recipe_drafts'), where('authorId', '==', user.uid));
    const unsubDrafts = onSnapshot(qDrafts, (snapshot) => {
      const list = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(d => d.status !== 'converted')
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setUserDrafts(list);
    }, () => {});
    return () => unsubDrafts();
  }, [user?.uid]);

  const visibleUserDrafts = user?.uid ? userDrafts : [];

  const calculatedNutrition = React.useMemo(() => {
    return calculateNutritionFromIngredients({
      ingredients: recipeIngredients,
      servings: parseInt(servings) || 1,
      ingredientsList,
      measurements: measurementsList,
      subRecipes: recipes
    });
  }, [recipeIngredients, ingredientsList, measurementsList, servings, recipes]);

  const handleTitleEnChange = (e) => {
    const val = e.target.value;
    setTitlesByLang(prev => ({
      ...prev,
      en: val
    }));
    if (!editingId) {
      setSlug(slugifyRecipeTitle(val || titlesByLang[currentLang] || ''));
    }
  };

  const handleLocalTitleChange = (e) => {
    const val = e.target.value;
    setTitlesByLang(prev => ({ ...prev, [currentLang]: val }));
    if (!editingId) {
      setSlug(slugifyRecipeTitle(val));
    }
  };

  const handleDescEnChange = (e) => {
    const val = e.target.value;
    setDescsByLang(prev => ({
      ...prev,
      en: val
    }));
  };

  const handleLocalDescChange = (e) => {
    const val = e.target.value;
    setDescsByLang(prev => ({ ...prev, [currentLang]: val }));
  };

  // --- Dynamic Ingredients ---
  const removeIngredientRow = (id) => {
    setRecipeIngredients(recipeIngredients.filter(ing => ing.id !== id));
  };
  const updateIngredientRow = (id, field, value) => {
    setRecipeIngredients(prev => prev.map(ing => ing.id === id ? { ...ing, [field]: value } : ing));
  };

  const handleOpenIngModal = (rowId = null) => {
    setActiveTargetRowId(rowId);
    setIngSearchTerm('');
    setIsIngModalOpen(true);
  };

  const handleSelectIngredient = React.useCallback((ingredientId) => {
    if (activeTargetRowId) {
      updateIngredientRow(activeTargetRowId, 'type', 'ingredient');
      updateIngredientRow(activeTargetRowId, 'ingredient_id', ingredientId);
      updateIngredientRow(activeTargetRowId, 'unit_id', '');
    } else {
      setRecipeIngredients(prev => [
        ...prev, 
        { 
          id: `ing_${prev.length}_${ingredientId}_${String(Date.now()).slice(-6)}`, 
          type: 'ingredient',
          ingredient_id: ingredientId, 
          amount: '', 
          unit_id: '', 
          notes_local: '', 
          notes_en: '' 
        }
      ]);
    }
    setIsIngModalOpen(false);
    setIngSearchTerm('');
    setActiveTargetRowId(null);
  }, [activeTargetRowId]);

  const handleOpenSubRecipeModal = (rowId = null) => {
    setActiveTargetRowId(rowId);
    setSubRecipeSearchTerm('');
    setIsSubRecipeModalOpen(true);
  };

  const handleSelectSubRecipe = React.useCallback((subRecipe) => {
    const portionUnit = measurementsList.find(m => m.id === 'portion' || m.unit_id === 'portion' || m.id === 'dose');
    const defaultUnitId = portionUnit ? (portionUnit.unit_id || portionUnit.id) : (measurementsList[0]?.id || 'portion');

    const subTitleBg = subRecipe.title_bg || subRecipe.title?.bg || '';
    const subTitleEn = subRecipe.title_en || subRecipe.title?.en || '';

    if (activeTargetRowId) {
      updateIngredientRow(activeTargetRowId, 'type', 'recipe');
      updateIngredientRow(activeTargetRowId, 'ingredient_id', subRecipe.id);
      updateIngredientRow(activeTargetRowId, 'recipe_id', subRecipe.id);
      updateIngredientRow(activeTargetRowId, 'recipe_slug', subRecipe.slug || subRecipe.id);
      updateIngredientRow(activeTargetRowId, 'ingredient_bg', subTitleBg);
      updateIngredientRow(activeTargetRowId, 'ingredient_en', subTitleEn);
      updateIngredientRow(activeTargetRowId, 'name', {
        bg: subTitleBg,
        en: subTitleEn,
        es: subRecipe.title?.es || '',
        it: subRecipe.title?.it || '',
        fr: subRecipe.title?.fr || '',
        de: subRecipe.title?.de || ''
      });
      updateIngredientRow(activeTargetRowId, 'unit_id', defaultUnitId);
    } else {
      setRecipeIngredients(prev => [
        ...prev, 
        { 
          id: `subrec_${prev.length}_${subRecipe.id}_${String(Date.now()).slice(-6)}`, 
          type: 'recipe',
          ingredient_id: subRecipe.id,
          recipe_id: subRecipe.id,
          recipe_slug: subRecipe.slug || subRecipe.id,
          amount: '1',
          unit_id: defaultUnitId,
          name: {
            bg: subTitleBg,
            en: subTitleEn,
            es: subRecipe.title?.es || '',
            it: subRecipe.title?.it || '',
            fr: subRecipe.title?.fr || '',
            de: subRecipe.title?.de || ''
          },
          ingredient_bg: subTitleBg,
          ingredient_en: subTitleEn,
          notes: {},
          notes_local: '', 
          notes_en: '' 
        }
      ]);
    }
    setIsSubRecipeModalOpen(false);
    setSubRecipeSearchTerm('');
    setActiveTargetRowId(null);
  }, [activeTargetRowId, measurementsList]);

  // Quick-create master ingredient in Firestore if missing from master nomenclature
  const handleQuickCreateProduct = async (ingRow) => {
    const rawNameBg = (ingRow.name?.bg || ingRow.ingredient_bg || (typeof ingRow.name === 'string' ? ingRow.name : '') || ingRow.ingredient_id || '').trim();
    const rawNameEn = (ingRow.name?.en || ingRow.ingredient_en || '').trim();
    const displayName = rawNameBg || rawNameEn || 'Продукт';

    const fallbackSlug = (rawNameEn || rawNameBg)
      .toLowerCase()
      .replace(/[^a-z0-9а-яё-]+/gi, '-')
      .replace(/(^-|-$)+/g, '');
    const finalSlug = ingRow.ingredient_id && /^[a-z0-9-]+$/.test(ingRow.ingredient_id)
      ? ingRow.ingredient_id
      : (fallbackSlug || `ing_${Date.now()}`);

    const promptPrice = window.prompt(
      t('recipes.prompt_product_price', 'Въведете прогнозна цена в Евро за 100 грама за "{{name}}":', { name: displayName }),
      '1.30'
    );
    if (promptPrice === null) return;

    const pricePer100 = parseFloat(promptPrice) || 1.30;
    const lowerName = (displayName + ' ' + rawNameEn).toLowerCase();
    
    let mainGroup = 'other';
    let subGroup = 'other';
    if (lowerName.includes('агне') || lowerName.includes('lamb') || lowerName.includes('месо') || lowerName.includes('meat') || lowerName.includes('пиле') || lowerName.includes('свинско') || lowerName.includes('телешко')) {
      mainGroup = 'meat';
      subGroup = (lowerName.includes('агне') || lowerName.includes('lamb')) ? 'meat_lamb' : 'meat_general';
    } else if (lowerName.includes('сирене') || lowerName.includes('мляко') || lowerName.includes('масло') || lowerName.includes('кашкавал') || lowerName.includes('cheese') || lowerName.includes('milk')) {
      mainGroup = 'dairy';
      subGroup = 'dairy_general';
    } else if (lowerName.includes('чушк') || lowerName.includes('домат') || lowerName.includes('краставиц') || lowerName.includes('картоф') || lowerName.includes('лук') || lowerName.includes('морков')) {
      mainGroup = 'vegetables';
      subGroup = 'fresh_vegetables';
    }

    const newProductDoc = {
      id: finalSlug,
      slug: finalSlug,
      name: {
        bg: rawNameBg || displayName,
        en: rawNameEn || displayName,
        es: ingRow.name?.es || rawNameEn || displayName,
        it: ingRow.name?.it || rawNameEn || displayName,
        fr: ingRow.name?.fr || rawNameEn || displayName,
        de: ingRow.name?.de || rawNameEn || displayName
      },
      name_bg: rawNameBg || displayName,
      name_en: rawNameEn || displayName,
      classification: {
        main_group: mainGroup,
        sub_group: subGroup,
        cuisine_origin: 'european'
      },
      nutrition_per_100: {
        calories: mainGroup === 'meat' ? 240 : 120,
        proteins: mainGroup === 'meat' ? 20 : 3,
        carbs: mainGroup === 'meat' ? 0 : 15,
        fats: mainGroup === 'meat' ? 17 : 1
      },
      price_per_100: pricePer100,
      currency: 'EUR',
      units_mapping: [
        { unit_id: 'gram', weight_grams: 1 },
        { unit_id: 'kilogram', weight_grams: 1000 },
        { unit_id: 'piece', weight_grams: 12000 }
      ],
      is_active: true,
      is_deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'ingredients', finalSlug), newProductDoc);
      updateIngredientRow(ingRow.id, 'ingredient_id', finalSlug);
      alert(t('recipes.product_created_success', 'Продуктът "{{name}}" беше успешно добавен в Продукти с цена {{price}} € / 100g!', {
        name: displayName,
        price: pricePer100.toFixed(2)
      }));
    } catch (err) {
      console.error('Error creating product:', err);
      alert(t('recipes.product_created_error', 'Грешка при създаване на продукт: ') + err.message);
    }
  };

  const filteredMasterIngs = React.useMemo(() => {
    if (!ingSearchTerm) return ingredientsList;
    const term = ingSearchTerm.toLowerCase();
    return ingredientsList.filter(ing => {
      const bg = (ing.name_bg || '').toLowerCase();
      const en = (ing.name_en || '').toLowerCase();
      const loc = (getLocalizedField(ing, 'name', currentLang) || '').toLowerCase();
      const idStr = (ing.id || '').toLowerCase();
      return bg.includes(term) || en.includes(term) || loc.includes(term) || idStr.includes(term);
    });
  }, [ingredientsList, ingSearchTerm, currentLang]);

  const filteredSubRecipes = React.useMemo(() => {
    return recipes.filter(r => {
      if (editingId && (r.id === editingId || r.slug === slug)) return false;
      if (slug && r.slug === slug) return false;
      if (r.is_deleted) return false;

      if (!subRecipeSearchTerm) return true;
      const term = subRecipeSearchTerm.toLowerCase();
      const titleBg = (getLocalizedField(r, 'title', 'bg') || '').toLowerCase();
      const titleEn = (getLocalizedField(r, 'title', 'en') || '').toLowerCase();
      const titleLoc = (getLocalizedField(r, 'title', currentLang) || '').toLowerCase();
      return titleBg.includes(term) || titleEn.includes(term) || titleLoc.includes(term);
    });
  }, [recipes, editingId, slug, subRecipeSearchTerm, currentLang]);
  const moveIngredientRow = (index, direction) => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === recipeIngredients.length - 1) return;
    
    const newIngredients = [...recipeIngredients];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const [movedItem] = newIngredients.splice(index, 1);
    newIngredients.splice(targetIndex, 0, movedItem);
    setRecipeIngredients(newIngredients);
  };

  // --- Dynamic Steps ---
  const addStepRow = () => {
    const newId = `step_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    setRecipeSteps([...recipeSteps, { id: newId, instruction_local: '', instruction_en: '', timer_minutes: '' }]);
  };
  const removeStepRow = (id) => {
    setRecipeSteps(recipeSteps.filter(s => s.id !== id));
  };
  const updateStepRow = (id, field, value) => {
    setRecipeSteps(prev => prev.map(s => s.id === id ? { ...s, [field]: value } : s));
  };

  // --- Image Upload ---
  const handleImageChange = (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    
    if (type === 'main') {
      setMainImageFile(file);
      setMainImageUrl(URL.createObjectURL(file));
    } else if (type === 'extra1') {
      setExtra1File(file);
      setExtra1Url(URL.createObjectURL(file));
    } else if (type === 'extra2') {
      setExtra2File(file);
      setExtra2Url(URL.createObjectURL(file));
    }
  };

  const uploadImage = async (file, path) => {
    if (!file) return null;
    const resizedImage = await resizeImage(file, 800);
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, resizedImage);
    return await getDownloadURL(storageRef);
  };

  const fileToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = error => reject(error);
    });
  };

  const handleQuickImageSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remainingSlots = Math.max(0, 3 - quickDraftImages.length);
    if (remainingSlots === 0) {
      alert(t('recipes.quick_max_images_alert', 'Можете да качите максимум 3 изображения.'));
      e.target.value = '';
      return;
    }
    const accepted = files.slice(0, remainingSlots).map((file, idx) => ({
      id: `qimg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file)
    }));
    setQuickDraftImages(prev => [...prev, ...accepted]);
    e.target.value = '';
  };

  const handleRemoveQuickImage = (imgId) => {
    setQuickDraftImages(prev => {
      const target = prev.find(item => item.id === imgId);
      if (target?.file && target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter(item => item.id !== imgId);
    });
  };

  const handleSaveQuickDraft = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!user?.uid) return;

    const plainText = (quickDraftText || htmlToPlainText(quickDraftHtml)).trim();
    const validation = validateQuickRecipeContent(plainText, currentLang);
    if (!validation.valid) {
      alert(
        t('recipes.quick_missing_required', {
          field: validation.missingField,
          defaultValue: 'Моля, попълнете всички задължителни полета от шаблона (Име, Брой порции, Необходими съставки и Инструкции).'
        })
      );
      return;
    }

    setIsSavingDraft(true);
    try {
      const now = Date.now();
      if (!isPowerUser) {
        const newFiles = quickDraftImages.filter(item => item.file);
        for (const item of newFiles) {
          const b64 = await fileToBase64(item.file);
          const safety = await checkImageSafety(b64);
          if (!safety.safe) {
            alert(t('recipes.ai_safety_rejected', { label: t('recipes.tab_media'), reason: safety.reason }));
            setIsSavingDraft(false);
            return;
          }
        }
      }

      const uploadedUrls = [];
      for (let i = 0; i < quickDraftImages.slice(0, 3).length; i += 1) {
        const item = quickDraftImages[i];
        if (item.existingUrl) {
          uploadedUrls.push(item.existingUrl);
        } else if (item.file) {
          const url = await uploadImage(item.file, `recipe_drafts/${user.uid}_${now}_${i}`);
          if (url) uploadedUrls.push(url);
        }
      }

      const draftId = editingDraftId || `draft_${user.uid}_${now}`;
      const existingDraft = editingDraftId ? userDrafts.find(d => d.id === editingDraftId) : null;
      const authorName =
        user.profile?.nickname ||
        user.displayName ||
        (user.email ? user.email.split('@')[0] : 'Chef');

      const draftPayload = {
        id: draftId,
        authorId: user.uid,
        authorEmail: user.email || '',
        authorName,
        authorRole: user.role || ROLES.USER,
        sourceLang: currentLang,
        rawHtml: quickDraftHtml,
        rawText: plainText,
        images: uploadedUrls.slice(0, 3),
        status: 'pending',
        convertedRecipeId: null,
        createdAt: existingDraft?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'recipe_drafts', draftId), draftPayload, { merge: true });
      await logActivity(
        user.uid,
        user.email,
        editingDraftId ? 'edit_quick_recipe_draft' : 'submit_quick_recipe_draft',
        `Saved quick recipe draft (${currentLang}): ${draftId}`
      );

      const freshHtml = buildQuickRecipeTemplateHtml(currentLang);
      setQuickDraftHtml(freshHtml);
      setQuickDraftText(htmlToPlainText(freshHtml));
      setQuickDraftImages([]);
      setEditingDraftId(null);
      setShowForm(false);
      alert(t('recipes.quick_saved_success', 'Рецептата е изпратена успешно! Модератор или администратор ще я прегледа и конвертира.'));
    } catch (err) {
      console.error('Error saving quick recipe draft:', err);
      alert(t('recipes.save_error'));
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleEditDraft = (draft) => {
    setEditingId(null);
    setEditingDraftId(draft.id);
    setEditorModeOverride('quick');
    setQuickDraftHtml(draft.rawHtml || buildQuickRecipeTemplateHtml(draft.sourceLang || currentLang));
    setQuickDraftText(draft.rawText || htmlToPlainText(draft.rawHtml || ''));
    setQuickDraftImages(
      (Array.isArray(draft.images) ? draft.images : []).slice(0, 3).map((url, idx) => ({
        id: `existing_${idx}_${Date.now()}`,
        existingUrl: url,
        previewUrl: url
      }))
    );
    setShowForm(true);
  };

  const handleDeleteDraft = async (draft) => {
    if (!window.confirm(t('recipes.quick_confirm_delete_draft', 'Сигурни ли сте, че искате да изтриете тази чернова?'))) return;
    try {
      await deleteDoc(doc(db, 'recipe_drafts', draft.id));
    } catch (err) {
      console.error('Error deleting draft:', err);
    }
  };

  const handleSaveRecipe = async (e, shouldTranslate = false) => {
    if (e && e.preventDefault) e.preventDefault();
    const rawPrimaryTitle = (titlesByLang[currentLang] || titlesByLang.en || '').trim();
    if (!rawPrimaryTitle) return;

    setIsSavingRecipe(true);
    if (shouldTranslate) {
      setIsTranslatingAndSaving(true);
    }
    try {
      const timestamp = new Date().getTime();
      // 1. AI Safety Check for new images (Skip for Admins to save resources)
      if (!isPowerUser) {
        const newFiles = [
          { file: mainImageFile, label: t('recipes.main_image') },
          { file: extra1File, label: t('recipes.extra_image_1') },
          { file: extra2File, label: t('recipes.extra_image_2') }
        ].filter(item => item.file);

        for (const item of newFiles) {
          const b64 = await fileToBase64(item.file);
          const safety = await checkImageSafety(b64);
          if (!safety.safe) {
            alert(t('recipes.ai_safety_rejected', { label: item.label, reason: safety.reason }));
            return; // Stop saving
          }
        }
      }

      // 1.5 Validation for incomplete ingredients
      const incompleteIng = recipeIngredients.find(i => i.ingredient_id && (!i.amount || !i.unit_id));
      if (incompleteIng) {
        const dbIng = ingredientsList.find(dbI => dbI.id === incompleteIng.ingredient_id);
        const name = dbIng ? getLocalizedField(dbIng, 'name', currentLang) : t('recipes.ingredient_placeholder');
        alert(t('recipes.incomplete_ingredient_alert', { name }));
        return;
      }

      // 2. 6-Language AI Translation (Title, Description, Ingredient Notes, Steps)
      // Only runs if user explicitly clicked "Translate & Save" (shouldTranslate === true)
      const originalRecipe = editingId ? recipes.find(r => r.id === editingId) : null;
      const existingTitle = (typeof originalRecipe?.title === 'object' && originalRecipe?.title !== null) ? originalRecipe.title : {};
      const existingDesc = (typeof originalRecipe?.description === 'object' && originalRecipe?.description !== null) ? originalRecipe.description : {};

      const isCurrentEn = currentLang === 'en';
      const sourceLang = (!isCurrentEn && titlesByLang[currentLang]?.trim())
        ? currentLang
        : (titlesByLang.en?.trim() ? 'en' : currentLang);
      const sourceTitle = (titlesByLang[sourceLang] || titlesByLang[currentLang] || titlesByLang.en || '').trim();
      const sourceDesc = (descsByLang[sourceLang] || descsByLang[currentLang] || descsByLang.en || '').trim();
      const notesList = recipeIngredients.map(i => (
        sourceLang === 'en' ? (i.notes_en || i.notes_local || '') : (i.notes_local || i.notes_en || '')
      ).trim());
      const stepsList = recipeSteps.map(s => (
        sourceLang === 'en' ? (s.instruction_en || s.instruction_local || '') : (s.instruction_local || s.instruction_en || '')
      ).trim());

      const shouldRunAiTranslation = Boolean(shouldTranslate && (sourceTitle || sourceDesc || notesList.some(Boolean) || stepsList.some(Boolean)));

      let aiTranslated = null;
      if (shouldRunAiTranslation) {
        aiTranslated = await translateRecipeTo5Languages({
          title: sourceTitle,
          description: sourceDesc,
          notesList,
          stepsList,
          sourceLang
        });
      }

      const finalTitleObj = {
        bg: (sourceLang === 'bg' ? sourceTitle : (aiTranslated?.title?.bg || titlesByLang.bg || existingTitle.bg || originalRecipe?.title_bg || sourceTitle)).trim(),
        en: (sourceLang === 'en' ? sourceTitle : (aiTranslated?.title?.en || (isCurrentEn ? titlesByLang.en : '') || titlesByLang.en || existingTitle.en || originalRecipe?.title_en || sourceTitle)).trim(),
        es: (sourceLang === 'es' ? sourceTitle : (aiTranslated?.title?.es || titlesByLang.es || existingTitle.es || originalRecipe?.title_es || sourceTitle)).trim(),
        it: (sourceLang === 'it' ? sourceTitle : (aiTranslated?.title?.it || titlesByLang.it || existingTitle.it || originalRecipe?.title_it || sourceTitle)).trim(),
        fr: (sourceLang === 'fr' ? sourceTitle : (aiTranslated?.title?.fr || titlesByLang.fr || existingTitle.fr || originalRecipe?.title_fr || sourceTitle)).trim(),
        de: (sourceLang === 'de' ? sourceTitle : (aiTranslated?.title?.de || titlesByLang.de || existingTitle.de || originalRecipe?.title_de || sourceTitle)).trim()
      };
      if (sourceTitle) {
        finalTitleObj[sourceLang] = sourceTitle;
      }

      const finalDescObj = {
        bg: (sourceLang === 'bg' ? sourceDesc : (aiTranslated?.description?.bg || descsByLang.bg || existingDesc.bg || originalRecipe?.description_bg || sourceDesc)).trim(),
        en: (sourceLang === 'en' ? sourceDesc : (aiTranslated?.description?.en || (isCurrentEn ? descsByLang.en : '') || descsByLang.en || existingDesc.en || originalRecipe?.description_en || sourceDesc)).trim(),
        es: (sourceLang === 'es' ? sourceDesc : (aiTranslated?.description?.es || descsByLang.es || existingDesc.es || originalRecipe?.description_es || sourceDesc)).trim(),
        it: (sourceLang === 'it' ? sourceDesc : (aiTranslated?.description?.it || descsByLang.it || existingDesc.it || originalRecipe?.description_it || sourceDesc)).trim(),
        fr: (sourceLang === 'fr' ? sourceDesc : (aiTranslated?.description?.fr || descsByLang.fr || existingDesc.fr || originalRecipe?.description_fr || sourceDesc)).trim(),
        de: (sourceLang === 'de' ? sourceDesc : (aiTranslated?.description?.de || descsByLang.de || existingDesc.de || originalRecipe?.description_de || sourceDesc)).trim()
      };
      if (sourceDesc) {
        finalDescObj[sourceLang] = sourceDesc;
      }

      const finalSlug = editingId
        ? (slug || editingId)
        : (slugifyRecipeTitle(finalTitleObj.en || slug || sourceTitle) || `recipe-${timestamp}`);

      // 3. Upload Images if new files exist
      let mUrl = mainImageUrl;
      let e1Url = extra1Url;
      let e2Url = extra2Url;

      if (mainImageFile) mUrl = await uploadImage(mainImageFile, `recipes/${finalSlug}/main_${timestamp}`);
      if (extra1File) e1Url = await uploadImage(extra1File, `recipes/${finalSlug}/extra1_${timestamp}`);
      if (extra2File) e2Url = await uploadImage(extra2File, `recipes/${finalSlug}/extra2_${timestamp}`);

      const needsTranslation = shouldRunAiTranslation ? !aiTranslated?.translatedAll : (originalRecipe?.needs_translation ?? false);
      const translationReason = needsTranslation ? 'pending' : null;

      const recipeData = {
        title_bg: finalTitleObj.bg,
        title_en: finalTitleObj.en,
        title_es: finalTitleObj.es,
        title_it: finalTitleObj.it,
        title_fr: finalTitleObj.fr,
        title_de: finalTitleObj.de,
        title: finalTitleObj,
        slug: finalSlug,
        description_bg: finalDescObj.bg,
        description_en: finalDescObj.en,
        description_es: finalDescObj.es,
        description_it: finalDescObj.it,
        description_fr: finalDescObj.fr,
        description_de: finalDescObj.de,
        description: finalDescObj,
        cuisine_id: cuisineId,
        prep_time: parseInt(prepTime) || 0,
        cook_time: parseInt(cookTime) || 0,
        servings: parseInt(servings) || 1,
        difficulty: difficulty,
        category_id: categoryIds[0] || categoryId || '',
        category_ids: categoryIds.length > 0 ? categoryIds : (categoryId ? [categoryId] : []),
        sub_category_id: subCategoryId,
        calories_per_serving: calculatedNutrition.calories,
        protein: calculatedNutrition.protein,
        fat: calculatedNutrition.fat,
        carbs: calculatedNutrition.carbs,
        video_url: videoUrl,
        original_author: originalAuthor,
        source_link: sourceLink,
        images: {
          main: mUrl,
          extra1: e1Url,
          extra2: e2Url
        },
        ingredients: recipeIngredients.map((i, idx) => {
          const existingNotes = (typeof i.notes === 'object' && i.notes !== null) ? i.notes : {};
          const aiNoteObj = aiTranslated?.notes?.[idx] || {};
          const noteAuthor = (sourceLang === 'en' ? (i.notes_en || i.notes_local || '') : (i.notes_local || i.notes_en || '')).trim();

          const noteEn = (sourceLang === 'en'
            ? noteAuthor
            : (aiNoteObj.en || (existingNotes.en && existingNotes.en !== '[object Object]' ? existingNotes.en : '') || noteAuthor)).trim();
          const noteBg = (sourceLang === 'bg'
            ? noteAuthor
            : (aiNoteObj.bg || (existingNotes.bg && existingNotes.bg !== '[object Object]' ? existingNotes.bg : '') || noteEn)).trim();
          const noteEs = (sourceLang === 'es'
            ? noteAuthor
            : (aiNoteObj.es || (existingNotes.es && existingNotes.es !== '[object Object]' ? existingNotes.es : '') || noteEn)).trim();
          const noteIt = (sourceLang === 'it'
            ? noteAuthor
            : (aiNoteObj.it || (existingNotes.it && existingNotes.it !== '[object Object]' ? existingNotes.it : '') || noteEn)).trim();
          const noteFr = (sourceLang === 'fr'
            ? noteAuthor
            : (aiNoteObj.fr || (existingNotes.fr && existingNotes.fr !== '[object Object]' ? existingNotes.fr : '') || noteEn)).trim();
          const noteDe = (sourceLang === 'de'
            ? noteAuthor
            : (aiNoteObj.de || (existingNotes.de && existingNotes.de !== '[object Object]' ? existingNotes.de : '') || noteEn)).trim();

          const notesObj = {
            en: noteEn,
            bg: noteBg,
            es: noteEs,
            it: noteIt,
            fr: noteFr,
            de: noteDe
          };
          notesObj[sourceLang] = noteAuthor;

          if (i.type === 'recipe') {
            const subRec = recipes.find(r => r.id === (i.recipe_id || i.ingredient_id) || r.slug === (i.recipe_id || i.ingredient_id));
            const subNameBg = i.ingredient_bg || subRec?.title_bg || subRec?.title?.bg || '';
            const subNameEn = i.ingredient_en || subRec?.title_en || subRec?.title?.en || subNameBg;
            const subNameEs = subRec?.title_es || subRec?.title?.es || i.name?.es || i.ingredient_es || subNameEn;
            const subNameIt = subRec?.title_it || subRec?.title?.it || i.name?.it || i.ingredient_it || subNameEn;
            const subNameFr = subRec?.title_fr || subRec?.title?.fr || i.name?.fr || i.ingredient_fr || subNameEn;
            const subNameDe = subRec?.title_de || subRec?.title?.de || i.name?.de || i.ingredient_de || subNameEn;
            return {
              type: 'recipe',
              ingredient_id: i.recipe_id || i.ingredient_id,
              recipe_id: i.recipe_id || i.ingredient_id,
              recipe_slug: subRec?.slug || i.recipe_slug || i.recipe_id || i.ingredient_id,
              name: {
                bg: subNameBg,
                en: subNameEn,
                es: subNameEs,
                it: subNameIt,
                fr: subNameFr,
                de: subNameDe
              },
              ingredient_bg: subNameBg,
              ingredient_en: subNameEn,
              ingredient_es: subNameEs,
              ingredient_it: subNameIt,
              ingredient_fr: subNameFr,
              ingredient_de: subNameDe,
              amount: (parseFloat(i.amount) || 0) / (parseInt(servings) || 1),
              unit_id: i.unit_id,
              notes: notesObj,
              notes_bg: notesObj.bg,
              notes_en: notesObj.en,
              notes_es: notesObj.es,
              notes_it: notesObj.it,
              notes_fr: notesObj.fr,
              notes_de: notesObj.de
            };
          }

          const dbIng = ingredientsList.find(dbI => dbI.id === i.ingredient_id || dbI.slug === i.ingredient_id);
          const ingNameBg = dbIng?.name_bg || dbIng?.name?.bg || i.name?.bg || i.ingredient_bg || '';
          const ingNameEn = dbIng?.name_en || dbIng?.name?.en || i.name?.en || i.ingredient_en || ingNameBg;
          const ingNameEs = dbIng?.name_es || dbIng?.name?.es || i.name?.es || i.ingredient_es || ingNameEn;
          const ingNameIt = dbIng?.name_it || dbIng?.name?.it || i.name?.it || i.ingredient_it || ingNameEn;
          const ingNameFr = dbIng?.name_fr || dbIng?.name?.fr || i.name?.fr || i.ingredient_fr || ingNameEn;
          const ingNameDe = dbIng?.name_de || dbIng?.name?.de || i.name?.de || i.ingredient_de || ingNameEn;

          return {
            type: 'ingredient',
            ingredient_id: i.ingredient_id,
            name: {
              bg: ingNameBg,
              en: ingNameEn,
              es: ingNameEs,
              it: ingNameIt,
              fr: ingNameFr,
              de: ingNameDe
            },
            ingredient_bg: ingNameBg,
            ingredient_en: ingNameEn,
            ingredient_es: ingNameEs,
            ingredient_it: ingNameIt,
            ingredient_fr: ingNameFr,
            ingredient_de: ingNameDe,
            amount: (parseFloat(i.amount) || 0) / (parseInt(servings) || 1),
            unit_id: i.unit_id,
            notes: notesObj,
            notes_bg: notesObj.bg,
            notes_en: notesObj.en,
            notes_es: notesObj.es,
            notes_it: notesObj.it,
            notes_fr: notesObj.fr,
            notes_de: notesObj.de
          };
        }).filter(i => i.ingredient_id && i.amount && i.unit_id),
        steps: recipeSteps.map((s, idx) => {
          const origStep = originalRecipe?.steps?.[idx];
          const getExistingStepInstr = (lang) => {
            return (typeof s.instruction === 'object' && s.instruction?.[lang]) ||
                   s[`instruction_${lang}`] ||
                   (typeof origStep?.instruction === 'object' && origStep?.instruction?.[lang]) ||
                   origStep?.[`instruction_${lang}`] ||
                   '';
          };
          const aiStepObj = aiTranslated?.steps?.[idx] || {};
          const stepAuthor = (sourceLang === 'en' ? (s.instruction_en || s.instruction_local || '') : (s.instruction_local || s.instruction_en || '')).trim();

          const stepInstEn = (sourceLang === 'en'
            ? stepAuthor
            : (aiStepObj.en || getExistingStepInstr('en') || stepAuthor)).trim();
          const stepInstBg = (sourceLang === 'bg'
            ? stepAuthor
            : (aiStepObj.bg || getExistingStepInstr('bg') || stepInstEn)).trim();
          const stepInstEs = (sourceLang === 'es'
            ? stepAuthor
            : (aiStepObj.es || getExistingStepInstr('es') || stepInstEn)).trim();
          const stepInstIt = (sourceLang === 'it'
            ? stepAuthor
            : (aiStepObj.it || getExistingStepInstr('it') || stepInstEn)).trim();
          const stepInstFr = (sourceLang === 'fr'
            ? stepAuthor
            : (aiStepObj.fr || getExistingStepInstr('fr') || stepInstEn)).trim();
          const stepInstDe = (sourceLang === 'de'
            ? stepAuthor
            : (aiStepObj.de || getExistingStepInstr('de') || stepInstEn)).trim();

          const instructionObj = {
            en: stepInstEn,
            bg: stepInstBg,
            es: stepInstEs,
            it: stepInstIt,
            fr: stepInstFr,
            de: stepInstDe
          };
          instructionObj[sourceLang] = stepAuthor;

          return {
            instruction: instructionObj,
            instruction_bg: instructionObj.bg,
            instruction_en: instructionObj.en,
            instruction_es: instructionObj.es,
            instruction_it: instructionObj.it,
            instruction_fr: instructionObj.fr,
            instruction_de: instructionObj.de,
            timer_minutes: parseInt(s.timer_minutes) || null
          };
        }).filter(s => s.instruction_bg || s.instruction_en || s.instruction?.en || s.instruction?.bg || (s.instruction && Object.values(s.instruction).some(Boolean))),
        needs_translation: needsTranslation,
        translation_reason: translationReason,
        updatedAt: new Date().toISOString()
      };

      recipeData.tags = getRecipeTags(recipeData, ingredientsList);

      // Audit ingredients in this recipe to set or auto-clear needs_product_review
      const unlinkedIngsInThisRecipe = (recipeData.ingredients || []).filter(ing => {
        if (ing.type === 'recipe') {
          const subId = ing.recipe_id || ing.ingredient_id;
          return !recipes.some(r => r.id === subId || r.slug === subId);
        }
        const dbIng = ingredientsList.find(i => i.id === ing.ingredient_id || i.slug === ing.ingredient_id) || findDbIngredient(ing, ingredientsList);
        const hasTextOrId = Boolean(ing.ingredient_id || ing.name?.bg || ing.ingredient_bg || ing.name_bg || ing.name?.en || ing.ingredient_en);
        return !dbIng && hasTextOrId;
      });

      if (unlinkedIngsInThisRecipe.length > 0) {
        recipeData.needs_product_review = true;
        recipeData.missing_products_summary = unlinkedIngsInThisRecipe.map(ing => {
          return ing.name?.bg || ing.ingredient_bg || ing.name_bg || ing.name?.en || ing.ingredient_en || ing.ingredient_id || 'Неизвестен продукт';
        });
        recipeData.missing_products_count = unlinkedIngsInThisRecipe.length;
      } else {
        recipeData.needs_product_review = false;
        recipeData.missing_products_summary = null;
        recipeData.missing_products_count = 0;
      }

      if (editingId) {
        // Archive before update
        await archiveVersion('recipes', editingId, user.uid, user.email, 'UPDATE');
        
        const existingRecipe = recipes.find(r => r.id === editingId);
        if (!existingRecipe?.createdAt) {
          recipeData.createdAt = existingRecipe?.created_at || existingRecipe?.publish_date || existingRecipe?.updatedAt || new Date().toISOString();
        }
        if (user.role === ROLES.USER) {
          recipeData.is_active = false;
          recipeData.status = 'pending';
        } else {
          recipeData.is_active = true;
          recipeData.status = 'approved';
          recipeData.is_draft = false;
          recipeData.is_deleted = false;
        }
        
        await updateDoc(doc(db, 'recipes', editingId), recipeData);
        await logActivity(user.uid, user.email, 'edit_recipe', `Edited recipe: ${finalTitleObj.en}`);

        // Sync community post if it exists (update image, titles, caption, author), or announce if newly approved
        const fullRecipeForCommunity = {
          ...(existingRecipe || {}),
          ...recipeData,
          id: editingId,
          slug: existingRecipe?.slug || editingId
        };
        await syncRecipeCommunityPost(fullRecipeForCommunity, editingId);
        if (recipeData.is_active && recipeData.status === 'approved') {
          await publishNewRecipeAnnouncement(
            fullRecipeForCommunity,
            editingId,
            existingRecipe?.publisher_id ? {} : user
          );
        }
      } else {
        recipeData.createdAt = new Date().toISOString();
        recipeData.publish_date = new Date().toISOString();
        recipeData.publisher_id = user.uid;
        recipeData.publisher_name = user.displayName || user.email;
        recipeData.views_count = 0;
        recipeData.reviews_count = 0;
        recipeData.rating = 0;
        
        const isPowerUserOrMod = user.role === ROLES.OWNER || user.role === ROLES.ADMIN || user.role === ROLES.MODERATOR;
        recipeData.is_active = isPowerUserOrMod;
        recipeData.status = isPowerUserOrMod ? 'approved' : 'pending';
        recipeData.is_deleted = false;

        await setDoc(doc(db, 'recipes', finalSlug), recipeData);
        await logActivity(user.uid, user.email, 'add_recipe', `Added recipe: ${finalTitleObj.en}`);

        if (isPowerUserOrMod) {
          await publishNewRecipeAnnouncement(recipeData, finalSlug, user);
        }
        
        // Award Reputation Points for Publishing
        await awardPoints(user.uid, REPUTATION_POINTS.PUBLISH_RECIPE);
      }

      handleCancelEdit();
    } catch (error) {
      console.error("Error saving recipe:", error);
      let errorMsg = error.message;
      if (errorMsg.toLowerCase().includes('missing or insufficient permissions')) {
        errorMsg = t('recipes.insufficient_permissions');
      }
      alert(t('recipes.error_saving', { message: errorMsg }));
    } finally {
      setIsSavingRecipe(false);
      setIsTranslatingAndSaving(false);
    }
  };

  const handleEditClick = (recipe) => {
    setEditingId(recipe.id);
    const tBg = recipe.title?.bg || recipe.title_bg || '';
    const tEn = recipe.title?.en || recipe.title_en || '';
    const tEs = recipe.title?.es || recipe.title_es || '';
    const tIt = recipe.title?.it || recipe.title_it || '';
    const tFr = recipe.title?.fr || recipe.title_fr || '';
    const tDe = recipe.title?.de || recipe.title_de || '';
    const titleMap = {
      bg: tBg,
      en: tEn,
      es: tEs,
      it: tIt,
      fr: tFr,
      de: tDe
    };
    if (!titleMap[currentLang]) {
      titleMap[currentLang] = tBg || tEn || tEs || tIt || tFr || tDe || '';
    }
    setTitlesByLang(titleMap);

    const dBg = recipe.description?.bg || recipe.description_bg || '';
    const dEn = recipe.description?.en || recipe.description_en || '';
    const dEs = recipe.description?.es || recipe.description_es || '';
    const dIt = recipe.description?.it || recipe.description_it || '';
    const dFr = recipe.description?.fr || recipe.description_fr || '';
    const dDe = recipe.description?.de || recipe.description_de || '';
    const descMap = {
      bg: dBg,
      en: dEn,
      es: dEs,
      it: dIt,
      fr: dFr,
      de: dDe
    };
    if (!descMap[currentLang]) {
      descMap[currentLang] = dBg || dEn || dEs || dIt || dFr || dDe || '';
    }
    setDescsByLang(descMap);
    setSlug(recipe.slug || recipe.id);
    const cMatch = getCuisineById(recipe.cuisine_id || recipe.cuisine_bg || recipe.cuisine_en);
    setCuisineId(cMatch ? cMatch.id : (recipe.cuisine_id || ''));
    const loadedCats = Array.isArray(recipe.category_ids) && recipe.category_ids.length > 0
      ? recipe.category_ids
      : (recipe.category_id ? [recipe.category_id] : []);
    setCategoryIds(loadedCats);
    setCategoryId(loadedCats[0] || recipe.category_id || '');
    setSubCategoryId(recipe.sub_category_id || '');
    setPrepTime(recipe.prep_time || '');
    setCookTime(recipe.cook_time || '');
    
    const srv = recipe.servings || 1;
    setServings(srv.toString());
    
    setDifficulty(recipe.difficulty || 'medium');
    setVideoUrl(recipe.video_url || '');
    setOriginalAuthor(recipe.original_author || '');
    setSourceLink(recipe.source_link || '');
    
    setMainImageUrl(recipe.images?.main || '');
    setExtra1Url(recipe.images?.extra1 || '');
    setExtra2Url(recipe.images?.extra2 || '');
    setMainImageFile(null);
    setExtra1File(null);
    setExtra2File(null);

    setRecipeIngredients(recipe.ingredients ? recipe.ingredients.map((i, idx) => {
      const noteLocalVal =
        extractLocalizedNote(i.notes?.[currentLang] || (typeof i[`notes_${currentLang}`] === 'string' ? i[`notes_${currentLang}`] : ''), i.notes, currentLang) ||
        (currentLang === 'bg' ? extractLocalizedNote(i.notes_bg, i.notes, 'bg') : extractLocalizedNote(i.notes_en, i.notes, 'en'));
      const noteEnVal =
        extractLocalizedNote(i.notes_en, i.notes, 'en') ||
        extractLocalizedNote(i.notes_bg, i.notes, 'bg');
      return {
        ...i,
        id: `ing_edit_${idx}_${Date.now()}`,
        type: i.type || 'ingredient',
        amount: (parseFloat(i.amount) * srv).toString(),
        notes_local: noteLocalVal,
        notes_en: noteEnVal,
        name: i.name || { bg: i.ingredient_bg || '', en: i.ingredient_en || '' }
      };
    }) : []);

    setRecipeSteps(recipe.steps ? recipe.steps.map((s, idx) => {
      const cleanStepStr = (val) => (typeof val === 'string' && val.trim() !== '' && val !== '[object Object]' ? val.trim() : '');
      const instBgVal = cleanStepStr(s.instruction?.bg) || cleanStepStr(s.instruction_bg);
      const instEnVal = cleanStepStr(s.instruction?.en) || cleanStepStr(s.instruction_en);
      const instLocalVal =
        cleanStepStr(s.instruction?.[currentLang]) ||
        cleanStepStr(s[`instruction_${currentLang}`]) ||
        (currentLang === 'bg' ? instBgVal : '') ||
        (currentLang === 'en' ? instEnVal : '') ||
        instEnVal ||
        instBgVal;
      return {
        ...s,
        id: `step_edit_${idx}_${Date.now()}`,
        instruction_local: instLocalVal,
        instruction_en: instEnVal || instBgVal,
        timer_minutes: s.timer_minutes || ''
      };
    }) : []);

    setActiveTab('basic');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!editIdFromUrl) {
      lastOpenedEditIdRef.current = null;
      return;
    }
    if (editIdFromUrl && recipes.length > 0 && lastOpenedEditIdRef.current !== editIdFromUrl) {
      const targetRecipe = recipes.find(r => r.id === editIdFromUrl || r.slug === editIdFromUrl);
      if (targetRecipe) {
        lastOpenedEditIdRef.current = editIdFromUrl;
        const timer = setTimeout(() => {
          handleEditClick(targetRecipe);
        }, 0);
        return () => clearTimeout(timer);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editIdFromUrl, recipes]);

  // --- CSV Export ---
  const handleExportCSV = () => {
    const exportable = recipes.filter(r => !r.is_deleted);
    const headers = [
      'slug','title_bg','title_en','title_es','title_it','title_fr','title_de',
      'description_bg','description_en','description_es','description_it','description_fr','description_de',
      'cuisine_id','category_id','category_ids','sub_category_id','prep_time','cook_time',
      'servings','difficulty','video_url','original_author','source_link',
      'image_url',
      'ingredients','steps'
    ];

    const rows = exportable.map(r => [
      r.slug || r.id,
      r.title_bg || r.title?.bg || '',
      r.title_en || r.title?.en || '',
      r.title_es || r.title?.es || '',
      r.title_it || r.title?.it || '',
      r.title_fr || r.title?.fr || '',
      r.title_de || r.title?.de || '',
      r.description_bg || r.description?.bg || '',
      r.description_en || r.description?.en || '',
      r.description_es || r.description?.es || '',
      r.description_it || r.description?.it || '',
      r.description_fr || r.description?.fr || '',
      r.description_de || r.description?.de || '',
      r.cuisine_id || '',
      r.category_id || '',
      Array.isArray(r.category_ids) ? r.category_ids.join(';') : (r.category_id || ''),
      r.sub_category_id || '',
      r.prep_time || 0,
      r.cook_time || 0,
      r.servings || 1,
      r.difficulty || 'medium',
      r.video_url || '',
      r.original_author || '',
      r.source_link || '',
      r.image_url || r.images?.main || '',
      JSON.stringify(r.ingredients || []),
      JSON.stringify(r.steps || [])
    ]);

    const csvContent = formatCSV(headers, rows);
    downloadCSV(`recipes_6lang_${new Date().toISOString().slice(0, 10)}.csv`, csvContent);
    logActivity(user.uid, user.email, 'export_recipes_csv', `Exported ${exportable.length} recipes in 6 languages`);
  };

  // --- Seed / Normalize Clean Recipes ---
  const handleSeedRecipes = async () => {
    if (!window.confirm(t('recipes.confirm_seed_all', { defaultValue: 'Сигурни ли сте, че искате да обновите базата данни с нормализираните рецепти на 6 езика и да изчистите невалидните записи?' }))) {
      return;
    }
    setSeedStatus('running');
    try {
      const res = await seedCleanRecipesToFirestore(db, (p) => {
        setSeedProgress(p);
      });
      if (res.success) {
        setSeedStatus('done');
        await logActivity(user.uid, user.email, 'seed_recipes_5lang', `Seeded/normalized ${res.count} recipes across 6 languages`);
      } else {
        setSeedStatus('error');
      }
    } catch (err) {
      console.error("Seed recipes error:", err);
      setSeedStatus('error');
    }
  };

  // --- CSV Import ---
  const handleImportCSV = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    setCsvStatus('parsing');
    try {
      const text = await file.text();
      const parsedRows = parseCSV(text);
      if (parsedRows.length < 2) {
        setCsvStatus('');
        return;
      }
      const header = parsedRows[0];
      const idx = (name) => header.indexOf(name);

      const existingSlugs = new Set(recipes.map(r => r.slug || r.id));
      const existingTitlesBg = new Set(recipes.map(r => (r.title_bg || r.title?.bg || '').toLowerCase()));
      const existingTitlesEn = new Set(recipes.map(r => (r.title_en || r.title?.en || '').toLowerCase()));

      const newRows = [];
      const duplicateRows = [];

      for (let i = 1; i < parsedRows.length; i++) {
        const cols = parsedRows[i];
        if (cols.length < 3) continue;
        const slug = cols[idx('slug')]?.trim();
        const title_bg = cols[idx('title_bg')]?.trim();
        const title_en = cols[idx('title_en')]?.trim();
        const title_es = (idx('title_es') !== -1 ? cols[idx('title_es')]?.trim() : '') || title_en || title_bg;
        const title_it = cols[idx('title_it')]?.trim() || title_en || title_bg;
        const title_fr = cols[idx('title_fr')]?.trim() || title_en || title_bg;
        const title_de = cols[idx('title_de')]?.trim() || title_en || title_bg;
        if (!slug || (!title_bg && !title_en)) continue;

        const description_bg = cols[idx('description_bg')] || '';
        const description_en = cols[idx('description_en')] || '';
        const description_es = (idx('description_es') !== -1 ? cols[idx('description_es')] : '') || description_en || description_bg;
        const description_it = cols[idx('description_it')] || description_en || description_bg;
        const description_fr = cols[idx('description_fr')] || description_en || description_bg;
        const description_de = cols[idx('description_de')] || description_en || description_bg;

        let ingredients = [];
        let steps = [];
        try { ingredients = JSON.parse(cols[idx('ingredients')] || '[]'); } catch (err) { console.warn('JSON parsing error:', err); }
        try { steps = JSON.parse(cols[idx('steps')] || '[]'); } catch (err) { console.warn('JSON parsing error:', err); }

        // Normalize units and ingredient aliases in ingredients
        ingredients = ingredients.map(ing => {
          let u = ing.unit_id;
          if (u === 'ZDtENplb6u2d0z9jsMrq') u = 'teaspoon';
          else if (u === '7gptZ2tnjuPYbV6q6RJl') u = 'pinch';
          else if (u === '6vZdWbDqaNSRnoamZ1kq') u = 'teacup';

          let ingId = ing.ingredient_id;
          if (ingId === 'potatoes') ingId = 'potato';
          else if (ingId === 'sparkling-water') ingId = 'carbonated-water';
          else if (ingId === 'polenta') ingId = 'corn-grits';

          return { ...ing, ingredient_id: ingId, unit_id: u || 'piece' };
        });

        const catIdsRaw = cols[idx('category_ids')]?.trim();
        const primaryCat = cols[idx('category_id')]?.trim() || '';
        let parsedCatIds = catIdsRaw 
          ? catIdsRaw.split(';').map(s => s.trim().toLowerCase()).filter(Boolean)
          : (primaryCat ? [primaryCat.toLowerCase()] : []);
        parsedCatIds = parsedCatIds.map(c => c === 'desserts' ? 'dessert' : c);
        const normPrimaryCat = primaryCat === 'desserts' ? 'dessert' : (primaryCat || parsedCatIds[0] || 'main');

        let rawSubCat = cols[idx('sub_category_id')]?.trim() || '';
        if (rawSubCat === 'meat_dishes') rawSubCat = 'main_meat';
        if (rawSubCat === 'cold_appetizers') rawSubCat = 'appetizer_cold';

        const row = {
          slug, 
          title: { bg: title_bg || title_en, en: title_en || title_bg, es: title_es, it: title_it, fr: title_fr, de: title_de },
          title_bg: title_bg || title_en, 
          title_en: title_en || title_bg,
          title_es, title_it, title_fr, title_de,
          description: { bg: description_bg, en: description_en, es: description_es, it: description_it, fr: description_fr, de: description_de },
          description_bg, description_en, description_es, description_it, description_fr, description_de,
          cuisine_id: getCuisineById(cols[idx('cuisine_id')])?.id || cols[idx('cuisine_id')] || '',
          category_id: normPrimaryCat,
          category_ids: parsedCatIds,
          sub_category_id: rawSubCat,
          prep_time: parseInt(cols[idx('prep_time')]) || 0,
          cook_time: parseInt(cols[idx('cook_time')]) || 0,
          servings: parseInt(cols[idx('servings')]) || 1,
          difficulty: cols[idx('difficulty')] || 'medium',
          video_url: cols[idx('video_url')] || '',
          original_author: cols[idx('original_author')] || '',
          source_link: cols[idx('source_link')] || '',
          images: recipes.find(r => (r.slug || r.id) === slug)?.images || {
            main: idx('image_url') !== -1 ? (cols[idx('image_url')]?.trim() || '') : '',
            extra1: '',
            extra2: ''
          },
          ingredients,
          steps,
          is_active: true,
          is_deleted: false,
        };

        const isDuplicate = existingSlugs.has(slug) || 
                          existingTitlesBg.has((title_bg || '').toLowerCase()) || 
                          existingTitlesEn.has((title_en || '').toLowerCase());
        
        if (isDuplicate) duplicateRows.push(row);
        else newRows.push(row);
      }

      setCsvPreview({ newRows, duplicateRows });
      setCsvStatus('');
    } catch (err) {
      console.error('CSV parse error:', err);
      setCsvStatus('error');
      setTimeout(() => setCsvStatus(''), 4000);
    }
  };

  const executeImport = async (mode) => {
    if (mode === 'cancel') { setCsvPreview(null); return; }
    const rows = mode === 'new' ? csvPreview.newRows : [...csvPreview.newRows, ...csvPreview.duplicateRows];
    setCsvPreview(null);
    setCsvStatus('saving');
    try {
      const now = new Date().toISOString();
      const BATCH_SIZE = 400;
      for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        rows.slice(offset, offset + BATCH_SIZE).forEach(row => {
          const nut = calculateNutritionFromIngredients({
            ingredients: row.ingredients || [],
            servings: parseInt(row.servings) || 1,
            ingredientsList,
            measurements: measurementsList,
            subRecipes: recipes
          });
          const nutritionFields = {
            calories_per_serving: nut.calories || 0,
            protein: nut.protein || 0,
            fat: nut.fat || 0,
            carbs: nut.carbs || 0
          };
          const rowWithNutrition = { ...row, ...nutritionFields };
          batch.set(doc(db, 'recipes', row.slug), {
            ...rowWithNutrition,
            tags: getRecipeTags(rowWithNutrition, ingredientsList),
            updatedAt: now,
            createdAt: now
          }, { merge: true });
        });
        await batch.commit();
      }
      await logActivity(user.uid, user.email, 'import_recipes_csv', `Imported ${rows.length} recipes`);
      setCsvStatus('done');
      setTimeout(() => setCsvStatus(''), 4000);
    } catch (err) {
      console.error('CSV Import error:', err);
      setCsvStatus('error');
      setTimeout(() => setCsvStatus(''), 4000);
    }
  };

  const handleRecalculateTags = async () => {
    if (!ingredientsList || ingredientsList.length === 0) {
      alert(t('recipes.tags_not_loaded'));
      return;
    }
    if (!window.confirm(t('recipes.confirm_recalculate_tags'))) return;
    setLoading(true);
    try {
      const BATCH_SIZE = 400;
      let count = 0;
      for (let offset = 0; offset < recipes.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        recipes.slice(offset, offset + BATCH_SIZE).forEach(r => {
          const newTags = getRecipeTags(r, ingredientsList);
          batch.update(doc(db, 'recipes', r.id), { tags: newTags });
          count++;
        });
        await batch.commit();
      }
      alert(t('recipes.recalculate_tags_done', { count }));
    } catch (err) {
      console.error(err);
      alert('Error updating tags: ' + err.message);
    }
    setLoading(false);
  };

  const handleCheckMissingProducts = () => {
    if (!ingredientsList || ingredientsList.length === 0 || !recipes || recipes.length === 0) {
      alert(t('recipes.tags_not_loaded', 'Моля, изчакайте данните да се заредят напълно.'));
      return;
    }

    const unlinkedResults = [];

    recipes.forEach(r => {
      if (!Array.isArray(r.ingredients) || r.ingredients.length === 0) return;

      const unlinkedForRecipe = [];

      r.ingredients.forEach(ing => {
        if (ing.type === 'recipe') {
          const subId = ing.recipe_id || ing.ingredient_id;
          const foundSub = recipes.find(rec => rec.id === subId || rec.slug === subId);
          if (!foundSub) {
            unlinkedForRecipe.push({
              name: ing.name?.bg || ing.name_bg || ing.ingredient_id || 'Неизвестна подрецепта',
              type: 'subrecipe'
            });
          }
          return;
        }

        const dbIng = ingredientsList.find(i => i.id === ing.ingredient_id || i.slug === ing.ingredient_id) || findDbIngredient(ing, ingredientsList);
        const hasTextOrId = Boolean(ing.ingredient_id || ing.name?.bg || ing.ingredient_bg || ing.name_bg || ing.name?.en || ing.ingredient_en);

        if (!dbIng && hasTextOrId) {
          const displayName = ing.name?.bg || ing.ingredient_bg || ing.name_bg || ing.name?.en || ing.ingredient_en || ing.ingredient_id;
          unlinkedForRecipe.push({
            name: displayName,
            amount: ing.amount,
            unit_id: ing.unit_id,
            type: 'ingredient'
          });
        }
      });

      if (unlinkedForRecipe.length > 0) {
        unlinkedResults.push({
          recipe: r,
          missingList: unlinkedForRecipe,
          missingCount: unlinkedForRecipe.length
        });
      }
    });

    if (unlinkedResults.length === 0) {
      alert(t('recipes.missing_audit_all_ok'));
      return;
    }

    setMissingAuditModal({
      isOpen: true,
      results: unlinkedResults,
      isGenerating: false
    });
  };

  const handleGenerateModerationList = async () => {
    if (missingAuditModal.results.length === 0) return;
    setMissingAuditModal(prev => ({ ...prev, isGenerating: true }));

    try {
      const BATCH_SIZE = 400;
      const flaggedIds = new Set(missingAuditModal.results.map(res => res.recipe.id));

      // Batch 1: Flag affected recipes with missing products info
      for (let offset = 0; offset < missingAuditModal.results.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        const slice = missingAuditModal.results.slice(offset, offset + BATCH_SIZE);
        slice.forEach(res => {
          const recRef = doc(db, 'recipes', res.recipe.id);
          batch.update(recRef, {
            needs_product_review: true,
            missing_products_summary: res.missingList.map(m => m.name),
            missing_products_count: res.missingCount,
            updatedAt: new Date().toISOString()
          });
        });
        await batch.commit();
      }

      // Batch 2: Clear previously flagged recipes that no longer have missing products
      const previouslyFlagged = recipes.filter(r => r.needs_product_review && !flaggedIds.has(r.id));
      if (previouslyFlagged.length > 0) {
        for (let offset = 0; offset < previouslyFlagged.length; offset += BATCH_SIZE) {
          const batch = writeBatch(db);
          const slice = previouslyFlagged.slice(offset, offset + BATCH_SIZE);
          slice.forEach(r => {
            batch.update(doc(db, 'recipes', r.id), {
              needs_product_review: false,
              missing_products_summary: null,
              missing_products_count: 0
            });
          });
          await batch.commit();
        }
      }

      await logActivity(
        user?.uid,
        user?.email,
        'generate_missing_products_moderation',
        `Flagged ${missingAuditModal.results.length} recipes for missing products moderation`
      );

      setMissingAuditModal({ isOpen: false, results: [], isGenerating: false });

      if (window.confirm(t('recipes.send_to_moderation_success'))) {
        navigate('/admin/moderation?tab=missing_products');
      }
    } catch (err) {
      console.error('Error generating moderation list:', err);
      alert('Error: ' + err.message);
      setMissingAuditModal(prev => ({ ...prev, isGenerating: false }));
    }
  };

  const handleServingsChange = (newServingsVal) => {
    const nextServings = parseInt(newServingsVal) || 1;
    const prevServings = parseInt(servings) || 1;
    
    if (nextServings === prevServings) {
      setServings(newServingsVal);
      return;
    }

    setRecipeIngredients(prev => prev.map(ing => {
      if (!ing.amount) return ing;
      const numAmount = parseFloat(ing.amount);
      if (isNaN(numAmount)) return ing;
      
      const scaledAmount = numAmount * (nextServings / prevServings);
      const cleanAmount = Math.round(scaledAmount * 100) / 100;
      
      return {
        ...ing,
        amount: cleanAmount.toString()
      };
    }));

    setServings(newServingsVal);
  };

  const toggleCategory = (catId) => {
    let nextCats;
    if (categoryIds.includes(catId)) {
      nextCats = categoryIds.filter(id => id !== catId);
    } else {
      nextCats = [...categoryIds, catId];
    }
    setCategoryIds(nextCats);
    const newPrimary = nextCats[0] || '';
    setCategoryId(newPrimary);
    
    if (newPrimary) {
      const validSubCats = getSubCategories(newPrimary).map(s => s.id);
      if (!validSubCats.includes(subCategoryId)) {
        setSubCategoryId('');
      }
    } else {
      setSubCategoryId('');
    }
  };

  const makePrimaryCategory = (catId, e) => {
    if (e) e.stopPropagation();
    const filtered = categoryIds.filter(id => id !== catId);
    const nextCats = [catId, ...filtered];
    setCategoryIds(nextCats);
    setCategoryId(catId);
    const validSubCats = getSubCategories(catId).map(s => s.id);
    if (!validSubCats.includes(subCategoryId)) {
      setSubCategoryId('');
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    lastOpenedEditIdRef.current = null;
    setTitlesByLang({ bg: '', en: '', es: '', it: '', fr: '', de: '' });
    setDescsByLang({ bg: '', en: '', es: '', it: '', fr: '', de: '' });
    setSlug('');
    setCuisineId('');
    setCategoryId('');
    setCategoryIds([]);
    setSubCategoryId('');
    setPrepTime(''); setCookTime(''); setServings('1');
    setDifficulty('medium');
    setVideoUrl(''); setOriginalAuthor(''); setSourceLink('');
    setMainImageUrl(''); setExtra1Url(''); setExtra2Url('');
    setMainImageFile(null); setExtra1File(null); setExtra2File(null);
    setRecipeIngredients([]); setRecipeSteps([]);
    setActiveTab('basic');
    setEditingDraftId(null);
    const freshHtml = buildQuickRecipeTemplateHtml(currentLang);
    setQuickDraftHtml(freshHtml);
    setQuickDraftText(htmlToPlainText(freshHtml));
    setQuickDraftImages([]);
    setEditorModeOverride(null);
    setShowForm(false);
    if (isNewFromUrl) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleActivateRecipe = async (recipeObj) => {
    if ((!isPowerUser && !isModerator) || !recipeObj?.id) return;
    try {
      await archiveVersion('recipes', recipeObj.id, user.uid, user.email, 'UPDATE');
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'recipes', recipeObj.id), {
        is_active: true,
        status: 'approved',
        is_draft: false,
        is_deleted: false,
        createdAt: recipeObj.createdAt || recipeObj.created_at || recipeObj.publish_date || nowIso,
        publish_date: recipeObj.publish_date || nowIso,
        updatedAt: nowIso
      });
      await publishNewRecipeAnnouncement(
        { ...recipeObj, is_active: true, status: 'approved' },
        recipeObj.id,
        recipeObj.publisher_id ? {} : user
      );
      await syncRecipeCommunityPost({ ...recipeObj, is_active: true, status: 'approved' }, recipeObj.id);
      await logActivity(user.uid, user.email, 'activate_recipe', `Activated recipe ${recipeObj.id}`);
      alert(t('recipes.activated_published_alert', 'Рецептата е активирана и вече е видима на началната страница (Hero)!'));
    } catch (err) {
      console.error('Error activating recipe:', err);
      alert(t('recipes.error_status', { message: err.message }));
    }
  };

  const handleToggleActive = async (targetId, targetName, currentActiveStatus) => {
    if (!isPowerUser) {
      alert(t('recipes.no_permission_status'));
      return;
    }
    const actionName = currentActiveStatus ? t('recipes.action_deactivate') : t('recipes.action_activate');
    if (!window.confirm(t('recipes.confirm_status', { action: actionName, name: targetName }))) return;

    try {
      // Archive before status change
      await archiveVersion('recipes', targetId, user.uid, user.email, 'UPDATE');
      const targetRec = recipes.find(r => r.id === targetId || r.slug === targetId);
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'recipes', targetId), {
        is_active: !currentActiveStatus,
        ...(!currentActiveStatus ? {
          status: 'approved',
          is_draft: false,
          is_deleted: false,
          updatedAt: nowIso,
          ...(!targetRec?.createdAt ? { createdAt: targetRec?.created_at || targetRec?.publish_date || nowIso } : {})
        } : {})
      });
      if (!currentActiveStatus) {
        if (targetRec) {
          await publishNewRecipeAnnouncement(targetRec, targetId);
          await syncRecipeCommunityPost(targetRec, targetId);
        }
      }
      await logActivity(user.uid, user.email, 'recipe_status_change', `${!currentActiveStatus ? 'Activated' : 'Deactivated'} recipe ${targetName}`);
    } catch (error) {
      console.error("Error updating status:", error);
      alert(t('recipes.error_status', { message: error.message }));
    }
  };

  const handleDelete = async (targetId, targetName) => {
    if (isModerator) {
      alert(t('recipes.moderator_no_delete'));
      return;
    }
    if (!window.confirm(t('recipes.confirm_delete', { name: targetName }))) return;
    try {
      // Archive before delete
      await archiveVersion('recipes', targetId, user.uid, user.email, 'DELETE');
      await updateDoc(doc(db, 'recipes', targetId), { 'is_deleted': true, 'is_active': false });
      await logActivity(user.uid, user.email, 'delete_recipe', `Deleted recipe: ${targetName}`);
    } catch (error) {
      console.error("Error deleting recipe:", error);
      alert(t('recipes.error_deleting', { message: error.message }));
    }
  };

  const handlePhysicalDelete = async (targetId, targetName) => {
    if (!isOwner) {
      alert(t('recipes.owner_only_physical_delete'));
      return;
    }
    if (!window.confirm(t('recipes.confirm_physical_delete', { name: targetName }))) return;

    try {
      // Archive version before permanent physical delete
      await archiveVersion('recipes', targetId, user.uid, user.email, 'PHYSICAL_DELETE');
      await deleteDoc(doc(db, 'recipes', targetId));
      await logActivity(user.uid, user.email, 'physical_delete_recipe', `Permanently deleted recipe: ${targetName}`);
      alert(t('recipes.physical_delete_done'));
    } catch (error) {
      console.error("Error physically deleting recipe:", error);
      alert(t('recipes.error_physical_delete'));
    }
  };

  const handleRestore = async (targetId, targetName) => {
    if (!isPowerUser) {
      alert(t('recipes.no_permission_restore'));
      return;
    }
    const newAuthor = window.prompt(
      t('recipes.restore_prompt', { name: targetName }), 
      t('recipes.restore_default_author')
    );
    
    if (!newAuthor) return;

    try {
      await updateDoc(doc(db, 'recipes', targetId), {
        is_deleted: false,
        is_active: true,
        publisher_name: newAuthor,
        publisher_id: 'anonymous_restored',
        restored_at: new Date().toISOString()
      });
      await logActivity(user.uid, user.email, 'restore_recipe', `Restored recipe: ${targetName} with new author: ${newAuthor}`);
      alert(t('recipes.recipe_restored'));
    } catch (err) {
      console.error("Error restoring recipe:", err);
      alert(t('recipes.error_restore', { message: err.message }));
    }
  };

  const getTime = (val) => {
    if (!val) return 0;
    if (val.seconds) return val.seconds * 1000;
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    return new Date(val).getTime() || 0;
  };

  const getRecipeDate = (r) => {
    return getTime(r.createdAt) || getTime(r.updatedAt) || 0;
  };

  const hasOwnImage = (r) => {
    const img = r?.images?.main || r?.image;
    if (!img || typeof img !== 'string') return false;
    const trimmed = img.trim();
    return trimmed !== '' && !trimmed.includes('recipe-placeholder') && !trimmed.includes('placeholder');
  };

  const filteredRecipes = recipes.filter(r => {
    if (user?.role === ROLES.USER && r.publisher_id !== user.uid) return false;

    const isDeleted = r.is_deleted === true;
    
    // Regular users see all their non-deleted recipes (both active and pending)
    if (user?.role === ROLES.USER) {
      if (isDeleted) return false;
    } else {
      const isActive = r.is_active !== false && !isDeleted;
      const isDeactivated = r.is_active === false && !isDeleted;
      const isPending = (r.status === 'pending' || r.is_active === false) && !isDeleted;
      
      if (statusFilter === 'pending' && !isPending) return false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'deactivated' && !isDeactivated) return false;
      if (statusFilter === 'deleted' && !isDeleted) return false;
    }

    // Category filter
    if (selectedCategory) {
      const matchesCat = r.category_id === selectedCategory ||
        r.category === selectedCategory ||
        (Array.isArray(r.category_ids) && r.category_ids.includes(selectedCategory));
      if (!matchesCat) return false;
    }

    // "Only without image" filter mode
    if (sortBy === 'only_no_image' && hasOwnImage(r)) {
      return false;
    }

    // Multilingual & ingredient search
    if (searchTerm && searchTerm.trim()) {
      const trimmed = searchTerm.trim();
      const matches = matchesRecipeSearch(r, [trimmed], ingredientsList, 'some');
      if (!matches) return false;
    }

    return true;
  }).sort((a, b) => {
    if (sortBy === 'newest') {
      const dateDiff = getRecipeDate(b) - getRecipeDate(a);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    if (sortBy === 'oldest') {
      const dateDiff = getRecipeDate(a) - getRecipeDate(b);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    if (sortBy === 'no_image_first') {
      const imgA = hasOwnImage(a) ? 1 : 0;
      const imgB = hasOwnImage(b) ? 1 : 0;
      if (imgA !== imgB) return imgA - imgB;
      const dateDiff = getRecipeDate(b) - getRecipeDate(a);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    if (sortBy === 'only_no_image') {
      const dateDiff = getRecipeDate(b) - getRecipeDate(a);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    if (sortBy === 'alphabetical') {
      const titleA = (getLocalizedField(a, 'title', currentLang) || a.title_bg || a.title_en || '').toLowerCase();
      const titleB = (getLocalizedField(b, 'title', currentLang) || b.title_bg || b.title_en || '').toLowerCase();
      return titleA.localeCompare(titleB, currentLang);
    }
    if (sortBy === 'needs_translation') {
      const transA = a.needs_translation ? 1 : 0;
      const transB = b.needs_translation ? 1 : 0;
      if (transA !== transB) return transB - transA;
      const dateDiff = getRecipeDate(b) - getRecipeDate(a);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    if (sortBy === 'top_rated') {
      const ratingA = Number(a.rating) || 0;
      const ratingB = Number(b.rating) || 0;
      if (ratingB !== ratingA) return ratingB - ratingA;
      const dateDiff = getRecipeDate(b) - getRecipeDate(a);
      if (dateDiff !== 0) return dateDiff;
      return (a.slug || a.id || '').localeCompare(b.slug || b.id || '');
    }
    return 0;
  });

  const renderManageButtons = (r, isActive, rName) => {
    if (statusFilter === 'deleted') {
      if (isPowerUser) {
        return (
          <div className="flex gap-1">
            <button onClick={() => handleRestore(r.id, rName)} className="text-[10px] font-bold px-2 py-1 rounded bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors">
              {t('recipes.restore')}
            </button>
            {isOwner && (
              <button onClick={() => handlePhysicalDelete(r.id, rName)} className="text-[10px] font-bold px-2 py-1 rounded bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors">
                {t('recipes.delete_permanent')}
              </button>
            )}
          </div>
        );
      }
      return null;
    }
    return (
      <div className="flex items-center gap-1">
        <button 
          onClick={() => navigate(`/recipe/${r.id}`)} 
          className="size-7 rounded-lg text-slate-400 hover:text-primary hover:bg-primary/10 transition-colors flex items-center justify-center cursor-pointer"
          title={t('recipes.view_public')}
        >
          <span className="material-symbols-outlined text-[16px]">visibility</span>
        </button>
        <button 
          onClick={() => handleEditClick(r)} 
          className="size-7 rounded-lg text-slate-400 hover:text-blue-500 hover:bg-blue-500/10 transition-colors flex items-center justify-center cursor-pointer" 
          title={t('recipes.edit')}
        >
          <span className="material-symbols-outlined text-[16px]">edit</span>
        </button>
        {isPowerUser && (
          <button 
            onClick={() => handleToggleActive(r.id, rName, isActive)} 
            className={`size-7 rounded-lg transition-colors flex items-center justify-center cursor-pointer ${
              isActive 
                ? 'text-amber-500 hover:bg-amber-500/15' 
                : 'text-emerald-500 hover:bg-emerald-500/15'
            }`}
            title={isActive ? t('recipes.deactivate') : t('recipes.activate')}
          >
            <span className="material-symbols-outlined text-[16px]">{isActive ? 'power_settings_new' : 'play_arrow'}</span>
          </button>
        )}
        {!isModerator && (
          <button 
            onClick={() => handleDelete(r.id, rName)} 
            className="size-7 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors flex items-center justify-center cursor-pointer" 
            title={t('recipes.delete')}
          >
            <span className="material-symbols-outlined text-[16px]">delete</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full lg:max-w-[1000px] mx-auto lg:pt-5 bg-background-dark pb-24">
      <div className="sticky top-0 z-10 p-4 bg-surface-dark/90 backdrop-blur-md border-b lg:border border-primary/20 lg:rounded-2xl space-y-3">
        {/* Header Block: Mobile 3 rows / Desktop 2 rows */}
        <div className="flex flex-col space-y-2 lg:space-y-1">
          {/* Row 1 (Mobile: Back + Title + Total Count; Desktop: Left Title + Right Actions) */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
            <div className="flex items-center justify-between lg:justify-start gap-2 min-w-0">
              <div className="flex items-center min-w-0">
                <button onClick={() => navigate(-1)} className="p-2 mr-1.5 text-slate-400 hover:text-primary transition-colors shrink-0">
                  <span className="material-symbols-outlined">arrow_back</span>
                </button>
                <h1 className="text-xl font-bold text-slate-100 truncate">{t('recipes.title')}</h1>
              </div>
              <span className="text-xs font-medium text-primary/70 lg:hidden shrink-0">
                {t('recipes.total_count', { count: recipes.length })}
              </span>
            </div>

            {/* Row 2 on Mobile (right-aligned): CSV Export, CSV Import, View Mode Toggle */}
            <div className="flex items-center justify-end gap-2">
              {(isAdmin || isOwner) && (
                <>
                  <button
                    onClick={handleExportCSV}
                    title={t('recipes.export_csv')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors text-xs font-bold border border-emerald-500/20"
                  >
                    <span className="material-symbols-outlined text-[18px]">download</span>
                    CSV
                  </button>
                  <button
                    onClick={() => csvImportRef.current?.click()}
                    title={t('recipes.import_csv')}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors text-xs font-bold border ${
                      csvStatus === 'parsing' || csvStatus === 'saving' ? 'bg-amber-500/10 text-amber-500 border-amber-500/20' :
                      csvStatus === 'done'   ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' :
                      csvStatus === 'error'  ? 'bg-rose-500/10 text-rose-500 border-rose-500/20' :
                      'bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 border-blue-500/20'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {csvStatus === 'parsing' || csvStatus === 'saving' ? 'refresh' :
                       csvStatus === 'done'    ? 'check_circle' :
                       csvStatus === 'error'   ? 'error' : 'upload'}
                    </span>
                    {csvStatus === 'parsing' ? t('recipes.csv_parsing') :
                     csvStatus === 'saving'   ? t('recipes.csv_saving') :
                     csvStatus === 'done'     ? t('recipes.csv_done') :
                     csvStatus === 'error'    ? t('recipes.csv_error') : 'CSV'}
                  </button>
                  <input
                    ref={csvImportRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={handleImportCSV}
                  />
                </>
              )}
              <div className="flex bg-background-dark border border-primary/20 rounded-lg p-0.5">
                <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded-md transition-colors flex items-center ${viewMode === 'grid' ? 'bg-primary/20 text-primary' : 'text-slate-500 hover:text-slate-300'}`} title={t('recipes.view_grid')}>
                  <span className="material-symbols-outlined text-[18px]">grid_view</span>
                </button>
                <button onClick={() => setViewMode('list')} className={`p-1.5 rounded-md transition-colors flex items-center ${viewMode === 'list' ? 'bg-primary/20 text-primary' : 'text-slate-500 hover:text-slate-300'}`} title={t('recipes.view_list')}>
                  <span className="material-symbols-outlined text-[18px]">view_list</span>
                </button>
              </div>
            </div>
          </div>

          {/* Row 3 (Mobile) / Row 2 (Desktop): Total count (Desktop) + Tags, Missing Products, Update Prices */}
          <div className="flex items-center">
            <div className="hidden lg:block w-10 mr-2 flex-shrink-0" />
            <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
              <span className="hidden lg:inline text-xs font-medium text-primary/70">
                {t('recipes.total_count', { count: recipes.length })}
              </span>
              {isPowerUser && (
                <>
                  <button
                    onClick={handleRecalculateTags}
                    title={t('recipes.recalculate_tags')}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 transition-colors text-xs font-bold border border-amber-500/20 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">label</span>
                    {t('recipes.tags_btn')}
                  </button>
                  <button
                    onClick={handleCheckMissingProducts}
                    title={t('recipes.check_missing_products_tooltip')}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-colors text-xs font-bold border border-rose-500/20 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">production_quantity_limits</span>
                    {t('recipes.missing_products_btn')}
                  </button>
                  <button
                    type="button"
                    disabled={!hasApiKey}
                    onClick={() => hasApiKey && setIsPriceModalOpen(true)}
                    title={
                      hasApiKey
                        ? t('recipes.update_prices_tooltip', 'Актуализирай средните европейски цени (EUR) с AI')
                        : t('price_updater.no_api_key', 'Изисква конфигуриран Google (Gemini) API ключ.')
                    }
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 transition-colors text-xs font-bold border border-emerald-500/20 ${
                      hasApiKey ? 'hover:bg-emerald-500/20 cursor-pointer' : 'opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">euro</span>
                    {t('recipes.update_prices_btn', 'Актуализирай цени')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Global Filters & Status Badges */}
        {(() => {
          const pendingCount = recipes.filter(r => (r.status === 'pending' || r.is_active === false) && !r.is_deleted).length;
          return (isAdmin || isOwner || isModerator) && (
            <div className="flex gap-2 text-xs font-bold overflow-x-auto hide-scrollbar pb-1">
              <button onClick={() => { setStatusFilter('all'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex-1 min-w-0 text-center px-2.5 py-1.5 rounded-full transition-colors whitespace-nowrap border ${statusFilter === 'all' ? 'bg-primary text-background-dark border-primary' : 'bg-surface-dark text-slate-400 border-primary/30 hover:bg-primary/10'}`}>{t('recipes.filter_all')}</button>
              <button onClick={() => { setStatusFilter('pending'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex-1 min-w-0 text-center px-2.5 py-1.5 rounded-full transition-colors whitespace-nowrap border ${statusFilter === 'pending' ? 'bg-amber-500 text-slate-950 border-amber-500' : 'bg-surface-dark text-slate-400 border-amber-500/30 hover:bg-amber-500/10'}`}>
                {t('recipes.filter_pending')} {pendingCount > 0 && `(${pendingCount})`}
              </button>
              <button onClick={() => { setStatusFilter('active'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex-1 min-w-0 text-center px-2.5 py-1.5 rounded-full transition-colors whitespace-nowrap border ${statusFilter === 'active' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-surface-dark text-slate-400 border-emerald-500/30 hover:bg-emerald-500/10'}`}>{t('recipes.filter_active')}</button>
              <button onClick={() => { setStatusFilter('deactivated'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex-1 min-w-0 text-center px-2.5 py-1.5 rounded-full transition-colors whitespace-nowrap border ${statusFilter === 'deactivated' ? 'bg-amber-500 text-slate-950 border-amber-500' : 'bg-surface-dark text-slate-400 border-amber-500/30 hover:bg-amber-500/10'}`}>{t('recipes.filter_deactivated')}</button>
              <button onClick={() => { setStatusFilter('deleted'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`flex-1 min-w-0 text-center px-2.5 py-1.5 rounded-full transition-colors whitespace-nowrap border ${statusFilter === 'deleted' ? 'bg-rose-500 text-white border-rose-500' : 'bg-surface-dark text-slate-400 border-rose-500/30 hover:bg-rose-500/10'}`}>{t('recipes.filter_deleted')}</button>
            </div>
          );
        })()}
      </div>

      <div className="p-4 overflow-y-auto">
        {/* Seed & Normalization Banner for 70 recipes with 6 languages */}
        {isPowerUser && showSeedBanner && (
          <div className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-500 text-xl">auto_fix_high</span>
                <div>
                  <h4 className="text-sm font-bold text-slate-100">
                    {t('recipes.seed_banner_title', { count: CLEAN_RECIPES_COUNT, defaultValue: `Обновяване на базата с рецепти на 6 езика (${CLEAN_RECIPES_COUNT} рецепти)` })}
                  </h4>
                  <p className="text-xs text-slate-400">
                    {t('recipes.seed_banner_desc', { defaultValue: 'Пълни 6-езикови преводи (BG, EN, ES, IT, FR, DE), коригирани мерни единици, нормализирани категории и изчистване на невалидните записи.' })}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowSeedBanner(false)}
                className="text-slate-400 hover:text-slate-200 p-1"
                title={t('common.buttons.close', { defaultValue: 'Затвори' })}
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>

            {seedStatus === 'running' && (
              <div className="w-full space-y-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>{seedProgress.currentItem}</span>
                  <span>{seedProgress.percentage}% ({seedProgress.current}/{seedProgress.total})</span>
                </div>
                <div className="w-full h-2 bg-background-dark rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-200"
                    style={{ width: `${seedProgress.percentage}%` }}
                  />
                </div>
              </div>
            )}

            {seedStatus === 'done' && (
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 bg-emerald-500/10 p-2 rounded-lg border border-emerald-500/20">
                <span className="material-symbols-outlined text-base">check_circle</span>
                {t('recipes.seed_success', { defaultValue: 'Базата данни беше успешно обновена и нормализирана!' })}
              </div>
            )}

            {seedStatus === 'error' && (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-400 bg-rose-500/10 p-2 rounded-lg border border-rose-500/20">
                <span className="material-symbols-outlined text-base">error</span>
                {t('recipes.seed_error', { defaultValue: 'Възникна грешка при обновяване на базата данни.' })}
              </div>
            )}

            {seedStatus !== 'done' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSeedRecipes}
                  disabled={seedStatus === 'running'}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-bold text-xs shadow-md transition-colors"
                >
                  <span className="material-symbols-outlined text-base">
                    {seedStatus === 'running' ? 'sync' : 'cloud_upload'}
                  </span>
                  {seedStatus === 'running'
                    ? t('recipes.seed_running', { defaultValue: 'Обновяване...' })
                    : t('recipes.seed_button', { defaultValue: 'Обнови базата сега' })}
                </button>
              </div>
            )}
          </div>
        )}

        {!showForm && !editingId && !editingDraftId ? (
          <button
            onClick={() => {
              const freshHtml = buildQuickRecipeTemplateHtml(currentLang);
              setQuickDraftHtml(freshHtml);
              setQuickDraftText(htmlToPlainText(freshHtml));
              setQuickDraftImages([]);
              setEditingDraftId(null);
              setEditorModeOverride(null);
              setShowForm(true);
            }}
            className="w-full border-2 border-dashed border-primary/30 text-primary hover:bg-primary/5 p-4 rounded-xl font-bold flex justify-center items-center gap-2 transition-colors mb-6 cursor-pointer"
          >
            <span className="material-symbols-outlined">add</span>
            {t('recipes.add_recipe')}
          </button>
        ) : editorMode === 'quick' && !editingId ? (
          <form onSubmit={handleSaveQuickDraft} className="backdrop-blur-md border rounded-2xl p-4 shadow-lg mb-6 transition-colors bg-surface-dark/80 border-primary/20 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-primary/10 pb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-sm uppercase tracking-widest text-primary">
                  {editingDraftId ? t('recipes.edit_recipe') : t('recipes.new_recipe')}
                </h3>
                {!editingDraftId && (
                  <button
                    type="button"
                    onClick={() => setEditorModeOverride('detailed')}
                    className="text-xs font-bold px-2.5 py-1 rounded-lg bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">tune</span>
                    <span>{t('recipes.switch_to_detailed', 'Детайлно въвеждане')}</span>
                  </button>
                )}
              </div>
              <button type="button" onClick={handleCancelEdit} className="text-xs text-slate-400 hover:text-slate-200 uppercase font-bold bg-background-dark px-3 py-1 rounded cursor-pointer">
                {t('common.buttons.cancel')}
              </button>
            </div>

            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-primary text-base">edit_note</span>
              <span>{t('recipes.quick_editor_hint', 'Попълнете шаблона на вашия език. Модератор/Администратор ще прегледа и конвертира рецептата на всички 6 езика.')}</span>
            </div>

            <SunEditorField
              value={quickDraftHtml}
              onChange={(html, text) => {
                setQuickDraftHtml(html);
                setQuickDraftText(text);
              }}
              minHeight="340px"
              disabled={isSavingDraft}
            />

            {/* Upload up to 3 images below editor */}
            <div className="space-y-3 pt-2 border-t border-primary/10">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-base">add_photo_alternate</span>
                  <span>{t('recipes.quick_images_label', 'Снимки към рецептата (максимум 3)')}</span>
                  <span className="text-primary/80">({quickDraftImages.length}/3)</span>
                </label>

                {quickDraftImages.length < 3 && (
                  <button
                    type="button"
                    disabled={isSavingDraft}
                    onClick={() => quickImageInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-primary/15 hover:bg-primary/25 text-primary border border-primary/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[16px]">upload</span>
                    <span>{t('recipes.quick_upload_images_btn', 'Качи снимки')}</span>
                  </button>
                )}
                <input
                  ref={quickImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleQuickImageSelect}
                />
              </div>

              {quickDraftImages.length > 0 && (
                <div className="grid grid-cols-3 gap-3">
                  {quickDraftImages.map((img) => (
                    <div key={img.id} className="relative aspect-square rounded-xl overflow-hidden border border-primary/25 bg-background-dark group">
                      <img src={img.previewUrl} alt="Preview" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        disabled={isSavingDraft}
                        onClick={() => handleRemoveQuickImage(img.id)}
                        title={t('common.buttons.delete', 'Изтрий')}
                        className="absolute top-1.5 right-1.5 size-7 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white flex items-center justify-center shadow-md cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSavingDraft}
              className="w-full font-extrabold py-3 px-4 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-background-dark shadow-lg shadow-primary/25 hover:brightness-110 active:scale-[0.99] transition-all flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[20px] ${isSavingDraft ? 'animate-spin' : ''}`}>
                {isSavingDraft ? 'sync' : 'send'}
              </span>
              <span>
                {isSavingDraft
                  ? t('recipes.saving_btn', 'Запазване...')
                  : t('recipes.save_recipe', 'Запази рецептата')}
              </span>
            </button>
          </form>
        ) : (
        <form onSubmit={handleSaveRecipe} className={`backdrop-blur-md border rounded-2xl p-4 shadow-lg mb-6 transition-colors ${editingId ? 'bg-primary/10 border-primary/40' : 'bg-surface-dark/80 border-primary/20'}`}>
          <div className="flex flex-wrap justify-between items-center gap-2 border-b border-primary/10 pb-2 mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm uppercase tracking-widest text-primary">
                {editingId ? t('recipes.edit_recipe') : t('recipes.new_recipe')}
              </h3>
              {!editingId && (
                <button
                  type="button"
                  onClick={() => setEditorModeOverride('quick')}
                  className="text-xs font-bold px-2.5 py-1 rounded-lg bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]">edit_note</span>
                  <span>{t('recipes.switch_to_quick', 'Бързо въвеждане')}</span>
                </button>
              )}
            </div>
            <button type="button" onClick={handleCancelEdit} className="text-xs text-slate-400 hover:text-slate-200 uppercase font-bold bg-background-dark px-3 py-1 rounded">
              {t('common.buttons.cancel')}
            </button>
          </div>

          {editingId && (isPowerUser || isModerator) && (() => {
            const editingRecipeObj = recipes.find(r => r.id === editingId);
            const isInactiveOrPending = editingRecipeObj && (
              editingRecipeObj.is_active === false ||
              editingRecipeObj.status === 'draft' ||
              editingRecipeObj.status === 'pending' ||
              editingRecipeObj.is_draft === true
            );
            if (!isInactiveOrPending) return null;
            return (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-amber-200 font-semibold">
                  <span className="material-symbols-outlined text-amber-400 text-base">visibility_off</span>
                  <span>
                    {t('recipes.inactive_pending_notice', 'Тази рецепта е неактивна / чака одобрение и не се вижда на началната страница (Hero).')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleActivateRecipe(editingRecipeObj)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <span className="material-symbols-outlined text-[16px]">publish</span>
                  <span>{t('recipes.activate_recipe_btn', 'Активирай рецептата')}</span>
                </button>
              </div>
            );
          })()}

          <div className="flex gap-2 border-b border-primary/20 mb-4 overflow-x-auto hide-scrollbar">
            <button type="button" onClick={() => setActiveTab('basic')} className={`px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${activeTab === 'basic' ? 'border-primary text-primary' : 'border-transparent text-slate-400'}`}>{t('recipes.tab_basic')}</button>
            <button type="button" onClick={() => setActiveTab('media')} className={`px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${activeTab === 'media' ? 'border-primary text-primary' : 'border-transparent text-slate-400'}`}>{t('recipes.tab_media')}</button>
            <button type="button" onClick={() => setActiveTab('ingredients')} className={`px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${activeTab === 'ingredients' ? 'border-primary text-primary' : 'border-transparent text-slate-400'}`}>{t('recipes.tab_ingredients')}</button>
            <button type="button" onClick={() => setActiveTab('steps')} className={`px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${activeTab === 'steps' ? 'border-primary text-primary' : 'border-transparent text-slate-400'}`}>{t('recipes.tab_steps')}</button>
          </div>

          {activeTab === 'basic' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {isEn ? (
                  <div className="col-span-2">
                    <label className="text-xs text-slate-300 font-bold">{t('recipes.title_en')} *</label>
                    <input
                      value={currentEnTitle}
                      onChange={handleTitleEnChange}
                      required
                      placeholder="e.g. Classic Beef Burger"
                      className="w-full bg-background-dark border border-primary/30 rounded p-2 text-slate-100 text-sm focus:border-primary outline-none"
                    />
                  </div>
                ) : (
                  <div className="col-span-2">
                    <label className="text-xs text-slate-300 font-bold">{localLangMeta.flag} {t('recipes.title_local', { lang: localLangMeta.code.toUpperCase() })} *</label>
                    <input
                      value={currentLocalTitle}
                      onChange={handleLocalTitleChange}
                      required
                      className="w-full bg-background-dark border border-primary/30 rounded p-2 text-slate-100 text-sm focus:border-primary outline-none"
                    />
                  </div>
                )}
                <div className="col-span-2">
                  <label className="text-xs text-slate-400">{t('recipes.slug_id')}</label>
                  <input value={slug} onChange={(e) => setSlug(e.target.value)} disabled={!!editingId} placeholder="auto-generated-slug" className="w-full bg-background-dark border border-primary/20 rounded p-2 text-slate-100 text-sm opacity-70" />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {isEn ? (
                  <div>
                    <label className="text-xs text-slate-300 font-bold">{t('recipes.desc_en')}</label>
                    <textarea
                      value={currentEnDesc}
                      onChange={handleDescEnChange}
                      rows="4"
                      className="w-full bg-background-dark border border-primary/30 rounded p-2 text-slate-100 text-sm focus:border-primary outline-none resize-none"
                    ></textarea>
                  </div>
                ) : (
                  <div>
                    <label className="text-xs text-slate-300 font-bold">{localLangMeta.flag} {t('recipes.desc_local', { lang: localLangMeta.code.toUpperCase() })}</label>
                    <textarea
                      value={currentLocalDesc}
                      onChange={handleLocalDescChange}
                      rows="4"
                      className="w-full bg-background-dark border border-primary/30 rounded p-2 text-slate-100 text-sm focus:border-primary outline-none resize-none"
                    ></textarea>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-4">
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.cuisine')}</label>
                  <select value={cuisineId} onChange={(e) => setCuisineId(e.target.value)} className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm outline-none">
                    <option value="">{t('recipes.select_cuisine')}</option>
                    {CUISINES.map(c => (
                      <option key={c.id} value={c.id}>{getLocalizedText(c.name, currentLang)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Multi-Category Selection */}
              <div className="space-y-3 bg-surface-dark/40 p-3 rounded-xl border border-primary/10">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[14px] text-primary">category</span>
                      {t('recipes.categories_label')}
                    </label>
                    {categoryIds.length > 0 && (
                      <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                        {t('recipes.categories_selected', { count: categoryIds.length })}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {getRootCategories().map(c => {
                      const isSelected = categoryIds.includes(c.id);
                      const isPrimary = isSelected && (categoryIds[0] === c.id || (categoryIds.length === 0 && categoryId === c.id));
                      return (
                        <div
                          key={c.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all select-none border ${
                            isPrimary
                              ? 'bg-primary/20 border-primary text-primary-light shadow-sm'
                              : isSelected
                                ? 'bg-primary/15 border-primary/60 text-slate-100 hover:border-primary'
                                : 'bg-background-dark/80 border-primary/20 text-slate-400 hover:text-slate-200 hover:border-primary/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleCategory(c.id)}
                            className="inline-flex items-center gap-1.5 cursor-pointer text-left focus:outline-none"
                          >
                            <span className="text-sm">{c.icon}</span>
                            <span>{getLocalizedText(c.name, currentLang)}</span>
                          </button>

                          {isPrimary && (
                            <span 
                              className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-primary/30 text-primary-light font-bold flex items-center gap-0.5 ml-0.5"
                              title={t('recipes.primary_category_tooltip')}
                            >
                              ★ {t('recipes.primary_category')}
                            </span>
                          )}

                          {isSelected && !isPrimary && (
                            <button
                              type="button"
                              onClick={(e) => makePrimaryCategory(c.id, e)}
                              className="text-[9px] px-1 py-0.5 rounded bg-surface-dark/80 text-slate-400 hover:text-amber-400 hover:bg-amber-400/10 transition-colors ml-0.5"
                              title={t('recipes.set_primary_tooltip')}
                            >
                              ☆
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Sub-category for primary category */}
                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                    {t('recipes.sub_category')}
                    {(categoryIds[0] || categoryId) && (
                      <span className="text-slate-500 font-normal lowercase ml-1">
                        ({t('recipes.for_primary')}: {getLocalizedText(getRootCategories().find(c => c.id === (categoryIds[0] || categoryId))?.name, currentLang)})
                      </span>
                    )}
                  </label>
                  <select
                    value={subCategoryId}
                    onChange={(e) => setSubCategoryId(e.target.value)}
                    disabled={!categoryIds.length && !categoryId}
                    className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm outline-none focus:border-primary disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <option value="">{t('recipes.select_sub_category')}</option>
                    {getSubCategories(categoryIds[0] || categoryId).map(c => (
                      <option key={c.id} value={c.id}>
                        {c.icon} {getLocalizedText(c.name, currentLang)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.prep_time')}</label>
                  <input type="number" value={prepTime} onChange={(e) => setPrepTime(e.target.value)} className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm text-center" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.cook_time')}</label>
                  <input type="number" value={cookTime} onChange={(e) => setCookTime(e.target.value)} className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm text-center" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.difficulty')}</label>
                  <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm outline-none">
                    <option value="easy">{t('recipes.diff_easy')}</option>
                    <option value="medium">{t('recipes.diff_medium')}</option>
                    <option value="hard">{t('recipes.diff_hard')}</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'media' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {/* Main Image */}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] uppercase text-center font-bold text-primary">{t('recipes.main_image')}</label>
                  <div className="aspect-square bg-background-dark border border-primary/20 rounded-lg flex items-center justify-center overflow-hidden relative group">
                    {mainImageUrl ? <img src={mainImageUrl} alt="Main" className="w-full h-full object-cover" /> : <span className="material-symbols-outlined text-slate-500 text-3xl">add_photo_alternate</span>}
                    <input type="file" accept="image/*" onChange={(e) => handleImageChange(e, 'main')} className="absolute inset-0 opacity-0 cursor-pointer" />
                  </div>
                </div>
                {/* Extra 1 */}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] text-slate-400 uppercase text-center">{t('recipes.extra_image_1')}</label>
                  <div className="aspect-square bg-background-dark border border-primary/20 rounded-lg flex items-center justify-center overflow-hidden relative">
                    {extra1Url ? <img src={extra1Url} alt="Extra 1" className="w-full h-full object-cover" /> : <span className="material-symbols-outlined text-slate-500 text-xl">add_photo_alternate</span>}
                    <input type="file" accept="image/*" onChange={(e) => handleImageChange(e, 'extra1')} className="absolute inset-0 opacity-0 cursor-pointer" />
                  </div>
                </div>
                {/* Extra 2 */}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] text-slate-400 uppercase text-center">{t('recipes.extra_image_2')}</label>
                  <div className="aspect-square bg-background-dark border border-primary/20 rounded-lg flex items-center justify-center overflow-hidden relative">
                    {extra2Url ? <img src={extra2Url} alt="Extra 2" className="w-full h-full object-cover" /> : <span className="material-symbols-outlined text-slate-500 text-xl">add_photo_alternate</span>}
                    <input type="file" accept="image/*" onChange={(e) => handleImageChange(e, 'extra2')} className="absolute inset-0 opacity-0 cursor-pointer" />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 uppercase">{t('recipes.video_url')}</label>
                <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} type="url" className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm" placeholder="https://..." />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-primary/10 pt-4">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.original_author')}</label>
                  <input value={originalAuthor} onChange={(e) => setOriginalAuthor(e.target.value)} className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm" placeholder="Gordon Ramsay" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase">{t('recipes.source_link')}</label>
                  <input value={sourceLink} onChange={(e) => setSourceLink(e.target.value)} type="url" className="w-full bg-background-dark border border-primary/20 rounded p-1.5 text-slate-100 text-sm" placeholder="https://..." />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ingredients' && (
            <div className="space-y-2">
              <div className="flex flex-col gap-2 mb-3">
                {/* Row 1: Info & Servings */}
                <div className="flex justify-between items-center">
                  <div className="flex flex-col">
                    <p className="text-xs text-slate-400">{t('recipes.ingredients_subtitle')}</p>
                    <div className="text-[10px] text-amber-500 font-bold mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>{t('recipes.calculated_calories')} {calculatedNutrition.calories} kcal</span>
                      <span>•</span>
                      <span>{calculatedNutrition.protein}g {t('recipe_detail.nutrition.protein')}</span>
                      <span>•</span>
                      <span>{calculatedNutrition.fat}g {t('recipe_detail.nutrition.fat')}</span>
                    </div>
                  </div>
                  {/* Servings */}
                  <div className="flex flex-col items-end">
                    <label className="text-[9px] text-primary uppercase font-bold mb-0.5">{t('recipes.servings_label')}</label>
                    <select 
                      value={servings} 
                      onChange={(e) => handleServingsChange(e.target.value)} 
                      className="bg-surface-dark border border-primary/20 rounded px-2 py-1 text-slate-100 text-xs outline-none w-20 text-center"
                    >
                      {[1,2,3,4,5,6,7,8,10,12].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 2: Action Buttons */}
                <div className="flex items-center gap-2">
                  <button 
                    type="button" 
                    onClick={() => handleOpenIngModal(null)} 
                    className="flex-1 text-xs font-bold text-primary bg-primary/10 border border-primary/30 px-2.5 py-2 rounded-lg hover:bg-primary/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">add_circle</span> 
                    {t('recipes.add_ingredient')}
                  </button>
                  <button 
                    type="button" 
                    onClick={() => handleOpenSubRecipeModal(null)} 
                    className="flex-1 text-xs font-bold text-primary-light bg-primary/20 border border-primary/40 px-2.5 py-2 rounded-lg hover:bg-primary/30 transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <span className="material-symbols-outlined text-[16px]">restaurant_menu</span> 
                    {t('recipes.sub_recipe')}
                  </button>
                </div>
              </div>
              {recipeIngredients.length === 0 && <div className="text-center py-4 border border-dashed border-primary/20 rounded text-slate-500 text-xs">{t('recipes.no_ingredients')}</div>}
              {recipeIngredients.map((ing, idx) => {
                const isSubRecipe = ing.type === 'recipe';
                const subRec = isSubRecipe ? recipes.find(r => r.id === (ing.recipe_id || ing.ingredient_id) || r.slug === (ing.recipe_id || ing.ingredient_id)) : null;
                const dbIng = !isSubRecipe ? ingredientsList.find(i => i.id === ing.ingredient_id || i.slug === ing.ingredient_id) : null;
                const isUnlinked = !isSubRecipe && Boolean(ing.ingredient_id || ing.name?.bg || ing.ingredient_bg) && !dbIng;
                const hasSpecificUnits = dbIng?.units_mapping?.length > 0;
                const mappedUnitIds = hasSpecificUnits ? dbIng.units_mapping.map(um => um.unit_id) : null;

                const availableUnits = isSubRecipe
                  ? measurementsList
                  : (hasSpecificUnits
                      ? measurementsList.filter(m => mappedUnitIds.includes(m.id) || mappedUnitIds.includes(m.unit_id))
                      : measurementsList);

                const unitDisabled = isSubRecipe ? false : (!ing.ingredient_id || ing.ingredient_id === '');

                const subTitle = subRec
                  ? (getLocalizedField(subRec, 'title', currentLang) || subRec.title_bg || subRec.title_en)
                  : (getLocalizedText(ing.name, currentLang) || (currentLang === 'bg' ? ing.ingredient_bg : ing.ingredient_en) || (isSubRecipe ? t('recipes.sub_recipe_placeholder') : t('recipes.ingredient_placeholder')));

                return (
                  <div key={ing.id} className={`bg-background-dark border rounded p-1.5 flex flex-col gap-1.5 relative group min-w-0 ${isSubRecipe ? 'border-primary/40 bg-primary/5' : 'border-primary/10'}`}>
                    <div className="flex gap-1.5 items-center min-w-0">
                      <span className="text-xs text-slate-500 w-4 font-bold shrink-0">{idx + 1}.</span>
                      {/* Ingredient selector - Search Modal trigger */}
                      {isSubRecipe ? (
                        <button
                          type="button"
                          onClick={() => handleOpenSubRecipeModal(ing.id)}
                          className="flex-1 min-w-0 sm:flex-none sm:w-[152px] bg-primary/15 border border-primary/40 rounded px-1.5 py-1 text-[11px] text-left flex items-center justify-between transition-colors cursor-pointer text-primary-light font-bold"
                          title={t('recipes.change_sub_recipe_tooltip')}
                        >
                          <div className="flex items-center gap-1.5 truncate min-w-0">
                            <span className="material-symbols-outlined text-primary text-[14px] shrink-0">restaurant_menu</span>
                            <span className="truncate">{subTitle}</span>
                          </div>
                          <span className="text-[8px] uppercase px-1 py-0.5 rounded bg-primary/30 text-primary-light font-black shrink-0 ml-1">
                            {t('recipes.recipe_badge')}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenIngModal(ing.id)}
                          className={`flex-1 min-w-0 sm:flex-none sm:w-[152px] border rounded px-1.5 py-1 text-[11px] text-left flex items-center justify-between transition-colors cursor-pointer ${
                            isUnlinked
                              ? 'border-amber-500/80 bg-amber-500/10 text-amber-200 font-bold'
                              : ing.ingredient_id
                                ? 'bg-surface-dark border-primary/50 text-slate-100 font-bold bg-primary/5'
                                : 'bg-surface-dark border-primary/20 text-slate-400 hover:border-primary/50'
                          }`}
                          title={isUnlinked ? t('recipes.unlinked_ingredient_tooltip') : t('recipes.select_ingredient_tooltip')}
                        >
                          <div className="flex items-center gap-1 truncate min-w-0">
                            {isUnlinked && (
                              <span className="material-symbols-outlined text-amber-400 text-[13px] shrink-0" title={t('recipes.unlinked_ingredient_tooltip')}>warning</span>
                            )}
                            <span className="truncate">
                              {dbIng ? (getLocalizedField(dbIng, 'name', currentLang) || dbIng.name_bg || dbIng.name_en) : (ing.name?.[currentLang] || ing.ingredient_bg || ing.ingredient_en || t('recipes.ingredient_placeholder'))}
                            </span>
                          </div>
                          <span className="material-symbols-outlined text-primary text-sm shrink-0 ml-1">search</span>
                        </button>
                      )}

                      {/* Quantity */}
                      <input
                        type="number"
                        step="0.1"
                        value={ing.amount}
                        onChange={(e) => updateIngredientRow(ing.id, 'amount', e.target.value)}
                        placeholder={t('recipes.qty_placeholder')}
                        className="w-11 bg-surface-dark border border-primary/20 rounded px-1 py-1 text-slate-100 text-[11px] text-center shrink-0"
                      />

                      {/* Smart unit selector */}
                      <select
                        value={ing.unit_id}
                        onChange={(e) => updateIngredientRow(ing.id, 'unit_id', e.target.value)}
                        disabled={unitDisabled}
                        title={unitDisabled ? t('recipes.select_ingredient_first') : ''}
                        className={`w-20 sm:w-22 bg-surface-dark border rounded px-1.5 py-1 text-[11px] transition-colors shrink-0 ${
                          unitDisabled
                            ? 'border-primary/10 text-brand-muted cursor-not-allowed opacity-50'
                            : isSubRecipe
                              ? 'border-primary/40 text-primary-light font-medium'
                              : mappedUnitIds
                                ? 'border-primary/40 text-slate-100'
                                : 'border-primary/20 text-slate-100'
                        }`}
                      >
                        <option value="">-- {t('recipes.unit_placeholder')} --</option>
                        {availableUnits.map(m => (
                          <option key={m.id} value={m.id}>
                            {getLocalizedField(m, 'name', currentLang) || m.name_bg || m.name_en}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => removeIngredientRow(ing.id)}
                        className="p-0.5 text-slate-500 hover:text-rose-500 transition-colors shrink-0"
                      >
                        <span className="material-symbols-outlined text-[18px]">close</span>
                      </button>
                    </div>

                    {/* Notes Row with stacked Move controls */}
                    <div className="flex gap-1.5 items-center">
                      {/* Move Up/Down Stacked */}
                      <div className="flex flex-col items-center shrink-0 w-4 -space-y-1.5">
                        <button
                          type="button"
                          onClick={() => moveIngredientRow(idx, 'up')}
                          disabled={idx === 0}
                          className="text-slate-400 hover:text-primary transition-colors disabled:opacity-20 disabled:cursor-not-allowed h-3.5 flex items-center justify-center"
                          title={t('recipes.move_up')}
                        >
                          <span className="material-symbols-outlined text-[20px] select-none">arrow_drop_up</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => moveIngredientRow(idx, 'down')}
                          disabled={idx === recipeIngredients.length - 1}
                          className="text-slate-400 hover:text-primary transition-colors disabled:opacity-20 disabled:cursor-not-allowed h-3.5 flex items-center justify-center"
                          title={t('recipes.move_down')}
                        >
                          <span className="material-symbols-outlined text-[20px] select-none">arrow_drop_down</span>
                        </button>
                      </div>

                      {/* Notes Inputs */}
                      <div className="flex-grow">
                        {isEn ? (
                          <input
                            type="text"
                            value={typeof ing.notes_en === 'string' && ing.notes_en !== '[object Object]' ? ing.notes_en : ''}
                            onChange={(e) => updateIngredientRow(ing.id, 'notes_en', e.target.value)}
                            placeholder={t('recipes.note_en_placeholder')}
                            className="bg-surface-dark/50 border border-primary/10 rounded px-2 py-1 text-slate-300 text-[10px] w-full"
                          />
                        ) : (
                          <input
                            type="text"
                            value={typeof ing.notes_local === 'string' && ing.notes_local !== '[object Object]' ? ing.notes_local : ''}
                            onChange={(e) => updateIngredientRow(ing.id, 'notes_local', e.target.value)}
                            placeholder={t('recipes.note_local_placeholder', { lang: localLangMeta.code.toUpperCase() })}
                            className="bg-surface-dark/50 border border-primary/10 rounded px-2 py-1 text-slate-300 text-[10px] w-full"
                          />
                        )}
                      </div>
                    </div>

                    {/* Unlinked Ingredient Warning & Quick-Create Banner */}
                    {isUnlinked && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] animate-in fade-in duration-150">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="material-symbols-outlined text-amber-400 text-xs shrink-0">warning</span>
                          <span className="font-semibold truncate">
                            {t('recipes.unlinked_ingredient_warning')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickCreateProduct(ing)}
                          className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-700 dark:text-amber-200 border border-amber-500/50 text-[10px] font-extrabold transition-all shrink-0 cursor-pointer flex items-center gap-1 shadow-sm active:scale-95"
                          title={t('recipes.create_in_products_tooltip')}
                        >
                          <span className="material-symbols-outlined text-[13px]">add_circle</span>
                          <span>{t('recipes.create_in_products_btn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'steps' && (
            <div className="space-y-2">
              <div className="flex justify-between items-center mb-2">
                <p className="text-xs text-slate-400">{t('recipes.steps_subtitle')}</p>
                <button type="button" onClick={addStepRow} className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded hover:bg-primary/20 transition-colors flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">add</span> {t('common.buttons.add')}
                </button>
              </div>
              {recipeSteps.length === 0 && <div className="text-center py-4 border border-dashed border-primary/20 rounded text-slate-500 text-xs">{t('recipes.no_steps')}</div>}
              {recipeSteps.map((step, idx) => (
                <div key={step.id} className="bg-background-dark border border-primary/10 rounded p-3 relative flex flex-col gap-2 group">
                  <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] font-black text-primary uppercase tracking-widest">{t('recipes.step_label')} {idx + 1}</span>
                      
                      <div className="flex items-center gap-1 bg-surface-dark border border-primary/10 rounded px-2 py-0.5">
                        <span className="material-symbols-outlined text-[14px] text-primary">schedule</span>
                        <input 
                          type="number" 
                          value={step.timer_minutes || ''} 
                          onChange={(e) => updateStepRow(step.id, 'timer_minutes', e.target.value)} 
                          placeholder={t('recipes.min_placeholder')}
                          className="w-10 bg-transparent text-[11px] text-slate-100 outline-none text-center"
                        />
                        <span className="text-[9px] text-slate-500 uppercase font-bold">{t('recipes.min_unit')}</span>
                      </div>
                    </div>
                    <button type="button" onClick={() => removeStepRow(step.id)} className="text-rose-500/50 hover:text-rose-500 transition-colors p-1 rounded hover:bg-rose-500/10">
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {isEn ? (
                      <textarea 
                        value={step.instruction_en || ''} 
                        onChange={(e) => updateStepRow(step.id, 'instruction_en', e.target.value)} 
                        placeholder={t('recipes.instruction_en_placeholder')} 
                        rows="4" 
                        className="w-full bg-surface-dark border border-primary/20 rounded p-2 text-slate-100 text-xs resize-none outline-none focus:border-primary transition-colors"
                      ></textarea>
                    ) : (
                      <textarea 
                        value={step.instruction_local || ''} 
                        onChange={(e) => updateStepRow(step.id, 'instruction_local', e.target.value)} 
                        placeholder={t('recipes.instruction_local_placeholder', { lang: localLangMeta.label })} 
                        rows="4" 
                        className="w-full bg-surface-dark border border-primary/20 rounded p-2 text-slate-100 text-xs resize-none outline-none focus:border-primary transition-colors"
                      ></textarea>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          
          <div className="flex flex-col gap-3 mt-5 pt-3 border-t border-primary/10">
            {/* Button 1 (Top): Translate to 6 languages & Save (Gemini AI) - Visible when hasApiKey */}
            {hasApiKey && (
              <button
                type="button"
                disabled={isSavingRecipe}
                onClick={(e) => handleSaveRecipe(e, true)}
                className="w-full font-extrabold py-3 px-4 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-background-dark shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:brightness-110 active:scale-[0.99] transition-all flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span className={`material-symbols-outlined text-[20px] ${isTranslatingAndSaving ? 'animate-spin' : ''}`}>
                  {isTranslatingAndSaving ? 'sync' : 'auto_awesome'}
                </span>
                <span>
                  {isTranslatingAndSaving
                    ? t('recipes.translating_and_saving', 'Превеждане на 6 езика и запазване...')
                    : t('recipes.translate_and_save_recipe', 'Преведи и запази рецептата')}
                </span>
              </button>
            )}

            {/* Button 2 (Bottom): Save without AI translation (Instant) */}
            <button
              type="button"
              disabled={isSavingRecipe}
              onClick={(e) => handleSaveRecipe(e, false)}
              className={`w-full font-bold py-3 px-4 rounded-xl transition-all border flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50 ${
                editingId
                  ? 'bg-surface-dark border-primary/40 hover:bg-primary/10 text-slate-100 hover:border-primary'
                  : 'bg-surface-dark border-primary/40 hover:bg-primary/10 text-slate-100 hover:border-primary'
              }`}
            >
              <span className={`material-symbols-outlined text-[20px] ${isSavingRecipe && !isTranslatingAndSaving ? 'animate-spin' : ''}`}>
                {isSavingRecipe && !isTranslatingAndSaving ? 'sync' : (editingId ? 'save' : 'add')}
              </span>
              <span>
                {isSavingRecipe && !isTranslatingAndSaving
                  ? t('recipes.saving_btn', 'Запазване...')
                  : t('recipes.save_recipe', 'Запази рецептата')}
              </span>
            </button>
          </div>
        </form>
        )}

        {/* Sorting & Category Controls (Above Search Bar) */}
        <div className="mb-3 bg-surface-dark/70 backdrop-blur-md border border-primary/15 rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Filter 1: Sorting */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs text-primary font-bold">
                <span className="material-symbols-outlined text-[18px]">sort</span>
                <span>{t('recipes.sort_label')}:</span>
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="bg-surface-dark border border-primary/25 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-primary transition-colors cursor-pointer"
              >
                <option value="newest">{t('recipes.sort_newest')}</option>
                <option value="oldest">{t('recipes.sort_oldest')}</option>
                <option value="no_image_first">{t('recipes.sort_no_image_first')}</option>
                <option value="only_no_image">{t('recipes.sort_only_no_image')}</option>
                <option value="alphabetical">{t('recipes.sort_alphabetical')}</option>
                <option value="needs_translation">{t('recipes.sort_needs_translation')}</option>
                <option value="top_rated">{t('recipes.sort_top_rated')}</option>
              </select>
            </div>

            {/* Counter & Reset */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400 font-medium">
                {t('recipes.showing_count', { count: filteredRecipes.length, total: recipes.length })}
              </span>
              {(selectedCategory !== null || sortBy !== 'newest' || searchTerm !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(null);
                    setSortBy('newest');
                    setSearchTerm('');
                  }}
                  className="text-[11px] font-bold text-amber-500 hover:text-amber-400 underline transition-colors cursor-pointer ml-1"
                  title={t('recipes.clear_filter', { defaultValue: 'Изчисти' })}
                >
                  {t('recipes.clear_filter', { defaultValue: 'Изчисти' })}
                </button>
              )}
            </div>
          </div>

          {/* Filter 2: Category Dropdown (Under Sorting) */}
          <div className="flex items-center gap-2 pt-2 border-t border-primary/10">
            <div className="flex items-center gap-1.5 text-xs text-primary font-bold">
              <span className="material-symbols-outlined text-[18px]">category</span>
              <span>{t('recipes.category_label', { defaultValue: 'Категория' })}:</span>
            </div>
            <select
              value={selectedCategory || ''}
              onChange={(e) => setSelectedCategory(e.target.value || null)}
              className="bg-surface-dark border border-primary/25 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-primary transition-colors cursor-pointer min-w-0 max-w-full"
            >
              <option value="">🍽️ {t('recipes.all_categories')}</option>
              {getRootCategories().map(cat => (
                <option key={cat.id} value={cat.id}>
                  {cat.icon} {t(`categories.${cat.id}`, { defaultValue: cat.id })}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Search Bar */}
        <div className="mb-4 relative">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">search</span>
          <input 
            type="text" 
            value={searchTerm} 
            onChange={(e) => setSearchTerm(e.target.value)} 
            placeholder={t('recipes.search_placeholder')} 
            className="w-full bg-surface-dark/80 backdrop-blur-md border border-primary/20 rounded-xl py-3 pl-10 pr-10 text-slate-100 focus:outline-none focus:border-primary text-sm" 
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        {visibleUserDrafts.length > 0 && (
          <div className="mb-5 space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-base">hourglass_top</span>
              <span>{t('recipes.quick_my_drafts_title', 'Моите текстови рецепти за одобрение')} ({visibleUserDrafts.length})</span>
            </h4>
            <div className="grid grid-cols-1 gap-2.5">
              {visibleUserDrafts.map(draft => (
                <div key={draft.id} className="bg-surface-dark/85 border border-amber-500/30 rounded-xl p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {draft.status === 'rejected'
                          ? t('recipes.quick_status_rejected', 'Отхвърлена')
                          : t('recipes.quick_status_pending', 'Чака конвертиране / одобрение')}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-background-dark text-slate-300 border border-primary/20">
                        {(draft.sourceLang || 'bg').toUpperCase()}
                      </span>
                      {Array.isArray(draft.images) && draft.images.length > 0 && (
                        <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                          <span className="material-symbols-outlined text-xs">photo_library</span>
                          {draft.images.length}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 line-clamp-2 whitespace-pre-line">{draft.rawText}</p>
                  </div>
                  {draft.status === 'pending' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditDraft(draft)}
                        className="size-7 rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 flex items-center justify-center cursor-pointer"
                        title={t('recipes.edit')}
                      >
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(draft)}
                        className="size-7 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center cursor-pointer"
                        title={t('recipes.delete')}
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          {loading ? (
            <div className="flex justify-center p-10 text-primary"><span className="material-symbols-outlined animate-spin text-4xl">refresh</span></div>
          ) : filteredRecipes.length === 0 ? (
            <div className="text-center p-8 text-slate-500">
               <span className="material-symbols-outlined text-4xl opacity-50 mb-2">search_off</span>
               <p>{t('recipes.no_recipes_found')}</p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 gap-3">
              {filteredRecipes.map(r => {
                const isActive = r.is_active !== false;
                const isDeleted = r.is_deleted === true;
                const rName = getLocalizedField(r, 'title', currentLang);
                const placeholderImg = "/images/recipe-placeholder.png";

                return (
                  <div key={r.id} className={`bg-surface-dark/90 border rounded-2xl overflow-hidden flex flex-col group transition-all shadow-sm ${isDeleted ? 'border-rose-500/30 opacity-60' : !isActive ? 'border-amber-500/30 opacity-75' : 'border-primary/20 hover:border-primary/40'}`}>
                    <div className="h-28 w-full relative overflow-hidden bg-background-dark">
                      <img src={getRecipeImageUrl(r)} onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = placeholderImg; }} alt={rName} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      <div className="absolute inset-0 bg-gradient-to-t from-surface-dark via-surface-dark/40 to-transparent"></div>
                      {!isActive && !isDeleted && <div className="absolute top-2 right-2 px-2 py-0.5 bg-amber-500 text-slate-950 text-[10px] font-bold rounded-full shadow">{user?.role === ROLES.USER ? t('recipes.badge_pending') : t('recipes.badge_inactive')}</div>}
                      {r.needs_translation && (
                        <div className="absolute top-2 left-2 px-2 py-0.5 bg-blue-500/90 text-white text-[10px] font-bold rounded-full shadow">
                          {t('recipes.badge_translation')}
                        </div>
                      )}
                    </div>
                    <div className="p-3.5 flex justify-between items-center -mt-6 relative z-10">
                      <div className="flex-1 min-w-0 pr-2">
                        <h4 onClick={() => handleEditClick(r)} className="font-bold text-slate-100 truncate hover:text-primary cursor-pointer text-sm dark:drop-shadow-md">{rName}</h4>
                        <div className="flex gap-2.5 text-[10px] text-slate-400 mt-1 items-center font-medium">
                          <span className="flex items-center"><span className="material-symbols-outlined text-[13px] mr-0.5 text-primary">schedule</span>{r.prep_time + r.cook_time}m</span>
                          <span className="flex items-center text-amber-500 font-bold"><span className="material-symbols-outlined text-[13px] mr-0.5 text-amber-500">star</span>{r.rating || 0}</span>
                          <span className="flex items-center"><span className="material-symbols-outlined text-[13px] mr-0.5">visibility</span>{r.views_count || 0}</span>
                        </div>
                      </div>
                      <div className="shrink-0 bg-surface-dark/90 backdrop-blur-md rounded-xl p-1 border border-primary/20 shadow-sm">
                        {renderManageButtons(r, isActive, rName)}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="bg-surface-dark/50 border border-primary/10 rounded-xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-300">
                  <thead className="text-[10px] text-slate-400 uppercase bg-background-dark border-b border-primary/20">
                    <tr>
                      <th className="px-3 py-2">{t('recipes.th_image')}</th>
                      <th className="px-3 py-2">{t('recipes.th_title')}</th>
                      <th className="px-3 py-2 text-center">{t('recipes.th_stats')}</th>
                      <th className="px-3 py-2 text-right">{t('recipes.th_manage')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecipes.map(r => {
                      const isActive = r.is_active !== false;
                      const isDeleted = r.is_deleted === true;
                      const rName = getLocalizedField(r, 'title', currentLang);
                      const placeholderImg = "/images/recipe-placeholder.png";

                      return (
                        <tr key={r.id} className={`border-b border-primary/5 hover:bg-primary/5 transition-colors ${isDeleted ? 'opacity-60' : !isActive ? 'opacity-75' : ''}`}>
                          <td className="px-3 py-2">
                            <div className="size-8 rounded overflow-hidden">
                              <img src={getRecipeImageUrl(r)} onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = placeholderImg; }} className="w-full h-full object-cover" alt="r" />
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <button onClick={() => handleEditClick(r)} className="font-bold text-slate-200 hover:text-primary transition-colors text-left text-[12px] flex items-center gap-1.5 line-clamp-2">
                              {!isActive && !isDeleted && <span className="size-1.5 shrink-0 bg-amber-500 rounded-full inline-block"></span>}
                              {r.needs_translation && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-700 dark:text-blue-400 border border-blue-500/30 text-[9px] font-bold shrink-0">
                                  {t('recipes.badge_trans_short')}
                                </span>
                              )}
                              {rName}
                            </button>
                              <div className="text-[10px] text-slate-500">
                                {getLocalizedCuisine(r.cuisine_id || r.cuisine_bg || r.cuisine_en, currentLang) || '-'}
                              </div>
                          </td>
                          <td className="px-3 py-2 text-[10px] text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1 text-primary"><span className="material-symbols-outlined text-[12px]">star</span>{r.rating || 0}</div>
                            <div className="text-slate-500">{r.views_count || 0} v</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex justify-end">
                              {renderManageButtons(r, isActive, rName)}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CSV Import Preview Modal */}
      {csvPreview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-background-dark/80 backdrop-blur-sm">
          <div className="bg-surface-dark border border-primary/30 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-primary mb-2">
              <span className="material-symbols-outlined text-3xl">fact_check</span>
              <h3 className="text-lg font-bold uppercase tracking-widest">{t('recipes.csv_modal_title')}</h3>
            </div>
            
            <p className="text-slate-300 text-sm">
              {t('recipes.csv_modal_desc', { newCount: csvPreview.newRows.length, dupCount: csvPreview.duplicateRows.length })}
            </p>

            <div className="space-y-3 pt-4">
              <button 
                onClick={() => executeImport('new')}
                className="w-full bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 border border-emerald-500/30 py-3 rounded-xl font-bold transition-all flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined">add_circle</span>
                {t('recipes.csv_import_new')}
              </button>
              
              <button 
                onClick={() => executeImport('all')}
                className="w-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 border border-amber-500/30 py-3 rounded-xl font-bold transition-all flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined">library_add</span>
                {t('recipes.csv_import_all')}
              </button>
              
              <button 
                onClick={() => executeImport('cancel')}
                className="w-full bg-brand-surfaceMuted hover:bg-surface-dark border border-brand-border text-brand-cream py-3 rounded-xl font-bold transition-all cursor-pointer"
              >
                {t('common.buttons.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ingredient Search Modal Dialog */}
      {isIngModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-background-dark/95 backdrop-blur-xl animate-in fade-in duration-200">
          <div className="bg-surface-dark border border-primary/30 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center p-4 border-b border-primary/20 bg-background-dark">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-base">search</span>
                {t('recipes.ing_modal_title')}
              </h3>
              <button type="button" onClick={() => setIsIngModalOpen(false)} className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-3.5 border-b border-primary/10 bg-background-dark/50">
              <input
                type="text"
                placeholder={t('recipes.ing_modal_search')}
                value={ingSearchTerm}
                onChange={(e) => setIngSearchTerm(e.target.value)}
                className="w-full bg-background-dark border border-primary/20 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-primary"
                autoFocus
              />
            </div>

            <div className="p-3.5 overflow-y-auto space-y-1.5 flex-1 custom-scrollbar">
              {filteredMasterIngs.length > 0 ? (
                filteredMasterIngs.slice(0, 30).map(ing => {
                  const displayName = getLocalizedField(ing, 'name', currentLang);

                  return (
                    <button
                      key={ing.id}
                      type="button"
                      onClick={() => handleSelectIngredient(ing.id)}
                      className="w-full text-left px-3 py-2 rounded-xl border bg-background-dark/50 hover:bg-primary/10 border-primary/10 text-xs font-bold text-slate-200 flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>{displayName}</span>
                      <span className="material-symbols-outlined text-primary text-sm">add_circle</span>
                    </button>
                  );
                })
              ) : (
                <div className="text-center py-6">
                  <p className="text-xs text-slate-400">
                    {t('recipes.no_ingredients_found')}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Recipe Search Modal Dialog */}
      {isSubRecipeModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-background-dark/95 backdrop-blur-xl animate-in fade-in duration-200">
          <div className="bg-surface-dark border border-primary/30 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center p-4 border-b border-primary/20 bg-background-dark">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-base">restaurant_menu</span>
                {t('recipes.subrec_modal_title')}
              </h3>
              <button type="button" onClick={() => setIsSubRecipeModalOpen(false)} className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-3.5 border-b border-primary/10 bg-background-dark/50">
              <input
                type="text"
                placeholder={t('recipes.subrec_modal_search')}
                value={subRecipeSearchTerm}
                onChange={(e) => setSubRecipeSearchTerm(e.target.value)}
                className="w-full bg-background-dark border border-primary/20 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-primary"
                autoFocus
              />
            </div>

            <div className="p-3.5 overflow-y-auto space-y-2 flex-1 custom-scrollbar">
              {filteredSubRecipes.length > 0 ? (
                filteredSubRecipes.slice(0, 30).map(rec => {
                  const title = getLocalizedField(rec, 'title', currentLang);
                  const imgUrl = rec.images?.main || "/images/recipe-placeholder.png";

                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => handleSelectSubRecipe(rec)}
                      className="w-full text-left p-2.5 rounded-xl border bg-background-dark/50 hover:bg-primary/10 border-primary/10 hover:border-primary/40 text-xs text-slate-200 flex items-center gap-3 transition-colors cursor-pointer group"
                    >
                      <div className="size-10 rounded-lg overflow-hidden shrink-0 border border-primary/20">
                        <img src={imgUrl} alt={title} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-slate-100 group-hover:text-primary transition-colors truncate">
                          {title}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {rec.calories_per_serving ? `${rec.calories_per_serving} kcal` : ''} 
                          {rec.prep_time ? ` • ${rec.prep_time}m prep` : ''}
                        </p>
                      </div>
                      <span className="material-symbols-outlined text-primary text-sm shrink-0">add_circle</span>
                    </button>
                  );
                })
              ) : (
                <div className="text-center py-8">
                  <p className="text-xs text-slate-400">
                    {t('recipes.no_subrecipes_found')}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Missing Products Audit Modal */}
      {missingAuditModal.isOpen && (
        <div className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-surface-dark border border-primary/30 rounded-2xl sm:rounded-3xl w-full max-w-sm sm:max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[75vh] sm:max-h-[80vh] my-auto">
            {/* Header */}
            <div className="flex justify-between items-center p-3.5 sm:p-4 border-b border-primary/20 bg-background-dark shrink-0">
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="size-8 sm:size-9 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <span className="material-symbols-outlined text-[18px] sm:text-[20px]">production_quantity_limits</span>
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                    {t('recipes.missing_audit_modal_title')}
                  </h3>
                  <p className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1">
                    {t('recipes.missing_audit_summary', {
                      recipeCount: missingAuditModal.results.length,
                      missingCount: missingAuditModal.results.reduce((acc, curr) => acc + curr.missingCount, 0)
                    })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMissingAuditModal(prev => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Scrollable List */}
            <div className="p-3 sm:p-4 overflow-y-auto space-y-2.5 flex-1 min-h-0 custom-scrollbar">
              {missingAuditModal.results.map(({ recipe, missingList, missingCount }) => {
                const title = getLocalizedField(recipe, 'title', currentLang) || recipe.title?.en || recipe.id;
                return (
                  <div
                    key={recipe.id}
                    className="p-2.5 sm:p-3 rounded-xl sm:rounded-2xl bg-background-dark/80 border border-primary/15 hover:border-amber-500/40 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-100 truncate">
                        {title}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-black shrink-0 border border-rose-500/30">
                        {missingCount} {t('recipes.unlinked_badge', 'Липсва')}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {missingList.map((m, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] sm:text-[11px] font-medium flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-[12px] sm:text-[13px]">warning</span>
                          {m.name}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Fixed Footer */}
            <div className="p-3 sm:p-3.5 border-t border-primary/20 bg-background-dark/95 shrink-0 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMissingAuditModal(prev => ({ ...prev, isOpen: false }))}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
              >
                {t('common.buttons.cancel', 'Затвори')}
              </button>
              <button
                type="button"
                disabled={missingAuditModal.isGenerating}
                onClick={handleGenerateModerationList}
                className="px-3 sm:px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-background-dark font-extrabold text-xs uppercase tracking-wider shadow-md hover:brightness-110 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <span className={`material-symbols-outlined text-base ${missingAuditModal.isGenerating ? 'animate-spin' : ''}`}>
                  {missingAuditModal.isGenerating ? 'sync' : 'playlist_add_check'}
                </span>
                <span>
                  {missingAuditModal.isGenerating
                    ? t('common.loading', 'Генериране...')
                    : t('recipes.send_to_moderation_btn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
      <PriceUpdateModal
        isOpen={isPriceModalOpen}
        onClose={() => setIsPriceModalOpen(false)}
        initialIngredients={ingredientsList}
      />
    </div>
  );
};

export default ManageRecipes;
