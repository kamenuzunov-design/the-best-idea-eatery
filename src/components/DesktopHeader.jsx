import React, { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES } from '../lib/localeUtils';
import NotificationCenter from './NotificationCenter';

const CYRILLIC_TO_LATIN_INITIAL = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ж: 'Z', З: 'Z',
  И: 'I', Й: 'Y', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P',
  Р: 'R', С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'H', Ц: 'C', Ч: 'C',
  Ш: 'S', Щ: 'S', Ъ: 'A', Ь: 'Y', Ю: 'Y', Я: 'Y'
};

function getLatinInitial(name = '', email = '') {
  const candidates = `${name || ''} ${email || ''}`.trim();
  for (const ch of candidates) {
    const upper = ch.toUpperCase();
    if (/^[A-Z]$/.test(upper)) return upper;
    if (CYRILLIC_TO_LATIN_INITIAL[upper]) return CYRILLIC_TO_LATIN_INITIAL[upper];
  }
  return 'G';
}

const DesktopHeader = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isGuest } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { shoppingList = [] } = useAppContext() || {};

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const langMenuRef = useRef(null);

  const currentLang = i18n.language || 'bg';
  const currentLangMeta = LANGUAGE_LABELS[currentLang] || LANGUAGE_LABELS.bg;

  const userAvatar = !isGuest ? (user?.profile?.avatar || user?.photoURL || user?.avatar || '') : '';
  const userName = !isGuest ? (user?.profile?.nickname || user?.name || user?.displayName || user?.email?.split('@')[0] || 'User') : '';
  const userInitial = isGuest
    ? 'G'
    : getLatinInitial(userName, user?.email);
  const userRole = user?.role || 'USER';

  const selectLanguage = (langCode) => {
    i18n.changeLanguage(langCode);
    setIsLangMenuOpen(false);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setIsLangMenuOpen(false);
      }
    };
    if (isLangMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isLangMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsDrawerOpen(false);
    };
    if (isDrawerOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen]);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    scrollToTop();
  }, [scrollToTop]);

  // Primary 1-click links in the 1-row desktop bar (Recipes + Community when logged in; all other sections live in the Drawer)
  const primaryNavLinks = [
    { path: '/', label: t('nav.recipes', 'Рецепти'), icon: 'restaurant_menu', exact: true },
    ...(!isGuest ? [{ path: '/community', label: t('nav.community', 'Общност'), icon: 'groups' }] : [])
  ];

  // Full list of all sections inside the Drawer
  const drawerLinks = [
    { path: '/', label: t('nav.recipes', 'Рецепти'), icon: 'restaurant_menu', exact: true },
    { path: '/pantry', label: t('nav.pantry', 'Килер'), icon: 'kitchen' },
    { path: '/shopping-list', label: t('nav.shopping_list', 'Shopping List'), icon: 'shopping_cart', badge: shoppingList.length },
    { path: '/scanner', label: t('nav.scanner', 'Скенер за продукти'), icon: 'qr_code_scanner' },
    { path: '/saved', label: t('nav.saved', 'Запазени'), icon: 'bookmark' },
    { path: '/events', label: t('nav.events', 'Събития'), icon: 'event' },
    { path: '/community', label: t('nav.community', 'Общност'), icon: 'groups' },
    { path: '/planner', label: t('desktop_nav.weekly_planner', 'Седмично меню'), icon: 'calendar_month' },
    { path: '/seasonal', label: t('desktop_nav.seasonal_menu', 'Сезонно меню'), icon: 'eco' },
    { path: '/cuisines', label: t('desktop_nav.cuisines', 'Световни кухни'), icon: 'public' },
    { path: '/ai-assistant', label: t('nav.ai', 'Chef AI'), icon: 'smart_toy' },
    {
      path: isGuest ? '/login' : '/profile',
      label: isGuest ? t('nav.login_register', 'Вход / Регистрация') : t('nav.my_profile', 'Моят Профил'),
      icon: isGuest ? 'login' : 'person'
    }
  ];

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-brand-border bg-brand-charcoal/95 backdrop-blur-md shadow-md text-brand-cream">
        <div className="h-[72px] px-4 lg:px-5 xl:px-8 flex items-center justify-between gap-3 max-w-[1440px] mx-auto">
          {/* Left: Hamburger Drawer Trigger + Brand Logo */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="p-2 rounded-xl bg-brand-surface border border-brand-border text-brand-amber hover:bg-brand-amber/10 hover:border-brand-amber/50 transition-colors cursor-pointer flex items-center justify-center"
              title={t('nav.open_menu', 'Меню')}
              aria-label={t('nav.open_menu', 'Меню')}
            >
              <span className="material-symbols-outlined text-xl leading-none font-bold">menu</span>
            </button>

            <div
              onClick={() => {
                navigate('/');
                scrollToTop();
              }}
              className="flex items-center gap-2.5 group cursor-pointer shrink-0 select-none"
            >
              <div className="w-[38px] h-[38px] rounded-xl overflow-hidden border border-brand-border group-hover:border-brand-amber transition-colors flex items-center justify-center bg-brand-surface shadow-md">
                <img
                  src="/favicon.png"
                  alt={t('app.full_name')}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-col">
                <span className="text-base xl:text-lg font-extrabold italic tracking-tight text-slate-100 group-hover:text-brand-amber transition-colors leading-none whitespace-nowrap">
                  {t('app.full_name')}
                </span>
                <span className="text-[9px] uppercase tracking-[0.18em] font-bold text-brand-amber mt-1 leading-none hidden xl:block">
                  {t('app.header_subtitle')}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Clean 1-Row Primary Links (equal-width buttons) */}
          <nav className="grid auto-cols-fr grid-flow-col items-center gap-1.5 xl:gap-2 min-w-0">
            {primaryNavLinks.map((item) => {
              const targetMatch = item.matchPath || item.path;
              const isActive = item.exact
                ? location.pathname === targetMatch
                : location.pathname === targetMatch || location.pathname.startsWith(`${targetMatch}/`);

              if (item.accent) {
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={scrollToTop}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-extrabold text-xs transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-brand-amber text-brand-charcoal shadow-sm'
                        : 'bg-brand-amber/15 text-brand-amber border border-brand-amber/35 hover:bg-brand-amber hover:text-brand-charcoal'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none shrink-0">{item.icon}</span>
                    <span>{item.label}</span>
                  </NavLink>
                );
              }

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={scrollToTop}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 xl:px-3 py-2 rounded-xl font-bold text-xs transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-brand-amber text-brand-charcoal shadow-sm'
                      : 'text-brand-cream hover:text-brand-amber hover:bg-brand-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px] leading-none shrink-0">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* Right: Actions & User Profile */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Google Play Link */}
            <a
              href="https://play.google.com/store/apps/details?id=app.bestideaeatery.twa"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-brand-surface hover:bg-brand-surfaceMuted border border-brand-border hover:border-brand-amber text-xs font-semibold text-brand-cream hover:text-brand-amber transition-all shadow-sm group whitespace-nowrap shrink-0"
              title={t('desktop_nav.get_android_app', 'Вземи за Android в Google Play')}
            >
              <span>Google Play</span>
              <span className="material-symbols-outlined text-[13px] opacity-70 group-hover:opacity-100">open_in_new</span>
            </a>

            {/* Notifications */}
            <NotificationCenter />

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl bg-brand-surface border border-brand-border text-brand-muted hover:text-brand-amber hover:border-brand-amber/50 transition-colors cursor-pointer"
              title={isDark ? t('common.light_mode', 'Светла тема') : t('common.dark_mode', 'Тъмна тема')}
              aria-label="Toggle Theme"
            >
              <span className="material-symbols-outlined text-lg leading-none">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            {/* Language Selector */}
            <div className="relative" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-brand-surface border border-brand-border text-xs font-semibold text-brand-cream hover:border-brand-amber/50 transition-colors cursor-pointer"
                title={t('nav.switch_language', 'Смени езика')}
                aria-expanded={isLangMenuOpen}
              >
                {currentLangMeta.flagUrl ? (
                  <img
                    src={currentLangMeta.flagUrl}
                    alt=""
                    className="h-[12px] w-[16px] object-cover rounded-[1.5px] border border-white/20 shadow-xs inline-block shrink-0"
                  />
                ) : (
                  <span className="text-sm">{currentLangMeta.flag || '🌐'}</span>
                )}
                <span className="font-bold tracking-wide">{currentLangMeta.name}</span>
                <span
                  className="material-symbols-outlined text-sm text-brand-muted transition-transform duration-200"
                  style={{ transform: isLangMenuOpen ? 'rotate(180deg)' : 'none' }}
                >
                  expand_more
                </span>
              </button>

              {isLangMenuOpen && (
                <div className="absolute right-0 top-12 z-[60] w-36 bg-brand-surface border border-brand-border rounded-xl p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 space-y-1">
                  {SUPPORTED_LANGUAGES.map((langKey) => {
                    const meta = LANGUAGE_LABELS[langKey] || { name: langKey.toUpperCase() };
                    const isSelected = currentLang === langKey;
                    return (
                      <button
                        key={langKey}
                        type="button"
                        onClick={() => selectLanguage(langKey)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-brand-amber text-brand-charcoal'
                            : 'text-brand-cream hover:bg-brand-amber/10 hover:text-brand-amber'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {meta.flagUrl ? (
                            <img
                              src={meta.flagUrl}
                              alt=""
                              className="h-[10px] w-[14px] object-cover rounded-[1.5px] border border-white/20 shadow-xs inline-block shrink-0"
                            />
                          ) : (
                            <span>{meta.flag || ''}</span>
                          )}
                          <span className="font-bold tracking-wider">{meta.name}</span>
                        </span>
                        {isSelected && (
                          <span className="material-symbols-outlined text-sm font-bold">check</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* User Profile Badge or Login Button */}
            {!isGuest ? (
              <div
                onClick={() => {
                  navigate('/profile');
                  scrollToTop();
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-brand-surface border border-brand-border hover:border-brand-amber/60 transition-colors cursor-pointer group"
                title={t('nav.my_profile', 'Моят Профил')}
              >
                <div className="w-7 h-7 rounded-lg overflow-hidden border border-brand-amber/80 shrink-0 bg-brand-charcoal flex items-center justify-center text-xs font-black text-brand-amber">
                  {userAvatar ? (
                    <img
                      src={userAvatar}
                      alt={userName}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextSibling) {
                          e.currentTarget.nextSibling.style.display = 'flex';
                        }
                      }}
                    />
                  ) : null}
                  <span
                    style={{ display: userAvatar ? 'none' : 'flex' }}
                    className="w-full h-full items-center justify-center uppercase"
                  >
                    {userInitial}
                  </span>
                </div>
                <div className="hidden xl:flex flex-col text-left max-w-[110px]">
                  <span className="text-xs font-bold text-slate-100 group-hover:text-brand-amber transition-colors leading-tight truncate">
                    {userName}
                  </span>
                  <span className="text-[9px] font-black uppercase text-brand-amber tracking-wider leading-none mt-0.5">
                    {userRole}
                  </span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-3.5 py-2 rounded-xl bg-brand-amber hover:bg-brand-amberHover text-brand-charcoal text-xs font-extrabold transition-all shadow-sm cursor-pointer"
              >
                {t('nav.login', 'Вход')}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Desktop Full Navigation Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[100] flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setIsDrawerOpen(false)}
          />

          <div className="relative w-80 max-w-[85vw] bg-surface-dark border-r border-primary/20 h-full flex flex-col shadow-2xl animate-in slide-in-from-left duration-300 z-10">
            <div className="p-5 border-b border-primary/15 flex items-center justify-between bg-background-dark/50">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-full overflow-hidden border border-primary/40 flex items-center justify-center bg-surface-dark text-primary font-black text-base shadow-sm">
                  {userAvatar ? (
                    <img
                      src={userAvatar}
                      alt={userName || 'Chef'}
                      className="size-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextSibling) {
                          e.currentTarget.nextSibling.style.display = 'flex';
                        }
                      }}
                    />
                  ) : null}
                  <span
                    style={{ display: userAvatar ? 'none' : 'flex' }}
                    className="size-full items-center justify-center uppercase"
                  >
                    {userInitial}
                  </span>
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-100 uppercase tracking-wider">{t('app.title')}</h2>
                  <p className="text-[10px] text-primary font-bold">{isGuest ? t('roles.guest') : userName || user?.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-primary rounded-lg transition-colors cursor-pointer"
                aria-label={t('common.buttons.close', 'Затвори')}
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
              {drawerLinks.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={Boolean(item.exact)}
                  onClick={closeDrawer}
                  className={({ isActive }) => `flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-extrabold transition-all ${
                    isActive ? 'bg-primary text-on-primary shadow-md shadow-primary/20' : 'text-slate-200 hover:bg-primary/10'
                  }`}
                >
                  {({ isActive }) => (
                    <>
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="material-symbols-outlined text-xl shrink-0">{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge > 0 && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                            isActive
                              ? 'bg-background-dark/20 text-on-primary'
                              : 'bg-primary/15 text-primary border border-primary/30'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}

              {!isGuest && (
                <div className="pt-2.5 mt-2.5 border-t border-primary/10">
                  <NavLink
                    to="/admin/recipes?new=true"
                    onClick={closeDrawer}
                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-on-primary text-xs font-black uppercase tracking-wider shadow-lg shadow-primary/25 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-xl font-bold">add_circle</span>
                    <span>{t('recipes.add_recipe', 'Добави рецепта')}</span>
                  </NavLink>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-primary/10 bg-background-dark/50 flex flex-col gap-2.5 text-[10px] text-slate-400">
              <div
                onClick={toggleTheme}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTheme();
                  }
                }}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface-dark border border-primary/20 cursor-pointer hover:border-primary/40 transition-all select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-base">
                    {isDark ? 'dark_mode' : 'light_mode'}
                  </span>
                  <span className="text-xs font-extrabold text-slate-100">
                    {isDark
                      ? t('profile.menu_items.dark_theme', 'Тъмна тема')
                      : t('profile.menu_items.light_theme', 'Светла тема')}
                  </span>
                </div>
                <div
                  className={`w-10 h-5 rounded-full relative transition-all duration-300 ${
                    isDark
                      ? 'bg-gradient-to-r from-primary to-primary-dark'
                      : 'bg-primary/25 border border-primary/40'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 w-3.5 h-3.5 rounded-full shadow-sm transition-all duration-300 ${
                      isDark
                        ? 'right-0.5 bg-on-primary'
                        : 'left-0.5 bg-primary'
                    }`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span>© 2026 Eatery</span>
                <a
                  href="https://play.google.com/store/apps/details?id=app.bestideaeatery.twa"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary font-bold flex items-center gap-1 hover:underline"
                >
                  <span>Google Play</span>
                  <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default DesktopHeader;
