# How MGU Store builds an iDrive 7 screen

[Prototype issue #2](https://github.com/DzimaSh/Active-Grille/issues/2) · [Roadmap](plan.md)

Source review of [robertnisipeanu/mgu-store](https://github.com/robertnisipeanu/mgu-store/tree/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store)
at `ba9ff4ec1cdb08e773c54020e2a910d1c54278f8`. The following decisions still need vehicle validation.

## From data to a frame

| Store component | Responsibility | Active Grille decision |
| --- | --- | --- |
| [store_ui.js](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/store_ui.js#L4-L23) | Derives display values from updater and page state without I/O | A model decides which claims the current signals support |
| [store_frame.js](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/store_frame.js#L2-L24) | Lays out the frame, ordered targets and scroll regions | Draw two sections from the model. The first page has no targets |
| [am_gpu.js](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/am_gpu.js) and [widgets](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/am_store_widgets.js) | Record drawing operations | Share a command stream across MGU, PNG fallback and preview |
| [store_drawn.js](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/store_drawn.js#L2-L30) | Handles placement, navigation, touch, controller and host states | The platform owns visibility. Hide the layer and pause reads on focus loss |
| [store.js](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/src/store.js) and [fallback screens](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/apps/robertn_store/README.md#L98-L124) | Use native widgets when the renderer is unavailable | Show the same summary in a single RHMI graphic cell |

## Input and display

Store keeps RHMI host states. In embed mode the renderer draws inside the host
page. In layer mode it draws over the application area. The
[mgu-render/1 handshake](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/native/mgu-render/PROTOCOL.md#L120-L140)
reports available modes and input capabilities. When the controller is available,
Store handles rotation, press and tilt. It can also map focusable RHMI proxies
to its own visible items. Touch and the focus ring use the same target list.

The first summary needs only a layer over the ID7 image area and a PNG fallback.
Leave BACK, HOME and warnings to iDrive. Do not grab the controller, claim taps
or create a native button bar. Before adding a second page, verify embed support,
actual screen geometry and focus events on the target head unit. Use one action
ID for touch and controller input.

### Prototype placement

Active Grille records a 1600 × 520 frame. Its planned origin is (124, 82) on
the renderer's 1920 × 720 coordinate system. These are integration assumptions
to verify on the car. When the renderer reports an app area, the whole frame
must fit. A different screen size or insufficient space keeps the image in
`MAIN_GFX`. The app uses that RHMI cell until the renderer confirms display.
If RHMI refuses a temporary image, it retries in the app's resource directory.
The [protocol replay test](../tests/replay.py) compares the contents of the
frame. Only the head unit can demonstrate that the compositor places it correctly.

## Distribution

The [Store catalog format](https://github.com/robertnisipeanu/mgu-store/blob/ba9ff4ec1cdb08e773c54020e2a910d1c54278f8/docs/PUBLISHING.md#L136-L166) requires a numeric
`x.y.z` version matching the package. Version 0.5.0 keeps the
`active_grille` package ID, logging ID and RHMI UUIDs from 0.4.6. Store lists a
single app. The English package is the GitHub release asset for Store. Each
localized USB ZIP has its own relative catalog with file sizes and hashes.
Exclude Store code, Store artwork and BMW SDK files.

## Display checks

1. Open the installed app on iDrive 7. Check the first frame and a live update
   against independently verified readings. Note the rendering mode if known.
2. Check cropping, duplicate labels, stale frames and the absence of a native bar.
3. Open a system dialog. It must take precedence. On return, verify a fresh
   profile check and updated values.
4. Exit with BACK and reopen. Check that polling stops and only one sequence
   runs after reopening. Repeat on a bench without a renderer.
