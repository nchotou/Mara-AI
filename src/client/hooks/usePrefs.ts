import { useCallback, useEffect, useState } from 'react';
import { loadPrefs, savePrefs } from '../lib/prefs.ts';
import type { Prefs, PrefsStorage } from '../lib/prefs.ts';

export type UpdatePrefs = (change: Partial<Prefs>) => void;

const NO_STORAGE: PrefsStorage = { getItem: () => null, setItem: () => {} };

/** A browser that blocks storage can throw at the mere mention of `localStorage`, so reaching for it is guarded too. */
function browserStorage(): PrefsStorage {
  try {
    return window.localStorage ?? NO_STORAGE;
  } catch {
    return NO_STORAGE;
  }
}

/** Preferences kept in this browser. Changes apply at once and are saved when possible. */
export function usePrefs(): [Prefs, UpdatePrefs] {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(browserStorage()));

  useEffect(() => {
    // If the browser refuses storage the choice still holds for this visit.
    savePrefs(browserStorage(), prefs);
  }, [prefs]);

  const update = useCallback<UpdatePrefs>((change) => setPrefs((previous) => ({ ...previous, ...change })), []);
  return [prefs, update];
}
