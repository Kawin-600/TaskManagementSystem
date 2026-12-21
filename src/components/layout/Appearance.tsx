import { useLayoutEffect } from 'react';
import { usePreference } from '../../state/usePreference';

export function useTheme() {
  const [theme] = usePreference('theme', 'system');
  useLayoutEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme =
        theme === 'system' ? (media?.matches ? 'dark' : 'light') : theme);
    apply();
    media?.addEventListener?.('change', apply);
    return () => {
      media?.removeEventListener?.('change', apply);
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);
}

export function Appearance() {
  const [theme, setTheme] = usePreference('theme', 'system');
  return (
    <label className="mb-2 flex items-center justify-between gap-3 text-sm">
      ธีม
      <select
        aria-label="ธีม"
        value={theme}
        className="rounded-lg border bg-white p-2 text-slate-800"
        onChange={(e) => setTheme(e.target.value)}
      >
        <option value="light">สว่าง</option>
        <option value="dark">มืด</option>
        <option value="system">ตามเครื่อง</option>
      </select>
    </label>
  );
}
