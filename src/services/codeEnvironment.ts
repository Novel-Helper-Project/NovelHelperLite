import type * as vscode from 'vscode';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface ExternalNavigation { open(options: { url: string }): Promise<{ opened: boolean }> }
const nativeNavigation = registerPlugin<ExternalNavigation>('ExternalNavigation');

/** Standard external navigation: native ACTION_VIEW on Android, browser tab on Web. */
export async function openCodeExternal(target: vscode.Uri): Promise<boolean> {
  const url = target.toString();
  if (!['http', 'https', 'mailto', 'tel'].includes(target.scheme.toLowerCase())) return false;
  if ((target.scheme === 'https' || target.scheme === 'http') && !target.authority) return false;
  if (Capacitor.isNativePlatform()) {
    try { return (await nativeNavigation.open({ url })).opened; }
    catch { return false; }
  }
  try {
    const opened = globalThis.window.open(url, '_blank');
    if (!opened) return false;
    opened.opener = null;
    return true;
  } catch { return false; }
}
