import { useSyncExternalStore } from 'react';

const desktopQuery = matchMedia('(min-width: 1024px)');
const finePointerQuery = matchMedia('(pointer: fine)');
const subscribe = (notify: () => void) => {
  desktopQuery.addEventListener('change', notify);
  return () => desktopQuery.removeEventListener('change', notify);
};
const subscribeFinePointer = (notify: () => void) => {
  finePointerQuery.addEventListener('change', notify);
  return () => finePointerQuery.removeEventListener('change', notify);
};

/** True when the persistent session sidebar is shown (≥1024px). */
export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => desktopQuery.matches);
}

/** True when the primary input is a precise pointer, usually a desktop mouse/trackpad. */
export function useFinePointer(): boolean {
  return useSyncExternalStore(subscribeFinePointer, () => finePointerQuery.matches);
}
