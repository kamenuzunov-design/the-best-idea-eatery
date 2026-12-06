/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect } from 'react';
import { doc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { ROLES } from '../constants/roles';
import {
  DEFAULT_TEMPLATE_ID,
  normalizeTemplateId,
  getTemplateMeta,
} from '../templates/registry';

const ThemeContext = createContext();

const STORAGE_KEY = 'app_theme';
const TEMPLATE_STORAGE_KEY = 'app_template';

export const ThemeProvider = ({ children }) => {
  const { user } = useAuth();
  const currentUid = user?.uid && user?.role !== ROLES.GUEST ? user.uid : null;
  const userProfileTheme =
    user?.preferences?.theme === 'light' || user?.preferences?.theme === 'dark'
      ? user.preferences.theme
      : null;

  const [theme, setThemeState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [templateId, setTemplateId] = useState(() => {
    try {
      const saved = localStorage.getItem(TEMPLATE_STORAGE_KEY);
      if (saved) {
        return normalizeTemplateId(saved);
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TEMPLATE_ID;
  });

  // Track previous user UID and Firestore profile theme to adjust state during render
  // (Official React pattern: adjusting state when props change without effect setState cascades)
  const [prevUid, setPrevUid] = useState(currentUid);
  const [prevProfileTheme, setPrevProfileTheme] = useState(userProfileTheme);

  if (prevUid !== currentUid) {
    setPrevUid(currentUid);
    setPrevProfileTheme(userProfileTheme);
    const targetTheme = userProfileTheme || 'dark';
    setThemeState(targetTheme);
    try {
      localStorage.setItem(STORAGE_KEY, targetTheme);
    } catch {
      // ignore
    }
  } else if (prevProfileTheme !== userProfileTheme) {
    setPrevProfileTheme(userProfileTheme);
    if (userProfileTheme) {
      setThemeState(userProfileTheme);
      try {
        localStorage.setItem(STORAGE_KEY, userProfileTheme);
      } catch {
        // ignore
      }
    }
  }

  // Real-time Firestore listener for global CMS template (settings/appearance)
  useEffect(() => {
    const appearanceRef = doc(db, 'settings', 'appearance');
    const unsubscribe = onSnapshot(
      appearanceRef,
      (snap) => {
        if (snap.exists()) {
          const nextId = normalizeTemplateId(snap.data()?.templateId);
          setTemplateId(nextId);
          try {
            localStorage.setItem(TEMPLATE_STORAGE_KEY, nextId);
          } catch {
            // ignore storage errors
          }
        } else if (!snap.metadata?.fromCache) {
          setTemplateId(DEFAULT_TEMPLATE_ID);
          try {
            localStorage.setItem(TEMPLATE_STORAGE_KEY, DEFAULT_TEMPLATE_ID);
          } catch {
            // ignore storage errors
          }
        }
      },
      (err) => {
        console.warn('Could not sync global appearance template:', err?.message || err);
      }
    );

    return () => unsubscribe();
  }, []);

  // Apply theme class to <html> element
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  }, [theme]);

  // Apply template data attribute to <html> element
  useEffect(() => {
    document.documentElement.dataset.template = templateId;
  }, [templateId]);

  const setTheme = async (nextTheme) => {
    const normalized = nextTheme === 'light' ? 'light' : 'dark';
    setThemeState(normalized);
    try {
      localStorage.setItem(STORAGE_KEY, normalized);
    } catch {
      // ignore
    }

    if (user?.uid && user?.role !== ROLES.GUEST) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          'preferences.theme': normalized
        });
      } catch (err) {
        console.warn('Could not persist theme preference to Firestore:', err.message);
      }
    }
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const templateMeta = getTemplateMeta(templateId);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        isLight: theme === 'light',
        setTheme,
        toggleTheme,
        templateId,
        templateMeta
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: 'dark',
      isDark: true,
      isLight: false,
      setTheme: () => {},
      toggleTheme: () => {},
      templateId: DEFAULT_TEMPLATE_ID,
      templateMeta: getTemplateMeta(DEFAULT_TEMPLATE_ID)
    };
  }
  return ctx;
};
