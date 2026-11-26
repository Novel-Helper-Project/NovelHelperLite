import type * as vscode from 'vscode';
import { commands, window as codeWindow } from 'src/services/codeApi';

export interface GenericInfoBadge {
  text: string;
  accent?: boolean;
}

export interface GenericInfoAction {
  label: string;
  primary?: boolean;
  kind: 'command' | 'copy' | 'tab';
  target: string;
}

export interface GenericInfoFormula {
  whole: { label: string; caption: string };
  parts: Array<{ label: string; caption: string; targetTabId?: string }>;
}

export interface GenericInfoCard {
  title: string;
  subtitle?: string;
  tag?: string;
  tagAccent?: boolean;
  description: string;
  note?: string;
  linkLabel?: string;
  linkTabId?: string;
}

export interface GenericInfoKeyValue {
  label: string;
  value: string;
  code?: boolean;
  mono?: boolean;
}

export type GenericInfoSection =
  | {
      kind: 'cards';
      cards: GenericInfoCard[];
    }
  | {
      kind: 'article';
      title: string;
      subtitle?: string;
      tag?: string;
      tagAccent?: boolean;
      description: string;
      note?: string;
      groups?: Array<{ heading: string; items: string[] }>;
      kvHeading?: string;
      kv?: GenericInfoKeyValue[];
    }
  | {
      kind: 'table';
      heading: string;
      columns: string[];
      rows: string[][];
    }
  | {
      kind: 'kv';
      heading: string;
      items: GenericInfoKeyValue[];
    };

export interface GenericInfoTab {
  id: string;
  label: string;
  sections: GenericInfoSection[];
}

export interface GenericInfoPageSpec {
  viewType: string;
  title: string;
  productName: string;
  subtitle: string;
  badges?: GenericInfoBadge[];
  formula?: GenericInfoFormula;
  actions?: GenericInfoAction[];
  tabs: GenericInfoTab[];
  diagnosticsText?: string;
  footerLabel?: string;
  footerChips?: string[];
}

const openPanels = new Map<string, { panel: vscode.WebviewPanel; spec: GenericInfoPageSpec }>();

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderKvList(items: GenericInfoKeyValue[]): string {
  return `<dl class="kv-list">${items
    .map(
      (item) =>
        `<div class="kv-row"><dt>${escapeHtml(item.label)}</dt><dd class="${item.mono ? 'mono' : ''}">${
          item.code ? `<code>${escapeHtml(item.value)}</code>` : escapeHtml(item.value)
        }</dd></div>`,
    )
    .join('')}</dl>`;
}

