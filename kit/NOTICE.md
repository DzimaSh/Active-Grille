# MGU App Kit

The JavaScript runtime, head-unit test stub, platform permissions and parts of
the build tools come from [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps/tree/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0)
at revision `d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0`. The accompanying
`LICENSE` contains the original MIT notice.

The build is limited to ID7, with English and Russian RHMI button resources,
a packaged icon, a reproducible OAP archive and an optional offline USB
catalog. The app supplies Belarusian labels at runtime. The display uses the
standard ID7 layout to keep the four native buttons visible. The package
contains no BMW SDK. The MGU Store supplies the SDK on the head unit.

The bitmap glyph atlases are based on Ubuntu, copyright Canonical Ltd.,
[Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence).
The Cyrillic atlas comes from the kit's Russian localization by Иван
([Fieldistor](https://github.com/Fieldistor/idrive7-apps)). Active Grille
extends this bitmap subset with Іі from Ii, Ўў from Уу and the breve of
Йй, and Ъ from Ь and Т. Both typographic apostrophes (U+2019 and U+02BC)
reuse a raised comma. The modified bitmap has a separate GPU cache key.
