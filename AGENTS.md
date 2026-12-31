# Active Grille for BMW iDrive 7

## Working language

- Use English for all development. This includes file names, code, identifiers,
  comments, logs, test names, fixtures, documentation, README, commit messages,
  GitHub issues, pull requests, descriptions, release notes and agent instructions.
- English is the default UI language and the fallback for unsupported locales.
  Russian and Belarusian are for localization only. Keep translated text in
  `src/locales/ru.json` and `src/locales/be.json`. Use the same keys as `en.json`.
- Never use translated text to drive logic. Pass stable keys, numbers and
  diagnostic codes between modules. Check all three locales for missing glyphs
  and text overflow whenever changing the layout or the English strings.

## Scope and Git

- Work on `develop`. Start with `git status --short --branch`. Preserve local
  files and unrelated changes. Stage explicit paths and commit one concern at a time.
- Leave `master` unchanged until a release is requested. Use tag `v0.4.6` for
  historical reference. Do not create an archive branch.
- Read [the plan](docs/plan.md), [Store research](docs/store.md) and
  [issue #2](https://github.com/DzimaSh/Active-Grille/issues/2) before implementation.
- Prototype 1 has one screen for both shutter positions and active faults.
  Leave out menus, inactive tabs, fault details and actuator controls.
  Wait for vehicle validation before starting another screen.
- Do not tag, publish a release, install on a vehicle or change MGU configuration
  without an explicit request. Keep the `active_grille` ID for in-place updates.

## Component boundaries

1. Platform adapters own the OAP lifecycle, display, focus and native connections.
   Pause reads when hidden, covered or asleep. Release resources on shutdown.
2. Keep the transport read-only with one request in flight and bounded waits.
   Verify ECU address, service, echoed identifier and payload shape. Recheck
   visibility at dispatch and discard late replies from previous sessions.
3. Keep the diagnostic model independent of rendering. Track the last successful
   value, timestamp and failure per field. Recheck the exact DME index on entry.
   Never substitute a nearby profile. Expose the observed index on mismatch.
4. The screen takes a prepared model. Avoid I/O and clocks inside drawing code.
   Render the same screen in previews and on the head unit. Label synthetic
   values and keep fixtures out of the installation package.
5. For future actions, use one geometry and focus order for touch, controller
   and drawing. Do not duplicate actions in the native RHMI bar. Test BACK,
   focus changes and operation without touch.

## Safety and evidence

- Distinguish a confirmed position, a time-bounded estimate, a command and an
  unknown position. Never present a command, target angle, step count or saved
  sample as a current physical position. Expire stale values.
- Isolate failures. A fault-memory failure must preserve usable positions.
  Missing data and a successful zero count have different meanings.
- Prototype 1 must not include actuator commands, routines, session changes,
  writes or fault clearing, even behind hidden controls. Future tests require
  a separate safety review, explicit confirmation and verified cancellation.
- Keep BMW SDK files, credentials, VINs, owner identifiers and raw vehicle logs
  out of Git. Use anonymized examples and document the provenance and license
  of reused code. Study Store as a reference. Do not import its implementation.

## Before handoff

- Use CommonJS and Node.js 8.7-compatible syntax for code installed on MGU.
  Keep desktop tooling outside the package. Document commands in README.
- Exercise normal, delayed, rejected, missing, stale and conflicting signals,
  recovery, complete loss of communication and navigation away from the screen.
- Test the unpacked application entry point. Inspect the RHMI description,
  USB catalog and checksums, and replay the recorded protocol stream with
  the pinned Store renderer on Node.js 8.7 in CI. A preview is a layout aid
  only. Never accept a screen based on a demo, screenshot or stub alone.
- Require physical iDrive 7 verification for display acceptance. Record the
  head unit software, placement, clipping, focus, BACK, reopen and fallback
  results. Report simulations and vehicle observations separately. Keep
  unverified vehicle acceptance criteria open.
