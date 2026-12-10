'use strict';

class MemoryStorage {
  constructor() {
    this._store = new Map();
  }

  get length() {
    return this._store.size;
  }

  clear() {
    this._store.clear();
  }

  getItem(key) {
    const k = String(key);
    return this._store.has(k) ? this._store.get(k) : null;
  }

  key(index) {
    if (index < 0 || index >= this._store.size) return null;
    let i = 0;
    for (const k of this._store.keys()) {
      if (i === index) return k;
      i++;
    }
    return null;
  }

  removeItem(key) {
    this._store.delete(String(key));
  }

  setItem(key, value) {
    this._store.set(String(key), String(value));
  }
}

function installMemoryStorage() {
  globalThis.Storage = MemoryStorage;
  globalThis.localStorage = new MemoryStorage();
}

module.exports = { installMemoryStorage };
