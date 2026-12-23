![Active Grille for BMW with iDrive 7](cover.png)

[Русский](../README.md)   ·   [Беларуская](README.be.md)   ·   **English**

# Radiator shutters

Active Grille shows shutter position, current and target DME angles, and the number of shutter faults. Check the upper and lower sections separately or read both together.

![Example readings with a stored lower shutter fault](summary-en.png)

> [!IMPORTANT]
> This read-only app cannot move the shutters, clear faults or verify full mechanical travel. Tests use an emulator.

## Compatibility

The app does not check the model, chassis code or VIN. Compatibility depends on the equipment and the diagnostic profile of the engine control unit (DME).

| Check | Requirement |
| --- | --- |
| Installation | A BMW MGU head unit running **iDrive 7** with [MGU Store](https://github.com/robertnisipeanu/mgu-store) installed. This build targets ID7 only. |
| Hardware | Active radiator shutters. Select the sections fitted to your car. |
| Engine control unit | **`DME8FF_R`** profile with diagnostic index **`0F 25 A2`**. |
| Readings | DME access through `InternalTasu` and a recent **0 km/h** signal from `Vehicle2`. |

**Before installation**, if you have Live Data, open **DME → Read all**. Check the unit name in the heading and **SGBD Index (control unit type)** in the list. Live Data is optional.

Active Grille reads the index at the start of each check. A missing or different index stops the check. Even with a match, field availability depends on the vehicle software. Installation and readings on a physical car are still unverified.

## Installation

1. Open **Store → Settings → Add source** and select GitHub.
2. Enter **`DzimaSh/Active-Grille`**, choose **Branch** and enter **`master`**.
3. Select **Check now → Active Grille → Install**.
4. Open the app and select **Ещё → Язык → English**. Your choice is saved locally.

For offline installation, download the [USB ZIP](https://github.com/DzimaSh/Active-Grille/raw/refs/heads/master/downloads/Active-Grille-0.2.1-USB.zip) and extract the `mgu-repo` folder to the root of your drive. Leave the inner `.tgz` intact. Select **Store → USB → Active Grille → Install**.

## First check

Park the car and close other diagnostic apps. Choose **Upper**, **Lower** or **Both**. To compare readings, select **Both** before your trip and repeat once parked. Open **More → History**. The app keeps eight summaries on the device. Use **More → Language** to change languages.

- **Position unknown** means no reliable feedback was available. This profile cannot independently confirm the position of the lower shutters.
- Both DME angles are available in the **Both** check. Neither is assigned to a specific shutter section.
- A dash marks missing or incomparable readings. A change of `+0` means the counter stayed the same. The car may have had no reason to move the shutters.
- The app recognizes 113 shutter fault codes. A stored fault may be historical. A clear list cannot rule out a mechanical problem.

[Release notes](releases/0.2.1.md) · [Build and release](releasing.md) · [Report a problem](https://github.com/DzimaSh/Active-Grille/issues/new/choose)

Independent community project. No affiliation with BMW.
