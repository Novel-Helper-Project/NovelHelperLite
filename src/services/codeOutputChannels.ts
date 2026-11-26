import { shallowReactive, shallowRef } from 'vue';
import type * as vscode from 'vscode';

export interface CodeOutputChannel extends vscode.OutputChannel {
  readonly id: number;
  text: string;
}
export const outputChannels = shallowRef<CodeOutputChannel[]>([]);
export const activeOutputChannel = shallowRef<CodeOutputChannel>();
export const outputVisible = shallowRef(false);
export const outputFocusRequest = shallowRef(0);
const MAX_OUTPUT = 512 * 1024;
let serial = 0;

/** Plain OutputChannel contract. Output belongs to the editor session, never to project files. */
export function createCodeOutputChannel(name: string, languageId?: string): vscode.OutputChannel {
  if (!name.trim()) throw new Error('OutputChannel name must not be empty');
  if (languageId !== undefined && typeof languageId !== 'string')
    throw new Error('LogOutputChannel is not supported');
  let disposed = false;
  const write = (text: string) => {
    if (!disposed) channel.text = text.slice(-MAX_OUTPUT);
  };
  const channel = shallowReactive<CodeOutputChannel>({
    id: ++serial, name, text: '',
    append(value) { write(channel.text + value); },
    appendLine(value) { write(channel.text + value + '\n'); },
    replace(value) { write(value); },
    clear() { write(''); },
    show(columnOrPreserveFocus?: vscode.ViewColumn | boolean, preserveFocus?: boolean) {
      if (disposed) return;
      activeOutputChannel.value = channel;
      outputVisible.value = true;
      if (!(typeof columnOrPreserveFocus === 'boolean' ? columnOrPreserveFocus : preserveFocus))
        outputFocusRequest.value++;
    },
    hide() { if (activeOutputChannel.value === channel) outputVisible.value = false; },
    dispose() {
      if (disposed) return;
      disposed = true;
      channel.text = '';
      outputChannels.value = outputChannels.value.filter(item => item !== channel);
      if (activeOutputChannel.value === channel) {
        activeOutputChannel.value = outputChannels.value.at(-1);
        if (!activeOutputChannel.value) outputVisible.value = false;
      }
    },
  });
  outputChannels.value = [...outputChannels.value, channel];
  return channel;
}

export function toggleCodeOutput() {
  if (!activeOutputChannel.value) activeOutputChannel.value = outputChannels.value[0];
  outputVisible.value = !outputVisible.value;
}
