import React, { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { ROLES } from '../../constants/roles';
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES } from '../../lib/localeUtils';
import NotificationCenter from '../NotificationCenter';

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

const EditorialDesktopHeader = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isGuest } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const langMenuRef = useRef(null);

  const currentLang = i18n.language || 'bg';
  const currentLangMeta = LANGUAGE_LABELS[currentLang] || LANGUAGE_LABELS.bg;

  const userAvatar = !isGuest ? (user?.profile?.avatar || user?.photoURL || user?.avatar || '') : '';
  const userName = !isGuest ? (user?.profile?.nickname || user?.name || user?.displayName || user?.email?.split('@')[0] || 'User') : '';
  const userInitial = isGuest ? 'G' : getLatinInitial(userName, user?.email);
  const userRole = user?.role || ROLES.GUEST;
  const isAdminOrOwner = userRole === ROLES.OWNER || userRole === ROLES.ADMIN;
  const isStaff = isAdminOrOwner || userRole === ROLES.MODERATOR;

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

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed) {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/search');
    }
    scrollToTop();
  };

  const editorialNavLinks = [
    { path: '/', label: t('nav.recipes'), exact: true },
    { path: '/pantry', label: t('nav.pantry') },
    { path: '/ai-assistant', label: t('nav.ai') },
    { path: '/seasonal', label: t('desktop_nav.seasonal_menu') },
    { path: '/cuisines', label: t('desktop_nav.cuisines') },
    { path: '/planner', label: t('desktop_nav.weekly_planner') },
    { path: '/community', label: t('nav.community') },
    { path: '/events', label: t('nav.events') },
  ];

  const drawerLinks = [
    { path: '/', label: t('nav.recipes'), icon: 'restaurant_menu', exact: true },
    { path: '/pantry', label: t('nav.pantry'), icon: 'kitchen' },
    { path: '/scanner', label: t('nav.scanner'), icon: 'qr_code_scanner' },
    { path: '/saved', label: t('nav.saved'), icon: 'bookmark' },
    { path: '/events', label: t('nav.events'), icon: 'event' },
    { path: '/community', label: t('nav.community'), icon: 'groups' },
    { path: '/planner', label: t('desktop_nav.weekly_planner'), icon: 'calendar_month' },
    { path: '/seasonal', label: t('desktop_nav.seasonal_menu'), icon: 'eco' },
    { path: '/cuisines', label: t('desktop_nav.cuisines'), icon: 'public' },
    { path: '/ai-assistant', label: t('nav.ai'), icon: 'smart_toy' },
    {
      path: isGuest ? '/login' : '/profile',
      label: isGuest ? t('nav.login_register') : t('nav.my_profile'),
      icon: isGuest ? 'login' : 'person'
    }
  ];

  return (
    <>
      <header className="w-full bg-brand-surface border-b border-brand-border text-brand-cream">
        {/* Top Utility Bar */}
        <div className="px-6 py-2.5 border-b border-brand-border flex items-center justify-between gap-4 bg-brand-surface">
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-none border border-brand-border bg-background-dark text-xs font-semibold uppercase tracking-[0.16em] text-brand-cream hover:border-primary hover:text-primary transition-colors cursor-pointer"
              title={t('nav.open_menu')}
              aria-label={t('nav.open_menu')}
            >
              <span className="material-symbols-outlined text-base leading-none">menu</span>
              <span>{t('shells.editorial.menu_label')}</span>
            </button>

            <span className="hidden xl:inline-block text-[10px] uppercase tracking-[0.24em] font-semibold text-brand-muted border-l border-brand-border pl-3">
              {t('shells.editorial.edition_label')}
            </span>
          </div>

          <div className="flex items-center gap-2.5 min-w-0">
            {/* Compact Editorial Search Input */}
            <form onSubmit={handleSearchSubmit} className="flex items-center border border-brand-border bg-background-dark rounded-none focus-within:border-primary transition-colors">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('desktop_nav.search_placeholder')}
                aria-label={t('shells.editorial.search_toggle')}
                className="w-40 xl:w-56 px-3 py-1.5 bg-transparent text-xs text-slate-100 placeholder:text-brand-muted focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-brand-muted hover:text-primary border-l border-brand-border transition-colors cursor-pointer flex items-center justify-center"
                title={t('shells.editorial.search_toggle')}
                aria-label={t('shells.editorial.search_toggle')}
              >
                <span className="material-symbols-outlined text-base leading-none">search</span>
              </button>
            </form>

            <NotificationCenter />

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-none bg-background-dark border border-brand-border text-brand-muted hover:text-primary hover:border-primary transition-colors cursor-pointer flex items-center justify-center"
              title={isDark ? t('profile.menu_items.light_theme', 'Светла тема') : t('profile.menu_items.dark_theme', 'Тъмна тема')}
              aria-label="Toggle Theme"
            >
              <span className="material-symbols-outlined text-base leading-none">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            {/* 6-Language Dropdown (EN, ES, IT, FR, DE, BG) */}
            <div className="relative" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-none bg-background-dark border border-brand-border text-xs font-bold text-brand-cream hover:border-primary transition-colors cursor-pointer"
                title={t('nav.switch_language')}
                aria-expanded={isLangMenuOpen}
              >
                {currentLangMeta.flagUrl && (
                  <img
                    src={currentLangMeta.flagUrl}
                    alt=""
                    className="h-[11px] w-[15px] object-cover border border-white/20 shrink-0"
                  />
                )}
                <span className="tracking-wider">{currentLangMeta.name}</span>
                <span
                  className="material-symbols-outlined text-sm text-brand-muted transition-transform duration-200"
                  style={{ transform: isLangMenuOpen ? 'rotate(180deg)' : 'none' }}
                >
                  expand_more
                </span>
              </button>

              {isLangMenuOpen && (
                <div className="absolute right-0 top-10 z-[60] w-36 bg-surface-dark border border-brand-border rounded-none p-1 shadow-xl space-y-0.5">
                  {SUPPORTED_LANGUAGES.map((langKey) => {
                    const meta = LANGUAGE_LABELS[langKey] || { name: langKey.toUpperCase() };
                    const isSelected = currentLang === langKey;
                    return (
                      <button
                        key={langKey}
                        type="button"
                        onClick={() => selectLanguage(langKey)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-none text-xs font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-primary text-on-primary'
                            : 'text-brand-cream hover:bg-primary/10 hover:text-primary'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {meta.flagUrl && (
                            <img
                              src={meta.flagUrl}
                              alt=""
                              className="h-[10px] w-[14px] object-cover border border-white/20 shrink-0"
                            />
                          )}
                          <span className="tracking-wider">{meta.name}</span>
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

            {/* Add Recipe CTA */}
            {!isGuest && (
              <NavLink
                to="/admin/recipes?new=true"
                onClick={scrollToTop}
                className="px-3 py-1.5 rounded-none bg-primary hover:bg-brand-amberHover text-on-primary text-[11px] font-bold uppercase tracking-[0.12em] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-sm leading-none">add</span>
                <span>{t('nav.add_recipe')}</span>
              </NavLink>
            )}

            {/* Profile / Login CTA */}
            {!isGuest ? (
              <button
                type="button"
                onClick={() => {
                  navigate('/profile');
                  scrollToTop();
                }}
                className="flex items-center gap-2 px-2.5 py-1 rounded-none bg-background-dark border border-brand-border hover:border-primary transition-colors cursor-pointer group shrink-0"
                title={t('nav.my_profile')}
              >
                <div className="size-6 rounded-none overflow-hidden border border-primary/60 bg-surface-dark flex items-center justify-center text-[11px] font-black text-primary shrink-0">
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
                <span className="hidden xl:inline text-xs font-semibold text-slate-100 group-hover:text-primary max-w-[100px] truncate">
                  {userName}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-3.5 py-1.5 rounded-none border border-primary text-primary hover:bg-primary hover:text-on-primary text-[11px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {t('nav.login')}
              </button>
            )}
          </div>
        </div>

        {/* Centered Serif Masthead */}
        <div className="py-5 px-6 text-center border-b border-brand-border bg-background-dark">
          <button
            type="button"
            onClick={() => {
              navigate('/');
              scrollToTop();
            }}
            className="inline-flex flex-col items-center cursor-pointer group"
          >
            <span className="font-heading text-3xl xl:text-4xl font-bold tracking-tight text-slate-100 group-hover:text-primary transition-colors">
              {t('app.full_name')}
            </span>
            <span className="text-[11px] uppercase tracking-[0.26em] text-brand-muted mt-1.5 font-medium">
              {t('shells.editorial.masthead_tagline')}
            </span>
          </button>
        </div>

        {/* Direct Horizontal Editorial Navigation Strip with 1px Dividers */}
        <nav className="bg-brand-surface px-4">
          <div className="flex items-center justify-center divide-x divide-brand-border overflow-x-auto no-scrollbar">
            {editorialNavLinks.map((item) => {
              const isActive = item.exact
                ? location.pathname === item.path
                : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={scrollToTop}
                  className={`px-4 xl:px-5 py-3 text-[11px] uppercase tracking-[0.14em] font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    isActive
                      ? 'border-primary text-primary font-bold bg-primary/5'
                      : 'border-transparent text-brand-cream hover:text-primary'
                  }`}
                >
                  {item.label}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Editorial Slide-Over Menu Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[100] flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setIsDrawerOpen(false)}
          />

          <div className="relative w-80 max-w-[85vw] bg-surface-dark border-r border-brand-border h-full flex flex-col shadow-2xl animate-in slide-in-from-left duration-300 z-10 rounded-none">
            <div className="p-5 border-b border-brand-border flex items-center justify-between bg-background-dark">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 rounded-none overflow-hidden border border-primary/50 flex items-center justify-center bg-surface-dark text-primary font-black text-base shrink-0">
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
                <div className="min-w-0">
                  <h2 className="font-heading text-base font-bold text-slate-100 truncate">{t('app.title')}</h2>
                  <p className="text-[10px] uppercase tracking-wider text-primary font-bold truncate">
                    {isGuest ? t('nav.guest_user') : userName || user?.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="p-1.5 text-brand-muted hover:text-primary border border-transparent hover:border-brand-border rounded-none transition-colors cursor-pointer"
                aria-label={t('common.buttons.close')}
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-1">
              {drawerLinks.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={Boolean(item.exact)}
                  onClick={closeDrawer}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-none border-l-2 text-xs font-semibold tracking-wide transition-colors ${
                      isActive
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-transparent text-brand-cream hover:bg-primary/5 hover:text-primary'
                    }`
                  }
                >
                  <span className="material-symbols-outlined text-lg">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              ))}

              {isStaff && (
                <div className="pt-3 mt-3 border-t border-brand-border space-y-1">
                  <p className="px-3.5 pb-1 text-[10px] uppercase tracking-[0.2em] font-bold text-brand-muted">
                    {t('nav.admin')}
                  </p>
                  <NavLink
                    to="/admin"
                    end
                    onClick={closeDrawer}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3.5 py-2.5 rounded-none border-l-2 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-primary bg-primary/10 text-primary font-bold'
                          : 'border-transparent text-brand-cream hover:bg-primary/5 hover:text-primary'
                      }`
                    }
                  >
                    <span className="material-symbols-outlined text-lg">admin_panel_settings</span>
                    <span>{t('admin_dashboard.title')}</span>
                  </NavLink>
                  {isAdminOrOwner && (
                    <NavLink
                      to="/admin/appearance"
                      onClick={closeDrawer}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3.5 py-2.5 rounded-none border-l-2 text-xs font-semibold transition-colors ${
                          isActive
                            ? 'border-primary bg-primary/10 text-primary font-bold'
                            : 'border-transparent text-brand-cream hover:bg-primary/5 hover:text-primary'
                        }`
                      }
                    >
                      <span className="material-symbols-outlined text-lg">palette</span>
                      <span>{t('appearance.title')}</span>
                    </NavLink>
                  )}
                </div>
              )}

              {!isGuest && (
                <div className="pt-3 mt-3 border-t border-brand-border">
                  <NavLink
                    to="/admin/recipes?new=true"
                    onClick={closeDrawer}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-none bg-primary hover:bg-brand-amberHover text-on-primary text-xs font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-lg">add</span>
                    <span>{t('recipes.add_recipe', t('nav.add_recipe'))}</span>
                  </NavLink>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-brand-border bg-background-dark flex flex-col gap-2.5 text-[10px] text-brand-muted">
              <button
                type="button"
                onClick={toggleTheme}
                className="flex items-center justify-between px-3 py-2 rounded-none bg-surface-dark border border-brand-border cursor-pointer hover:border-primary transition-colors w-full"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-base">
                    {isDark ? 'dark_mode' : 'light_mode'}
                  </span>
                  <span className="text-xs font-bold text-slate-100">
                    {isDark
                      ? t('profile.menu_items.dark_theme', 'Тъмна тема')
                      : t('profile.menu_items.light_theme', 'Светла тема')}
                  </span>
                </span>
                <span className="text-[10px] uppercase tracking-wider font-bold text-primary">
                  {isDark ? t('appearance.dark_short') : t('appearance.light_short')}
                </span>
              </button>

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

export default EditorialDesktopHeader;
