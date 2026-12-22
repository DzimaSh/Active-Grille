# Releasing Active Grille

[CI and release](../.github/workflows/ci.yml) runs on branch pushes, pull requests
and manual runs. The **CI** job uses read-only repository access. It runs
`npm test` (including `node tests/legacy.js` on Node 24), builds the USB bundle
and preview, verifies the ZIP checksum and saves the files as a workflow artifact.
The emulator uses simulated responses. It cannot confirm behavior on a car.

## Prepare a version

1. Increase `version` in `apps/active_grille/app.json` and `package.json` together.
   For example, use `0.2.0` for tag `v0.2.0`.
2. Write `docs/releases/0.2.0.md` for that version. Run `npm test`,
   `npm run usb` and `npm run preview`. Check the generated downloads and update
   the installation links for the new version.
3. Merge into `master`. A push triggers **Release** only when the manifest version
   increases across the entire push and CI succeeds.

Only **Release** requests `contents: write`. It uses GitHub's short-lived token,
downloads the exact [artifact](https://docs.github.com/en/actions/tutorials/store-and-share-data)
from CI and verifies that the tested commit still heads `master`. It creates a new
tag and [publishes a release](https://cli.github.com/manual/gh_release_create)
with the notes, USB ZIP, SHA-256 file, HTML demo and app tarball. Existing tags,
drafts and published releases are left untouched.

## Retry or recover

If publication lacks permission, CI still provides the tested files. Check the
repository's Actions permissions and tag rules. To retry, open **Actions → CI and
release → Run workflow**, select **master** and choose **Run workflow**. This
[manual run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
repeats CI and skips the version comparison. Other branches only run CI.

If a failed upload left a tag or draft, verify its commit against the original
successful CI run. Use the files from that run to finish the draft or create a
release for the existing tag. If the commit or files are wrong, bump the version.
