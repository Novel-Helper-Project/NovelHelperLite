import { onBeforeUnmount, onMounted, reactive, readonly } from 'vue';
import { isMobileDevice, supportsVirtualKeyboardAPI } from './inputMethodAdapter';

export interface ViewportMetricsInput {
  innerWidth: number;
  innerHeight: number;
  baselineHeight?: number;
  visualWidth?: number;
  visualHeight?: number;
  visualOffsetTop?: number;
  virtualKeyboardHeight?: number;
  isTouchDevice: boolean;
}

export interface MobileViewportMetrics {
  viewportWidth: number;
  viewportHeight: number;
  viewportOffsetTop: number;
  visibleBottom: number;
  keyboardHeight: number;
  keyboardVisible: boolean;
  isCompactViewport: boolean;
  isTouchDevice: boolean;
  useMobileCompletionDock: boolean;
}

const KEYBOARD_DELTA_THRESHOLD = 100;

/**
 * Pure calculation of the visible editing viewport above any soft keyboard / IME.
 * Handles VirtualKeyboard overlay mode, VisualViewport resize mode, and Android adjustResize mode.
 */
export function computeVisibleViewportMetrics(
  input: ViewportMetricsInput,
): MobileViewportMetrics {
  const innerWidth = Math.max(1, Math.round(input.innerWidth || 0));
  const innerHeight = Math.max(1, Math.round(input.innerHeight || 0));
  const baselineHeight =
    typeof input.baselineHeight === 'number' && input.baselineHeight > innerHeight
      ? Math.round(input.baselineHeight)
      : innerHeight;
  const visualWidth =
    typeof input.visualWidth === 'number' && input.visualWidth > 0
      ? Math.round(input.visualWidth)
      : innerWidth;
  const rawVisualHeight =
    typeof input.visualHeight === 'number' && input.visualHeight > 0
      ? Math.round(input.visualHeight)
      : innerHeight;
  const offsetTop =
    typeof input.visualOffsetTop === 'number' && input.visualOffsetTop > 0
      ? Math.round(input.visualOffsetTop)
      : 0;
  const vkHeight =
    typeof input.virtualKeyboardHeight === 'number' && input.virtualKeyboardHeight > 0
      ? Math.round(input.virtualKeyboardHeight)
      : 0;

  let keyboardHeight = 0;
  let visibleHeight = rawVisualHeight;
  const visualDelta = Math.max(0, innerHeight - rawVisualHeight - offsetTop);
  // In Capacitor/Android WebView adjustResize mode, innerHeight and visualHeight shrink together.
  const resizeDelta = Math.max(0, baselineHeight - innerHeight);
  const alreadyResizedBy = Math.max(0, baselineHeight - rawVisualHeight);

  if (vkHeight > 0) {
    keyboardHeight = vkHeight;
    // Never subtract vkHeight a second time if adjustResize / resizes-content already shrank the viewport.
    visibleHeight =
      alreadyResizedBy >= KEYBOARD_DELTA_THRESHOLD
        ? Math.max(160, rawVisualHeight)
        : Math.max(160, rawVisualHeight - vkHeight);
  } else {
    const delta = Math.max(visualDelta, resizeDelta);
    if (input.isTouchDevice && delta >= KEYBOARD_DELTA_THRESHOLD) {
      keyboardHeight = delta;
    }
    visibleHeight = Math.max(160, rawVisualHeight);
  }

  const visibleBottom = Math.min(innerHeight, offsetTop + visibleHeight);
  const keyboardVisible = keyboardHeight > 0;
  const isCompactViewport = visualWidth <= 768;
  const useMobileCompletionDock = isCompactViewport || (input.isTouchDevice && keyboardVisible);

  return {
    viewportWidth: visualWidth,
    viewportHeight: visibleHeight,
    viewportOffsetTop: offsetTop,
    visibleBottom,
    keyboardHeight,
    keyboardVisible,
    isCompactViewport,
    isTouchDevice: input.isTouchDevice,
    useMobileCompletionDock,
  };
}

