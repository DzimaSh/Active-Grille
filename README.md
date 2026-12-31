# Active Grille

A read-only radiator shutter monitor for **BMW iDrive 7**. Version **0.5.0**
opens directly to the upper and lower shutters, active faults and DME connection
status. It has no buttons, test controls or native action bar.

**Vehicle validation is pending.** The expected profile is DME8FF_R at address
`0x12`. The app checks the three-byte index before reading shutter data. A
matching index does not guarantee that a specific car supplies every value.

[Issue #2](https://github.com/DzimaSh/Active-Grille/issues/2) · [Roadmap](docs/plan.md)
· [Store research](docs/store.md) · [Development rules](AGENTS.md)

## Update from 0.4.6

**This update removes actuator tests, fault details and the tabbed interface.**
The app only reads shutter status and active faults. See the
[release notes](docs/releases/0.5.0.md).

With the car parked, close other diagnostic apps and open
[MGU Store](https://github.com/robertnisipeanu/mgu-store).

- **Existing source on master or Releases** — Choose **Check now → Active Grille
  → Update to 0.5.0**. Keep the existing source and installation.
- **First installation** — Choose **Sources → Add source → GitHub**, enter
  `DzimaSh/Active-Grille`, select **Branch → master**, then install **Active Grille**.
- **USB** — Download the [English](https://github.com/DzimaSh/Active-Grille/releases/download/v0.5.0/Active-Grille-0.5.0-en-USB.zip),
  [Russian](https://github.com/DzimaSh/Active-Grille/releases/download/v0.5.0/Active-Grille-0.5.0-ru-USB.zip)
  or [Belarusian](https://github.com/DzimaSh/Active-Grille/releases/download/v0.5.0/Active-Grille-0.5.0-be-USB.zip)
  ZIP. Extract one ZIP to the USB root so the catalog is at
  `mgu-repo/Active-Grille/catalog.json`. Leave the TGZ intact. In Store, open
  **USB → Active Grille**.

The GitHub build is English. All languages share the same app ID and version.
The earlier Active Grille Lab test build used a separate ID and will not be
upgraded by this package.

## Reading the screen

- **Limit switch** identifies a confirmed upper position. Both switches active
  produce a conflict.
- **Counter estimate** describes recent activity in one direction. If both
  directions changed, the final position is unknown. A lower shutter command
  alone never confirms the physical position.
- **Faults** counts unique active grille codes by section. A shared system code
  counts once. The first code or current diagnostic warning appears alongside
  the count. Unavailable memory is distinct from a successful zero count.
- **Unknown** means there is no usable current evidence. An absent, blocked
  or expired signal never defaults to closed.

The reader checks the profile at entry and approximately every 30 seconds.
It publishes each main status independently, reads fault memory separately
and alternates the six counters per section. An estimate requires two complete
groups spanning at most six seconds. Positions expire after six seconds and
fault memory after 45 seconds. Loss of focus stops polling.

## Build and verify

Desktop requirements are Node.js 22.12 or newer, npm and Python 3.9 or newer.
No package installation or vehicle SDK is required for local checks.

```sh
npm test
npm run build
cd build
shasum -a 256 -c Active-Grille-0.5.0-en-USB.zip.sha256
```

The default build uses English. For a localized package run
`npm run build -- --language ru` or `npm run build -- --language be` from the
repository root. These produce separate USB archives under `build/ru/` and
`build/be/` with the same app ID and version. Choose one package per installation.

## Vehicle check

Follow the [vehicle acceptance checklist](docs/plan.md#vehicle-acceptance)
while parked. Record the previous and current app versions, MGU software,
DME index, which values appeared, and where any clipping or stale data occurred.
Exclude VINs, account details and raw logs.

## What the tests cover

`npm test` exercises the diagnostic model and protocol, checks glyph placement
and overlap in all three languages and builds each USB package. It also starts
the unpacked English app and checks the first five requests from its own signal
adapter. The [ID7 workflow](.github/workflows/id7.yml) builds a pinned copy of
Store's renderer, runs all three packages under Node.js 8.7 and compares the
offscreen renderer output with the PNG sent to RHMI. The tests simulate BMW
SDK events, the native SOME/IP binding and ECU replies. They cannot verify
BMW's compositor placement or the response times and fields of a specific car.

`npm run preview` creates labeled layout examples in `build/preview/` using the
same screen implementation. The examples are excluded from the package.
See [third-party notices](src/vendor/NOTICE.md) for platform code and fonts.
