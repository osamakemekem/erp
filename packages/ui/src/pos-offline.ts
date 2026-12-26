export type RegisterItem = {
  id: string; unitId: string; sku: string; barcode: string | null; name: string; price: string; taxPercent: string; taxInclusive: boolean;
};

export type CheckoutIntent = {
  idempotencyKey: string;
  lines: { productId: string; unitId: string; expectedPrice: string; quantity: string; discountPercent: string;
    traceInputs?: { code: string; quantity: string; expiresOn: string | null }[] }[];
  payments: { channelId: string; amount: string; reference: string | null }[];
};

export type PendingCheckout = { scope: string; intent: CheckoutIntent; savedAt: number; status?: number };
type CachedProduct = { scope: string; item: RegisterItem };

async function localStore<T>(name: 'pending' | 'catalog', mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | undefined): Promise<T | undefined> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('erp-pos', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('pending', { keyPath: ['scope', 'intent.idempotencyKey'] }).createIndex('scope', 'scope');
      open.result.createObjectStore('catalog', { keyPath: ['scope', 'item.id'] }).createIndex('scope', 'scope');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = database.transaction(name, mode);
      const task = work(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(task?.result);
      transaction.onabort = () => reject(transaction.error ?? new Error('The offline transaction was interrupted'));
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { database.close(); }
}

export const saveCheckout = (entry: PendingCheckout) => localStore('pending', 'readwrite', (store) => store.put(entry));
export const dropCheckout = (scope: string, key: string) => localStore('pending', 'readwrite', (store) => store.delete([scope, key]));
export async function pendingCheckouts(scope: string) {
  const rows = await localStore<PendingCheckout[]>('pending', 'readonly', (store) => store.index('scope').getAll(scope));
  return (rows ?? []).sort((a, b) => a.savedAt - b.savedAt);
}

export function rememberProducts(scope: string, products: RegisterItem[]) {
  return localStore('catalog', 'readwrite', (store) => {
    for (const item of products) store.put({ scope, item } satisfies CachedProduct);
    return undefined;
  });
}

export async function rememberedProducts(scope: string) {
  const rows = await localStore<CachedProduct[]>('catalog', 'readonly', (store) => store.index('scope').getAll(scope));
  return (rows ?? []).map(({ item }) => item);
}
