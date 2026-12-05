// Not in theme-toggle.tsx: a 'use client' module would hand the server layout a reference, not the string.
export const THEME_KEY = 'home.theme';

/**
 * Runs inline in <head> before first paint, so a dark-mode user never sees a white flash.
 * Without a saved choice it is dark, as Quản lý dự án on HTQT opens.
 */
export const themeBootScript = `(function(){try{document.documentElement.dataset.theme=localStorage.getItem('${THEME_KEY}')||'dark'}catch(e){}})()`;
