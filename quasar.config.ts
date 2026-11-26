// Configuration for your app
// https://v2.quasar.dev/quasar-cli-vite/quasar-config-file

import { defineConfig } from '#q-app/wrappers';
import { createRequire } from 'module';
import { fileURLToPath, URL } from 'node:url';
import 'dotenv/config';

const require = createRequire(import.meta.url);

let AndroidStudioPath = '';
try {
  AndroidStudioPath = require('./appconfig.local').AndroidStudioPath ?? '';
} catch {
  try {
    AndroidStudioPath = require('./appconfig.template').AndroidStudioPath ?? '';
  } catch {
    AndroidStudioPath = '';
  }
}

export default defineConfig((/* ctx */) => {
  return {
    // https://v2.quasar.dev/quasar-cli-vite/prefetch-feature
    // preFetch: true,

    // app boot file (/src/boot)
    // --> boot files are part of "main.js"
    // https://v2.quasar.dev/quasar-cli-vite/boot-files
    boot: ['pinia', 'editors', 'codeWorkbench', 'anhExtension'],

    bin: {
      windowsAndroidStudio: AndroidStudioPath,
    },

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-file#css
    css: ['app.scss'],

    // https://github.com/quasarframework/quasar/tree/dev/extras
    extras: [
      // 'ionicons-v4',
      // 'mdi-v7',
      // 'fontawesome-v6',
      // 'eva-icons',
      // 'themify',
      // 'line-awesome',
      // 'roboto-font-latin-ext', // this or either 'roboto-font', NEVER both!

      'roboto-font', // optional, you are not bound to it
      'material-icons', // optional, you are not bound to it
    ],

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/quasar-config-file#build
    build: {
      target: {
        browser: ['es2022', 'firefox115', 'chrome115', 'safari14'],
        node: 'node20',
      },

      typescript: {
        strict: true,
        vueShim: true,
        extendTsConfig(tsConfig) {
          tsConfig.compilerOptions ??= {};
          tsConfig.compilerOptions.paths = {
            ...tsConfig.compilerOptions.paths,
            vue: ['../node_modules/vue'],
            '@vue/*': ['../node_modules/@vue/*'],
            quasar: ['../node_modules/quasar'],
            'vue-i18n': ['../node_modules/vue-i18n'],
            pinia: ['../node_modules/pinia'],
            'better-json5/portable': ['../../better-json5/dist/portable/index.d.ts'],
          };
        },
      },

      vueRouterMode: 'hash', // available values: 'hash', 'history'
      // vueRouterBase,
      // vueDevtools,
      // vueOptionsAPI: false,

      // rebuildCache: true, // rebuilds Vite/linter/etc cache on startup

      // publicPath: '/',
      // analyze: true,
      // env: {},
      // rawDefine: {}
      // ignorePublicFolder: true,
      // minify: false,
      // polyfillModulePreload: true,
      // distDir

      // extendViteConf (viteConf) {},
      extendViteConf(viteConf) {
        viteConf.resolve ??= {};
        viteConf.resolve.dedupe = [...(viteConf.resolve.dedupe ?? []), 'vue', 'quasar', 'vue-i18n', 'pinia', '@vue-flow/core'];
        viteConf.resolve.alias = {
          ...viteConf.resolve.alias,
          vscode: fileURLToPath(new URL('./src/services/codeApi.ts', import.meta.url)),
          'better-json5/portable': fileURLToPath(
            new URL('../better-json5/dist/portable/index.mjs', import.meta.url),
          ),
          'wasm-git-fsa': fileURLToPath(new URL('../wasm-git/dist-fsa', import.meta.url)),
        };
        viteConf.server ??= {};
        viteConf.server.fs ??= {};
        viteConf.server.fs.allow = [
          ...(viteConf.server.fs.allow ?? []),
          fileURLToPath(new URL('.', import.meta.url)),
          fileURLToPath(new URL('../better-json5', import.meta.url)),
          fileURLToPath(new URL('../andrea-novel-helper', import.meta.url)),
          fileURLToPath(new URL('../wasm-git', import.meta.url)),
        ];
        viteConf.optimizeDeps ??= {};
        // These ESM entries include worker-only code or must resolve this host's vscode adapter.
        viteConf.optimizeDeps.exclude = [
          ...(viteConf.optimizeDeps.exclude ?? []),
          'better-json5/portable',
          'wasm-git-fsa',
          '@anh/compat-core/preview-controller',
          '@anh/compat-core/script-tree',
          '@anh/compat-core/script-filesystem',
          '@anh/compat-core/word-count-tree',
          '@anh/compat-core/word-count-provider',
          '@anh/compat-core/word-count-order-commands',
          '@anh/compat-core/word-count-file-commands',
          '@anh/compat-core/word-count-clipboard',
          '@anh/compat-core/word-count-create',
          '@anh/compat-core/word-count-rescan',
          '@anh/compat-core/tree-drag-and-drop',
          '@anh/compat-core/script-document',
          '@anh/compat-core/typst',
          '@anh/compat-core/plain-text',
          '@anh/compat-core/client-llm',
          '@anh/compat-core/lookup-keys',
          '@anh/compat-core/tracking-maintenance',
          'wa-sqlite',
          '@anh/compat-core/database-commands',
          '@anh/compat-core/resource-watcher',
          '@anh/compat-core/project-wizard',
          '@anh/compat-core/hello',
          '@anh/compat-core/guide',
          '@anh/compat-core/project-settings',
          '@anh/compat-core/global-role-panel',
          '@anh/compat-core/editor-settings',
          '@anh/compat-core/settings-pages',
          '@anh/compat-core/settings-provider',
          '@anh/compat-core/settings-view',
          '@anh/compat-core/writing-dashboard',
          '@anh/compat-core/writing-dashboard-model',
          '@anh/compat-core/whatsnew-data',
          '@anh/compat-core/time-stats',
          '@anh/compat-core/time-stats-export',
          '@anh/compat-core/role-relationship-graph',
          '@anh/compat-core/circle-packing-commands',
          '@anh/compat-core/heatmap',
          '@anh/compat-core/document-role-views',
          '@anh/compat-core/name-generator-commands',
          '@anh/compat-core/selection-role-creation',
          '@anh/compat-core/relationship-commands',
          '@anh/compat-core/comments-manager',
          '@anh/compat-core/comments-manager-view',
          '@anh/compat-core/comments-export',
          '@anh/compat-core/comments-transfer',
          '@anh/compat-core/comments-tree',
          '@anh/compat-core/resource-creation',
          '@anh/compat-core/package-tree',
          '@anh/compat-core/package-clipboard',
          '@anh/compat-core/package-management',
          '@anh/compat-core/package-maintenance',
          'quickjs-emscripten-core',
          '@jitl/quickjs-wasmfile-release-sync',
        ];
        viteConf.optimizeDeps.include = [
          ...(viteConf.optimizeDeps.include || []),
          '@anh/compat-core',
          '@anh/compat-core/text-stats',
          '@anh/compat-core/timeline-document',
          '@anh/compat-core/timeline-controller',
          '@anh/compat-core/relationship-document',
          '@anh/compat-core/relationship-controller',
          '@anh/compat-core/configuration-model',
          '@anh/compat-core/role-search-worker',
          '@anh/compat-core/role-uuid-text',
          '@anh/compat-core/role-creation',
          '@anh/compat-core/role-card-document',
          '@anh/compat-core/role-card-model',
          '@anh/compat-core/role-lookup-generation',
          '@anh/compat-core/lookup-key-document',
          '@anh/compat-core/name-generator',
          '@anh/compat-core/generated-roles',
          '@croct/json5-parser',
          '@isomorphic-git/lightning-fs',
          '@vue-flow/background',
          '@vue-flow/controls',
          '@vue-flow/core',
          '@vue-flow/minimap',
          '@vue-flow/node-resizer',
          'buffer',
          'dayjs',
          'dompurify',
          'graphology',
          'graphology-layout-forceatlas2',
          'graphology-layout-noverlap',
          'ignore',
          'isomorphic-git',
          'json5',
          'jsonc-parser',
          'liquidjs',
          'markdown-it',
          'minimatch',
          'monaco-editor',
          'monaco-editor/esm/vs/editor/common/languages/languageConfigurationRegistry.js',
          'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetVariables.js',
          'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js',
          'monaco-editor/esm/vs/platform/commands/common/commands.js',
          'naive-ui',
          'pinia',
          'pinyin-pro',
          'quasar',
          'relation-graph-vue3',
          'sigma',
          'sql.js',
          'transliteration',
          'vue',
          'vue-devui/tag',
          'vue-devui/timeline',
          'vue-i18n',
          'wanakana',
        ];
        viteConf.build ??= {};
        viteConf.build.commonjsOptions = {
          ...viteConf.build.commonjsOptions,
          include: [/node_modules/, /compat-core/],
        };
        // ✅ 修复 Vite 7 + Capacitor 构建失败问题
        // IIFE/UMD 格式在 code-splitting 模式下不支持，强制使用 ES 格式
        viteConf.worker = {
          format: 'es',
        };
      },
      // viteVuePluginOptions: {},

      vitePlugins: [
        [
          'vite-plugin-checker',
          {
            vueTsc: true,
            eslint: {
              lintCommand: 'eslint -c ./eslint.config.js "./src*/**/*.{ts,js,mjs,cjs,vue}"',
              useFlatConfig: true,
            },
          },
          { server: false },
        ],
      ],
    },

    // // Full list of options: https://v2.quasar.dev/quasar-cli-vite/quasar-config-file#devserver
    // devServer: {
    //   // https: true,
    //   open: true, // opens browser window automatically
    // },
    devServer: {
      https: false,
      host: '0.0.0.0', // 或 0.0.0.0
      port: 9000,
    },

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-file#framework
    framework: {
      config: {},

      // iconSet: 'material-icons', // Quasar icon set
      // lang: 'en-US', // Quasar language pack

      // For special cases outside of where the auto-import strategy can have an impact
      // (like functional components as one of the examples),
      // you can manually specify Quasar components/directives to be available everywhere:
      //
      // components: [],
      // directives: [],

      // Quasar plugins
      plugins: ['Dialog', 'Notify'],
    },

    // animations: 'all', // --- includes all animations
    // https://v2.quasar.dev/options/animations
    animations: [],

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-file#sourcefiles
    // sourceFiles: {
    //   rootComponent: 'src/App.vue',
    //   router: 'src/router/index',
    //   store: 'src/store/index',
    //   pwaRegisterServiceWorker: 'src-pwa/register-service-worker',
    //   pwaServiceWorker: 'src-pwa/custom-service-worker',
    //   pwaManifestFile: 'src-pwa/manifest.json',
    //   electronMain: 'src-electron/electron-main',
    //   electronPreload: 'src-electron/electron-preload'
    //   bexManifestFile: 'src-bex/manifest.json
    // },

    // https://v2.quasar.dev/quasar-cli-vite/developing-ssr/configuring-ssr
    ssr: {
      prodPort: 3000, // The default port that the production server should use
      // (gets superseded if process.env.PORT is specified at runtime)

      middlewares: [
        'render', // keep this as last one
      ],

      // extendPackageJson (json) {},
      // extendSSRWebserverConf (esbuildConf) {},

      // manualStoreSerialization: true,
      // manualStoreSsrContextInjection: true,
      // manualStoreHydration: true,
      // manualPostHydrationTrigger: true,

      pwa: false,
      // pwaOfflineHtmlFilename: 'offline.html', // do NOT use index.html as name!

      // pwaExtendGenerateSWOptions (cfg) {},
      // pwaExtendInjectManifestOptions (cfg) {}
    },

    // https://v2.quasar.dev/quasar-cli-vite/developing-pwa/configuring-pwa
    pwa: {
      workboxMode: 'GenerateSW', // 'GenerateSW' or 'InjectManifest'
      // swFilename: 'sw.js',
      // manifestFilename: 'manifest.json',
      // extendManifestJson (json) {},
      // useCredentialsForManifestTag: true,
      // injectPwaMetaTags: false,
      // extendPWACustomSWConf (esbuildConf) {},
      // extendGenerateSWOptions (cfg) {},
      // extendInjectManifestOptions (cfg) {}
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-cordova-apps/configuring-cordova
    cordova: {
      // noIosLegacyBuildFlag: true, // uncomment only if you know what you are doing
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-capacitor-apps/configuring-capacitor
    capacitor: {
      hideSplashscreen: true,
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/configuring-electron
    electron: {
      // extendElectronMainConf (esbuildConf) {},
      // extendElectronPreloadConf (esbuildConf) {},

      // extendPackageJson (json) {},

      // Electron preload scripts (if any) from /src-electron, WITHOUT file extension
      preloadScripts: ['electron-preload'],

      // specify the debugging port to use for the Electron app when running in development mode
      inspectPort: 5858,

      bundler: 'packager', // 'packager' or 'builder'

      packager: {
        // https://github.com/electron-userland/electron-packager/blob/master/docs/api.md#options
        // OS X / Mac App Store
        // appBundleId: '',
        // appCategoryType: '',
        // osxSign: '',
        // protocol: 'myapp://path',
        // Windows only
        // win32metadata: { ... }
      },

      builder: {
        // https://www.electron.build/configuration/configuration

        appId: 'anh-lite',
      },
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-browser-extensions/configuring-bex
    bex: {
      // extendBexScriptsConf (esbuildConf) {},
      // extendBexManifestJson (json) {},

      /**
       * The list of extra scripts (js/ts) not in your bex manifest that you want to
       * compile and use in your browser extension. Maybe dynamic use them?
       *
       * Each entry in the list should be a relative filename to /src-bex/
       *
       * @example [ 'my-script.ts', 'sub-folder/my-other-script.js' ]
       */
      extraScripts: [],
    },
  };
});
