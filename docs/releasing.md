# Releasing Cornpath

Cornpath uses [Semantic Versioning](https://semver.org). The root package, `@cornpath/core` and the
web app always share one version.

## Version and build numbers

| What         | Where it comes from                                     | Example                  |
| ------------ | ------------------------------------------------------- | ------------------------ |
| Version      | `package.json` (all packages, kept in lock-step)        | `1.0.0`                  |
| Build number | GitHub Actions run number; locally the git commit count | `42`                     |
| Build id     | `version+build.<build>.<short sha>`                     | `1.0.0+build.42.3f9c2ab` |

`node scripts/build-info.mjs` prints the current values (`--env` for `KEY=value` lines). The web app
shows them in its footer, CI shows them in the run summary, and releases include them in the notes.

## Cutting a release

1. Make sure `main` is green and `CHANGELOG.md` has the changes under **Unreleased**.
2. Bump the version (updates every `package.json`, `packages/core/src/version.ts`, the lockfile and
   moves the changelog section):

   ```bash
   npm run version:bump -- minor
   ```

3. Commit, tag and push:

   ```bash
   git commit -am "Release v1.1.0"
   ```

   ```bash
   git tag -a v1.1.0 -m "Cornpath v1.1.0"
   ```

   ```bash
   git push origin main --follow-tags
   ```

4. The **Release** workflow then:
   - checks that the tag, every `package.json`, `version.ts` and the changelog agree;
   - runs format, lint, typecheck, all tests and a production build;
   - packages `cornpath-web-<version>.zip`, `cornpath-core-<version>.tgz`,
     `cornpath-sample-<version>.zip` and `SHA256SUMS.txt`;
   - creates the GitHub release with notes taken from the changelog plus the build id;
   - publishes `@cornpath/core` to npm with provenance **if** an `NPM_TOKEN` repository secret is set.

Tags with a pre-release suffix (`v1.1.0-rc.1`) become GitHub pre-releases.

To rebuild the assets of an existing release, run the Release workflow manually with the tag name.

## Web app deployment

Every push to `main` builds the web app and deploys it to GitHub Pages (Settings → Pages → Source:
**GitHub Actions** must be enabled once). The deployed app shows the build number in its footer.
