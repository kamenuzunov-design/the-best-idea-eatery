import React, { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useAppContext } from '../../context/AppContext';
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

const EditorialMobileShell = ({ children = null }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { shoppingList = [] } = useAppContext() || {};

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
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

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const topElement = document.getElementById('app-top-anchor');
    if (topElement) {
      topElement.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  }, []);

  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
    scrollToTop();
  }, [scrollToTop]);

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

  return (
    <>
      {/* Minimalist Editorial Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-50 flex items-center justify-between gap-2 px-3 py-3 bg-brand-surface/95 backdrop-blur-md border-b border-brand-border">
        <button
          type="button"
          onClick={() => setIsMenuOpen(true)}
          className="size-9 shrink-0 flex items-center justify-center rounded-none border border-brand-border bg-background-dark text-brand-cream hover:text-primary hover:border-primary transition-colors cursor-pointer"
          title={t('nav.open_menu')}
          aria-label={t('nav.open_menu')}
        >
          <span className="material-symbols-outlined text-xl">menu</span>
        </button>

        <div
          id="app-top-anchor"
          onClick={() => {
            navigate('/');
            scrollToTop();
          }}
          className="flex items-center justify-center gap-2 flex-1 min-w-0 px-1 cursor-pointer"
        >
          <img
            src="/favicon.png"
            alt={t('app.full_name')}
            className="size-6 object-cover border border-brand-border shrink-0"
          />
          <div className="flex flex-col items-start min-w-0">
            <h1 className="font-heading text-lg font-bold tracking-tight text-slate-100 leading-tight truncate max-w-full">
              {t('app.title')}
            </h1>
            <p className="text-[9px] uppercase tracking-[0.2em] text-brand-muted font-semibold truncate max-w-full">
              {t('shells.editorial.edition_label')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <NotificationCenter />

          <div className="relative flex items-center" ref={langMenuRef}>
            <button
              type="button"
              onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
              className="flex items-center gap-1 px-2 h-9 rounded-none border border-brand-border bg-background-dark text-brand-cream hover:border-primary text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
              title={t('nav.switch_language')}
              aria-label={t('nav.switch_language')}
              aria-expanded={isLangMenuOpen}
            >
              <span>{currentLangMeta.name}</span>
              {currentLangMeta.flagUrl && (
                <img
                  src={currentLangMeta.flagUrl}
                  alt=""
                  className="h-[10px] w-[14px] object-cover border border-white/20 shrink-0"
                />
              )}
            </button>

            {isLangMenuOpen && (
              <div className="absolute right-0 top-11 z-[60] w-32 bg-surface-dark border border-brand-border rounded-none p-1 shadow-xl space-y-0.5">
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
                        <span>{meta.name}</span>
                        {meta.flagUrl && (
                          <img
                            src={meta.flagUrl}
                            alt=""
                            className="h-[10px] w-[14px] object-cover border border-white/20 shrink-0"
                          />
                        )}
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
        </div>
      </header>

      {/* Editorial Mobile Slide-Over Drawer */}
      {isMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-[70] flex overflow-hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={closeMenu}
          />

          <div className="relative z-10 w-4/5 max-w-xs bg-surface-dark border-r border-brand-border h-full flex flex-col shadow-2xl animate-in slide-in-from-left duration-300 rounded-none">
            <div className="flex items-center justify-between p-4 border-b border-brand-border bg-background-dark">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-primary text-xl">restaurant_menu</span>
                <span className="font-heading text-sm font-bold text-slate-100 truncate">
                  {t('app.full_name')}
                </span>
              </div>
              <button
                type="button"
                onClick={closeMenu}
                className="text-brand-muted hover:text-primary p-1 transition-colors cursor-pointer"
                aria-label={t('common.buttons.close')}
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <div className="p-4 border-b border-brand-border flex items-center gap-3 bg-brand-surface">
              <div className="size-10 rounded-none bg-primary/15 border border-primary/40 flex items-center justify-center text-primary font-black text-base uppercase overflow-hidden shrink-0">
                {userAvatar ? (
                  <img
                    src={userAvatar}
                    alt="Avatar"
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
                  className="w-full h-full items-center justify-center"
                >
                  {userInitial}
                </span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold text-slate-100 truncate">
                  {isGuest ? t('nav.guest_user') : userName}
                </span>
                <span className="text-[10px] text-primary font-bold uppercase tracking-wider truncate">
                  {isGuest ? t('nav.not_logged_in') : userRole}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-1">
              {[
                { to: '/', icon: 'home', label: t('nav.recipes'), exact: true },
                { to: '/pantry', icon: 'kitchen', label: t('nav.pantry') },
                { to: '/shopping-list', icon: 'shopping_cart', label: t('nav.shopping_list', 'Shopping List'), badge: shoppingList.length },
                { to: '/scanner', icon: 'qr_code_scanner', label: t('nav.scanner') },
                { to: '/saved', icon: 'bookmark', label: t('nav.saved') },
                { to: '/ai-assistant', icon: 'smart_toy', label: t('nav.ai') },
                { to: '/seasonal', icon: 'eco', label: t('desktop_nav.seasonal_menu') },
                { to: '/cuisines', icon: 'public', label: t('desktop_nav.cuisines') },
                { to: '/planner', icon: 'calendar_month', label: t('desktop_nav.weekly_planner') },
                { to: '/events', icon: 'event', label: t('nav.events') },
                { to: '/community', icon: 'groups', label: t('nav.community') },
                {
                  to: isGuest ? '/login' : '/profile',
                  icon: isGuest ? 'login' : 'person',
                  label: isGuest ? t('nav.login_register') : t('nav.my_profile')
                },
              ].map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={Boolean(item.exact)}
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-3 px-3 py-2.5 rounded-none border-l-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-primary bg-primary/10 text-primary font-bold'
                        : 'border-transparent text-brand-cream hover:bg-primary/5 hover:text-primary'
                    }`
                  }
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="material-symbols-outlined text-lg shrink-0">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge > 0 && (
                    <span className="px-2 py-0.5 rounded-none bg-primary/15 text-primary border border-primary/30 text-[10px] font-bold shrink-0">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              ))}

              {isStaff && (
                <div className="pt-2.5 mt-2.5 border-t border-brand-border space-y-1">
                  <p className="px-3 pb-1 text-[10px] uppercase tracking-[0.18em] font-bold text-brand-muted">
                    {t('nav.admin')}
                  </p>
                  <NavLink
                    to="/admin"
                    end
                    onClick={closeMenu}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-none border-l-2 text-xs font-semibold transition-colors ${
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
                      onClick={closeMenu}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 rounded-none border-l-2 text-xs font-semibold transition-colors ${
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
                    onClick={closeMenu}
                    className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-none bg-primary text-on-primary text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-lg">add</span>
                    <span>{t('nav.add_recipe')}</span>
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

              <div className="flex items-center justify-between gap-1">
                {SUPPORTED_LANGUAGES.map((code) => {
                  const meta = LANGUAGE_LABELS[code] || { name: code.toUpperCase() };
                  const isSelected = currentLang === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => selectLanguage(code)}
                      className={`flex-1 py-1.5 px-1 rounded-none text-[10px] font-bold border transition-colors ${
                        isSelected
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface-dark text-brand-cream border-brand-border hover:border-primary'
                      }`}
                      title={meta.fullName || meta.name}
                    >
                      {meta.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {children}

      {/* Clean Crisp Editorial Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-surface-dark border-t border-brand-border rounded-none max-w-md mx-auto">
        <div className="grid grid-cols-6 divide-x divide-brand-border">
          <NavLink
            to="/"
            end
            onClick={scrollToTop}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive ? 'text-primary bg-primary/10' : 'text-brand-muted hover:text-primary'
              }`
            }
          >
            <span className="material-symbols-outlined text-xl">home</span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {t('nav.recipes')}
            </span>
          </NavLink>

          <NavLink
            to="/pantry"
            onClick={scrollToTop}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive ? 'text-primary bg-primary/10' : 'text-brand-muted hover:text-primary'
              }`
            }
          >
            <span className="material-symbols-outlined text-xl">kitchen</span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {t('nav.pantry')}
            </span>
          </NavLink>

          <NavLink
            to="/scanner"
            onClick={scrollToTop}
            title={t('nav.scanner')}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive
                  ? 'bg-primary text-on-primary'
                  : 'text-primary bg-primary/5 hover:bg-primary/15'
              }`
            }
          >
            <span className="material-symbols-outlined text-xl">qr_code_scanner</span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {t('nav.scanner')}
            </span>
          </NavLink>

          <NavLink
            to="/shopping-list"
            onClick={scrollToTop}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive ? 'text-primary bg-primary/10' : 'text-brand-muted hover:text-primary'
              }`
            }
          >
            <span className="relative inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-xl">shopping_cart</span>
              {shoppingList.length > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[14px] h-3.5 px-1 bg-primary text-on-primary text-[8px] font-black flex items-center justify-center leading-none">
                  {shoppingList.length > 99 ? '99+' : shoppingList.length}
                </span>
              )}
            </span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {t('nav.shopping_list_short', 'Shop')}
            </span>
          </NavLink>

          <NavLink
            to="/saved"
            onClick={scrollToTop}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive ? 'text-primary bg-primary/10' : 'text-brand-muted hover:text-primary'
              }`
            }
          >
            <span className="material-symbols-outlined text-xl">bookmark</span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {t('nav.saved')}
            </span>
          </NavLink>

          <NavLink
            to={isGuest ? '/login' : '/profile'}
            onClick={scrollToTop}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 py-2.5 px-0.5 min-w-0 transition-colors ${
                isActive ? 'text-primary bg-primary/10' : 'text-brand-muted hover:text-primary'
              }`
            }
          >
            <span className="material-symbols-outlined text-xl">
              {isGuest ? 'login' : 'person'}
            </span>
            <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-tight sm:tracking-wider truncate max-w-full">
              {isGuest ? t('nav.login') : t('nav.profile')}
            </span>
          </NavLink>
        </div>
      </nav>
    </>
  );
};

export default EditorialMobileShell;
