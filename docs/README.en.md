[Русский](../README.md)   ·   [Беларуская](README.be.md)   ·   **English**

# Radiator shutters

Active Grille 0.4.6 shows the upper and lower radiator shutters on one screen. The summary shows the active fault count for each section and the overall total. The label **Estimated** appears below positions derived from counters. Readings update automatically while parked and on the move.

![Example of a shutter check with simulated readings](summary-en.png)

> [!WARNING]
> **A test can move the shutters.** Park, turn the engine off and keep people, hands and tools clear of the grille. This version has yet to be verified on a vehicle.

## Compatibility

The app chooses which readings to display from the fields your DME returns. It does not use the model, chassis code or VIN.

| Check | Requirement |
| --- | --- |
| Installation | A BMW MGU head unit running **iDrive 7** with [MGU Store](https://github.com/robertnisipeanu/mgu-store) installed. This build targets ID7 only. |
| Hardware | Active radiator shutters. A drive test requires SP18 LIN and DME support for the selected routine. |
| Engine control unit | **`DME8FF_R`** at address `0x12` with one of [19 supported indices](technical.md#indices), such as **`0F 25 A2`**. |
| Readings | DME access through `InternalTasu`. Only drive tests require vehicle speed, ignition and engine speed signals. |

If you have Live Data, open **DME → Read all**. Check the unit name in the heading and look up **SGBD Index (control unit type)** in the list linked above. The list is based on the [BimmerGuide identification table](https://www.bimmerguide.de/prg-identifikation-tabelle/). Live Data is optional.

Active Grille reads the index at the start of each check. An unsupported index stops polling. After a temporary connection loss the app waits before trying to read again. Even with a match, available readings and tests depend on the vehicle software and fitted drives.

## Installation

1. Open **Store → Settings → Add source** and select GitHub.
2. Enter **`DzimaSh/Active-Grille`**, choose **Branch** and enter **`master`**.
3. Select **Check now → Active Grille → Install**.

For offline installation, download the [USB ZIP](https://github.com/DzimaSh/Active-Grille/raw/refs/heads/master/downloads/Active-Grille-0.4.6-USB.zip) and extract the `mgu-repo` folder to the root of your drive. Leave the inner `.tgz` intact. Select **Store → USB → Active Grille → Install**.

## Monitoring and navigation

Close other diagnostic apps and open Active Grille. It checks both sections and reads fault memory. Positions, angles and control signals update with each poll. The fault list updates about every 30 seconds.

**Monitoring is read-only.** It runs for as long as the app is visible and in focus, even without a speed signal. Polling pauses when you switch away or open **Test** and resumes automatically when you return. Leave the controls to a passenger while driving.

The app opens on **Status**. Turn the iDrive controller to scroll through the tabs along the bottom of the screen and press it to open the highlighted tab. The head unit determines how many tabs fit on screen.

| Tab | Action |
| --- | --- |
| **Status** | Check both shutter positions and active fault counts. |
| **Faults** | View shutter codes from DME fault memory. |
| **Test** | Choose the upper or lower drive. Requires a fresh 0 km/h signal. |
| **Readings** | Compare actual and target angles, see steps and monitor DME commands. |
| **Counters** | Compare open and closed samples over an interval. |
| **History** | View saved checks. |
| **DME data** | Inspect raw replies and reasons for missing readings. |

Select **Status** to return to the summary. **Back** appears only in **Test**.

In the demo and with touch controls, two compact buttons sit at the bottom right above the tabs. Faults and history use **Previous** and **Next** for paging. Tests use **Start** on the left and **Stop** on the right. Both pairs share the same size and style.

In the native iDrive 7 list, each action has its own row at the bottom, with the label in the right column. The head unit determines the exact layout and widths.

In the car, the app uses the language previously saved in `language.txt`, defaulting to Russian.

### Trying the demo

The demo uses one example with **7 active faults**. Three affect the upper shutters, three affect the lower shutters and one affects the whole system. It automatically alternates between parked and moving every 12 seconds. The only setting at the top is the language — **Русский**, **Беларуская** or **English**.

Move one menu item at a time with the mouse wheel, the arrows at either side or the ← and → keys. On a touchscreen, swipe left or right across the menu. Press Enter or tap an item to select it. Wide screens show up to four buttons at once. Narrow screens show two or three.

Click or tap the buttons above the tabs. With a keyboard, press ↑ to reach those buttons, ← or → to choose an available action and Enter to activate it. Press ↓ to return to the tabs.

To try a test, wait for the parked phase, open **Test** and choose a section. Check its name in the heading, then select **Start**. Focus moves to **Stop** when the test starts. Press Enter again to stop the simulation.

## Reading the positions

If the upper drive reports one end stop, that reading takes priority. Conflicting signals leave its position unknown. Without a direct reading, an estimate for either section can appear from the second poll onward.

The app compares consecutive polls within a six-second window. For each section, it adds up new open and closed samples across all three DME speed ranges — stationary, low speed and higher speed.

| New samples | Display |
| --- | --- |
| Open only | **Open** |
| Closed only | **Closed** |
| Both | **Changed**. The final state is unknown. |
| No new samples, incomplete or stale readings, or a counter reset | **Unknown** |

The estimate covers only that short interval. It cannot confirm that every slat reached its limit. History, angles, steps and commands do not influence the estimate.

## Viewing all faults

The summary counts active faults only. Its total includes system faults and may exceed the sum of the two section counts.

In the car, select **Faults** to see all shutter codes in DME memory. Active faults appear first, followed by stored inactive faults. Each code appears once, with up to five codes per page. The app recognizes 113 shutter fault codes and does not clear them.

## Testing one drive

1. Park, turn the engine off and switch the ignition on. Check that the grille is clear. Keep away from the shutters during the test.
2. Open **Test**. The bottom row always shows three buttons — **Back**, **Upper** and **Lower**. Selecting a section opens a confirmation screen.
3. Check the section name in the heading. **Start** and **Stop** appear together. **Start** becomes available when the vehicle confirms that only the ignition is on and the engine is stopped. If the button stays disabled, the screen explains why.
4. Read the warning and select **Start**. Before sending the command, the app rechecks the conditions and verifies zero RPM with the DME. During the test, compare the target and actual angles. **Recent commands** shows how the target changed.

While a test runs, **Start** is disabled and **Stop** is enabled. Press **Stop** to request cancellation and stay on the results screen. **Back** also requests cancellation and returns to the summary after a response or timeout.

Both buttons remain visible on the results screen. **Stop** is disabled again. To repeat the test, press **Start** again once the conditions are met.

The app attempts to stop a running test if conditions change or signals go missing or become stale. It also does so on cancellation, loss of communication, exit or the 30-second timeout. If the DME does not confirm the stop, the drive may still move. Stay clear. The app disables automatic updates and further tests for the rest of the session. [Protocol details](technical.md#tests).

## Understanding steps and angles

**Readings** shows DME commands, including SP18 outputs. Steps are units on the drive’s internal position scale. If the target and measured values both read 10,000 steps, they match. Without calibrated limits this number cannot tell you how far the shutters are open.

| DME fields | Meaning |
| --- | --- |
| `4ACC` / `4ACD` | Target and actual position in steps. The app does not convert steps to a percentage. |
| `58D2` / `58D3` | Target and actual angle in degrees on **Readings**. One angle cannot establish both positions. |
| `4AD4` | Hardware and software versions. |
| `6413` / `6414` | SP18 control outputs from the DME. These fields do not measure shutter position. |

**DME data** lists replies and explains missing readings. A dash means a value is missing or cannot be compared. An empty fault list cannot rule out a mechanical problem.

## Comparing two checks

Open Active Grille while parked before a trip and wait for the first full check. Reopen it once parked after the trip and select **History**. The app saves the first successful full check each time you open it. Further updates do not add history entries.

Select **Counters**. The app compares the latest full check with the one saved the last time you opened the app. If there is no history yet, it uses the first full check of this session.

Each row shows the new open and closed samples for one section. For example, 13 open and 93 closed samples give an open share of 13 / 106 ≈ 12.3%. This is a statistic for the interval. It cannot indicate current position.

A dash means there are no new samples or some data is missing. If rounding would turn a mixed interval into 0% or 100%, the display shows `<0.1%` or `>99.9%`.

**History** shows the last eight summaries saved on the device. Its fault counts include stored inactive codes.

[Release notes](releases/0.4.6.md) · [Build and release](releasing.md) · [Report a problem](https://github.com/DzimaSh/Active-Grille/issues/new/choose)

Independent community project. No affiliation with BMW.
