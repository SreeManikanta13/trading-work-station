import { useSyncExternalStore } from 'react';

/**
 * A shared one-second clock that drives all mock market panels, so every panel
 * re-renders on the same tick. The interval only runs while something is subscribed.
 */
const listeners = new Set<() => void>();
let currentSecondMs = floorToSecond(Date.now());
let timer: number | undefined;

function floorToSecond(ms: number): number {
  return Math.floor(ms / 1000) * 1000;
}

function tick() {
  const next = floorToSecond(Date.now());
  if (next !== currentSecondMs) {
    currentSecondMs = next;
    listeners.forEach((listener) => {
      listener();
    });
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === undefined) {
    currentSecondMs = floorToSecond(Date.now());
    timer = window.setInterval(tick, 250);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

function getSnapshot(): number {
  return currentSecondMs;
}

/** Current time in epoch milliseconds, floored to the second and updated every second. */
export function useMarketTime(): number {
  return useSyncExternalStore(subscribe, getSnapshot);
}
