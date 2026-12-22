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

const preferenceKey = (userId: string, name: string) => 'taskflow.ui.' + userId + '.' + name;
function readRaw(key: string) {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function parse<T>(value: string | null, initial: T): T {
  try {
    return value === null ? initial : JSON.parse(value) ?? initial;
  } catch {
    return initial;
  }
}

// For event handlers that only know which project's settings to read at interaction time.
export function readPreference<T>(userId: string, name: string, initial: T) {
  return parse(readRaw(preferenceKey(userId, name)), initial);
}

export function usePreference<T>(name: string, initial: T) {
  const { currentUser } = useAuth();
  const key = preferenceKey(currentUser?.id ?? 'guest', name);
  const read = useCallback(() => readRaw(key), [key]);
  const raw = useSyncExternalStore(subscribe, read);
  function save(action: SetStateAction<T>) {
    const value = typeof action === 'function' ? (action as (v: T) => T)(parse(read(), initial)) : action;
    const serialized = JSON.stringify(value);
    try {
      localStorage.setItem(key, serialized);
      memory.delete(key);
    } catch {
      memory.set(key, serialized);
    }
    window.dispatchEvent(new Event(event));
  }
  return [parse(raw, initial), save] as const;
}
