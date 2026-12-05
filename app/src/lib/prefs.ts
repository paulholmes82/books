// Small display choices remembered on the phone (not synced).
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';

export function usePhonePref<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    SecureStore.getItemAsync(`reads.pref.${key}`).then((v) => { if (v) setValue(v as T); }).catch(() => {});
  }, [key]);
  const set = (v: T) => {
    setValue(v);
    SecureStore.setItemAsync(`reads.pref.${key}`, v).catch(() => {});
  };
  return [value, set];
}
