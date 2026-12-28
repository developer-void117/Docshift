'use strict';
/* Sets light or dark before the page is drawn, so it never flashes the wrong one. */
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeChoice = () => { try { return JSON.parse(localStorage.getItem('docshift.theme')) || 'auto'; } catch { return 'auto'; } };
const themeNow = (v = themeChoice()) => v === 'auto' ? (systemDark.matches ? 'dark' : 'light') : v;
document.documentElement.dataset.theme = themeNow();