export interface CompletionPopupLayoutInput {
  anchorX: number;
  anchorTop: number;
  anchorBottom: number;
  hasDoc: boolean;
  innerHeight: number;
  metrics: MobileViewportMetrics;
}

export interface CompletionPopupLayoutResult {
  mode: 'mobile-dock' | 'floating';
  flipUp: boolean;
  style: Record<string, string>;
}

/**
 * Computes completion popup geometry:
 * - On mobile / compact screens or when soft keyboard is visible: docks directly above the IME.
 * - On desktop: floats cleanly inside the visible viewport, flipping above the caret when needed.
 */
export function computeCompletionPopupLayout(
  input: CompletionPopupLayoutInput,
): CompletionPopupLayoutResult {
  const { metrics, innerHeight } = input;
  if (metrics.useMobileCompletionDock) {
    const bottomOffset = Math.max(6, innerHeight - metrics.visibleBottom + 6);
    return {
      mode: 'mobile-dock',
      flipUp: true,
      style: {
        left: '8px',
        right: '8px',
        bottom: `${bottomOffset}px`,
      },
    };
  }

  const margin = 8;
  const vw = metrics.viewportWidth;
  const estWidth = Math.min(input.hasDoc ? 620 : 320, Math.max(240, vw - margin * 2));
  const maxPopupHeight = Math.min(260, Math.max(140, Math.floor(metrics.viewportHeight * 0.48)));
  const left = Math.max(margin, Math.min(Math.round(input.anchorX), vw - estWidth - margin));

  const visibleTop = metrics.viewportOffsetTop + margin;
  const visibleBottom = metrics.visibleBottom - margin;
  const spaceBelow = visibleBottom - input.anchorBottom;
  const spaceAbove = input.anchorTop - visibleTop;
  const flipUp = spaceBelow < maxPopupHeight && spaceAbove > spaceBelow;

  if (flipUp) {
    const bottom = Math.max(margin, innerHeight - input.anchorTop + 4);
    const availableHeight = Math.max(120, Math.min(maxPopupHeight, Math.floor(spaceAbove - 4)));
    return {
      mode: 'floating',
      flipUp: true,
      style: {
        left: `${left}px`,
        bottom: `${bottom}px`,
        maxHeight: `${availableHeight}px`,
      },
    };
  }

  const top = Math.max(visibleTop, Math.round(input.anchorBottom + 4));
  const availableHeight = Math.max(120, Math.min(maxPopupHeight, Math.floor(spaceBelow - 4)));
  return {
    mode: 'floating',
    flipUp: false,
    style: {
      left: `${left}px`,
      top: `${top}px`,
      maxHeight: `${availableHeight}px`,
    },
  };
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isMobileDevice()) return true;
  try {
    return window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  } catch {
    return false;
  }
}

export function isTouchViewportDevice(): boolean {
  return detectTouchDevice();
}

let lastOrientationLandscape: boolean | null = null;
let baselineHeightForOrientation = 0;

export function detectLandscapeOrientation(input: {
  orientationType?: string;
  screenWidth?: number;
  screenHeight?: number;
  innerWidth: number;
  innerHeight: number;
}): boolean {
  if (input.orientationType) {
    return input.orientationType.startsWith('landscape');
  }
  if (
    typeof input.screenWidth === 'number' &&
    input.screenWidth > 0 &&
    typeof input.screenHeight === 'number' &&
    input.screenHeight > 0 &&
    input.screenWidth !== input.screenHeight
  ) {
    return input.screenWidth > input.screenHeight;
  }
  return input.innerWidth > input.innerHeight;
}

