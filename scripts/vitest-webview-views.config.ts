import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import base from '../vitest.config';

export default defineConfig({ ...base, plugins: [vue()], test: { ...base.test, include: ['test/codeWebviewViewsUi.ui.ts', 'test/codeSidebarContainersUi.ui.ts', 'test/codeViewWelcomeUi.ui.ts', 'test/workbenchMenuBarUi.ui.ts'] } });
