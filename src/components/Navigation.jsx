import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';

const Navigation = () => {
  const { t } = useTranslation();
  const { isGuest } = useAuth();
  const { shoppingList = [] } = useAppContext() || {};

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const topElement = document.getElementById('app-top-anchor');
    if (topElement) {
      topElement.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  };

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-surface-dark border-t border-primary/20 px-2 sm:px-5 py-3.5 sm:py-4 rounded-t-[2.5rem] shadow-2xl max-w-md mx-auto">
      <div className="flex items-center justify-between gap-0.5 sm:gap-1">
        <NavLink 
          to="/" 
          onClick={scrollToTop}
          className={({ isActive }) => `flex flex-col items-center gap-1 flex-1 min-w-0 group transition-all duration-300 ${isActive ? 'scale-105' : 'hover:scale-105'}`}
        >
          {({ isActive }) => (
            <>
              <span className={`material-symbols-outlined text-[22px] sm:text-2xl transition-colors duration-300 ${isActive ? 'text-primary fill-[1]' : 'text-brand-muted group-hover:text-primary'}`}>home</span>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-tight sm:tracking-wider transition-colors duration-300 truncate max-w-full ${isActive ? 'text-primary' : 'text-brand-muted group-hover:text-primary'}`}>{t('nav.recipes')}</span>
            </>
          )}
        </NavLink>
        
        <NavLink 
          to="/pantry" 
          onClick={scrollToTop}
          className={({ isActive }) => `flex flex-col items-center gap-1 flex-1 min-w-0 group transition-all duration-300 ${isActive ? 'scale-105' : 'hover:scale-105'}`}
        >
          {({ isActive }) => (
            <>
              <span className={`material-symbols-outlined text-[22px] sm:text-2xl transition-colors duration-300 ${isActive ? 'text-primary fill-[1]' : 'text-brand-muted group-hover:text-primary'}`}>kitchen</span>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-tight sm:tracking-wider transition-colors duration-300 truncate max-w-full ${isActive ? 'text-primary' : 'text-brand-muted group-hover:text-primary'}`}>{t('nav.pantry')}</span>
            </>
          )}
        </NavLink>

        <div className="relative -top-7 sm:-top-8 px-0.5 sm:px-2 shrink-0">
          <NavLink 
            to="/scanner" 
            onClick={scrollToTop}
            title={t('nav.scanner') || (isGuest ? 'Сканиране на продукти' : 'Food & Ingredient Scanner')}
            aria-label={t('nav.scanner') || 'Food & Ingredient Scanner'}
            className="flex items-center justify-center bg-gradient-to-br from-primary to-primary-dark size-12 sm:size-14 rounded-2xl rotate-45 shadow-lg shadow-primary/30 border-2 border-surface-dark hover:scale-105 hover:shadow-primary/50 transition-all duration-300"
          >
            <span className="material-symbols-outlined text-on-primary -rotate-45 text-2xl sm:text-3xl font-bold">qr_code_scanner</span>
          </NavLink>
        </div>

        <NavLink 
          to="/shopping-list" 
          onClick={scrollToTop}
          className={({ isActive }) => `flex flex-col items-center gap-1 flex-1 min-w-0 group transition-all duration-300 ${isActive ? 'scale-105' : 'hover:scale-105'}`}
        >
          {({ isActive }) => (
            <>
              <span className="relative inline-flex items-center justify-center">
                <span className={`material-symbols-outlined text-[22px] sm:text-2xl transition-colors duration-300 ${isActive ? 'text-primary fill-[1]' : 'text-brand-muted group-hover:text-primary'}`}>shopping_cart</span>
                {shoppingList.length > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-primary text-on-primary text-[9px] font-black flex items-center justify-center leading-none shadow-sm">
                    {shoppingList.length > 99 ? '99+' : shoppingList.length}
                  </span>
                )}
              </span>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-tight sm:tracking-wider transition-colors duration-300 truncate max-w-full ${isActive ? 'text-primary' : 'text-brand-muted group-hover:text-primary'}`}>{t('nav.shopping_list_short', 'Shop')}</span>
            </>
          )}
        </NavLink>

        <NavLink 
          to="/saved" 
          onClick={scrollToTop}
          className={({ isActive }) => `flex flex-col items-center gap-1 flex-1 min-w-0 group transition-all duration-300 ${isActive ? 'scale-105' : 'hover:scale-105'}`}
        >
          {({ isActive }) => (
            <>
              <span className={`material-symbols-outlined text-[22px] sm:text-2xl transition-colors duration-300 ${isActive ? 'text-primary fill-[1]' : 'text-brand-muted group-hover:text-primary'}`}>bookmark</span>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-tight sm:tracking-wider transition-colors duration-300 truncate max-w-full ${isActive ? 'text-primary' : 'text-brand-muted group-hover:text-primary'}`}>{t('nav.saved')}</span>
            </>
          )}
        </NavLink>

        <NavLink 
          to={isGuest ? "/login" : "/profile"} 
          onClick={scrollToTop}
          className={({ isActive }) => `flex flex-col items-center gap-1 flex-1 min-w-0 group transition-all duration-300 ${isActive ? 'scale-105' : 'hover:scale-105'}`}
        >
          {({ isActive }) => (
            <>
              <span className={`material-symbols-outlined text-[22px] sm:text-2xl transition-colors duration-300 ${isActive ? 'text-primary fill-[1]' : 'text-brand-muted group-hover:text-primary'}`}>
                {isGuest ? 'login' : 'person'}
              </span>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-tight sm:tracking-wider transition-colors duration-300 truncate max-w-full ${isActive ? 'text-primary' : 'text-brand-muted group-hover:text-primary'}`}>
                {isGuest ? t('nav.login') : t('nav.profile')}
              </span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  );
};

export default Navigation;