function readCurrentMetrics(): MobileViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      viewportWidth: 1280,
      viewportHeight: 800,
      viewportOffsetTop: 0,
      visibleBottom: 800,
      keyboardHeight: 0,
      keyboardVisible: false,
      isCompactViewport: false,
      isTouchDevice: false,
      useMobileCompletionDock: false,
    };
  }
  const orientationType =
    typeof window.screen?.orientation?.type === 'string' ? window.screen.orientation.type : undefined;
  const isLandscape = detectLandscapeOrientation({
    ...(orientationType ? { orientationType } : {}),
    ...(typeof window.screen?.width === 'number' ? { screenWidth: window.screen.width } : {}),
    ...(typeof window.screen?.height === 'number' ? { screenHeight: window.screen.height } : {}),
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  });
  if (lastOrientationLandscape !== isLandscape) {
    lastOrientationLandscape = isLandscape;
    baselineHeightForOrientation = window.innerHeight;
  } else if (window.innerHeight > baselineHeightForOrientation) {
    baselineHeightForOrientation = window.innerHeight;
  }

  const vv = window.visualViewport;
  const vk = supportsVirtualKeyboardAPI()
    ? (navigator as unknown as { virtualKeyboard?: { boundingRect?: DOMRect } }).virtualKeyboard
    : undefined;

  return computeVisibleViewportMetrics({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    baselineHeight: baselineHeightForOrientation,
    ...(vv ? { visualWidth: vv.width, visualHeight: vv.height, visualOffsetTop: vv.offsetTop } : {}),
    ...(vk?.boundingRect ? { virtualKeyboardHeight: vk.boundingRect.height } : {}),
    isTouchDevice: detectTouchDevice(),
  });
}

const sharedState = reactive<MobileViewportMetrics>(readCurrentMetrics());
let listenerRefCount = 0;
let teardownListeners: (() => void) | null = null;

function syncDocumentViewportVars(metrics: MobileViewportMetrics): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--keyboard-inset-height', `${metrics.keyboardHeight}px`);
  const needsExplicitHeight =
    metrics.keyboardVisible &&
    typeof window !== 'undefined' &&
    metrics.viewportHeight < window.innerHeight - 2;
  if (needsExplicitHeight) {
    root.style.setProperty('--app-viewport-height', `${metrics.viewportHeight}px`);
  } else {
    root.style.removeProperty('--app-viewport-height');
  }
  root.classList.toggle('mobile-keyboard-open', metrics.keyboardVisible);
  root.classList.toggle('mobile-compact-viewport', metrics.isCompactViewport);
}

function updateSharedMetrics(): void {
  const next = readCurrentMetrics();
  Object.assign(sharedState, next);
  syncDocumentViewportVars(next);
}

function attachGlobalListeners(): void {
  if (typeof window === 'undefined' || teardownListeners) return;
  updateSharedMetrics();

  let rafId = 0;
  const scheduleUpdate = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      updateSharedMetrics();
    });
  };

  window.addEventListener('resize', scheduleUpdate, { passive: true });
  window.addEventListener('orientationchange', scheduleUpdate, { passive: true });
  window.visualViewport?.addEventListener('resize', scheduleUpdate);
  window.visualViewport?.addEventListener('scroll', scheduleUpdate);

  const vk = supportsVirtualKeyboardAPI()
    ? (navigator as unknown as {
        virtualKeyboard?: {
          addEventListener?: (event: string, handler: () => void) => void;
          removeEventListener?: (event: string, handler: () => void) => void;
        };
      }).virtualKeyboard
    : undefined;
  vk?.addEventListener?.('geometrychange', scheduleUpdate);

  teardownListeners = () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', scheduleUpdate);
    window.removeEventListener('orientationchange', scheduleUpdate);
    window.visualViewport?.removeEventListener('resize', scheduleUpdate);
    window.visualViewport?.removeEventListener('scroll', scheduleUpdate);
    vk?.removeEventListener?.('geometrychange', scheduleUpdate);
    teardownListeners = null;
  };
}

/**
 * Shared reactive mobile viewport & virtual keyboard tracker.
 * Automatically updates `--app-viewport-height`, `--keyboard-inset-height`,
 * and `html.mobile-keyboard-open` while any consumer is mounted.
 */
export function useMobileViewport() {
  onMounted(() => {
    listenerRefCount++;
    attachGlobalListeners();
    updateSharedMetrics();
  });

  onBeforeUnmount(() => {
    listenerRefCount = Math.max(0, listenerRefCount - 1);
    if (listenerRefCount === 0) {
      teardownListeners?.();
    }
  });

  return readonly(sharedState);
}
