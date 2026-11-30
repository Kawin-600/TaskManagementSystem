export interface GoogleSheetLink { url: string; selected: boolean; title?: string; synced?: boolean }
const key = 'taskflow.googleSheetLinks';
export function readGoogleSheetLinks(): GoogleSheetLink[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const value: unknown = JSON.parse(raw);
      if (Array.isArray(value)) return value.filter((item): item is GoogleSheetLink => typeof item?.url === 'string' && typeof item?.selected === 'boolean');
    }
    const old = localStorage.getItem('taskflow.googleSheetUrl');
    return old ? [{ url: old, selected: true }] : [];
  } catch { return []; }
}
export function saveGoogleSheetLinks(links: GoogleSheetLink[]): void { localStorage.setItem(key, JSON.stringify(links)); }
