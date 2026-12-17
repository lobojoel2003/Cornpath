#!/usr/bin/env node
/**
 * Bump the version of every package in lock-step and roll the changelog.
 *
 *   npm run version:bump -- patch        1.0.0 -> 1.0.1
 *   npm run version:bump -- minor        1.0.0 -> 1.1.0
 *   npm run version:bump -- major        1.0.0 -> 2.0.0
 *   npm run version:bump -- 1.2.0-rc.1   explicit version
 *
 * Updates package.json files, packages/core/src/version.ts, package-lock.json and moves the
 * "Unreleased" changelog section under the new version. Then commit and tag:
 *
 *   git commit -am "Release v1.0.1" && git tag -a v1.0.1 -m "Cornpath v1.0.1" && git push --follow-tags
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

const readJson = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
const writeJson = (file, data) =>
  writeFileSync(join(root, file), JSON.stringify(data, null, 2) + '\n');

export function nextVersion(current, bump) {
  if (SEMVER.test(bump)) return bump;
  const m = SEMVER.exec(current);
  if (!m) throw new Error(`Current version "${current}" is not semver.`);
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch')
    return m[4] ? `${major}.${minor}.${patch}` : `${major}.${minor}.${patch + 1}`;
  throw new Error(`Unknown bump "${bump}". Use major, minor, patch or an explicit version.`);
}

function main() {
  const bump = process.argv[2];
  if (!bump) {
    console.error('Usage: npm run version:bump -- <major|minor|patch|x.y.z>');
    process.exit(1);
  }
  const current = readJson('package.json').version;
  const version = nextVersion(current, bump);
  for (const file of ['package.json', 'packages/core/package.json', 'packages/web/package.json']) {
    const pkg = readJson(file);
    pkg.version = version;
    if (pkg.dependencies?.['@cornpath/core']) pkg.dependencies['@cornpath/core'] = version;
    writeJson(file, pkg);
  }
  writeFileSync(
    join(root, 'packages/core/src/version.ts'),
    `/** Library version. Kept in sync with package.json by \`npm run version:bump\`. */\nexport const VERSION = '${version}';\n`,
  );
  const changelogPath = join(root, 'CHANGELOG.md');
  const changelog = readFileSync(changelogPath, 'utf8');
  const today = new Date().toISOString().slice(0, 10);
  if (changelog.includes('## [Unreleased]')) {
    writeFileSync(
      changelogPath,
      changelog
        .replace('## [Unreleased]', `## [Unreleased]\n\n## [${version}] - ${today}`)
        .replace(
          /\[Unreleased\]: (.*)\/compare\/v[^.]+\.[^.]+\.[^.]+\.\.\.HEAD/,
          `[Unreleased]: $1/compare/v${version}...HEAD\n[${version}]: $1/compare/v${current}...v${version}`,
        ),
    );
  }
  execSync('npm install --package-lock-only --ignore-scripts', { cwd: root, stdio: 'inherit' });
  console.log(
    `\nVersion ${current} -> ${version}. Next:\n  git commit -am "Release v${version}"\n  git tag -a v${version} -m "Cornpath v${version}"\n  git push --follow-tags`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
