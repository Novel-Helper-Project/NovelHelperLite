import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../src-capacitor/android/', import.meta.url));
const tasks = process.argv.slice(2);
if (!tasks.length || tasks.some(value => !/^[\w:.,=/-]+$/.test(value))) {
  throw new Error('Pass Gradle task names and simple flags, e.g. :app:assembleDebug');
}
// cmd is necessary for the Windows wrapper; task arguments cannot contain shell syntax.
const windows = process.platform === 'win32';
const command = windows ? process.env.ComSpec || 'cmd.exe' : './gradlew';
const args = windows ? ['/d', '/c', 'gradlew.bat', ...tasks, '--console=plain'] : [...tasks, '--console=plain'];
const result = spawnSync(command, args, { cwd: directory, stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
