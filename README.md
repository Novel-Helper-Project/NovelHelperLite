# ANH Lite (anh-lite)

ANH Lite

## Install the dependencies

Place the matching Code checkout beside Lite: `../andrea-novel-helper/src/compat-core` must exist. Lite depends on this Code-owned source package for resource formats, role rules, highlight selection, workspace templates, tracking databases and comments. Installation and the npm scripts compile it automatically; deployed Web/Android bundles need no separate Code installation.

Lite reads and writes Code's JSON and SQLite tracking formats. Android uses system SQLite; Web uses SQLite WASM against the same workspace `.db` file. See the [database and comments migration notes](docs/code-lite-database-port-2026-09-28.md) for usage and compatibility limits. Backend round-trip tests (`npm test`) require Node 22.5+.

The build preparation also applies the checked-in [Monaco patch](patches/README.md) for combined text/EOL undo and inline completions. Keep the patch and the pinned Monaco version together; installation, development, tests and production builds fail if the patch no longer applies.

```bash
yarn
# or
npm install
```

### Start the app in development mode (hot-code reloading, error reporting, etc.)

```bash
npm run dev
```

### Lint the files

```bash
yarn lint
# or
npm run lint
```

### Format the files

```bash
yarn format
# or
npm run format
```

### Build the app for production

```bash
npm run build
```

### Android build and native regression tests

Use JDK 21 and an installed Android SDK (`ANDROID_HOME` or the local, untracked `src-capacitor/android/local.properties`).

```bash
npm run build:android
# Select a connected emulator/device when several are available:
# ANDROID_SERIAL=emulator-5580 npm run test:android
npm run test:android
```

Both commands build the Capacitor UI and sync its assets/plugins before running Gradle; they do not launch Android Studio. Native tests use synthetic workspaces in app storage and Code-generated database fixtures. Android Git runs JGit on the Android JVM, SQLite uses the system database, and physical directory notifications use FileObserver. See [native validation and desktop round trips](docs/code-lite-android-native-2026-11-20.md) for scope and instructions.

### Customize the configuration

See [Configuring quasar.config.js](https://v2.quasar.dev/quasar-cli-vite/quasar-config-js).
