#!/usr/bin/env node
/**
 * Build metadata shared by the web app, release artifacts and CI.
 *
 *   version  from package.json (semver)
 *   build    CI run number (BUILD_NUMBER / GITHUB_RUN_NUMBER) or the git commit count locally
 *   commit   short git SHA of the checked-out commit (sha: the full SHA)
 *   date     ISO build date (UTC)
 *
 * Usage: node scripts/build-info.mjs [--json | --env]
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

export function buildInfo() {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const build =
    process.env.BUILD_NUMBER ||
    process.env.GITHUB_RUN_NUMBER ||
    git('rev-list --count HEAD') ||
    '0';
  // The checked-out commit, which can differ from GITHUB_SHA (e.g. a release run started from
  // main for an older tag).
  const sha = git('rev-parse HEAD') || process.env.GITHUB_SHA || 'unknown';
  const commit = sha.slice(0, 7);
  const date = new Date(
    Number(process.env.SOURCE_DATE_EPOCH || 0) * 1000 || Date.now(),
  ).toISOString();
  return {
    version,
    build: String(build),
    commit,
    sha,
    date,
    full: `${version}+build.${build}.${commit}`,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const info = buildInfo();
  if (process.argv.includes('--env')) {
    for (const [k, v] of Object.entries(info)) console.log(`${k.toUpperCase()}=${v}`);
  } else {
    console.log(JSON.stringify(info, null, 2));
  }
}
