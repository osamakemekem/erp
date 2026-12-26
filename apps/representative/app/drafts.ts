export type Draft = { scope: string; key: string; path: string; body: object; label: string; savedAt: number; rejected?: boolean };

async function storage<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('erp-field-sales', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts', { keyPath: ['scope','key'] }).createIndex('scope','scope');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction('drafts', mode);
      const result = work(transaction.objectStore('drafts'));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error('Draft storage was interrupted'));
    });
  } finally { database.close(); }
}

export const saveDraft = (draft: Draft) => storage('readwrite', (store) => store.put(draft));
export const removeDraft = (draft: Draft) => storage('readwrite', (store) => store.delete([draft.scope, draft.key]));
export async function loadDrafts(scope: string) {
  const drafts = await storage<Draft[]>('readonly', (store) => store.index('scope').getAll(scope));
  return drafts.sort((left, right) => left.savedAt - right.savedAt);
}
