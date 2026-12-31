"""Build Active Grille for ID7. OAP metadata adapted from MGU App Kit, see src/vendor/LICENSE."""
import argparse
import gzip
import hashlib
import json
import shutil
import tarfile
import tempfile
import uuid
import zipfile
from pathlib import Path

from interfaces import fit_to_unit, manifest_for

ROOT = Path(__file__).resolve().parents[1]
HMI = ["ID7"]
NS = uuid.UUID('6b1d3a52-8f0e-4c4b-9a77-0d0c4d4e5f10')

LANGS = ['ar_AE', 'cs_CZ', 'da_DK', 'de_DE', 'el_GR', 'en_GB', 'en_US', 'es_ES', 'fi_FI', 'fr_FR', 'he_IL',
         'hu_HU', 'id_ID', 'it_IT', 'ja_JP', 'ko_KR', 'nb_NO', 'nl_NL', 'no_NO', 'pl_PL', 'pt_BR', 'pt_PT',
         'ro_RO', 'ru_RU', 'sk_SK', 'sl_SI', 'sv_SE', 'th_TH', 'tr_TR', 'uk_UA', 'vi_VN', 'zh_CN', 'zh_TW']

def u(app, what):
    return str(uuid.uuid5(NS, app + ':' + what))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def write_resources(base, spec, icon):
    app = spec["id"]
    icon_name = app + "_icon.png"
    description = base / "uiDescriptions" / "ID7"
    description.mkdir(parents=True, exist_ok=True)
    for filename in ("application.xml", "uiDescription.json"):
        shutil.copyfile(ROOT / "apps" / app / filename, description / filename)
    common = base / "variantGroups" / "Common"
    (common / "images").mkdir(parents=True)
    (common / "images" / icon_name).write_bytes(icon)
    for language in LANGS:
        write_json(common / "texts" / (language + ".json"), {"SID_ACTIVE_GRILLE_TITLE": spec["title"]})
    write_json(base / "application.json", {
        "schemaVersion": "1.3.0",
        "application": {
            "uuid": u(app, "app"), "type": "OnlineApp", "name": app,
            "vendor": spec.get("vendor", "custom"), "version": spec["version"],
            "defaultLanguage": "en_GB", "stringBundleUuid": u(app, "strings"),
            "resourceBundleUuid": u(app, "resources"),
            "uiDescriptions": [{
                "applicationFilePath": "./uiDescriptions/ID7/application.xml",
                "uiDescriptionFilePath": "./uiDescriptions/ID7/uiDescription.json",
                "hmi": HMI,
            }],
            "variantGroups": [{
                "stringsPath": "./variantGroups/Common/texts",
                "resourcesPath": "./variantGroups/Common/images",
                "hmi": HMI, "brands": ["BMW"],
            }],
            "entryPoints": [{
                "name": app.upper() + "_ENTRY", "uuid": u(app, "entry"),
                "textId": "SID_ACTIVE_GRILLE_TITLE", "icon": icon_name,
                "insertionStateId": 20974, "insertionFocusId": 2,
                "insertionMode": "INSERT_BELOW", "insertionOrder": 0,
                "insertionPriority": 0, "previewType": "NONE", "bookmarkable": True,
                "private": False, "appearance": "DEFAULT", "isGroupHeader": False,
                "insertionGroup": 0,
            }],
        },
    })


