# Release checklist

Updated: 2026-11-30

How a Casa UI release is made. HACS installs the `casaui.zip` attached to a
GitHub release; the repository itself does not hold the built app.

## Before tagging

- [ ] `npm run verify` is green: type-check, lint, locales, unit tests, build,
      bundle budget, dependency audit.
- [ ] The Python tests of the integration are green (`tests/python`): the
      latest Python tests run on `main` against the pinned Home Assistant, or
      both folders locally as [CONTRIBUTING.md](../CONTRIBUTING.md) describes.
      The weekly run tries the newest Home Assistant instead, so a red one is
      a warning about that upgrade. The Release workflow does not run these
      tests.
- [ ] The harness suite is green: `npm run test:e2e`.
- [ ] The latest Real Home Assistant e2e run on `main` is green (nightly, or run
      it by hand from the Actions tab).
- [ ] Hassfest and HACS validation are green.
- [ ] The version is the same in `package.json`, the root of
      `package-lock.json` (twice), `custom_components/casaui/manifest.json` and
      `custom_components/casaui/const.py`. The release workflow refuses a tag
      that does not match.
- [ ] `CHANGELOG.md` has a section for the version, in English.
- [ ] `THIRD_PARTY_NOTICES.md` still matches the dependencies, if they changed.
- [ ] Nothing personal in the diff: no real names, addresses, entity ids,
      screenshots or logs of a real home.

## Manual checks on a real Home Assistant

- [ ] Clean install from the release zip, then the first launch.
- [ ] Update from the previous release, and a rollback to it.
- [ ] An owner, an administrator who is not the owner, and a member.
- [ ] Backup and restore on two browsers or devices.
- [ ] Full reset: confirmation, progress, back to the first launch, and no old
      layout coming back from a second device.
- [ ] Locks and alarm on safe test entities, including codes, `open` and
      `jammed`.
- [ ] Phone, tablet and desktop layouts, light and dark.

## Making the release

The usual way, from anywhere (the GitHub app is enough):

1. In a pull request, set the new version in the places listed above and turn
   `## Unreleased` in `CHANGELOG.md` into `## <version> - <date>`.
2. Merge it. The Publish release workflow (`publish-release.yml`) sees a
   version on `main` without a release, writes a draft with that CHANGELOG
   section as its notes, builds and attaches `casaui.zip` and `SHA256SUMS`
   through `release.yml`, then publishes the release, which creates the tag.
   If a step fails, the release stays a draft and HACS sees nothing.
3. Check that both files are on the release, then install it once through HACS.

A pull request from a cloud session (a `claude/` branch) is merged by the
Auto-merge workflow (`auto-merge.yml`) as soon as it is ready for review and
all its checks are green; that workflow then starts Publish release itself.
Add the label `nu-face-merge` to a pull request to keep it from merging.

The Publish release workflow can also be run by hand (Actions tab, or the
GitHub app) to publish the version `main` carries now.

By hand, from a computer:

1. Merge into `main` and wait for its checks.
2. Tag the merge: `git tag v1.2.3 && git push origin v1.2.3`. The Release
   workflow builds the zip from the tag and keeps it as a workflow artifact,
   so you can look at it before anything is public.
3. Create the GitHub release for the tag, with the changelog section as its
   notes, and publish it. The workflow runs again and attaches `casaui.zip`
   and `SHA256SUMS` to the release.
4. Check that both files are on the release, then install it once through HACS.

To rebuild the files of an existing release, run the Release workflow by hand
with its tag.

## Do not publish when

- an automated check is red;
- a backup or a restore exposes a secret;
- a member can change the shared layout;
- a lock or the alarm accepts an invalid code;
- the default layout clips on a supported screen size;
- there is no way back to the previous release.