function renderSection(section: GenericInfoSection): string {
  switch (section.kind) {
    case 'cards':
      return `<section class="parts-grid">${section.cards
        .map(
          (card) => `<article class="info-card">
            <div class="card-header">
              <div>
                <h2 class="card-title">${escapeHtml(card.title)}</h2>
                ${card.subtitle ? `<div class="card-subtitle">${escapeHtml(card.subtitle)}</div>` : ''}
              </div>
              ${
                card.tag
                  ? `<span class="part-tag${card.tagAccent ? ' is-accent' : ''}">${escapeHtml(card.tag)}</span>`
                  : ''
              }
            </div>
            <p class="card-desc">${escapeHtml(card.description)}</p>
            ${card.note ? `<div class="arch-note">${escapeHtml(card.note)}</div>` : ''}
            ${
              card.linkLabel && card.linkTabId
                ? `<button type="button" class="card-link-btn" data-tab-target="${escapeHtml(card.linkTabId)}">${escapeHtml(card.linkLabel)}</button>`
                : ''
            }
          </article>`,
        )
        .join('')}</section>`;

    case 'article':
      return `<section class="info-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${escapeHtml(section.title)}</h2>
            ${section.subtitle ? `<div class="card-subtitle">${escapeHtml(section.subtitle)}</div>` : ''}
          </div>
          ${
            section.tag
              ? `<span class="part-tag${section.tagAccent ? ' is-accent' : ''}">${escapeHtml(section.tag)}</span>`
              : ''
          }
        </div>
        <p class="card-desc">${escapeHtml(section.description)}</p>
        ${section.note ? `<div class="arch-note">${escapeHtml(section.note)}</div>` : ''}
        ${(section.groups ?? [])
          .map(
            (group) => `<h3 class="sub-heading">${escapeHtml(group.heading)}</h3>
              <ul class="feature-list">${group.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`,
          )
          .join('')}
        ${section.kvHeading && section.kv?.length ? `<h3 class="sub-heading">${escapeHtml(section.kvHeading)}</h3>` : ''}
        ${section.kv?.length ? renderKvList(section.kv) : ''}
      </section>`;

    case 'table':
      return `<section class="info-card">
        <h3 class="section-heading">${escapeHtml(section.heading)}</h3>
        <div class="compare-table-wrap">
          <table class="compare-table">
            <thead><tr>${section.columns.map((col) => `<th>${escapeHtml(col)}</th>`).join('')}</tr></thead>
            <tbody>${section.rows
              .map(
                (row) =>
                  `<tr>${row
                    .map((cell, idx) => `<td class="${idx === 0 ? 'compare-dim' : ''}">${escapeHtml(cell)}</td>`)
                    .join('')}</tr>`,
              )
              .join('')}</tbody>
          </table>
        </div>
      </section>`;

    case 'kv':
      return `<section class="info-card">
        <h2 class="section-heading">${escapeHtml(section.heading)}</h2>
        ${renderKvList(section.items)}
      </section>`;
  }
}

/**
 * Generic VS Code-theme-aware HTML renderer for About / Product-Info Webview panels.
 * Can be reused by Lite Editor itself, ANH4Lite Editor, or any contributed extension info page.
 */
export function renderGenericInfoWebviewHtml(
  spec: GenericInfoPageSpec,
  initialTabId?: string,
): string {
  const activeId =
    (initialTabId && spec.tabs.some((tab) => tab.id === initialTabId) ? initialTabId : spec.tabs[0]?.id) ?? '';
  const badgesHtml = (spec.badges ?? [])
    .map(
      (badge) =>
        `<span class="hero-badge${badge.accent ? ' is-accent' : ''}">${escapeHtml(badge.text)}</span>`,
    )
    .join('');

  const formulaHtml = spec.formula
    ? `<div class="formula-bar" aria-label="产品组成">
        <div class="formula-pill is-whole">
          <span class="formula-label">${escapeHtml(spec.formula.whole.label)}</span>
          <span class="formula-caption">${escapeHtml(spec.formula.whole.caption)}</span>
        </div>
        <span class="formula-op" aria-hidden="true">=</span>
        ${spec.formula.parts
          .map((part, index) => {
            const prefix = index > 0 ? '<span class="formula-op" aria-hidden="true">+</span>' : '';
            const content = `<span class="formula-label">${escapeHtml(part.label)}</span><span class="formula-caption">${escapeHtml(part.caption)}</span>`;
            if (part.targetTabId) {
              return `${prefix}<button type="button" class="formula-pill is-clickable" data-tab-target="${escapeHtml(part.targetTabId)}">${content}</button>`;
            }
            return `${prefix}<div class="formula-pill">${content}</div>`;
          })
          .join('')}
      </div>`
    : '';

  const tabsNavHtml =
    spec.tabs.length > 1
      ? `<nav class="about-tabs" role="tablist">${spec.tabs
          .map(
            (tab) =>
              `<button type="button" role="tab" class="about-tab${tab.id === activeId ? ' is-active' : ''}" data-tab-id="${escapeHtml(tab.id)}" aria-selected="${tab.id === activeId ? 'true' : 'false'}">${escapeHtml(tab.label)}</button>`,
          )
          .join('')}</nav>`
      : '';

  const actionsHtml = (spec.actions ?? []).length
    ? `<div class="hero-actions">${(spec.actions ?? [])
        .map(
          (action) =>
            `<button type="button" class="about-btn${action.primary ? ' is-primary' : ''}" data-action-kind="${escapeHtml(action.kind)}" data-action-target="${escapeHtml(action.target)}">${escapeHtml(action.label)}</button>`,
        )
        .join('')}</div>`
    : '';

  const panesHtml = spec.tabs
    .map(
      (tab) =>
        `<div class="tab-pane${tab.id === activeId ? ' is-active' : ''}" data-pane-id="${escapeHtml(tab.id)}" role="tabpanel">${tab.sections.map(renderSection).join('')}</div>`,
    )
    .join('');

  const footerHtml =
    spec.footerChips?.length
      ? `<footer class="about-footer">${spec.footerLabel ? `<span>${escapeHtml(spec.footerLabel)}</span>` : ''}${spec.footerChips
          .map((chip) => `<span class="contributor-chip">${escapeHtml(chip)}</span>`)
          .join('')}</footer>`
      : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(spec.title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: var(--vscode-editor-background, #1e1e1e);
      color: var(--vscode-foreground, #cccccc);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 13px;
      line-height: 1.5;
    }
    .about-page {
      max-width: 960px;
      margin: 0 auto;
      padding: 22px 18px 36px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .about-hero, .info-card {
      background: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08));
      border: 1px solid var(--vscode-panel-border, var(--vscode-sideBar-border, rgba(128, 128, 128, 0.25)));
      border-radius: 8px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .hero-name-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .hero-title {
      margin: 0;
      font-size: 22px;
      font-weight: 700;
      line-height: 1.25;
    }
    .hero-badge {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.35));
      background: var(--vscode-editor-background, transparent);
      color: var(--vscode-descriptionForeground, inherit);
    }
    .hero-badge.is-accent {
      border-color: var(--vscode-focusBorder, #007acc);
      color: var(--vscode-textLink-foreground, #4dabf7);
    }
    .hero-subtitle {
      margin: 4px 0 0;
      color: var(--vscode-descriptionForeground, #9aa4b2);
    }
    .formula-bar {
      display: flex;
      align-items: stretch;
      flex-wrap: wrap;
      gap: 10px;
    }
    .formula-pill {
      flex: 1 1 190px;
      padding: 10px 12px;
      border-radius: 6px;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
      background: var(--vscode-editor-background, rgba(0, 0, 0, 0.12));
      color: inherit;
      text-align: left;
      font: inherit;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .formula-pill.is-whole {
      flex: 0 1 135px;
      border-color: var(--vscode-focusBorder, #007acc);
    }
    .formula-pill.is-clickable {
      cursor: pointer;
    }
    .formula-pill.is-clickable:hover {
      border-color: var(--vscode-focusBorder, #007acc);
    }
    .formula-label { font-size: 14px; font-weight: 700; }
    .formula-caption { font-size: 11px; color: var(--vscode-descriptionForeground, #9aa4b2); }
    .formula-op {
      display: inline-flex;
      align-items: center;
      font-size: 18px;
      font-weight: 700;
      color: var(--vscode-textLink-foreground, #4dabf7);
      padding: 0 2px;
    }
    .about-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      border-top: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      padding-top: 12px;
    }
    .about-tab {
      appearance: none;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
      background: var(--vscode-editor-background, transparent);
      color: var(--vscode-descriptionForeground, #9aa4b2);
      border-radius: 5px;
      padding: 6px 12px;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .about-tab:hover {
      color: var(--vscode-foreground, #fff);
      background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.06));
    }
    .about-tab.is-active {
      border-color: var(--vscode-focusBorder, #007acc);
      color: var(--vscode-foreground, #fff);
      background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.2));
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .about-btn {
      appearance: none;
      border: 1px solid var(--vscode-button-secondaryBorder, var(--vscode-panel-border, rgba(128, 128, 128, 0.35)));
      background: var(--vscode-button-secondaryBackground, rgba(255, 255, 255, 0.08));
      color: var(--vscode-button-secondaryForeground, var(--vscode-foreground, #eee));
      border-radius: 4px;
      padding: 6px 12px;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .about-btn:hover {
      background: var(--vscode-button-secondaryHoverBackground, rgba(255, 255, 255, 0.14));
    }
    .about-btn.is-primary {
      border-color: transparent;
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #ffffff);
    }
    .about-btn.is-primary:hover {
      background: var(--vscode-button-hoverBackground, #1177bb);
    }
    .tab-pane { display: none; flex-direction: column; gap: 16px; }
    .tab-pane.is-active { display: flex; }
    .parts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 14px;
    }
    .card-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .card-title { margin: 0; font-size: 16px; font-weight: 700; }
    .card-subtitle { font-size: 12px; color: var(--vscode-descriptionForeground, #9aa4b2); margin-top: 2px; }
    .part-tag {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.35));
      color: var(--vscode-descriptionForeground, #9aa4b2);
      white-space: nowrap;
    }
    .part-tag.is-accent {
      border-color: var(--vscode-focusBorder, #007acc);
      color: var(--vscode-textLink-foreground, #4dabf7);
    }
    .card-desc { margin: 0; line-height: 1.6; }
    .arch-note {
      padding: 8px 10px;
      border-radius: 5px;
      background: var(--vscode-editor-background, rgba(0, 0, 0, 0.14));
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      font-size: 12px;
      color: var(--vscode-descriptionForeground, #9aa4b2);
    }
    .card-link-btn {
      align-self: flex-start;
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--vscode-textLink-foreground, #4dabf7);
      padding: 2px 0;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .card-link-btn:hover { text-decoration: underline; }
    .section-heading { margin: 0; font-size: 14px; font-weight: 700; }
    .sub-heading { margin: 4px 0 0; font-size: 13px; font-weight: 700; }
    .feature-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
    }
    .kv-list {
      margin: 0;
      border-top: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      padding-top: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .kv-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 12px;
    }
    .kv-row dt { color: var(--vscode-descriptionForeground, #9aa4b2); flex-shrink: 0; }
    .kv-row dd { margin: 0; text-align: right; word-break: break-word; }
    .kv-row dd.mono, code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
    }
    code {
      padding: 1px 4px;
      border-radius: 3px;
      background: var(--vscode-editor-background, rgba(0, 0, 0, 0.2));
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
    }
    .compare-table-wrap { overflow-x: auto; }
    .compare-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .compare-table th, .compare-table td {
      padding: 8px 10px;
      text-align: left;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
      vertical-align: top;
    }
    .compare-table th {
      background: var(--vscode-editor-background, rgba(0, 0, 0, 0.14));
      font-weight: 600;
    }
    .compare-dim {
      font-weight: 600;
      white-space: nowrap;
      color: var(--vscode-descriptionForeground, #9aa4b2);
    }
    .about-footer {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      color: var(--vscode-descriptionForeground, #9aa4b2);
    }
    .contributor-chip {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.3));
      background: var(--vscode-sideBar-background, transparent);
      color: var(--vscode-foreground, inherit);
    }
    @media (max-width: 640px) {
      .about-page { padding: 14px 12px 28px; }
      .parts-grid { grid-template-columns: 1fr; }
      .kv-row { flex-direction: column; gap: 2px; }
      .kv-row dd { text-align: left; }
    }
  </style>
</head>
<body>
  <main class="about-page">
    <header class="about-hero">
      <div>
        <div class="hero-name-row">
          <h1 class="hero-title">${escapeHtml(spec.productName)}</h1>
          ${badgesHtml}
        </div>
        <p class="hero-subtitle">${escapeHtml(spec.subtitle)}</p>
      </div>
      ${formulaHtml}
      ${tabsNavHtml}
      ${actionsHtml}
    </header>
    ${panesHtml}
    ${footerHtml}
  </main>
  <script>
    (function () {
      var vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
      function selectTab(id) {
        if (!id) return;
        document.querySelectorAll('[data-tab-id]').forEach(function (btn) {
          var active = btn.getAttribute('data-tab-id') === id;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.querySelectorAll('[data-pane-id]').forEach(function (pane) {
          pane.classList.toggle('is-active', pane.getAttribute('data-pane-id') === id);
        });
      }
      document.addEventListener('click', function (event) {
        var el = event.target && event.target.closest ? event.target.closest('button') : null;
        if (!el) return;
        var tabId = el.getAttribute('data-tab-id') || el.getAttribute('data-tab-target');
        if (tabId) {
          selectTab(tabId);
          return;
        }
        var kind = el.getAttribute('data-action-kind');
        var target = el.getAttribute('data-action-target') || '';
        if (!kind) return;
        if (kind === 'tab') {
          selectTab(target);
        } else if (kind === 'command' && vscode) {
          vscode.postMessage({ type: 'runCommand', command: target });
        } else if (kind === 'copy' && vscode) {
          vscode.postMessage({ type: 'copyDiagnostics' });
        }
      });
      window.addEventListener('message', function (event) {
        var msg = event.data;
        if (msg && msg.type === 'selectTab' && typeof msg.tab === 'string') {
          selectTab(msg.tab);
        }
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * Opens or focuses a reusable WebviewPanel for any structured About / Intro page.
 */
export function openGenericInfoWebview(
  spec: GenericInfoPageSpec,
  initialTabId?: string,
): vscode.WebviewPanel {
  const existing = openPanels.get(spec.viewType);
  if (existing) {
    existing.spec = spec;
    existing.panel.title = spec.title;
    existing.panel.webview.html = renderGenericInfoWebviewHtml(spec, initialTabId);
    existing.panel.reveal();
    if (initialTabId) {
      void existing.panel.webview.postMessage({ type: 'selectTab', tab: initialTabId });
    }
    return existing.panel;
  }

  const panel = codeWindow.createWebviewPanel(spec.viewType, spec.title, 1, {
    enableScripts: true,
    retainContextWhenHidden: true,
  });
  const entry = { panel, spec };
  openPanels.set(spec.viewType, entry);
  panel.webview.html = renderGenericInfoWebviewHtml(spec, initialTabId);

  const msgSub = panel.webview.onDidReceiveMessage((raw: unknown) => {
    const msg = raw as { type?: unknown; command?: unknown } | null;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'runCommand' && typeof msg.command === 'string' && msg.command) {
      void commands.executeCommand(msg.command);
    } else if (msg.type === 'copyDiagnostics') {
      const text = entry.spec.diagnosticsText || entry.spec.title;
      void Promise.resolve(navigator.clipboard?.writeText(text))
        .then(() => codeWindow.showInformationMessage('已复制版本与诊断信息到剪贴板'))
        .catch(() => codeWindow.showWarningMessage('无法访问剪贴板，请手动复制'));
    }
  });

  panel.onDidDispose(() => {
    msgSub.dispose();
    if (openPanels.get(spec.viewType)?.panel === panel) {
      openPanels.delete(spec.viewType);
    }
  });

  return panel;
}