def stage(folder, dest, spec, icon, language):
    app = spec["id"]
    package = {
        "name": app, "version": spec["version"], "main": "javascript/app.js",
        "description": spec.get("description", spec["title"]),
        "author": spec.get("vendor", "custom"), "private": False,
        "license": spec.get("license", "UNLICENSED"), "engines": {"node": ">=8.7.0"},
        "mguHmi": HMI, "mguAppStartType": "manually",
        "oapAppSettings": {
            "maxDiskUsage": 20971520, "cpuLimit": 60, "memoryThresholdKB": 196608,
            "priority": "PRIO_LOW", "visibility": "FOREGROUND", "latencyClass": "FOREGROUND",
            "loggingId": spec["loggingId"], "userLoginRequired": False,
            "backgroundPriority": 200, "someipManifest": "manifest.json",
        },
    }
    write_json(dest / "package.json", package)
    write_json(dest / "npm-shrinkwrap.json", {
        "name": app, "version": spec["version"], "lockfileVersion": 1,
    })
    write_json(dest / "config/base.json", {
        "rhmiLoadingEnabled": True, "entryPointLoadingEnabled": True,
        "settings": {app: spec.get("config", {})},
    })
    manifest = manifest_for(spec)
    missing = fit_to_unit(manifest, spec)
    if missing:
        print("Unavailable interfaces", sorted(missing))
    write_json(dest / "manifest.json", manifest)
    shutil.copyfile(folder / "permissions.json", dest / "permissions.json")
    write_resources(dest / "rhmiData", spec, icon)
    js = dest / "javascript"
    source = ROOT / "src"
    for path in sorted(source.rglob("*")):
        if path.is_file() and (path.suffix in (".js", ".json") or path.name in ("LICENSE", "NOTICE.md")):
            target = js / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    write_json(js / "config.json", {"id": app, "entry": u(app, "entry"), "language": language})


def archive(root, output):
    """Stable npm archive, independent of host user, local timestamps and filesystem order."""
    with output.open("wb") as target, gzip.GzipFile(filename="", fileobj=target, mode="wb", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for path in sorted(root.rglob("*")):
                if not path.is_file():
                    continue
                info = tarfile.TarInfo("package/" + path.relative_to(root).as_posix())
                info.size = path.stat().st_size
                info.mode = 0o644
                with path.open("rb") as source:
                    tar.addfile(info, source)


def usb_catalog(folder, package, spec, icon):
    """A Store schema 2 directory with relative URLs, suitable for offline installation."""
    folder.mkdir(parents=True, exist_ok=True)
    artifact = package.read_bytes()
    icon_name = spec["id"] + ".png"
    (folder / package.name).write_bytes(artifact)
    (folder / icon_name).write_bytes(icon)
    write_json(folder / "catalog.json", {
        "schema": 2,
        "components": [{
            "id": spec["id"], "version": spec["version"], "kind": "app",
            "title": spec["title"], "description": spec.get("description", spec["title"]),
            "texts": spec.get("texts", {}),
            "mguHmi": HMI, "uninstallable": True,
            "icon": icon_name, "iconSha256": hashlib.sha256(icon).hexdigest(),
            "artifact": {
                "name": package.name, "url": package.name,
                "size": len(artifact), "sha256": hashlib.sha256(artifact).hexdigest(),
            },
        }],
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", nargs="?", choices=["active_grille"], default="active_grille")
    parser.add_argument("--package-only", action="store_true")
    parser.add_argument("--language", choices=["en", "ru", "be"], default="en")
    args = parser.parse_args()
    folder = ROOT / "apps" / args.app
    spec = json.loads((folder / "app.json").read_text(encoding="utf-8"))
    icon = (folder / "icon.png").read_bytes()
    out = ROOT / "build"
    if args.language != "en":
        out = out / args.language
    out.mkdir(exist_ok=True, parents=True)
    package = out / (args.app + "@" + spec["version"] + ".tgz")
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        stage(folder, Path(tmp), spec, icon, args.language)
        archive(Path(tmp), package)
    print(package.name, hashlib.sha256(package.read_bytes()).hexdigest())
    if args.package_only:
        return
    usb = out / ("Active-Grille-" + spec["version"] + "-" + args.language + "-USB.zip")
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        usb_catalog(Path(tmp), package, spec, icon)
        with zipfile.ZipFile(usb, "w") as bundle:
            for file in sorted(Path(tmp).iterdir()):
                entry = zipfile.ZipInfo("mgu-repo/Active-Grille/" + file.name, (2026, 1, 1, 0, 0, 0))
                entry.external_attr = 0o100644 << 16
                bundle.writestr(entry, file.read_bytes())
    checksum = hashlib.sha256(usb.read_bytes()).hexdigest() + "  " + usb.name
    usb.with_suffix(".zip.sha256").write_text(checksum + "\n", encoding="ascii")
    print(checksum)


if __name__ == "__main__":
    main()
