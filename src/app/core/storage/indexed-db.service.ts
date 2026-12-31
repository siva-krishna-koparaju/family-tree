import { Injectable } from '@angular/core';

const DATABASE_NAME = 'kinship-local';
const DATABASE_VERSION = 1;

@Injectable({ providedIn: 'root' })
export class IndexedDbService {
  private databasePromise?: Promise<IDBDatabase>;

  open(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('This browser does not support IndexedDB.'));
    }

    this.databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains('families')) {
          database.createObjectStore('families', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('people')) {
          const people = database.createObjectStore('people', { keyPath: 'id' });
          people.createIndex('familyId', 'familyId', { unique: false });
        }
        if (!database.objectStoreNames.contains('relationships')) {
          const relationships = database.createObjectStore('relationships', { keyPath: 'id' });
          relationships.createIndex('familyId', 'familyId', { unique: false });
          relationships.createIndex('fromPersonId', 'fromPersonId', { unique: false });
          relationships.createIndex('toPersonId', 'toPersonId', { unique: false });
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
      request.onerror = () => reject(request.error ?? new Error('Unable to open local database.'));
      request.onblocked = () => reject(new Error('The local database upgrade is blocked by another open tab.'));
    });

    return this.databasePromise;
  }

  async getAll<T>(storeName: string): Promise<T[]> {
    const database = await this.open();
    return this.runRequest<T[]>(database, storeName, (store) => store.getAll());
  }

  async put<T>(storeName: string, value: T): Promise<void> {
    const database = await this.open();
    await this.runRequest<IDBValidKey>(database, storeName, (store) => store.put(value));
  }

  async delete(storeName: string, id: string): Promise<void> {
    const database = await this.open();
    await this.runRequest<undefined>(database, storeName, (store) => store.delete(id));
  }

  private runRequest<T>(
    database: IDBDatabase,
    storeName: string,
    createRequest: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite');
      const request = createRequest(transaction.objectStore(storeName));

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Local database operation failed.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Local database transaction aborted.'));
    });
  }
}