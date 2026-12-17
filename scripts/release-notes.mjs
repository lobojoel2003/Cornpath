#!/usr/bin/env node
/**
 * Print release notes for a version from CHANGELOG.md, plus build metadata.
 *
 *   node scripts/release-notes.mjs 1.0.0 > notes.md
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInfo } from './build-info.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function changelogSection(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^## \[/.test(l));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .filter((l) => !/^\[[^\]]+\]: /.test(l))
    .join('\n')
    .trim();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const info = buildInfo();
  const version = (process.argv[2] || info.version).replace(/^v/, '');
  const section = changelogSection(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version);
  if (!section) {
    console.error(`CHANGELOG.md has no section for ${version}.`);
    process.exit(1);
  }
  const repo = process.env.GITHUB_REPOSITORY || 'lobojoel2003/Cornpath';
  console.log(`${section}

### Downloads

| File | What it is |
| --- | --- |
| \`cornpath-web-${version}.zip\` | The web app as static files: unzip and serve from any web server or open on GitHub Pages |
| \`cornpath-core-${version}.tgz\` | The \`@cornpath/core\` library and \`cornpath\` CLI (\`npm install ./cornpath-core-${version}.tgz\`) |
| \`cornpath-sample-${version}.zip\` | Every output for the sample field: GeoJSON, KML, Shapefile, cut sheet, visitor and staff maps |
| \`SHA256SUMS.txt\` | Checksums of the files above |

**Build** ${info.build} · commit [\`${info.commit}\`](https://github.com/${repo}/commit/${process.env.GITHUB_SHA || info.commit}) · built ${info.date.slice(0, 10)} · \`${info.full}\`
`);
}
