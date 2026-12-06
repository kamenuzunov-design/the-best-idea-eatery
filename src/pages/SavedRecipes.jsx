import React, { useState, useEffect } from 'react';
import { useAppContext } from '../context/AppContext';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { doc, onSnapshot, getDoc, updateDoc, arrayRemove, collection, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useNavigate } from 'react-router-dom';
import { getLocalizedCuisine } from '../data/cuisines';
import { translateTag, getRecipeTags } from '../lib/recipeMetaUtils';
import { calculateEstimatedPrice } from '../lib/priceUtils';
import { getLocalizedField } from '../lib/localeUtils';
import { getRecipeImageUrl } from '../lib/imageUtils';

const SavedRecipes = () => {
  const { shoppingList = [] } = useAppContext() || {};
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const currentLang = i18n.language || 'bg';

  const [savedRecipes, setSavedRecipes] = useState([]);
  const [ingredientsList, setIngredientsList] = useState([]);
  const [loading, setLoading] = useState(true);

  const uncheckedCount = shoppingList.filter((item) => !item?.checked).length;

  useEffect(() => {
    // Fetch ingredients for price calculation
    getDocs(collection(db, 'ingredients'))
      .then(snap => setIngredientsList(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
      .catch(() => console.warn("Could not fetch ingredients for price calc"));

    if (!user || user.role === 'guest') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
      return;
    }
    
    const unsub = onSnapshot(doc(db, 'users', user.uid), async (userDoc) => {
      if (userDoc.exists()) {
        const uData = userDoc.data();
        const recipeIds = uData.saved_recipes || [];
        
        if (recipeIds.length === 0) {
          setSavedRecipes([]);
          setLoading(false);
          return;
        }

        try {
          // Fetch recipes by ID
          const recipePromises = recipeIds.map(id => getDoc(doc(db, 'recipes', id)));
          const recipeDocs = await Promise.all(recipePromises);
          
          const fetchedRecipes = recipeDocs
            .filter(d => d.exists() && !d.data().is_deleted)
            .map(d => ({ id: d.id, ...d.data() }));
            
          setSavedRecipes(fetchedRecipes);
        } catch (error) {
          console.error("Error fetching saved recipes:", error);
        }
      }
      setLoading(false);
    });

    return () => unsub();
  }, [user]);

  const handleUnsave = async (e, recipeId) => {
    e.stopPropagation();
    if (window.confirm(t('saved.confirm_unsave'))) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          saved_recipes: arrayRemove(recipeId)
        });
      } catch(err) {
        console.error(err);
      }
    }
  };

  return (
    <div className="flex-1 w-full lg:max-w-[1000px] mx-auto px-4 pt-8 pb-8">
      <h2 className="text-xl lg:text-2xl font-extrabold text-slate-100 mb-6 tracking-tight">{t('saved.title')}</h2>
      
      {/* Compact Shopping List Card */}
      <div className="mb-10 tpl-card bg-surface-dark border border-brand-border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="size-12 rounded-xl bg-primary/15 border border-primary/30 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-2xl">shopping_cart</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-slate-100 font-heading truncate">
                {t('saved.shopping_list')}
              </h3>
              {shoppingList.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-primary/15 border border-primary/30 text-primary text-xs font-extrabold">
                  {shoppingList.length}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-brand-muted font-medium mt-0.5">
              {shoppingList.length === 0
                ? t('saved.shopping_card_empty', 'Списъкът за пазаруване е празен.')
                : t('saved.shopping_card_summary', {
                    total: shoppingList.length,
                    remaining: uncheckedCount,
                    defaultValue: '{{total}} продукта ({{remaining}} остават)'
                  })}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/shopping-list')}
          className="tpl-btn w-full sm:w-auto px-5 py-3 bg-primary hover:bg-brand-amberHover text-on-primary font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 shrink-0 cursor-pointer"
        >
          <span className="material-symbols-outlined text-base">shopping_cart_checkout</span>
          <span>{t('saved.open_shopping_list_btn', 'Отвори Списъка за пазаруване')}</span>
        </button>
      </div>

      {/* Saved Recipes Section */}
      <div>
        <h3 className="text-xl font-bold text-slate-100 mb-5 flex items-center gap-2 drop-shadow-sm">
          <span className="material-symbols-outlined text-primary text-2xl">bookmark</span>
          {t('saved.recipes')}
        </h3>
        
        {loading ? (
          <div className="flex justify-center py-10">
            <span className="material-symbols-outlined animate-spin text-4xl text-primary">refresh</span>
          </div>
        ) : savedRecipes.length === 0 ? (
          <div className="bg-surface-dark/50 backdrop-blur-sm border border-dashed border-primary/30 rounded-2xl p-8 flex flex-col items-center justify-center text-center space-y-4 shadow-lg">
            <span className="material-symbols-outlined text-5xl text-primary/40">bookmark_border</span>
            <p className="text-slate-400 text-sm font-medium">{t('saved.empty_recipes')}</p>
            <button
              onClick={() => navigate('/')}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark font-extrabold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg active:scale-95 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm font-black">explore</span>
              <span>{t('saved.discover_recipes')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-5">
              {savedRecipes.map(recipe => {
                const title = getLocalizedField(recipe, 'title', currentLang) || recipe.title_bg || recipe.title_en || '';
                const prepTime = (recipe.prep_time || 0) + (recipe.cook_time || 0);
                const difficultyMap = {
                  easy: t('saved.difficulty.easy', 'Лесно'),
                  medium: t('saved.difficulty.medium', 'Средно'),
                  hard: t('saved.difficulty.hard', 'Трудно')
                };
                const difficulty = difficultyMap[recipe.difficulty] || difficultyMap.medium;
                const imageUrl = getRecipeImageUrl(recipe);
                const cuisineName = getLocalizedCuisine(recipe.cuisine_id || recipe.cuisine_bg, currentLang) || t('saved.global_selection');
                const calculatedTags = getRecipeTags(recipe, ingredientsList);
                const tags = calculatedTags.length > 0 ? calculatedTags : (recipe.tags || []);
                const isLongTitle = typeof title === 'string' && title.trim().length > 20;

                return (
                  <div 
                    key={recipe.id}
                    onClick={() => navigate(`/recipe/${recipe.id}`)}
                    className="bg-surface-dark/90 backdrop-blur-md rounded-2xl overflow-hidden border border-primary/20 shadow-lg hover:border-primary/50 transition-colors flex flex-col group cursor-pointer relative hover:z-10"
                  >
                    <div className="flex h-auto min-h-[10rem]">
                      <div className="w-[35%] overflow-hidden relative bg-brand-surfaceMuted">
                        <img 
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 opacity-80 group-hover:opacity-100" 
                          alt={title} 
                          src={imageUrl}
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = '/images/recipe-placeholder.png';
                          }}
                        />
                      </div>
                      <div className="w-[65%] p-4 flex flex-col justify-between relative">
                        <div>
                          <div className="relative group/title inline-block w-full">
                            <h4 
                              className="text-slate-100 font-bold text-lg leading-tight line-clamp-1 group-hover/title:text-primary transition-colors"
                              aria-label={title}
                            >
                              {title}
                            </h4>
                            {isLongTitle && (
                              <div className="pointer-events-none absolute left-0 top-full mt-1.5 z-30 opacity-0 invisible group-hover/title:opacity-100 group-hover/title:visible transition-all duration-200 w-full">
                                <div className="relative bg-surface-dark/95 backdrop-blur-md text-slate-100 text-xs font-semibold p-2.5 rounded-xl border border-primary/40 shadow-2xl shadow-black/20 dark:shadow-black/80 flex items-start gap-1.5">
                                  <div className="absolute -top-1 left-4 size-2 rotate-45 bg-surface-dark border-t border-l border-primary/40"></div>
                                  <span className="material-symbols-outlined text-primary text-sm shrink-0 mt-0.5">restaurant_menu</span>
                                  <span className="leading-snug break-words text-slate-100 drop-shadow-sm">{title}</span>
                                </div>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-primary to-primary-dark text-background-dark text-[9px] font-bold uppercase tracking-tighter shadow-md">
                              {cuisineName}
                            </span>
                            {tags.map(tag => (
                              <span key={tag} className="px-1.5 py-0.5 rounded border border-emerald-400/30 bg-emerald-400/10 text-emerald-400 text-[9px] font-bold uppercase tracking-tighter shadow-md">
                                {translateTag(tag, currentLang)}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-1.5 font-medium flex-wrap">
                            <span className="flex items-center gap-1 bg-background-dark/50 px-2 py-0.5 rounded"><span className="material-symbols-outlined text-[13px] text-primary">schedule</span> {prepTime}m</span>
                            <span className="flex items-center gap-1 bg-background-dark/50 px-2 py-0.5 rounded"><span className="material-symbols-outlined text-[13px] text-primary">local_fire_department</span> {difficulty}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-1.5 font-medium flex-wrap">
                            <span className="flex items-center gap-1 bg-background-dark/50 px-2 py-0.5 rounded text-primary">
                              <span className="material-symbols-outlined text-[13px] fill-[1]">star</span> 
                              {(recipe.rating || 0).toFixed(1)} ({recipe.votes_count || 0})
                            </span>
                            {calculateEstimatedPrice(recipe, ingredientsList) && (
                              <span className="flex items-center gap-1 bg-emerald-400/10 text-emerald-400 px-2 py-0.5 rounded">
                                <span className="material-symbols-outlined text-[13px]">payments</span>
                                <span>~{calculateEstimatedPrice(recipe, ingredientsList)} {t('saved.currency_eur')}</span>
                              </span>
                            )}
                            {recipe.video_url && (
                              <span className="flex items-center gap-1 bg-rose-500/10 text-rose-400 px-2 py-0.5 rounded">
                                <span className="material-symbols-outlined text-[13px]">play_circle</span>
                                <span>{t('saved.video_badge')}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-end mt-auto pt-1">
                          <button 
                            onClick={(e) => handleUnsave(e, recipe.id)}
                            className="size-8 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center shadow-lg shadow-rose-500/10 hover:bg-rose-500 hover:text-white active:scale-95 transition-all"
                            title={t('saved.remove_from_saved')}
                          >
                            <span className="material-symbols-outlined text-sm font-bold">delete</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Navigation Buttons */}
            <div className="pt-2 flex flex-col gap-3">
              <button
                onClick={() => navigate('/')}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="material-symbols-outlined text-base font-black">explore</span>
                <span>{t('saved.discover_more_recipes')}</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/ai-assistant')}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-primary to-primary-dark hover:brightness-110 text-background-dark font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-all cursor-pointer"
                title={t('pantry.chef_ai_btn')}
              >
                <span className="material-symbols-outlined text-base font-black">auto_awesome</span>
                <span>{t('pantry.chef_ai_btn')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SavedRecipes;
