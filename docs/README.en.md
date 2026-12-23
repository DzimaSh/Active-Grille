![Active Grille for BMW with iDrive 7](cover.png)

[Русский](../README.md)   ·   [Беларуская](README.be.md)   ·   **English**

# Radiator shutters

Active Grille 0.3.1 reads radiator shutter data from the engine control unit (DME). Check one section or both, then compare readings before and after a trip.

![Example of a shutter check with simulated readings](summary-en.png)

> [!IMPORTANT]
> The app only reads data. It cannot move the shutters or clear faults. The readings alone cannot tell you whether every slat travels its full range.

## Compatibility

The app chooses which readings to display from the fields your DME returns. It does not use the model, chassis code or VIN.

| Check | Requirement |
| --- | --- |
| Installation | A BMW MGU head unit running **iDrive 7** with [MGU Store](https://github.com/robertnisipeanu/mgu-store) installed. This build targets ID7 only. |
| Hardware | Active radiator shutters. Select the sections fitted to your car. |
| Engine control unit | **`DME8FF_R`** at address `0x12` with one of [19 supported indices](technical.md#indices), such as **`0F 25 A2`**. |
| Readings | DME access through `InternalTasu` and a recent **0 km/h** signal from `Vehicle2`. |

If you have Live Data, open **DME → Read all**. Check the unit name in the heading and look up **SGBD Index (control unit type)** in the list linked above. The list is based on the [BimmerGuide identification table](https://www.bimmerguide.de/prg-identifikation-tabelle/). Live Data is optional.

Active Grille reads the index at the start of each check. A missing or unsupported index stops the check. Even with a match, the fields available depend on the vehicle software.

## Installation

1. Open **Store → Settings → Add source** and select GitHub.
2. Enter **`DzimaSh/Active-Grille`**, choose **Branch** and enter **`master`**.
3. Select **Check now → Active Grille → Install**.
4. Open the app and select **Ещё → Язык → English**. Your choice is saved locally.

For offline installation, download the [USB ZIP](https://github.com/DzimaSh/Active-Grille/raw/refs/heads/master/downloads/Active-Grille-0.3.1-USB.zip) and extract the `mgu-repo` folder to the root of your drive. Leave the inner `.tgz` intact. Select **Store → USB → Active Grille → Install**.

## First check

Park the car and close other diagnostic apps. **Upper** checks only the upper section. **Lower** checks only the lower section. **Both** requests all 24 fields plus the index and fault memory, then saves a summary in **History**.

After a check, **More** opens **Drives**. If there are stored shutter faults or fault memory is unavailable, **Faults** opens first. Press **Next** to cycle through **Drives**, **Counters** (only after **Both**), **Faults** and **DME data**. The other buttons are **History**, **Language** and **Back**.

## Reading the results

The upper section shows AKKS-LIN status (`4AD2`) when available, otherwise the position in steps (`4ACD`). The lower section shows the PKKS command (`4AD3`) or the SP18 output (`6414`). A command or output alone cannot tell you the physical position of the lower shutters. If a section has neither a reading nor a command, the summary can show the channel’s open sample share over the interval between two checks.

| DME fields | Meaning |
| --- | --- |
| `4ACC` / `4ACD` | Target and actual position in steps. The app does not convert steps to a percentage. |
| `58D2` / `58D3` | Target and actual angle in degrees. |
| `4AD4` | Hardware and software versions. |
| `6413` / `6414` | SP18 control outputs from the DME. These fields do not measure shutter position. |

**DME data** lists replies and explains missing readings. A dash means a value is missing or cannot be compared. The app recognizes 113 shutter fault codes. An empty list cannot rule out a mechanical problem.

## Comparing two checks

Select **Both** before a trip and again once parked. Select **More**, then press **Next** until you reach **Counters**. For each AKKS channel (1 and 2), the screen shows how many new samples recorded an open or closed state, plus the percentage of open samples during that interval. The counters have no time unit and do not count individual movements. Lifetime totals appear separately.

**More → History** shows the last eight summaries saved on the device.

[Release notes](releases/0.3.1.md) · [Build and release](releasing.md) · [Report a problem](https://github.com/DzimaSh/Active-Grille/issues/new/choose)

Independent community project. No affiliation with BMW.
