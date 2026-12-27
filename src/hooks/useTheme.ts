import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'fcn_tracker_theme';

function getSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): ThemeMode | null {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

export function useTheme() {
  const [explicitTheme, setExplicitTheme] = useState<ThemeMode | null>(() => readStoredTheme());
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(() => getSystemTheme());

  const resolvedTheme: ThemeMode = explicitTheme ?? systemTheme;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (explicitTheme) {
      root.setAttribute('data-theme', explicitTheme);
    } else {
      root.removeAttribute('data-theme');
    }
  }, [explicitTheme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setExplicitTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  return {
    theme: resolvedTheme,
    explicitTheme,
    setTheme,
    toggleTheme,
  };
}
