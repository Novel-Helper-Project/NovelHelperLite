import { markRaw, shallowRef } from 'vue';
import type { Component } from 'vue';
import { Disposable } from '@anh/compat-core';

type Overlay = { id: number; component: Component };
export const workbenchOverlays = shallowRef<readonly Overlay[]>([]);
let nextId = 1;

/** Internal shell mounting point. Extension ownership controls each overlay's lifetime. */
export function registerWorkbenchOverlay(component: Component) {
  const overlay = { id: nextId++, component: markRaw(component) };
  workbenchOverlays.value = [...workbenchOverlays.value, overlay];
  return new Disposable(() => {
    workbenchOverlays.value = workbenchOverlays.value.filter(value => value !== overlay);
  });
}
