import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [serial, destination] = process.argv.slice(2);
assert.ok(serial && destination, 'Pass the test device serial and a NEW temporary workspace directory');
const result = spawnSync(process.env.ANH_ADB || 'adb', [
  '-s', serial, 'exec-out', 'run-as', 'cc.sirrus.anhl', 'cat', 'files/android-code-roundtrip.db',
], { encoding: null, maxBuffer: 64 * 1024 * 1024 });
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr?.toString('utf8'));
assert.equal(result.stdout.subarray(0, 16).toString('ascii'), 'SQLite format 3\0', 'Expected binary SQLite output');
const workspace = resolve(destination);
// A new directory is mandatory, so this utility cannot replace a user's existing database.
await mkdir(workspace);
const directory = resolve(workspace, 'novel-helper/.anh-fsdb');
await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, 'tracking.db'), result.stdout);
const verified = spawnSync(process.execPath, [fileURLToPath(new URL('./verify-android-tracking-roundtrip.mjs', import.meta.url)), workspace], { stdio: 'inherit' });
if (verified.error) throw verified.error;
process.exit(verified.status ?? 1);
