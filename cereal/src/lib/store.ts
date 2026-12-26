import { useSyncExternalStore } from "react";

/** A value that components can watch. */
export class Store<T extends object> {
  #value: T;
  #listeners = new Set<() => void>();

  constructor(value: T) {
    this.#value = value;
  }

  get = () => this.#value;

  set(change: Partial<T>) {
    this.#value = { ...this.#value, ...change };
    for (const listener of this.#listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
}

export const useStore = <T extends object>(store: Store<T>) =>
  useSyncExternalStore(store.subscribe, store.get);
