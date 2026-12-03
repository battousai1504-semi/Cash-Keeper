import {useCallback, useContext} from 'react';
import type {Kind} from '../../shared/types';
import {useToast} from '../components/ui';
import {t} from '../i18n';
import {StoreContext} from './hooks';

/** How long the Undo button stays on screen. Photos are only deleted after it is gone. */
const UNDO_MS = 5500;

/**
 * Deletes records right away and shows a toast with Undo, instead of asking first.
 * Undo writes the records back. Attached photos are removed only once Undo is no longer offered.
 */
export function useRemoveWithUndo() {
  const store = useContext(StoreContext);
  const toast = useToast();
  return useCallback(async (items: {kind: Kind; id: string}[], message: string, photoIds: (string | undefined)[] = []) => {
    if (!store) return;
    // Raw records (not the translated copies from store.get) so names stay as the user saved them.
    const saved = items.map(item => ({kind: item.kind, id: item.id, data: store.data[item.kind].get(item.id) ?? null}))
      .filter(item => item.data !== null);
    if (!saved.length) return;
    await store.commit(saved.map(item => ({kind: item.kind, id: item.id, data: null})));
    let undone = false;
    const timer = setTimeout(() => {
      if (!undone) for (const id of photoIds) store.deletePhoto(id);
    }, UNDO_MS + 500);
    toast(message, 'ok', {
      label: t('Hoàn tác'),
      onSelect: () => {
        undone = true;
        clearTimeout(timer);
        void store.commit(saved).then(() => toast(t('Đã khôi phục')));
      },
    });
  }, [store, toast]);
}
