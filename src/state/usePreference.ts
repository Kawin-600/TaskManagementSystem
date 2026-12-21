import { useCallback, useSyncExternalStore, type SetStateAction } from 'react';
import { useAuth } from './AuthContext';

const event = 'taskflow:preferences';
const memory = new Map<string, string>();
function subscribe(notify: () => void) {
  window.addEventListener(event, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(event, notify);
    window.removeEventListener('storage', notify);
  };
}

export function usePreference<T>(name: string, initial: T) {
  const { currentUser } = useAuth();
  const key = 'taskflow.ui.' + (currentUser?.id ?? 'guest') + '.' + name;
  const read = useCallback(() => {
    if (memory.has(key)) return memory.get(key)!;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }, [key]);
  const raw = useSyncExternalStore(subscribe, read);
  const parse = (value: string | null): T => {
    try {
      return value === null ? initial : JSON.parse(value) ?? initial;
    } catch {
      return initial;
    }
  };
  function save(action: SetStateAction<T>) {
    const value = typeof action === 'function' ? (action as (v: T) => T)(parse(read())) : action;
    const serialized = JSON.stringify(value);
    try {
      localStorage.setItem(key, serialized);
      memory.delete(key);
    } catch {
      memory.set(key, serialized);
    }
    window.dispatchEvent(new Event(event));
  }
  return [parse(raw), save] as const;
}
