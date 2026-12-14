import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import './index.css';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';

// Synchronize default Archival Noir dark theme before first paint (unless user chose light)
(() => {
  try {
    const rawTheme = window.localStorage.getItem('columnfolio_theme');
    const mode = rawTheme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = mode;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  } catch {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.classList.add('dark');
  }
})();

createRoot(document.getElementById('root')!).render(<App />);
