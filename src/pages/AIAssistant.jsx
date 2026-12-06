import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAppContext } from '../context/AppContext';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getRecipeTags, translateTag } from '../lib/recipeMetaUtils';
import { getLocalizedField, getLocalizedRecipeTitle, extractLocalizedNote } from '../lib/localeUtils';
import { useNavigate, useLocation } from 'react-router-dom';
import { callGemini, getGeminiApiKey, getRemoteAIConfig, getBestGeminiModel, KNOWN_GEMINI_MODELS } from '../lib/geminiClient';

const getUniqueId = (prefix) => {
  return `${prefix}-${Math.random().toString(36).substring(2, 11)}`;
};

const getCurrentDate = () => {
  return new Date();
};

const AIAssistant = () => {
  const { pantry } = useAppContext();
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const currentLang = i18n.language || 'bg';

  const getItemName = (item) => {
    if (!item) return '';
    if (typeof item === 'string') return item.trim();
    return getLocalizedField(item, 'name', currentLang) || 
      (currentLang === 'bg' ? item.nameBg : item.nameEn) || 
      item.name || item.nameEn || item.nameBg || '';
  };

  // State
  const [recipes, setRecipes] = useState([]);
  const [ingredientsDB, setIngredientsDB] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('chat'); // 'chat' | 'suggestions'
  
  // Chat State
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelpGuide, setShowHelpGuide] = useState(false);
  const [customApiKey, setCustomApiKey] = useState(localStorage.getItem('gemini_api_key') || '');
  const [activeModelId, setActiveModelId] = useState(() => getBestGeminiModel());

  useEffect(() => {
    let isMounted = true;
    getRemoteAIConfig().then((cfg) => {
      if (isMounted && cfg?.primary_model) {
        setActiveModelId(cfg.primary_model);
      }
    }).catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const formatModelLabel = (modelId) => {
    const known = KNOWN_GEMINI_MODELS.find(m => m.id === modelId);
    if (known?.label) {
      return known.label.replace(/\s*\([^)]*\)/g, '').trim();
    }
    return (modelId || 'gemini-3.8-flash')
      .split('-')
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  };

  const getContextualPromptQuestion = () => {
    const autoPrompt = (location.state?.autoPrompt || '').toLowerCase();
    if (location.state?.recipeId || /липсва|замест|missing|substitut|manc|fehl|manqu/i.test(autoPrompt)) {
      return t('ai.prompt_question_missing');
    }
    if (/сезон|seasonal|stagion|saison|temporada/i.test(autoPrompt)) {
      return t('ai.prompt_question_seasonal');
    }
    if (/кухня|cuisine|cucina|cocina|küche|традицион/i.test(autoPrompt)) {
      return t('ai.prompt_question_cuisine');
    }
    if (/събити|event|вечеря|празник|повод|occasion|официал/i.test(autoPrompt)) {
      return t('ai.prompt_question_events');
    }
    if (autoPrompt.trim()) {
      return t('ai.prompt_question_contextual');
    }
    return t('ai.prompt_question');
  };
  
  // Extra ingredients for Chef AI queries
  const [extraIngredients, setExtraIngredients] = useState([]);
  const [showExtraIngModal, setShowExtraIngModal] = useState(false);
  const [extraIngSearch, setExtraIngSearch] = useState('');
  
  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const latestChefMsgRef = useRef(null);
  const suggestionsScrollRef = useRef(null);

  // Suggestions tab pagination & random shuffle state (12 per page)
  const SUGGESTIONS_PER_PAGE = 12;
  const [suggestionsPage, setSuggestionsPage] = useState(1);
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 1000000));

  const handleAddExtraIngredient = (item) => {
    if (!item) return;
    const name = getItemName(item);
    if (!name) return;

    const exists = extraIngredients.some(i => {
      const existingName = getItemName(i);
      return existingName.toLowerCase() === name.toLowerCase();
    });

    if (!exists) {
      setExtraIngredients(prev => [...prev, item]);
    }
    setExtraIngSearch('');
    setShowExtraIngModal(false);
  };

  const handleRemoveExtraIngredient = (indexToRemove) => {
    setExtraIngredients(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  // Helper to parse and render message text with bold segments and links
  const renderMessageText = (text) => {
    if (!text) return null;
    return text.split('\n').map((line, idx) => {
      const parts = line.split(/(\[[^\]]+\]\([^)]+\))/g);
      return (
        <p key={idx} className={idx > 0 ? 'mt-1.5' : ''}>
          {parts.map((part, partIdx) => {
            const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
            if (linkMatch) {
              const linkText = linkMatch[1];
              const linkTarget = linkMatch[2];
              if (linkTarget === 'action:help') {
                return (
                  <button
                    key={partIdx}
                    onClick={() => setShowHelpGuide(true)}
                    className="text-primary hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer align-baseline"
                  >
                    {linkText}
                    <span className="material-symbols-outlined text-[10px]">open_in_new</span>
                  </button>
                );
              }
              return (
                <a
                  key={partIdx}
                  href={linkTarget}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline font-bold inline-flex items-center gap-0.5"
                >
                  {linkText}
                </a>
              );
            }
            return part.split('**').map((subpart, subIdx) => 
              subIdx % 2 === 1 ? (
                <strong key={subIdx} className="text-primary font-black">{subpart}</strong>
              ) : (
                subpart
              )
            );
          })}
        </p>
      );
    });
  };

  // Exclusions helper from user profile
  const exclusions = user?.preferences?.exclusions || [];
  const diets = user?.preferences?.diet || [];
  const allergies = user?.preferences?.allergies || [];

  // Load Firestore recipes & ingredients
  useEffect(() => {
    const qRecipes = query(collection(db, 'recipes'));
    const unsubRecipes = onSnapshot(qRecipes, (snapshot) => {
      const all = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      // Filter out deleted and private variations, same as Home.jsx
      const filtered = all.filter(r => 
        r.is_deleted !== true && 
        (!r.parent_recipe_id || r.is_public_variation === true) &&
        r.is_active !== false
      );
      setRecipes(filtered);
      setLoading(false);
    }, (err) => {
      console.warn("Could not load recipes for AI Assistant:", err.message);
      setLoading(false);
    });

    const qIngredients = query(collection(db, 'ingredients'));
    const unsubIngredients = onSnapshot(qIngredients, (snapshot) => {
      setIngredientsDB(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      console.warn("Could not load ingredients database:", err.message);
    });

    return () => {
      unsubRecipes();
      unsubIngredients();
    };
  }, []);

  // Set initial Chef greeting on mount / once recipes load
  useEffect(() => {
    if (recipes.length > 0 && messages.length === 0) {
      const greeting = t('ai.chef_greeting', { count: pantry.length });
      
      const timer = setTimeout(() => {
        setMessages([{ sender: 'chef', text: greeting, id: 'welcome', timestamp: getCurrentDate() }]);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [recipes, pantry.length, currentLang, messages.length, t]);

  // Smart chat scrolling:
  // - When typing or user sends a message: scroll to bottom so user sees prompt & typing indicator
  // - When Chef AI responds: scroll to the TOP/BEGINNING of the Chef's response so user reads from the start
  useEffect(() => {
    const lastMsg = messages[messages.length - 1];

    if (isTyping) {
      const timer = setTimeout(() => {
        if (chatContainerRef.current) {
          chatContainerRef.current.scrollTo({
            top: chatContainerRef.current.scrollHeight,
            behavior: 'smooth'
          });
        } else {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
      }, 50);
      return () => clearTimeout(timer);
    }

    if (lastMsg?.sender === 'chef' && lastMsg.id !== 'welcome') {
      const timer = setTimeout(() => {
        if (latestChefMsgRef.current && chatContainerRef.current) {
          const container = chatContainerRef.current;
          const target = latestChefMsgRef.current;
          const containerRect = container.getBoundingClientRect();
          const targetRect = target.getBoundingClientRect();
          const scrollOffset = container.scrollTop + (targetRect.top - containerRect.top) - 12;
          container.scrollTo({
            top: Math.max(0, scrollOffset),
            behavior: 'smooth'
          });
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [messages, isTyping]);

  // Filtering helpers
  const fitsDiet = (recipe, userDiets, allIngredients) => {
    if (!userDiets || userDiets.length === 0) return true;
    const recipeTags = getRecipeTags(recipe, allIngredients);
    return userDiets.every(diet => recipeTags.includes(diet.toLowerCase().trim()));
  };

  const violatesAllergy = (recipe, userAllergies, allIngredients) => {
    if (!userAllergies || userAllergies.length === 0) return false;
    if (!recipe.ingredients) return false;
    
    const normalizedAllergies = userAllergies.map(a => a.toLowerCase().trim());
    
    return recipe.ingredients.some(reqIng => {
      const dbIng = allIngredients.find(i => 
        i.id === reqIng.ingredient_id || i.id === reqIng.id || i.slug === reqIng.ingredient_id
      );
      
      if (!dbIng) return false;
      
      // Check meta.allergens
      const allergens = dbIng.meta?.allergens || [];
      const hasAllergenMatch = allergens.some(a => 
        normalizedAllergies.includes(a.toLowerCase().trim())
      );
      if (hasAllergenMatch) return true;
      
      // Keyword fallback check
      const nameEn = (dbIng.name_en || '').toLowerCase();
      const nameBg = (dbIng.name_bg || '').toLowerCase();
      return normalizedAllergies.some(allergen => {
        const queryTerm = allergen === 'nuts' ? 'nut' : allergen;
        return nameEn.includes(queryTerm) || nameBg.includes(queryTerm);
      });
    });
  };

  const hasExcludedIngredient = (recipe, exclusions) => {
    if (!exclusions || exclusions.length === 0) return false;
    if (!recipe.ingredients) return false;
    return recipe.ingredients.some(reqIng => {
      const ingId = reqIng.ingredient_id || reqIng.id;
      return ingId && exclusions.includes(ingId);
    });
  };

  // Get matching and filtered recipes
  const getFilteredRecipes = () => {
    let list = recipes.filter(recipe => 
      !hasExcludedIngredient(recipe, exclusions) &&
      !violatesAllergy(recipe, allergies, ingredientsDB) &&
      fitsDiet(recipe, diets, ingredientsDB)
    );

    // Calculate how many ingredients from pantry each recipe uses
    return list.map(recipe => {
      let matchedCount = 0;
      let expiringUsed = 0;

      recipe.ingredients?.forEach(reqIng => {
        const pantryItem = pantry.find(p => {
          const pId = p.ingredientId || p.ingredient_id || p.id;
          const rId = reqIng.ingredient_id || reqIng.id;
          return pId && rId && pId === rId;
        });

        const isExtraMatched = extraIngredients.some(extra => {
          const extraName = getItemName(extra).toLowerCase().trim();
          const rId = String(reqIng.ingredient_id || reqIng.id || '').toLowerCase();
          const rBg = String(reqIng.ingredient_bg || reqIng.name_bg || '').toLowerCase();
          const rEn = String(reqIng.ingredient_en || reqIng.name_en || '').toLowerCase();
          return (rId && rId === extraName) || (rBg && rBg.includes(extraName)) || (rEn && rEn.includes(extraName));
        });

        if (pantryItem || isExtraMatched) {
          matchedCount++;
          if (pantryItem) {
            // Check if expiring soon (<= 3 days)
            const diff = new Date(pantryItem.expirationDate) - new Date();
            const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24));
            if (daysLeft <= 3) expiringUsed++;
          }
        }
      });

      return {
        ...recipe,
        matchedCount,
        expiringUsed,
        matchPercentage: recipe.ingredients?.length 
          ? Math.round((matchedCount / recipe.ingredients.length) * 100) 
          : 0
      };
    }).sort((a, b) => {
      // Sort by expiring soon ingredients used, then match percentage
      if (b.expiringUsed !== a.expiringUsed) return b.expiringUsed - a.expiringUsed;
      return b.matchPercentage - a.matchPercentage;
    });
  };

  // Extract all searchable text variations for recipe titles safely
  const getRecipeSearchTitles = (r) => {
    if (!r) return [];
    const titles = new Set();
    
    // 1. Flat title properties
    for (const key of ['title_bg', 'title_en', 'title_it', 'title_fr', 'title_de']) {
      const val = r[key];
      if (typeof val === 'string' && val.trim() && val !== '[object Object]') {
        titles.add(val.toLowerCase().trim());
      } else if (val && typeof val === 'object') {
        Object.values(val).forEach(v => {
          if (typeof v === 'string' && v.trim() && v !== '[object Object]') {
            titles.add(v.toLowerCase().trim());
          }
        });
      }
    }
    
    // 2. r.title (string or multilingual map { bg, en, ... })
    if (typeof r.title === 'string' && r.title.trim() && r.title !== '[object Object]') {
      titles.add(r.title.toLowerCase().trim());
    } else if (r.title && typeof r.title === 'object') {
      Object.values(r.title).forEach(v => {
        if (typeof v === 'string' && v.trim() && v !== '[object Object]') {
          titles.add(v.toLowerCase().trim());
        }
      });
    }

    return Array.from(titles);
  };

  // Extract clean ingredient list formatted for Chef AI prompt context
  const formatRecipeIngredientsForPrompt = (recipe, lang) => {
    if (!recipe.ingredients || !Array.isArray(recipe.ingredients)) return 'Standard ingredients';
    return recipe.ingredients.slice(0, 10).map(ing => {
      const name = getLocalizedField(ing, 'name', lang) || ing.ingredient_bg || ing.name_bg || ing.ingredient_en || ing.name_en || 'Ingredient';
      const qty = ing.amount || ing.quantity || '';
      const unit = ing.unit || '';
      const note = extractLocalizedNote(ing.notes_bg, ing.notes, lang) || (typeof ing.notes === 'string' ? ing.notes : '');
      const qtyStr = qty ? `${qty}${unit ? ' ' + unit : ''}` : '';
      const noteStr = note ? ` (${note})` : '';
      return [qtyStr, name].filter(Boolean).join(' ') + noteStr;
    }).join(', ');
  };

  // Format a single recipe with culinary depth for the prompt
  const formatCuratedRecipeForPrompt = (r, lang) => {
    const title = getLocalizedRecipeTitle(r, lang) || getLocalizedField(r, 'title', lang) || (typeof r.title === 'string' ? r.title : '') || 'Recipe';
    const tags = getRecipeTags(r, ingredientsDB);
    const cuisine = getLocalizedField(r, 'cuisine', lang) || r.cuisine || '';
    const totalTime = (Number(r.prep_time) || 0) + (Number(r.cook_time) || 0);
    const difficulty = r.difficulty || 'medium';
    const desc = getLocalizedField(r, 'description', lang) || r.description_bg || r.description_en || '';
    const cleanDesc = typeof desc === 'string' ? desc.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    const chefNotes = extractLocalizedNote(r.notes_bg, r.notes, lang) || (typeof r.notes === 'string' ? r.notes : '');
    const cleanChefNotes = typeof chefNotes === 'string' ? chefNotes.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    const ings = formatRecipeIngredientsForPrompt(r, lang);

    let text = `• Recipe: "${title}"\n`;
    text += `  - Tags & Cuisine: ${[cuisine, ...tags].filter(Boolean).join(', ') || 'General'}\n`;
    text += `  - Time & Difficulty: Prep ${r.prep_time || 0}m, Cook ${r.cook_time || 0}m (${totalTime}m total) | Difficulty: ${difficulty}\n`;
    if (cleanDesc) {
      text += `  - Profile/Description: ${cleanDesc}\n`;
    }
    text += `  - Key Ingredients: ${ings}\n`;
    if (cleanChefNotes) {
      text += `  - Chef Notes: ${cleanChefNotes}\n`;
    }
    return text;
  };

  // Smart recipe curation: ranks filtered recipes based on query keywords, pantry matches, and expiring items
  const getSmartCuratedRecipes = (userQuery, limit = 12) => {
    const baseList = getFilteredRecipes();
    if (!baseList || baseList.length === 0) return [];

    // Extract search tokens from userQuery (words >= 3 chars, letters/digits only)
    const rawTokens = (userQuery || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3);

    // Stop words to ignore in Bulgarian and English
    const stopWords = new Set([
      'как', 'какво', 'може', 'мога', 'рецепта', 'рецепти', 'искам', 'направи', 'готвя', 'сготвя',
      'имам', 'нямам', 'днеска', 'днес', 'вечеря', 'обяд', 'закуска', 'който', 'която', 'нещо',
      'what', 'have', 'make', 'cook', 'recipe', 'recipes', 'dinner', 'lunch', 'today', 'with', 'from'
    ]);
    const queryTokens = rawTokens.filter(t => !stopWords.has(t));

    const scored = baseList.map(recipe => {
      let queryScore = 0;

      if (queryTokens.length > 0) {
        // 1. Title matches
        const titles = getRecipeSearchTitles(recipe);
        titles.forEach(tStr => {
          queryTokens.forEach(token => {
            if (tStr.includes(token)) queryScore += 20;
          });
        });

        // 2. Tags matches
        const tags = getRecipeTags(recipe, ingredientsDB);
        tags.forEach(tg => {
          const tgLower = tg.toLowerCase();
          queryTokens.forEach(token => {
            if (tgLower.includes(token)) queryScore += 12;
          });
        });

        // 3. Cuisine match
        const cuisine = String(recipe.cuisine || recipe.cuisine_bg || recipe.cuisine_en || '').toLowerCase();
        queryTokens.forEach(token => {
          if (cuisine.includes(token)) queryScore += 10;
        });

        // 4. Ingredients matches
        recipe.ingredients?.forEach(ing => {
          const ingNameBg = String(ing.ingredient_bg || ing.name_bg || '').toLowerCase();
          const ingNameEn = String(ing.ingredient_en || ing.name_en || '').toLowerCase();
          queryTokens.forEach(token => {
            if (ingNameBg.includes(token) || ingNameEn.includes(token)) queryScore += 8;
          });
        });

        // 5. Description matches
        const descBg = String(recipe.description_bg || (typeof recipe.description === 'string' ? recipe.description : '')).toLowerCase();
        const descEn = String(recipe.description_en || '').toLowerCase();
        queryTokens.forEach(token => {
          if (descBg.includes(token) || descEn.includes(token)) queryScore += 5;
        });
      }

      // Pantry relevance: expiring items prioritized heavily, then matched count
      const pantryScore = (recipe.expiringUsed * 12) + (recipe.matchedCount * 3) + ((recipe.matchPercentage || 0) * 0.1);

      // Custom extra ingredients relevance
      let extraScore = 0;
      if (extraIngredients.length > 0) {
        extraIngredients.forEach(extra => {
          const eName = getItemName(extra).toLowerCase().trim();
          recipe.ingredients?.forEach(ing => {
            const ingBg = String(ing.ingredient_bg || ing.name_bg || '').toLowerCase();
            const ingEn = String(ing.ingredient_en || ing.name_en || '').toLowerCase();
            if (ingBg.includes(eName) || ingEn.includes(eName)) {
              extraScore += 10;
            }
          });
        });
      }

      const totalScore = (queryTokens.length > 0 ? queryScore * 2 : 0) + pantryScore + extraScore;

      return {
        recipe,
        totalScore
      };
    });

    // Sort descending by totalScore
    scored.sort((a, b) => b.totalScore - a.totalScore);

    return scored.slice(0, limit).map(s => s.recipe);
  };

  // Detect which database recipes are named in the text output
  const detectRecommendedRecipes = (text, curatedList = []) => {
    if (!text || typeof text !== 'string') return [];
    const lower = text.toLowerCase();
    
    // Find candidate matching recipes
    const matches = recipes.filter(r => {
      const titles = getRecipeSearchTitles(r);
      return titles.some(tStr => tStr.length >= 3 && lower.includes(tStr));
    });

    if (matches.length === 0) return [];

    // Prioritize recipes that were in the curated list sent to Gemini
    const curatedIds = new Set((curatedList || []).map(r => r.id));
    matches.sort((a, b) => {
      const aInCurated = curatedIds.has(a.id) ? 1 : 0;
      const bInCurated = curatedIds.has(b.id) ? 1 : 0;
      if (bInCurated !== aInCurated) return bInCurated - aInCurated;

      // Position in text: earlier mention ranks higher
      const aTitles = getRecipeSearchTitles(a);
      const bTitles = getRecipeSearchTitles(b);
      const aIdx = Math.min(...aTitles.map(t => {
        const pos = lower.indexOf(t);
        return pos === -1 ? 99999 : pos;
      }));
      const bIdx = Math.min(...bTitles.map(t => {
        const pos = lower.indexOf(t);
        return pos === -1 ? 99999 : pos;
      }));
      return aIdx - bIdx;
    });

    return matches.slice(0, 3);
  };

  // Gourmet Rule Engine Fallback (Offline Mode)
  const handleLocalFallbackResponse = (userQuery, errorDetails = null) => {
    const queryLower = userQuery.toLowerCase();
    let text = '';
    let matchedRecipes = [];
    const filtered = getFilteredRecipes();

    // Sort pantry to find expiring items
    const sortedPantry = [...pantry].sort((a, b) => new Date(a.expirationDate) - new Date(b.expirationDate));
    const expiringSoon = sortedPantry.filter(item => {
      const diff = new Date(item.expirationDate) - new Date();
      return diff / (1000 * 60 * 60 * 24) <= 3;
    });

    if (queryLower.includes('изтича') || queryLower.includes('expir') || queryLower.includes('scad') || queryLower.includes('périm') || queryLower.includes('ablauf') || queryLower.includes('килер') || queryLower.includes('pantry') || queryLower.includes('dispensa') || queryLower.includes('garde-manger') || queryLower.includes('vorrat') || queryLower.includes('годно')) {
      if (expiringSoon.length > 0) {
        const names = expiringSoon.map(item => getItemName(item)).join(', ');
        text = t('ai.fallback_expiring_with_items', { names });
        matchedRecipes = filtered.filter(recipe => recipe.expiringUsed > 0);
      } else {
        text = t('ai.fallback_expiring_none');
        matchedRecipes = filtered.filter(recipe => recipe.matchedCount > 0);
      }
    } else if (queryLower.includes('кето') || queryLower.includes('keto') || queryLower.includes('céto')) {
      text = t('ai.fallback_keto');
      matchedRecipes = filtered.filter(r => getRecipeTags(r, ingredientsDB).includes('keto'));
    } else if (queryLower.includes('веган') || queryLower.includes('vegan') || queryLower.includes('vegano') || queryLower.includes('végane')) {
      text = t('ai.fallback_vegan');
      matchedRecipes = filtered.filter(r => getRecipeTags(r, ingredientsDB).includes('vegan'));
    } else if (queryLower.includes('заместител') || queryLower.includes('substitut') || queryLower.includes('sostituz') || queryLower.includes('ersatz') || queryLower.includes('замяна') || queryLower.includes('заменя')) {
      text = t('ai.fallback_substitutions');
    } else {
      // Default greeting or random match
      if (errorDetails) {
        let displayError = errorDetails;
        if (errorDetails.includes('Failed to fetch')) {
          displayError = t('ai.network_error_details');
        }
        text = t('ai.fallback_error', { error: displayError });
      } else {
        text = t('ai.fallback_offline');
      }
      
      matchedRecipes = filtered.filter(recipe => recipe.matchedCount > 0);
    }

    if (matchedRecipes.length === 0) {
      matchedRecipes = filtered.slice(0, 2);
    } else {
      matchedRecipes = matchedRecipes.slice(0, 3);
    }

    return { text, recipes: matchedRecipes };
  };

  // Call Gemini API or fallback with full culinary depth
  const sendToGemini = async (userMessage, messageHistory = []) => {
    const apiKey = customApiKey || getGeminiApiKey();
    
    if (!apiKey) {
      // No key, run local fallback directly
      return handleLocalFallbackResponse(userMessage);
    }

    const langNames = { bg: 'Bulgarian', en: 'English', it: 'Italian', fr: 'French', de: 'German' };
    const targetLangName = langNames[currentLang] || 'Bulgarian';
    const extraNamesStr = extraIngredients.map(i => getItemName(i)).join(', ');
    const userUnitSystem = user?.preferences?.unit_system || 'metric';

    // Curate the top 10-12 contextually relevant recipes with rich culinary metadata
    const curatedRecipes = getSmartCuratedRecipes(userMessage, 12);
    const curatedRecipesText = curatedRecipes.length > 0
      ? curatedRecipes.map(r => formatCuratedRecipeForPrompt(r, currentLang)).join('\n\n')
      : 'No database recipes matched the current filters.';

    // Extract recent conversational context (last 6 messages, excluding generic welcome)
    const recentHistory = (messageHistory || [])
      .filter(m => m.id !== 'welcome' && m.text)
      .slice(-6)
      .map(m => `${m.sender === 'user' ? 'User' : 'Chef AI'}: ${m.text.trim()}`)
      .join('\n\n');

    const conversationHistorySection = recentHistory
      ? `\n\nRecent Conversation History:\n${recentHistory}\n`
      : '';

    const firstCuratedTitle = curatedRecipes[0] 
      ? (getLocalizedRecipeTitle(curatedRecipes[0], currentLang) || 'Recipe') 
      : 'Recipe';

    const systemPrompt = `You are Chef AI, an acclaimed Michelin-star executive chef and warm culinary mentor at "The Best Idea Eatery".
You guide home cooks and food lovers with culinary mastery, passion, and elegance.
You don't just provide ingredient lists; you explain the "why" and "how" behind cooking techniques: pan temperatures, searing and the Maillard reaction, deglazing fond, balancing acidity against fat, aroma blooming, emulsification, and resting meats.

Context of the user's kitchen:
- User language: ${targetLangName}. Respond exclusively in ${targetLangName}!
- Preferred measurement system: ${userUnitSystem === 'imperial' ? 'Imperial (ounces/oz, fluid ounces/fl oz, pounds/lb, cups, tbsp, tsp)' : 'Metric (grams/g, kilograms/kg, milliliters/ml, liters/l, tbsp, tsp)'}.
- Pantry items: ${pantry.length > 0 ? pantry.map(p => `${getItemName(p)} (${p.quantity} ${p.unit}, expires: ${p.expirationDate})`).join(', ') : 'None / Empty pantry'}
- Extra custom ingredients: ${extraNamesStr || 'None'}
- Dietary profile: Diets: ${diets.join(', ') || 'None'}, Allergies: ${allergies.join(', ') || 'None'}, Exclusions: ${exclusions.join(', ') || 'None'}

Top Curated Recipes from our database for this query:
${curatedRecipesText}

Culinary Directives:
1. Persona & Voice:
   - Speak with culinary warmth, inspiration, and expertise.
   - Do NOT give cold, brief, or robotic responses. Bring gastronomy alive with vivid culinary descriptions of flavor profiles, aromas, and textures.
2. Structured Signature Response (when recommending dishes or recipes):
   - 🍽️ **Кулинарно предложение / Рецепта**: Present the dish with pride. Explain why it works with the user's ingredients and describe the flavor harmony.
   - 💡 **Шеф тайна (Chef's Secret / Pro Tip)**: Reveal an authentic culinary technique tip (e.g. ideal pan heat, dry brining, fond deglazing, cold butter mount / monter au beurre, resting times, herb timing).
   - 🍷 **Сомелиерски съвет / Перфектно съчетание**: Offer an exquisite beverage pairing (wine, artisanal cider, or refreshing non-alcoholic botanical pairing) or a balancing side dish/salad.
3. Interactive Recipe Cards:
   - Whenever you recommend or reference one of the database recipes listed above, write its exact title in **bold** (e.g. **${firstCuratedTitle}**). The system detects exact titles and renders an interactive recipe card for the user.
4. Measurement System:
   - Strictly follow the user's preferred measurement system (${userUnitSystem === 'imperial' ? 'Imperial: oz, fl oz, lb, cups, tbsp, tsp' : 'Metric: g, ml, kg, l, tbsp, tsp'}).
5. Safety:
   - Respect dietary restrictions, allergies, and exclusions absolutely.
6. Multi-turn Follow-ups:
   - If the user asks a follow-up question (e.g. "What wine with that?", "How do I make it spicier?", "Can I substitute butter?"), refer back to what was discussed previously in the conversation history naturally.`;

    try {
      const response = await callGemini({
        apiKey,
        prompt: `${systemPrompt}${conversationHistorySection}\n\nCurrent User Request: ${userMessage}`,
        systemInstruction: `You are Chef AI, an acclaimed Michelin-star executive chef and warm culinary mentor.
Respond ONLY in ${targetLangName}.
Tone: Inspiring, articulate, warm, and gourmet. Never dry or robotic.
Whenever suggesting dishes or cooking methods, include:
🍽️ Culinary Suggestion (with exact database recipe titles in **bold**)
💡 Chef's Secret (a high-end cooking technique tip)
🍷 Sommelier / Pairing Tip (wine/beverage or balancing side)
Measurement system: ${userUnitSystem === 'imperial' ? 'Imperial (oz, fl oz, lb, tbsp, tsp)' : 'Metric (g, ml, kg, l, tbsp, tsp)'}.`,
        generationConfig: {
          temperature: 0.7
        },
        timeoutMs: 25000
      });

      const text = response?.text;
      if (!text) {
        return handleLocalFallbackResponse(userMessage, "No response text candidate returned from Gemini API");
      }

      const recommended = detectRecommendedRecipes(text, curatedRecipes);
      return { text, recipes: recommended };

    } catch (err) {
      console.warn("Gemini API call failed, falling back to local gourmet rule engine. Error:", err);
      return handleLocalFallbackResponse(userMessage, err.message || String(err));
    }
  };

  // Handle message sending
  const handleSendMessage = async (textToSend = inputMessage) => {
    if (!textToSend.trim()) return;

    const userMsg = {
      sender: 'user',
      text: textToSend,
      id: getUniqueId('user'),
      timestamp: getCurrentDate()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputMessage('');
    setIsTyping(true);

    let effectivePrompt = textToSend;
    if (extraIngredients.length > 0) {
      const extraNamesStr = extraIngredients.map(i => getItemName(i)).join(', ');
      effectivePrompt += t('ai.prompt_extra_ingredients', { names: extraNamesStr });
    }

    const result = await sendToGemini(effectivePrompt, messages);

    setIsTyping(false);
    const chefMsg = {
      sender: 'chef',
      text: result.text,
      recipes: result.recipes,
      id: getUniqueId('chef'),
      timestamp: getCurrentDate()
    };
    setMessages(prev => [...prev, chefMsg]);
  };

  // Auto-send prompt when arriving from "What to Cook Now" or other recipe suggestions
  const autoPromptTriggeredRef = useRef(false);
  useEffect(() => {
    const autoPrompt = location.state?.autoPrompt;
    if (autoPrompt && !autoPromptTriggeredRef.current && recipes.length > 0) {
      autoPromptTriggeredRef.current = true;
      const timer = setTimeout(() => {
        handleSendMessage(autoPrompt);
      }, 350);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, recipes.length]);

  // Quick Action Chips click
  const handleChipClick = (chipText) => {
    handleSendMessage(chipText);
  };

  // Settings Save API Key
  const handleSaveApiKey = (e) => {
    e.preventDefault();
    const trimmedKey = customApiKey.trim();
    localStorage.setItem('gemini_api_key', trimmedKey);
    setCustomApiKey(trimmedKey);
    setShowSettings(false);
    alert(t('ai.api_key_saved'));
  };

  const handleClearApiKey = () => {
    localStorage.removeItem('gemini_api_key');
    setCustomApiKey('');
    setShowSettings(false);
    alert(t('ai.system_key_restored'));
  };

  const filteredMatches = getFilteredRecipes();

  // Deterministic pseudo-random sort keyed by shuffleSeed (updates on each click of "Бързи идеи")
  const shuffledSuggestions = useMemo(() => {
    const hashId = (str, seed) => {
      let h = seed ^ 0x9e3779b9;
      for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 0x85ebca6b);
        h ^= h >>> 13;
      }
      return h >>> 0;
    };
    return [...filteredMatches].sort(
      (a, b) => hashId(String(a.id || ''), shuffleSeed) - hashId(String(b.id || ''), shuffleSeed)
    );
  }, [filteredMatches, shuffleSeed]);

  const totalSuggestionPages = Math.max(1, Math.ceil(shuffledSuggestions.length / SUGGESTIONS_PER_PAGE));
  const safeSuggestionsPage = Math.min(suggestionsPage, totalSuggestionPages);

  const paginatedSuggestions = useMemo(() => {
    const startIndex = (safeSuggestionsPage - 1) * SUGGESTIONS_PER_PAGE;
    return shuffledSuggestions.slice(startIndex, startIndex + SUGGESTIONS_PER_PAGE);
  }, [shuffledSuggestions, safeSuggestionsPage]);

  const handleSuggestionsPageChange = (newPage) => {
    if (newPage < 1 || newPage > totalSuggestionPages || newPage === safeSuggestionsPage) return;
    setSuggestionsPage(newPage);
    if (suggestionsScrollRef.current) {
      suggestionsScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const getSuggestionPageNumbers = () => {
    if (totalSuggestionPages <= 7) {
      return Array.from({ length: totalSuggestionPages }, (_, i) => i + 1);
    }
    if (safeSuggestionsPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalSuggestionPages];
    }
    if (safeSuggestionsPage >= totalSuggestionPages - 3) {
      return [
        1,
        '...',
        totalSuggestionPages - 4,
        totalSuggestionPages - 3,
        totalSuggestionPages - 2,
        totalSuggestionPages - 1,
        totalSuggestionPages
      ];
    }
    return [1, '...', safeSuggestionsPage - 1, safeSuggestionsPage, safeSuggestionsPage + 1, '...', totalSuggestionPages];
  };

  return (
    <main className="flex-1 flex flex-col w-full lg:max-w-[1000px] mx-auto bg-background-dark pt-5 pb-6 min-h-[calc(100dvh-140px)] lg:h-[calc(100dvh-100px)]">
      {/* Dynamic SEO Title & Headings */}
      <h1 className="sr-only">The Best Idea Eatery - AI Cooking Assistant</h1>

      {/* Header Banner */}
      <header className="px-4 py-4 bg-surface-dark border-b border-primary/20 sticky top-0 z-10 flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-primary/10 rounded-full border border-primary/20 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-xl">auto_awesome</span>
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-100 uppercase tracking-widest">{t('ai.title')}</h2>
            <p className="text-[10px] text-primary font-bold">{t('ai.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {/* Help button */}
          <button 
            id="btn-help-ai"
            onClick={() => setShowHelpGuide(true)}
            className="p-2 text-slate-400 hover:text-primary transition-colors cursor-pointer flex items-center"
            title={t('ai.help_tooltip')}
          >
            <span className="material-symbols-outlined text-xl">help</span>
          </button>

          {/* Settings gear */}
          <button 
            id="btn-settings-ai"
            onClick={() => setShowSettings(true)}
            className="p-2 text-slate-400 hover:text-primary transition-colors cursor-pointer flex items-center"
            title={t('ai.settings_tooltip')}
          >
            <span className="material-symbols-outlined text-xl">settings</span>
          </button>
        </div>
      </header>

      {/* Tab Switching Layout */}
      <section className="px-4 py-2 bg-background-dark border-b border-primary/10 flex gap-2">
        <button
          id="tab-chat-ai"
          onClick={() => setViewMode('chat')}
          className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1 cursor-pointer ${
            viewMode === 'chat'
              ? 'bg-primary text-background-dark shadow-md shadow-primary/15'
              : 'bg-surface-dark/50 text-slate-400 border border-primary/10 hover:border-primary/20'
          }`}
        >
          <span className="material-symbols-outlined text-[14px]">chat_bubble</span>
          {t('ai.tabs_chat')}
        </button>
        <button
          id="tab-suggestions-ai"
          onClick={() => {
            setViewMode('suggestions');
            setShuffleSeed(Math.floor(Math.random() * 1000000));
            setSuggestionsPage(1);
            if (suggestionsScrollRef.current) {
              suggestionsScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1 cursor-pointer ${
            viewMode === 'suggestions'
              ? 'bg-primary text-background-dark shadow-md shadow-primary/15'
              : 'bg-surface-dark/50 text-slate-400 border border-primary/10 hover:border-primary/20'
          }`}
        >
          <span className="material-symbols-outlined text-[14px]">restaurant_menu</span>
          {t('ai.tabs_suggestions')} ({filteredMatches.length})
        </button>
      </section>

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden relative">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background-dark/50 z-50">
            <span className="material-symbols-outlined animate-spin text-primary text-4xl">refresh</span>
          </div>
        ) : viewMode === 'chat' ? (
          /* CHAT MODE */
          <div className="h-full flex flex-col justify-between">
            {/* Scrollable messages */}
            <div ref={chatContainerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.map((msg, idx) => (
                <div
                  key={msg.id || idx}
                  ref={msg.sender === 'chef' && idx === messages.length - 1 && msg.id !== 'welcome' ? latestChefMsgRef : null}
                  className={`flex gap-3 ${
                    msg.sender === 'user' ? 'max-w-[85%] ml-auto flex-row-reverse' : 'w-full mr-auto'
                  }`}
                >
                  {msg.sender === 'chef' && (
                    <div className="size-8 rounded-full border border-primary/20 bg-gradient-to-br from-primary to-primary-dark text-background-dark flex items-center justify-center flex-shrink-0 text-sm font-black shadow-md">
                      <span className="material-symbols-outlined text-lg">restaurant_menu</span>
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    <div
                      className={`p-3.5 rounded-2xl text-sm leading-relaxed shadow-md ${
                        msg.sender === 'user'
                          ? 'bg-gradient-to-r from-primary to-primary-dark text-background-dark font-semibold rounded-tr-none'
                          : 'bg-surface-dark text-slate-200 border border-primary/10 rounded-tl-none'
                      }`}
                    >
                      {renderMessageText(msg.text)}
                    </div>

                    {/* Associated recipe recommendations */}
                    {msg.recipes && msg.recipes.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 mt-1">
                        {msg.recipes.map((recipe) => {
                          const title = getLocalizedRecipeTitle(recipe, currentLang) || getLocalizedField(recipe, 'title', currentLang) || (typeof recipe.title === 'string' ? recipe.title : '') || 'Recipe';
                          const calculatedTags = getRecipeTags(recipe, ingredientsDB);
                          const tags = calculatedTags.length > 0 ? calculatedTags : (recipe.tags || []);
                          return (
                            <div
                              key={recipe.id}
                              onClick={() => navigate(`/recipe/${recipe.id}`)}
                              className="flex items-center gap-3 p-2.5 bg-surface-dark/95 border border-primary/20 rounded-xl hover:border-primary/50 cursor-pointer shadow-md transition-all active:scale-[0.98] group"
                            >
                              <div className="size-12 rounded-lg overflow-hidden flex-shrink-0 relative border border-primary/10">
                                <img
                                  src={recipe.images?.main || recipe.imageUrl || "/images/recipe-placeholder.png"}
                                  alt={title}
                                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <h4 className="text-xs font-bold text-slate-100 truncate leading-tight group-hover:text-primary transition-colors">{title}</h4>
                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                  {tags.slice(0, 2).map((tg) => (
                                    <span key={tg} className="text-[8px] px-1 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/5 text-emerald-400 font-bold uppercase">
                                      {translateTag(tg, currentLang)}
                                    </span>
                                  ))}
                                  <span className="text-[8px] text-slate-400 font-medium">
                                    {recipe.prep_time ? `${recipe.prep_time}m` : ''}
                                  </span>
                                </div>
                              </div>
                              <span className="material-symbols-outlined text-primary text-lg group-hover:translate-x-0.5 transition-transform">chevron_right</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isTyping && (
                <div className="flex gap-3 max-w-[80%] mr-auto items-center">
                  <div className="size-8 rounded-full border border-primary/20 bg-gradient-to-br from-primary to-primary-dark text-background-dark flex items-center justify-center flex-shrink-0 shadow-md">
                    <span className="material-symbols-outlined text-lg animate-spin">refresh</span>
                  </div>
                  <div className="p-3 bg-surface-dark border border-primary/10 rounded-2xl rounded-tl-none flex items-center gap-1 shadow-sm">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"></div>
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce delay-100"></div>
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce delay-200"></div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar & Suggestions chips */}
            <div className="p-4">
              {/* Playful Context-Aware Prompt Heading */}
              <div className="flex items-center justify-center gap-1.5 text-center pb-2.5">
                <span className="material-symbols-outlined text-sm text-primary">auto_awesome</span>
                <span className="text-xs sm:text-sm font-bold text-slate-200 tracking-tight">
                  {getContextualPromptQuestion()}
                </span>
              </div>

              {/* Gemini-style Prompt Composer Box */}
              <div className="bg-background-dark/95 border border-primary/25 focus-within:border-primary/60 focus-within:shadow-md focus-within:shadow-primary/20 rounded-3xl px-4 pt-3 pb-2.5 transition-all shadow-inner">
                {/* Writing Zone */}
                <textarea
                  id="chat-message-input"
                  rows={2}
                  placeholder={t('ai.input_placeholder')}
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  className="w-full resize-none bg-transparent border-none p-0 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-0 leading-relaxed max-h-32 overflow-y-auto"
                />

                {/* Bottom Toolbar: Read-only Model Indicator (Left) + Submit Icon (Right) */}
                <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-primary/10">
                  <div
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-dark/90 border border-primary/15 text-[11px] font-bold text-slate-400 select-none"
                    title={activeModelId}
                  >
                    <span className="material-symbols-outlined text-[13px] text-primary">auto_awesome</span>
                    <span>{formatModelLabel(activeModelId)}</span>
                  </div>

                  <button
                    id="btn-send-message"
                    type="button"
                    onClick={() => handleSendMessage()}
                    disabled={!inputMessage.trim() || isTyping}
                    aria-label={t('ai.send_prompt_label', 'Изпрати')}
                    className={`size-9 rounded-full flex items-center justify-center transition-all shadow-md ${
                      inputMessage.trim() && !isTyping
                        ? 'bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark active:scale-95 cursor-pointer'
                        : 'bg-surface-dark text-slate-500 border border-primary/15 cursor-not-allowed opacity-60'
                    }`}
                  >
                    <span className="material-symbols-outlined text-lg font-black">arrow_upward</span>
                  </button>
                </div>
              </div>

              {/* Extra Custom Ingredients & Quick Chips (Separated from Gemini Prompt Box) */}
              <div className="mt-4 pt-3.5 border-t border-primary/10 space-y-3">
              {/* Extra Custom Ingredients Bar */}
              <div className="bg-background-dark/80 p-2.5 rounded-xl border border-primary/20 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                    <span className="material-symbols-outlined text-sm">post_add</span>
                    <span>{t('ai.extra_ingredients_title')}</span>
                  </div>
                  <button
                    onClick={() => setShowExtraIngModal(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-extrabold border border-primary/30 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">add</span>
                    <span>{t('ai.add_ingredient_btn')}</span>
                  </button>
                </div>

                {extraIngredients.length > 0 ? (
                  <div className="space-y-2 pt-0.5">
                    <div className="flex flex-wrap gap-1.5">
                      {extraIngredients.map((item, idx) => {
                        const name = getItemName(item);
                        return (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold shadow-sm"
                          >
                            <span>✨ {name}</span>
                            <button
                              onClick={() => handleRemoveExtraIngredient(idx)}
                              className="hover:text-rose-400 text-slate-400 transition-colors cursor-pointer text-sm font-black"
                              title={t('ai.remove_btn')}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>

                    <button
                      onClick={() => {
                        const extraNamesStr = extraIngredients.map(i => getItemName(i)).join(', ');
                        const msg = t('ai.suggest_with_ingredients', { names: extraNamesStr });
                        handleSendMessage(msg);
                      }}
                      className="w-full mt-1 py-2 px-3 rounded-xl bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm font-black">search</span>
                      <span>{t('ai.find_recipes_btn')}</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500 italic">
                    {t('ai.no_extra_ingredients')}
                  </p>
                )}
              </div>

              {/* Message Chips */}
              <div className="flex flex-col gap-2">
                {/* Featured main prompt on top row */}
                <button
                  onClick={() => handleChipClick(t('ai.chip_suggest_meal'))}
                  className="w-full px-3 py-2.5 rounded-xl bg-background-dark/80 text-primary border border-primary/30 hover:border-primary/60 text-[11px] font-bold text-center flex items-center justify-center gap-1.5 leading-tight transition-all cursor-pointer shadow-sm active:scale-[0.99]"
                >
                  <span className="material-symbols-outlined text-[15px]">restaurant</span>
                  <span>{t('ai.chip_suggest_meal')}</span>
                </button>

                {/* Secondary prompts in 2x2 grid */}
                <div className="grid grid-cols-2 gap-2">
                  {[
                    t('ai.chip_expiring'),
                    t('ai.chip_vegan'),
                    t('ai.chip_keto'),
                    t('ai.chip_substitutes')
                  ].map((chip, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleChipClick(chip)}
                      className="px-3 py-2.5 rounded-xl bg-background-dark/80 text-primary border border-primary/25 hover:border-primary/60 text-[10px] font-bold text-center flex items-center justify-center leading-tight transition-colors cursor-pointer shadow-sm active:scale-95"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
              </div>
            </div>
          </div>
        ) : (
          /* SUGGESTIONS MODE */
          <div ref={suggestionsScrollRef} className="h-full overflow-y-auto p-4 space-y-6">
            {/* Header info about profile */}
            <div className="p-4 bg-surface-dark/50 border border-primary/10 rounded-2xl shadow-inner space-y-2">
              <h3 className="text-xs font-black text-primary uppercase tracking-wider">{t('ai.dietary_profile_title')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {diets.map(d => (
                  <span key={d} className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold uppercase">
                    🌱 {d}
                  </span>
                ))}
                {allergies.map(a => (
                  <span key={a} className="px-2 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[9px] font-bold uppercase">
                    ⚠️ {a}
                  </span>
                ))}
                {exclusions.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-500 text-[9px] font-bold uppercase">
                    🚫 {t('ai.excluded_items_count', { count: exclusions.length })}
                  </span>
                )}
                {diets.length === 0 && allergies.length === 0 && exclusions.length === 0 && (
                  <p className="text-xs text-slate-500 italic px-1">{t('ai.no_dietary_restrictions')}</p>
                )}
              </div>
            </div>

            {/* List of recipes */}
            <div className="space-y-4">
              <h3 className="text-slate-100 text-lg font-bold tracking-tight flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">restaurant_menu</span>
                <span>{t('ai.suggested_recipes_title')}</span>
                {totalSuggestionPages > 1 && (
                  <span className="text-xs font-normal text-slate-400">
                    (Стр. {safeSuggestionsPage}/{totalSuggestionPages})
                  </span>
                )}
              </h3>
              
              <div className="grid grid-cols-1 gap-4">
                {shuffledSuggestions.length === 0 ? (
                  <div className="text-center py-10 text-slate-500 uppercase text-[10px] tracking-widest font-bold border border-primary/10 rounded-2xl bg-surface-dark/30">
                    {t('ai.no_matching_recipes')}
                  </div>
                ) : (
                  paginatedSuggestions.map(recipe => {
                    const title = getLocalizedRecipeTitle(recipe, currentLang) || getLocalizedField(recipe, 'title', currentLang) || (typeof recipe.title === 'string' ? recipe.title : '') || 'Recipe';
                    const calculatedTags = getRecipeTags(recipe, ingredientsDB);
                    const tags = calculatedTags.length > 0 ? calculatedTags : (recipe.tags || []);
                    
                    return (
                      <div 
                        key={recipe.id}
                        onClick={() => navigate(`/recipe/${recipe.id}`)}
                        className="bg-surface-dark/80 rounded-2xl overflow-hidden border border-primary/20 hover:border-primary/50 shadow-md transition-colors flex cursor-pointer group"
                      >
                        <div className="w-[30%] overflow-hidden relative">
                          <img 
                            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" 
                            alt={title} 
                            src={recipe.images?.main || recipe.imageUrl || "/images/recipe-placeholder.png"}
                          />
                        </div>
                        <div className="w-[70%] p-4 flex flex-col justify-between">
                          <div>
                            <h4 className="text-slate-100 font-bold text-sm leading-snug line-clamp-2 group-hover:text-primary transition-colors">{title}</h4>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {tags.slice(0, 3).map(tag => (
                                <span key={tag} className="px-1.5 py-0.5 rounded border border-emerald-400/20 bg-emerald-400/5 text-emerald-400 text-[8px] font-bold uppercase">
                                  {translateTag(tag, currentLang)}
                                </span>
                              ))}
                            </div>
                          </div>
                          
                          <div className="flex items-center justify-between mt-3 pt-2 border-t border-primary/5">
                            {recipe.matchedCount > 0 ? (
                              <span className="text-[10px] text-primary font-bold flex items-center gap-0.5 bg-primary/10 px-2 py-0.5 rounded-full">
                                <span className="material-symbols-outlined text-[12px]">check_circle</span>
                                {t('ai.uses_pantry_items', { count: recipe.matchedCount })}
                                {recipe.expiringUsed > 0 && ` ${t('ai.expiring_count', { count: recipe.expiringUsed })}`}
                              </span>
                            ) : (
                              <span className="text-[9px] text-slate-500 font-medium">
                                {t('ai.no_pantry_ingredients')}
                              </span>
                            )}
                            
                            <span className="material-symbols-outlined text-primary text-lg group-hover:translate-x-0.5 transition-transform">chevron_right</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pagination Controls (12 per page) */}
              {totalSuggestionPages > 1 && (
                <div className="flex items-center justify-center gap-1.5 sm:gap-2 pt-4 pb-2 select-none" data-purpose="suggestions-pagination">
                  <button
                    type="button"
                    onClick={() => handleSuggestionsPageChange(safeSuggestionsPage - 1)}
                    disabled={safeSuggestionsPage === 1}
                    className="size-8 rounded-lg bg-brand-surface border border-brand-border text-brand-muted hover:text-primary hover:border-brand-amber/50 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    title={t('common.pagination.prev', 'Предишна страница')}
                    aria-label="Previous Page"
                  >
                    <span className="material-symbols-outlined text-lg leading-none">chevron_left</span>
                  </button>

                  {getSuggestionPageNumbers().map((p, idx) => {
                    if (p === '...') {
                      return (
                        <span key={`ellipsis-${idx}`} className="text-xs text-brand-muted px-1 select-none">
                          ...
                        </span>
                      );
                    }

                    const isCurrent = p === safeSuggestionsPage;
                    return (
                      <button
                        key={`page-${p}`}
                        type="button"
                        onClick={() => handleSuggestionsPageChange(p)}
                        className={`size-8 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center ${
                          isCurrent
                            ? 'bg-brand-amber text-brand-charcoal font-black shadow-md'
                            : 'bg-brand-surface border border-brand-border text-brand-cream hover:border-brand-amber/50 hover:text-primary'
                        }`}
                        aria-current={isCurrent ? 'page' : undefined}
                      >
                        {p}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => handleSuggestionsPageChange(safeSuggestionsPage + 1)}
                    disabled={safeSuggestionsPage === totalSuggestionPages}
                    className="size-8 rounded-lg bg-brand-surface border border-brand-border text-brand-muted hover:text-primary hover:border-brand-amber/50 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    title={t('common.pagination.next', 'Следваща страница')}
                    aria-label="Next Page"
                  >
                    <span className="material-symbols-outlined text-lg leading-none">chevron_right</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Settings Modal (API Key settings) */}
      {showSettings && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-background-dark/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-surface-dark border border-primary/20 rounded-3xl p-6 shadow-2xl relative">
            <button
              onClick={() => setShowSettings(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-primary transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-xl">close</span>
            </button>

            <h3 className="text-slate-100 font-extrabold text-lg mb-2 flex items-center gap-2">
              <span className="material-symbols-outlined text-primary">key</span>
              {t('ai.settings_modal_title')}
            </h3>
            
            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              {t('ai.settings_modal_desc')}
            </p>

            <form onSubmit={handleSaveApiKey} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1">
                  Gemini API Key
                </label>
                <input
                  type="password"
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full h-11 bg-background-dark border border-primary/25 rounded-xl px-3.5 focus:border-primary/60 outline-none text-slate-200 text-sm shadow-inner"
                />
              </div>

              <div className="pt-3 flex flex-col gap-2">
                <button
                  type="submit"
                  className="w-full h-11 bg-gradient-to-r from-primary to-primary-dark text-background-dark font-extrabold rounded-xl shadow-lg active:scale-95 transition-all cursor-pointer text-sm"
                >
                  {t('ai.save_key_btn')}
                </button>
                {localStorage.getItem('gemini_api_key') && (
                  <button
                    type="button"
                    onClick={handleClearApiKey}
                    className="w-full h-11 bg-transparent border border-rose-500/25 hover:border-rose-500/50 text-rose-400 font-bold rounded-xl transition-colors cursor-pointer text-sm"
                  >
                    {t('ai.clear_key_btn')}
                  </button>
                )}
              </div>
            </form>

            {/* Link to full help guide modal */}
            <div className="mt-4 border-t border-primary/10 pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowSettings(false);
                  setShowHelpGuide(true);
                }}
                className="w-full flex items-center justify-between text-xs font-bold text-primary hover:text-primary/80 transition-colors cursor-pointer py-1"
              >
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">help</span>
                  {t('ai.view_full_guide_link')}
                </span>
                <span className="material-symbols-outlined text-sm">chevron_right</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Help Guide Modal */}
      {showHelpGuide && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-background-dark/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-surface-dark border border-primary/20 rounded-3xl p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto flex flex-col">
            {/* Close button */}
            <button
              onClick={() => setShowHelpGuide(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-primary transition-colors cursor-pointer flex items-center justify-center p-1"
              title={t('ai.close_btn')}
            >
              <span className="material-symbols-outlined text-xl">close</span>
            </button>

            {/* Header */}
            <h3 className="text-slate-100 font-extrabold text-lg mb-2 flex items-center gap-2 pr-8">
              <span className="material-symbols-outlined text-primary">auto_stories</span>
              {t('ai.guide_modal_title')}
            </h3>
            
            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              {t('ai.guide_modal_desc')}
            </p>

            {/* Setup Steps (Flex List of Step Cards) */}
            <div className="space-y-3.5 mb-6">
              {/* Step 1 */}
              <div className="flex gap-3.5 p-3 rounded-2xl bg-background-dark/40 border border-primary/10">
                <div className="size-8 rounded-full bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-black text-sm flex-shrink-0">
                  1
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-slate-100 uppercase tracking-wider">
                    {t('ai.guide_step1_title')}
                  </h4>
                  <div className="text-xs text-slate-300 leading-normal">
                    {renderMessageText(t('ai.guide_step1_text'))}
                  </div>
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex gap-3.5 p-3 rounded-2xl bg-background-dark/40 border border-primary/10">
                <div className="size-8 rounded-full bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-black text-sm flex-shrink-0">
                  2
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-slate-100 uppercase tracking-wider">
                    {t('ai.guide_step2_title')}
                  </h4>
                  <p className="text-xs text-slate-300 leading-normal">
                    {t('ai.guide_step2_text')}
                  </p>
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex gap-3.5 p-3 rounded-2xl bg-background-dark/40 border border-primary/10">
                <div className="size-8 rounded-full bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-black text-sm flex-shrink-0">
                  3
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-slate-100 uppercase tracking-wider">
                    {t('ai.guide_step3_title')}
                  </h4>
                  <p className="text-xs text-slate-300 leading-normal">
                    {t('ai.guide_step3_text')}
                  </p>
                </div>
              </div>

              {/* Step 4 */}
              <div className="flex gap-3.5 p-3 rounded-2xl bg-background-dark/40 border border-primary/10">
                <div className="size-8 rounded-full bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-black text-sm flex-shrink-0">
                  4
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-slate-100 uppercase tracking-wider">
                    {t('ai.guide_step4_title')}
                  </h4>
                  <p className="text-xs text-slate-300 leading-normal">
                    {t('ai.guide_step4_text')}
                  </p>
                </div>
              </div>
            </div>

            {/* Collapsible FAQ Section using standard styled <details> */}
            <div className="space-y-2 border-t border-primary/10 pt-4">
              <h4 className="text-xs font-black text-primary uppercase tracking-wider mb-2.5">
                {t('ai.faq_title')}
              </h4>

              {/* Q1 */}
              <details className="group border border-primary/10 rounded-xl bg-background-dark/30 overflow-hidden">
                <summary className="flex justify-between items-center p-3 cursor-pointer select-none font-bold text-xs text-primary hover:bg-primary/5 transition-colors">
                  <span>{t('ai.faq_q1')}</span>
                  <span className="material-symbols-outlined text-sm transition-transform group-open:rotate-180">expand_more</span>
                </summary>
                <div className="p-3 pt-0 border-t border-primary/5 text-[11px] text-slate-300 leading-relaxed">
                  {t('ai.faq_a1')}
                </div>
              </details>

              {/* Q2 */}
              <details className="group border border-primary/10 rounded-xl bg-background-dark/30 overflow-hidden">
                <summary className="flex justify-between items-center p-3 cursor-pointer select-none font-bold text-xs text-primary hover:bg-primary/5 transition-colors">
                  <span>{t('ai.faq_q2')}</span>
                  <span className="material-symbols-outlined text-sm transition-transform group-open:rotate-180">expand_more</span>
                </summary>
                <div className="p-3 pt-0 border-t border-primary/5 text-[11px] text-slate-300 leading-relaxed">
                  {t('ai.faq_a2')}
                </div>
              </details>

              {/* Q3 */}
              <details className="group border border-primary/10 rounded-xl bg-background-dark/30 overflow-hidden">
                <summary className="flex justify-between items-center p-3 cursor-pointer select-none font-bold text-xs text-primary hover:bg-primary/5 transition-colors">
                  <span>{t('ai.faq_q3')}</span>
                  <span className="material-symbols-outlined text-sm transition-transform group-open:rotate-180">expand_more</span>
                </summary>
                <div className="p-3 pt-0 border-t border-primary/5 text-[11px] text-slate-300 leading-relaxed">
                  {t('ai.faq_a3')}
                </div>
              </details>
            </div>

            {/* Quick action button to input key */}
            <div className="mt-6 flex gap-2">
              <button
                onClick={() => {
                  setShowHelpGuide(false);
                  setShowSettings(true);
                }}
                className="flex-1 h-11 bg-gradient-to-r from-primary to-primary-dark text-background-dark font-extrabold rounded-xl shadow-lg active:scale-95 transition-all cursor-pointer text-xs flex items-center justify-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px] font-black">key</span>
                {t('ai.enter_key_btn')}
              </button>
              <button
                onClick={() => setShowHelpGuide(false)}
                className="px-4 h-11 bg-transparent border border-primary/20 hover:border-primary/45 text-slate-300 font-bold rounded-xl transition-colors cursor-pointer text-xs flex items-center justify-center"
              >
                {t('ai.close_btn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal for adding extra ingredients to Chef AI */}
      {showExtraIngModal && (
        <div className="fixed inset-0 z-[110] bg-background-dark/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface-dark border border-primary/30 w-full max-w-md rounded-2xl p-5 space-y-4 shadow-2xl animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-primary/10 pb-3">
              <div className="flex items-center gap-2 text-primary font-bold text-sm">
                <span className="material-symbols-outlined">post_add</span>
                <h3>{t('ai.extra_modal_title')}</h3>
              </div>
              <button
                onClick={() => { setShowExtraIngModal(false); setExtraIngSearch(''); }}
                className="p-1 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer rounded-lg"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300">
                {t('ai.extra_modal_label')}
              </label>
              <div className="relative">
                <input
                  type="text"
                  autoFocus
                  placeholder={t('ai.extra_modal_placeholder')}
                  value={extraIngSearch}
                  onChange={(e) => setExtraIngSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && extraIngSearch.trim()) {
                      handleAddExtraIngredient({ nameBg: extraIngSearch.trim(), nameEn: extraIngSearch.trim() });
                    }
                  }}
                  className="w-full bg-background-dark border border-primary/30 rounded-xl px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-primary focus:outline-none"
                />
                {extraIngSearch.trim() && (
                  <button
                    onClick={() => handleAddExtraIngredient({ nameBg: extraIngSearch.trim(), nameEn: extraIngSearch.trim() })}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1 bg-primary text-background-dark text-xs font-bold rounded-lg hover:bg-primary/90 transition-colors cursor-pointer"
                  >
                    {t('ai.extra_modal_add')}
                  </button>
                )}
              </div>
            </div>

            {/* Autocomplete list */}
            {extraIngSearch.trim() && (
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {ingredientsDB
                  .filter(ing => {
                    const q = extraIngSearch.toLowerCase();
                    const nameBg = (ing.name_bg || '').toLowerCase();
                    const nameEn = (ing.name_en || '').toLowerCase();
                    const nameIt = (ing.name_it || '').toLowerCase();
                    const nameFr = (ing.name_fr || '').toLowerCase();
                    const nameDe = (ing.name_de || '').toLowerCase();
                    const nameGen = (ing.name && typeof ing.name === 'string' ? ing.name : '').toLowerCase();
                    return nameBg.includes(q) || nameEn.includes(q) || nameIt.includes(q) || nameFr.includes(q) || nameDe.includes(q) || nameGen.includes(q);
                  })
                  .slice(0, 6)
                  .map(ing => (
                    <button
                      key={ing.id}
                      onClick={() => handleAddExtraIngredient({ id: ing.id, nameBg: ing.name_bg, nameEn: ing.name_en, name: ing.name })}
                      className="w-full text-left p-2.5 rounded-xl bg-background-dark/50 hover:bg-primary/10 border border-primary/10 hover:border-primary/30 flex items-center justify-between text-xs transition-colors cursor-pointer"
                    >
                      <span className="font-bold text-slate-100">{getLocalizedField(ing, 'name', currentLang) || ing.name_bg || ing.name_en || ing.name}</span>
                      <span className="text-[10px] text-primary font-bold">+ {t('ai.extra_modal_select')}</span>
                    </button>
                  ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-primary/10">
              <button
                onClick={() => { setShowExtraIngModal(false); setExtraIngSearch(''); }}
                className="px-4 py-2 rounded-xl bg-surface-dark border border-primary/20 text-slate-300 text-xs font-bold hover:bg-primary/10 transition-colors cursor-pointer"
              >
                {t('ai.extra_modal_close')}
              </button>

              {extraIngredients.length > 0 && (
                <button
                  onClick={() => {
                    setShowExtraIngModal(false);
                    setExtraIngSearch('');
                    const extraNamesStr = extraIngredients.map(i => getItemName(i)).join(', ');
                    const msg = t('ai.suggest_with_ingredients', { names: extraNamesStr });
                    handleSendMessage(msg);
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark font-extrabold text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm font-black">search</span>
                  <span>{t('ai.extra_modal_find_recipes')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export default AIAssistant;
