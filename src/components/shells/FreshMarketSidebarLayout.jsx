import React, { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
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

const FreshMarketSidebarLayout = ({ children }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const { isDark, toggleTheme } = useTheme();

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

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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

  const navSections = [
    {
      title: t('shells.fresh.sidebar_discover'),
      items: [
        { path: '/', label: t('nav.recipes'), icon: 'restaurant_menu', exact: true },
        { path: '/seasonal', label: t('desktop_nav.seasonal_menu'), icon: 'eco' },
        { path: '/cuisines', label: t('desktop_nav.cuisines'), icon: 'public' },
        { path: '/ai-assistant', label: t('nav.ai'), icon: 'smart_toy' },
      ],
    },
    {
      title: t('shells.fresh.sidebar_kitchen'),
      items: [
        { path: '/pantry', label: t('nav.pantry'), icon: 'kitchen' },
        { path: '/scanner', label: t('nav.scanner'), icon: 'qr_code_scanner' },
        { path: '/saved', label: t('nav.saved'), icon: 'bookmark' },
        { path: '/planner', label: t('desktop_nav.weekly_planner'), icon: 'calendar_month' },
      ],
    },
    {
      title: t('shells.fresh.sidebar_community'),
      items: [
        { path: '/community', label: t('nav.community'), icon: 'groups' },
        { path: '/events', label: t('nav.events'), icon: 'event' },
      ],
    },
  ];

  return (
    <div className="flex min-h-screen w-full">
      {/* Desktop Fixed/Sticky 240px Left Sidebar */}
      <aside className="hidden lg:flex w-[240px] shrink-0 sticky top-0 h-screen flex-col border-r border-brand-border bg-brand-surface z-40">
        {/* Brand Header */}
        <div className="p-5 border-b border-brand-border">
          <button
            type="button"
            onClick={() => {
              navigate('/');
              scrollToTop();
            }}
            className="flex items-center gap-2.5 text-left group cursor-pointer w-full"
          >
            <div className="size-10 rounded-2xl overflow-hidden border border-brand-border bg-brand-surfaceMuted shrink-0 shadow-sm">
              <img src="/favicon.png" alt={t('app.full_name')} className="w-full h-full object-cover" />
            </div>
            <div className="min-w-0">
              <span className="block font-heading text-sm font-extrabold text-slate-100 group-hover:text-primary transition-colors leading-tight truncate">
                {t('app.title')}
              </span>
              <span className="block text-[10px] font-bold text-brand-muted truncate">
                {t('app.subtitle')}
              </span>
            </div>
          </button>

          <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-[10px] font-extrabold tracking-wide">
            <span className="size-1.5 rounded-full bg-primary" />
            <span className="truncate">{t('shells.fresh.portal_badge')}</span>
          </div>
        </div>

        {/* Categorized Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navSections.map((section) => (
            <div key={section.title} className="space-y-1">
              <p className="px-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-brand-muted">
                {section.title}
              </p>
              {section.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={Boolean(item.exact)}
                  onClick={scrollToTop}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3.5 py-2.5 rounded-full text-xs transition-all ${
                      isActive
                        ? 'bg-primary text-on-primary font-extrabold shadow-md shadow-primary/20'
                        : 'text-brand-cream hover:bg-primary/10 hover:text-primary font-semibold'
                    }`
                  }
                >
                  <span className="material-symbols-outlined text-lg shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}

          {isStaff && (
            <div className="space-y-1 pt-2 border-t border-brand-border">
              <p className="px-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-brand-muted">
                {t('nav.admin')}
              </p>
              <NavLink
                to="/admin"
                end
                onClick={scrollToTop}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3.5 py-2.5 rounded-full text-xs transition-all ${
                    isActive
                      ? 'bg-primary text-on-primary font-extrabold shadow-md shadow-primary/20'
                      : 'text-brand-cream hover:bg-primary/10 hover:text-primary font-semibold'
                  }`
                }
              >
                <span className="material-symbols-outlined text-lg shrink-0">admin_panel_settings</span>
                <span className="truncate">{t('admin_dashboard.title')}</span>
              </NavLink>
              {isAdminOrOwner && (
                <NavLink
                  to="/admin/appearance"
                  onClick={scrollToTop}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3.5 py-2.5 rounded-full text-xs transition-all ${
                      isActive
                        ? 'bg-primary text-on-primary font-extrabold shadow-md shadow-primary/20'
                        : 'text-brand-cream hover:bg-primary/10 hover:text-primary font-semibold'
                    }`
                  }
                >
                  <span className="material-symbols-outlined text-lg shrink-0">palette</span>
                  <span className="truncate">{t('appearance.title')}</span>
                </NavLink>
              )}
            </div>
          )}
        </nav>

        {/* Bottom Sidebar Pill CTA */}
        <div className="p-4 border-t border-brand-border space-y-2.5">
          {!isGuest && (
            <NavLink
              to="/admin/recipes?new=true"
              onClick={scrollToTop}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-primary hover:bg-brand-amberHover text-on-primary text-xs font-extrabold shadow-lg shadow-primary/25 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-lg">add_circle</span>
              <span className="truncate">{t('nav.add_recipe')}</span>
            </NavLink>
          )}
          <a
            href="https://play.google.com/store/apps/details?id=app.bestideaeatery.twa"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-brand-surfaceMuted border border-brand-border text-[11px] font-bold text-brand-cream hover:border-primary hover:text-primary transition-colors"
          >
            <span>Google Play</span>
            <span className="material-symbols-outlined text-[13px]">open_in_new</span>
          </a>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Sticky Desktop Top Bar */}
        <header className="hidden lg:flex sticky top-0 z-40 h-16 px-6 items-center justify-between gap-4 border-b border-brand-border bg-brand-surface/90 backdrop-blur-md">
          <form
            onSubmit={handleSearchSubmit}
            className="flex-1 max-w-md flex items-center rounded-full bg-brand-surfaceMuted border border-brand-border focus-within:border-primary px-3.5 py-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-lg text-brand-muted mr-2">search</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('desktop_nav.search_placeholder')}
              aria-label={t('common.buttons.search')}
              className="w-full bg-transparent text-xs text-slate-100 placeholder:text-brand-muted focus:outline-none"
            />
          </form>

          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationCenter />

            {/* Theme Toggle Pill */}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-brand-surfaceMuted border border-brand-border text-xs font-bold text-brand-cream hover:border-primary hover:text-primary transition-colors cursor-pointer"
              title={isDark ? t('profile.menu_items.light_theme', 'Светла тема') : t('profile.menu_items.dark_theme', 'Тъмна тема')}
              aria-label="Toggle Theme"
            >
              <span className="material-symbols-outlined text-base leading-none">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
              <span className="hidden xl:inline">
                {isDark ? t('appearance.dark_short') : t('appearance.light_short')}
              </span>
            </button>

            {/* 6-Language Dropdown (EN, ES, IT, FR, DE, BG) */}
            <div className="relative" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-brand-surfaceMuted border border-brand-border text-xs font-bold text-brand-cream hover:border-primary transition-colors cursor-pointer"
                title={t('nav.switch_language')}
                aria-expanded={isLangMenuOpen}
              >
                {currentLangMeta.flagUrl && (
                  <img
                    src={currentLangMeta.flagUrl}
                    alt=""
                    className="h-[11px] w-[15px] object-cover rounded-[1.5px] border border-white/20 shrink-0"
                  />
                )}
                <span>{currentLangMeta.name}</span>
                <span
                  className="material-symbols-outlined text-sm text-brand-muted transition-transform duration-200"
                  style={{ transform: isLangMenuOpen ? 'rotate(180deg)' : 'none' }}
                >
                  expand_more
                </span>
              </button>

              {isLangMenuOpen && (
                <div className="absolute right-0 top-12 z-[60] w-36 bg-surface-dark border border-brand-border rounded-2xl p-1.5 shadow-2xl space-y-1">
                  {SUPPORTED_LANGUAGES.map((langKey) => {
                    const meta = LANGUAGE_LABELS[langKey] || { name: langKey.toUpperCase() };
                    const isSelected = currentLang === langKey;
                    return (
                      <button
                        key={langKey}
                        type="button"
                        onClick={() => selectLanguage(langKey)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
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
                              className="h-[10px] w-[14px] object-cover rounded-[1.5px] border border-white/20 shrink-0"
                            />
                          )}
                          <span>{meta.name}</span>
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

            {/* Profile / Login Pill */}
            {!isGuest ? (
              <button
                type="button"
                onClick={() => {
                  navigate('/profile');
                  scrollToTop();
                }}
                className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-brand-surfaceMuted border border-brand-border hover:border-primary transition-colors cursor-pointer group"
                title={t('nav.my_profile')}
              >
                <div className="size-7 rounded-full overflow-hidden border border-primary/70 bg-surface-dark flex items-center justify-center text-xs font-black text-primary shrink-0">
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
                <span className="text-xs font-bold text-slate-100 group-hover:text-primary max-w-[110px] truncate">
                  {userName}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-4 py-2 rounded-full bg-primary hover:bg-brand-amberHover text-on-primary text-xs font-extrabold transition-colors shadow-sm cursor-pointer"
              >
                {t('nav.login')}
              </button>
            )}
          </div>
        </header>

        {children}
      </div>
    </div>
  );
};

export default FreshMarketSidebarLayout;
