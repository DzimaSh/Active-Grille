![Active Grille for BMW X3 with iDrive 7](cover.png)

[Русский](../README.md)   ·   [Беларуская](README.be.md)   ·   **English**

# Radiator shutters

Active Grille shows shutter position, current and target DME angles, and the number of shutter faults. Check the upper and lower sections separately or read both together.

![Example readings with a stored lower shutter fault](summary-en.png)

> [!IMPORTANT]
> This read-only app cannot move the shutters, clear faults or verify full mechanical travel. Tests use an emulator. Installation and readings on a physical car are unverified.

## Installation

The target is a BMW X3 G01 LCI with iDrive 7, an existing [MGU Store](https://github.com/robertnisipeanu/mgu-store) installation and a DME8FF_R engine control unit. The app stops if the diagnostic index differs from `0F 25 A2`.

1. Open **Store → Settings → Add source** and select GitHub.
2. Enter **`DzimaSh/Active-Grille`**, choose **Branch** and enter **`master`**.
3. Select **Check now → Active Grille → Install**.
4. Open the app and select **Ещё → Язык → English**. Your choice is saved locally.

For offline installation, download the [USB ZIP](https://github.com/DzimaSh/Active-Grille/raw/refs/heads/master/downloads/Active-Grille-0.2.0-USB.zip) and extract the `mgu-repo` folder to the root of your drive. Leave the inner `.tgz` intact. Select **Store → USB → Active Grille → Install**.

## First check

Park the car and close other diagnostic apps. Choose **Upper**, **Lower** or **Both**. To compare readings, select **Both** before your trip and repeat once parked. Open **More → History**. The app keeps eight summaries on the device. Use **More → Language** to change languages.

- **Position unknown** means no reliable feedback was available. This profile cannot independently confirm the position of the lower shutters.
- Both DME angles are available in the **Both** check. Neither is assigned to a specific shutter section.
- A dash marks missing or incomparable readings. A change of `+0` means the counter stayed the same. The car may have had no reason to move the shutters.
- The app recognizes 113 shutter fault codes. A stored fault may be historical. A clear list cannot rule out a mechanical problem.

[Release notes](releases/0.2.0.md) · [Build and release](releasing.md) · [Report a problem](https://github.com/DzimaSh/Active-Grille/issues/new/choose)

Independent community project. No affiliation with BMW.
