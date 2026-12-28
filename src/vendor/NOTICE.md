# MGU App Kit

Selected platform code from [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps/tree/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0)
via [Active Grille v0.4.6](https://github.com/DzimaSh/Active-Grille/tree/v0.4.6/kit).
See LICENSE for the MIT notice.

- canvas, record, fonts and renderd provide software and GPU output. Text is
  supplied directly by this app. The Store socket is preferred.
- signals and condition provide serialized native calls and sleep detection.
  The generic field setter is removed. panic reads the shared stop flag.
- The package builder uses the ID7 platform manifest, permissions, icon
  and OAP metadata conventions from the same distribution. The lifecycle
  and resource adapter follows the MGU App Kit integration with oap-sdk.
- Glyph atlases are based on Ubuntu, copyright Canonical Ltd.,
  [Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence).
  Cyrillic by [Fieldistor](https://github.com/Fieldistor/idrive7-apps),
  with Belarusian glyph additions in Active Grille.
- The grille fault code assignments are extracted from the project's
  [v0.4.6 dictionary](https://github.com/DzimaSh/Active-Grille/blob/v0.4.6/apps/active_grille/faults.js).
