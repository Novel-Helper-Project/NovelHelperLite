/** Runtime schemas from the original Code manifest; real settings UI and device persistence. */
import { createApp, h, ref } from 'vue';
import { createPinia } from 'pinia';
import { Quasar } from 'quasar';
import 'quasar/dist/quasar.css';
import '@quasar/extras/material-icons/material-icons.css';
import '../../src/css/app.scss';
import { CODE_CONFIGURATION_CONTRIBUTIONS } from '@anh/compat-core';
import type * as vscode from 'vscode';
import CodeSettings from '../../src/components/CodeSettings.vue';
import {
  registerPortableExtension,
  extensions,
  deactivatePortableExtension,
} from '../../src/services/codeExtensions';
import { codeConfigurationRegistry } from '../../src/services/codeConfigurationRegistry';
import { codeConfiguration } from '../../src/services/codeConfiguration';

createApp({
  setup() {
    const count = ref(Object.keys(codeConfigurationRegistry.properties).length),
      status = ref('仅 Lite Editor 内建设置；尚未注册 ANH'),
      value = ref('');
    let anh: vscode.Disposable | undefined, second: vscode.Disposable | undefined;
    codeConfigurationRegistry.onDidChange(() => {
      count.value = Object.keys(codeConfigurationRegistry.properties).length;
    });
    codeConfiguration.onDidChangeConfiguration(() => {
      value.value = String(
        codeConfiguration
          .getConfiguration('andrea.typeset')
          .get('blankLinesBetweenParas', '未注册'),
      );
    });
    const install = () => {
      if (anh) return;
      anh = registerPortableExtension({
        id: 'fixture.anh',
        packageJSON: { contributes: CODE_CONFIGURATION_CONTRIBUTIONS },
        extensionUri: { fsPath: '/fixture/anh' } as vscode.Uri,
        createContext: () =>
          Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext),
        load: () => Promise.resolve({ activate: () => ({ fixture: true }) }),
      });
      status.value = '原 Code manifest 的 ANH 设置已注册；扩展尚未激活';
    };
    const uninstall = () => {
      anh?.dispose();
      anh = undefined;
      status.value = 'ANH 定义已移除；用户已保存值继续保留';
    };
    const installSecond = () => {
      if (second) return;
      second = registerPortableExtension({
        id: 'fixture.inspiration',
        packageJSON: {
          contributes: {
            configuration: {
              properties: {
                'inspiration.enabled': {
                  type: 'boolean',
                  default: true,
                  description: '另一扩展提供的灵感功能开关',
                },
              },
            },
          },
        },
        extensionUri: { fsPath: '/fixture/inspiration' } as vscode.Uri,
        createContext: () =>
          Promise.resolve({ subscriptions: [] } as unknown as vscode.ExtensionContext),
        load: () => Promise.resolve({ activate() {} }),
      });
      status.value = '第二扩展的设置也由同一通用界面展示';
    };
    return () =>
      h('main', { style: 'padding:22px;max-width:1000px;margin:auto' }, [
        h('h1', { style: 'font-size:24px' }, 'Lite Editor + 扩展：运行时设置'),
        h('p', '定义来自扩展清单；编辑器保存原设置键。此夹具使用真实设置 UI 与当前设备用户设置。'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:14px 0' }, [
          h('button', { onClick: install }, '安装 ANH 设置'),
          h(
            'button',
            {
              onClick: async () => {
                await extensions.getExtension('fixture.anh')?.activate();
                status.value = '夹具扩展已激活';
              },
            },
            '激活扩展',
          ),
          h(
            'button',
            {
              onClick: async () => {
                await deactivatePortableExtension('fixture.anh');
                status.value = '扩展已停用，设置定义仍保留';
              },
            },
            '停用扩展',
          ),
          h('button', { onClick: uninstall }, '卸载 ANH 设置'),
          h('button', { onClick: installSecond }, '安装第二扩展'),
        ]),
        h('p', { role: 'status' }, `${status.value}；当前 ${count.value} 项定义`),
        h('p', { 'aria-label': '保存值' }, `段间空行：${value.value}`),
        h(CodeSettings),
      ]);
  },
})
  .use(createPinia())
  .use(Quasar, { config: { dark: true } })
  .mount('#q-app');
