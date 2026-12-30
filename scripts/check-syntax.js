const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const rootDir = path.join(__dirname, '..');

function listJsFiles(relDir) {
  const fullDir = path.join(rootDir, relDir);
  if (!fs.existsSync(fullDir)) return [];
  return fs
    .readdirSync(fullDir)
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => path.posix.join(relDir, name));
}

const scriptFiles = ['Code.gs', 'public/sw.js', ...listJsFiles('scripts')].filter((rel) =>
  fs.existsSync(path.join(rootDir, rel))
);
const esmFiles = listJsFiles('functions/api');

const errors = [];

for (const rel of scriptFiles) {
  const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  try {
    new vm.Script(src, { filename: rel });
  } catch (err) {
    errors.push(`${rel}: ${err && err.stack ? err.stack : String(err)}`);
  }
}

for (const rel of esmFiles) {
  const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  const res = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: src,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || `exit code ${res.status}`).trim();
    errors.push(`${rel}: ${detail}`);
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n\n'));
  process.exit(1);
}
