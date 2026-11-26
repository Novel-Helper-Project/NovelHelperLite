import { shallowRef, triggerRef } from 'vue';
import type * as vscode from 'vscode';
import { EventEmitter } from '@anh/compat-core';

export type QuickItem = vscode.QuickPickItem & { disabled?: boolean };
export type QuickRequest = {
  id: number;
  kind: 'pick' | 'input';
  title: string;
  placeholder: string;
  prompt: string;
  value: string;
  password: boolean;
  ignoreFocusOut: boolean;
  valueSelection?: readonly [number, number];
  busy: boolean;
  enabled: boolean;
  mutable: boolean;
  step: number | undefined;
  totalSteps: number | undefined;
  buttons: readonly vscode.QuickInputButton[];
  triggerButton: (button: vscode.QuickInputButton) => void;
  triggerItemButton?: (index: number, button: vscode.QuickInputButton) => void;
  keepScrollPosition?: boolean;
  canPickMany: boolean;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  items: QuickItem[];
  selected: number[];
  active: number;
  error: string;
  validationSeverity: number;
  accept: () => Promise<void>;
  cancel: () => void;
  change: (value: string) => void;
  choose: (index: number) => void;
  replaceItems?: (items: readonly (string | vscode.QuickPickItem)[]) => void;
  onActive?: (index: number) => void;
};
export const quickInput = shallowRef<QuickRequest | null>(null);
const queue: QuickRequest[] = [];
let nextId = 1;
let replacing = false;
const present = () => {
  if (!replacing && !quickInput.value) quickInput.value = queue.shift() ?? null;
};
const refresh = (request: QuickRequest) => {
  if (quickInput.value === request) triggerRef(quickInput);
};
export function quickInputItems(request: QuickRequest): { item: QuickItem; index: number }[] {
  const words = request.value
    .replace(/^>\s*/, '')
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return request.items.flatMap((item, index) => {
    if (Number(item.kind) === -1) return [{ item, index }];
    const text = [
      item.label,
      request.matchOnDescription ? item.description : '',
      request.matchOnDetail ? item.detail : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    const fuzzy = (word: string) => {
      let from = 0;
      for (const char of word) {
        const found = text.indexOf(char, from);
        if (found < 0) return false;
        from = found + 1;
      }
      return true;
    };
    return item.alwaysShow || words.every((word) => text.includes(word) || fuzzy(word))
      ? [{ item, index }]
      : [];
  });
}
export function moveQuickInput(delta: number) {
  const request = quickInput.value;
  if (!request || request.kind !== 'pick' || !request.enabled) return;
  const items = quickInputItems(request).filter(
    ({ item }) => Number(item.kind) !== -1 && !item.disabled,
  );
  if (!items.length) return;
  const index = items.findIndex((item) => item.index === request.active);
  request.active =
    items[
      index < 0 ? (delta < 0 ? items.length - 1 : 0) : (index + delta + items.length) % items.length
    ]!.index;
  request.onActive?.(request.active);
  refresh(request);
}
function enqueue<T>(request: QuickRequest, result: Promise<T>, token?: vscode.CancellationToken) {
  queue.push(request);
  if (quickInput.value?.mutable) quickInput.value.cancel();
  present();
  const cancellation = token?.onCancellationRequested(() => request.cancel());
  if (token?.isCancellationRequested) request.cancel();
  void result.then(
    () => cancellation?.dispose(),
    () => cancellation?.dispose(),
  );
  return result;
}
function finish(request: QuickRequest) {
  if (quickInput.value === request) quickInput.value = null;
  else {
    const index = queue.indexOf(request);
    if (index >= 0) queue.splice(index, 1);
  }
  present();
}
function base(kind: 'pick' | 'input'): QuickRequest {
  return {
    id: nextId++,
    kind,
    title: '',
    placeholder: '',
    prompt: '',
    value: '',
    password: false,
    ignoreFocusOut: false,
    busy: false,
    enabled: true,
    mutable: false,
    step: undefined,
    totalSteps: undefined,
    buttons: [],
    triggerButton: () => {},
    canPickMany: false,
    matchOnDescription: false,
    matchOnDetail: false,
    items: [],
    selected: [],
    active: -1,
    error: '',
    validationSeverity: 3,
    accept: async () => {},
    cancel: () => {},
    change: () => {},
    choose: () => {},
  };
}
export function showCodeQuickPick<T extends string | vscode.QuickPickItem>(
  items: readonly T[] | Thenable<readonly T[]>,
  options: vscode.QuickPickOptions = {},
  token?: vscode.CancellationToken,
  onRequest?: (request: QuickRequest) => void,
): Promise<T | T[] | undefined> {
  const request = base('pick');
  let values: readonly T[] = [],
    done = false;
  let resolve!: (value: T | T[] | undefined) => void;
  let reject!: (reason: unknown) => void;
  const result = new Promise<T | T[] | undefined>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  const close = (value?: T | T[]) => {
    if (done) return;
    done = true;
    finish(request);
    resolve(value);
  };
  Object.assign(request, {
    title: options.title ?? '',
    placeholder: options.placeHolder ?? '',
    canPickMany: options.canPickMany ?? false,
    matchOnDescription: options.matchOnDescription ?? false,
    matchOnDetail: options.matchOnDetail ?? false,
    ignoreFocusOut: options.ignoreFocusOut ?? false,
  });
  const selectActive = () => {
    request.active =
      quickInputItems(request).find(({ item }) => Number(item.kind) !== -1 && !item.disabled)
        ?.index ?? -1;
  };
  request.cancel = () => close();
  request.onActive = (index) => {
    const value = values[index];
    if (value !== undefined) options.onDidSelectItem?.(value);
  };
  request.change = (value) => {
    request.value = value;
    selectActive();
    request.onActive?.(request.active);
    refresh(request);
  };
  request.choose = (index) => {
    const item = request.items[index];
    if (!item || Number(item.kind) === -1 || item.disabled) return;
    request.active = index;
    request.onActive?.(index);
    if (request.canPickMany)
      request.selected = request.selected.includes(index)
        ? request.selected.filter((item) => item !== index)
        : [...request.selected, index];
    else void request.accept();
    refresh(request);
  };
  request.accept = () => {
    if (request.busy || request.error) return Promise.resolve();
    if (request.canPickMany)
      close(request.selected.map((index) => values[index]!).filter((value) => value !== undefined));
    else {
      const value = values[request.active];
      if (value !== undefined && !request.items[request.active]?.disabled) close(value);
    }
    return Promise.resolve();
  };
  request.busy = true;
  const replace = (entries: readonly T[]) => {
    if (done) return;
    const previous = request.items[request.active];
    values = entries;
    request.items = entries.map(
      (item): QuickItem => (typeof item === 'string' ? { label: item } : item),
    );
    request.selected = request.items.flatMap((item, index) =>
      item.picked && !('disabled' in item && item.disabled) ? [index] : [],
    );
    request.busy = false;
    const keep = request.items.findIndex(
      (item) => item.label === previous?.label && item.description === previous?.description,
    );
    if (keep >= 0) request.active = keep;
    else selectActive();
    refresh(request);
  };
  request.replaceItems = (entries) => replace(entries as readonly T[]);
  onRequest?.(request);
  void Promise.resolve(items)
    .then(replace)
    .catch((error: unknown) => {
      if (done) return;
      done = true;
      finish(request);
      reject(error);
    });
  return enqueue(request, result, token);
}
export function showCodeInputBox(
  options: vscode.InputBoxOptions = {},
  token?: vscode.CancellationToken,
): Promise<string | undefined> {
  const request = base('input');
  let done = false,
    revision = 0;
  let resolve!: (value: string | undefined) => void;
  const result = new Promise<string | undefined>((complete) => {
    resolve = complete;
  });
  const close = (value?: string) => {
    if (done) return;
    done = true;
    finish(request);
    resolve(value);
  };
  Object.assign(request, {
    title: options.title ?? '',
    placeholder: options.placeHolder ?? '',
    prompt: options.prompt ?? '',
    value: options.value ?? '',
    password: options.password ?? false,
    ignoreFocusOut: options.ignoreFocusOut ?? false,
    ...(options.valueSelection ? { valueSelection: options.valueSelection } : {}),
  });
  const validate = async () => {
    const current = ++revision,
      value = request.value;
    request.busy = true;
    refresh(request);
    try {
      const message = await options.validateInput?.(value);
      if (done || current !== revision) return false;
      request.error = typeof message === 'string' ? message : (message?.message ?? '');
      request.validationSeverity = typeof message === 'object' && message ? message.severity : 3;
    } catch (error) {
      if (current === revision) {
        request.error = String(error);
        request.validationSeverity = 3;
      }
    } finally {
      if (current === revision) {
        request.busy = false;
        refresh(request);
      }
    }
    return current === revision && (!request.error || request.validationSeverity !== 3);
  };
  request.cancel = () => close();
  request.change = (value) => {
    request.value = value;
    refresh(request);
    void validate();
  };
  request.accept = async () => {
    const value = request.value;
    if ((await validate()) && request.value === value) close(value);
  };
  void validate();
  return enqueue(request, result, token);
}

/** Mutable inputs use the same UI as the convenience APIs, with Code lifecycle semantics. */
function createMutableInput(kind: 'pick' | 'input') {
  const request = base(kind);
  request.mutable = true;
  let disposed = false,
    shown = false;
  const hidden = new EventEmitter<void>(),
    accepted = new EventEmitter<void>(),
    changed = new EventEmitter<string>(),
    buttonTriggered = new EventEmitter<vscode.QuickInputButton>();
  const resources: { dispose(): unknown }[] = [hidden, accepted, changed, buttonTriggered];
  const hide = () => {
    if (!shown) return;
    shown = false;
    finish(request);
    hidden.fire(undefined);
  };
  request.cancel = hide;
  request.change = (value) => {
    if (disposed || !shown || !request.enabled || request.value === value) return;
    request.value = value;
    changed.fire(value);
    refresh(request);
  };
  request.triggerButton = (button) => {
    if (!disposed && shown && request.enabled && request.buttons.includes(button)) {
      if (button.toggle) button.toggle.checked = !button.toggle.checked;
      buttonTriggered.fire(button);
      refresh(request);
    }
  };
  request.accept = () => {
    if (
      !disposed &&
      shown &&
      request.enabled &&
      (!request.error || request.validationSeverity !== 3)
    )
      accepted.fire(undefined);
    return Promise.resolve();
  };
  const api = {
    get title() {
      return request.title || undefined;
    },
    set title(value: string | undefined) {
      request.title = value ?? '';
      refresh(request);
    },
    get step() {
      return request.step;
    },
    set step(value: number | undefined) {
      request.step = value;
      refresh(request);
    },
    get totalSteps() {
      return request.totalSteps;
    },
    set totalSteps(value: number | undefined) {
      request.totalSteps = value;
      refresh(request);
    },
    get enabled() {
      return request.enabled;
    },
    set enabled(value: boolean) {
      request.enabled = value;
      refresh(request);
    },
    get busy() {
      return request.busy;
    },
    set busy(value: boolean) {
      request.busy = value;
      refresh(request);
    },
    get ignoreFocusOut() {
      return request.ignoreFocusOut;
    },
    set ignoreFocusOut(value: boolean) {
      request.ignoreFocusOut = value;
      refresh(request);
    },
    get value() {
      return request.value;
    },
    set value(value: string) {
      if (disposed || request.value === value) return;
      // Extensions may update a disabled input while loading the next step.
      request.value = value;
      changed.fire(value);
      refresh(request);
    },
    get placeholder() {
      return request.placeholder || undefined;
    },
    set placeholder(value: string | undefined) {
      request.placeholder = value ?? '';
      refresh(request);
    },
    get prompt() {
      return request.prompt || undefined;
    },
    set prompt(value: string | undefined) {
      request.prompt = value ?? '';
      refresh(request);
    },
    get buttons() {
      return request.buttons;
    },
    set buttons(value: readonly vscode.QuickInputButton[]) {
      request.buttons = [...value];
      refresh(request);
    },
    onDidHide: hidden.event,
    onDidAccept: accepted.event,
    onDidChangeValue: changed.event,
    onDidTriggerButton: buttonTriggered.event,
    show() {
      if (disposed || shown) return;
      replacing = true;
      try {
        quickInput.value?.cancel();
        shown = true;
        quickInput.value = request;
      } finally {
        replacing = false;
      }
    },
    hide,
    dispose() {
      if (disposed) return;
      disposed = true;
      hide();
      for (const resource of resources) resource.dispose();
    },
  };
  return {
    request,
    api,
    resources,
    changed,
    accepted,
    isDisposed: () => disposed,
    isShown: () => shown,
  };
}

export function createCodeQuickPick<T extends vscode.QuickPickItem>(): vscode.QuickPick<T> {
  const state = createMutableInput('pick'),
    { request, api } = state;
  const activeChanged = new EventEmitter<readonly T[]>(),
    selectionChanged = new EventEmitter<readonly T[]>(),
    itemButtonTriggered = new EventEmitter<vscode.QuickPickItemButtonEvent<T>>();
  state.resources.push(activeChanged, selectionChanged, itemButtonTriggered);
  let items: readonly T[] = [];
  const active = () => (items[request.active] ? [items[request.active]!] : []);
  const selected = () => request.selected.map((index) => items[index]!).filter(Boolean);
  const selectable = (index: number) => {
    const item = request.items[index];
    return item && Number(item.kind) !== -1 && !item.disabled;
  };
  const activate = (index: number) => {
    if (request.active === index) return;
    request.active = index;
    activeChanged.fire(active());
  };
  const selectFiltered = () => {
    const index = quickInputItems(request).find(({ index }) => selectable(index))?.index ?? -1;
    activate(index);
  };
  request.onActive = () => activeChanged.fire(active());
  const originalChange = request.change;
  request.change = (value) => {
    originalChange(value);
    if (!state.isDisposed() && state.isShown() && request.enabled) selectFiltered();
  };
  state.resources.push(state.changed.event(selectFiltered));
  request.choose = (index) => {
    if (state.isDisposed() || !state.isShown() || !request.enabled || !selectable(index)) return;
    activate(index);
    if (request.canPickMany) {
      request.selected = request.selected.includes(index)
        ? request.selected.filter((value) => value !== index)
        : [...request.selected, index];
      selectionChanged.fire(selected());
    } else {
      request.selected = [index];
      selectionChanged.fire(selected());
      state.accepted.fire(undefined);
    }
    refresh(request);
  };
  request.accept = () => {
    if (state.isDisposed() || !state.isShown() || !request.enabled) return Promise.resolve();
    if (!request.canPickMany) {
      if (!selectable(request.active)) return Promise.resolve();
      if (request.selected.length !== 1 || request.selected[0] !== request.active) {
        request.selected = [request.active];
        selectionChanged.fire(selected());
      }
    }
    state.accepted.fire(undefined);
    return Promise.resolve();
  };
  request.triggerItemButton = (index, button) => {
    const item = items[index];
    if (
      !state.isDisposed() &&
      state.isShown() &&
      request.enabled &&
      item?.buttons?.includes(button)
    ) {
      if (button.toggle) button.toggle.checked = !button.toggle.checked;
      itemButtonTriggered.fire({ item, button });
      refresh(request);
    }
  };
  Object.defineProperties(
    api,
    Object.getOwnPropertyDescriptors({
      get items() {
        return [...items];
      },
      set items(value: readonly T[]) {
        const previousActive = active()[0],
          previousSelected = new Set(selected());
        items = [...value];
        request.items = [...items];
        request.selected = items.flatMap((item, index) =>
          previousSelected.has(item) && selectable(index) ? [index] : [],
        );
        request.active = previousActive ? items.indexOf(previousActive) : -1;
        if (!selectable(request.active))
          request.active =
            quickInputItems(request).find(({ index }) => selectable(index))?.index ?? -1;
        refresh(request);
      },
      get canSelectMany() {
        return request.canPickMany;
      },
      set canSelectMany(value: boolean) {
        request.canPickMany = value;
        if (!value) request.selected = request.selected.slice(0, 1);
        refresh(request);
      },
      get matchOnDescription() {
        return request.matchOnDescription;
      },
      set matchOnDescription(value: boolean) {
        request.matchOnDescription = value;
        refresh(request);
      },
      get matchOnDetail() {
        return request.matchOnDetail;
      },
      set matchOnDetail(value: boolean) {
        request.matchOnDetail = value;
        refresh(request);
      },
      get keepScrollPosition() {
        return request.keepScrollPosition ?? false;
      },
      set keepScrollPosition(value: boolean) {
        request.keepScrollPosition = value;
      },
      get activeItems() {
        return active();
      },
      set activeItems(value: readonly T[]) {
        const index = value[0] ? items.indexOf(value[0]) : -1;
        request.active = selectable(index) ? index : -1;
        refresh(request);
      },
      get selectedItems() {
        return selected();
      },
      set selectedItems(value: readonly T[]) {
        const indices = [...new Set(value.map((item) => items.indexOf(item)))].filter(selectable);
        request.selected = request.canPickMany ? indices : indices.slice(0, 1);
        refresh(request);
      },
    }),
  );
  return Object.assign(api, {
    onDidChangeActive: activeChanged.event,
    onDidChangeSelection: selectionChanged.event,
    onDidTriggerItemButton: itemButtonTriggered.event,
  }) as unknown as vscode.QuickPick<T>;
}

export function createCodeInputBox(): vscode.InputBox {
  const { request, api } = createMutableInput('input');
  let validation: string | vscode.InputBoxValidationMessage | undefined;
  Object.defineProperties(
    api,
    Object.getOwnPropertyDescriptors({
      get password() {
        return request.password;
      },
      set password(value: boolean) {
        request.password = value;
        refresh(request);
      },
      get valueSelection() {
        return request.valueSelection;
      },
      set valueSelection(value: readonly [number, number] | undefined) {
        if (value) request.valueSelection = value;
        else delete request.valueSelection;
        refresh(request);
      },
      get validationMessage() {
        return validation;
      },
      set validationMessage(value: string | vscode.InputBoxValidationMessage | undefined) {
        validation = value;
        request.error = typeof value === 'string' ? value : (value?.message ?? '');
        request.validationSeverity = typeof value === 'object' ? value.severity : 3;
        refresh(request);
      },
    }),
  );
  return api as unknown as vscode.InputBox;
}
