#!/usr/bin/env python3
"""Build Active Grille for the MGU Store with Python 3.8+ and no external packages.

The same sources support the Store's repo-tree build and a folder catalog.
The archive never contains oap-sdk. The Store resolves require('oap-sdk')
from a stock app on the target unit during installation.
"""
import argparse
import gzip
import hashlib
import json
import re
import shutil
import struct
import tarfile
import tempfile
from pathlib import Path

from interfaces import fit_to_unit, manifest_for
from rhmi import LANGS, build_ui, sid, u

KIT = Path(__file__).resolve().parents[1]
ROOT = KIT.parent
HMI = ["ID7"]


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def read_spec(folder):
    spec = json.loads((folder / "app.json").read_text(encoding="utf-8"))
    if spec["id"] != folder.name or not re.fullmatch(r"[a-z0-9._-]+", folder.name):
        raise ValueError("The manifest id must match the app folder")
    if not re.fullmatch(r"\d+\.\d+\.\d+", spec["version"]):
        raise ValueError("Expected an x.y.z app version")
    if spec.get("mguHmi", HMI) != HMI or len(spec["loggingId"]) != 4:
        raise ValueError("ID7 and a four-character loggingId are required")
    if spec.get("autostart") or spec.get("assets") or spec.get("requires") or spec.get("mguInternet"):
        raise ValueError("Only a manual-start app without downloads or extra tools is supported")
    if not spec["screens"]:
        raise ValueError("A screen is required")
    for screen in spec["screens"]:
        buttons = screen.get("buttons", [])
        if not buttons:
            continue
        # ID7 scrolls the native bar as the driver turns the controller.
        ids = {button[0] for button in buttons}
        if len(ids) != len(buttons) or not ids.issuperset(screen.get("hiddenButtons", [])):
            raise ValueError("Expected distinct button IDs and known hidden buttons")
        texts = screen.get("buttonTexts", {})
        for language in ("ru", "be", "en"):
            labels = texts.get(language)
            if (not isinstance(labels, list) or len(labels) != len(buttons)
                    or any(not isinstance(label, str) or not label.strip() for label in labels)):
                raise ValueError(f"{screen['name']} needs one button label per action for {language}")
        if texts["ru"] != [button[1] for button in buttons]:
            raise ValueError("The default button labels must match buttonTexts.ru")
    return spec


def read_icon(folder):
    image = (folder / "icon.png").read_bytes()
    if (len(image) > 128 * 1024 or image[:8] != b"\x89PNG\r\n\x1a\n" or
            image[12:16] != b"IHDR" or image[16:24] != struct.pack(">II", 140, 140)):
        raise ValueError("icon.png must be a 140 by 140 PNG, up to 128 KiB")
    return image


def write_resources(base, spec, icon):
    """Emit the matching OAP application descriptor, ID7 layouts and language tables."""
    app = spec["id"]
    icon_name = app + "_icon.png"
    xml, ui, strings, states = build_ui(spec)
    description = base / "uiDescriptions" / "ID7"
    write_json(description / "uiDescription.json", ui)
    (description / "application.xml").write_bytes(xml.encode("utf-8"))
    common = base / "variantGroups" / "Common"
    (common / "images").mkdir(parents=True)
    (common / "images" / icon_name).write_bytes(icon)
    # ID7 has no be_BY resource bundle. The app can restore a saved preference.
    for language in LANGS:
        bundle = strings.copy()
        code = "ru" if language == "ru_RU" else "en"
        for screen in spec["screens"]:
            for index, button in enumerate(screen.get("buttons", [])):
                bundle[sid(app, button[0])] = screen["buttonTexts"][code][index]
        write_json(common / "texts" / (language + ".json"), bundle)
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
                "textId": sid(app, "TITLE"), "icon": icon_name,
                "insertionStateId": 20974, "insertionFocusId": 2,
                "insertionMode": "INSERT_BELOW", "insertionOrder": 0,
                "insertionPriority": 0, "previewType": "NONE", "bookmarkable": True,
                "private": False, "appearance": "DEFAULT", "isGroupHeader": False,
                "insertionGroup": 0,
            }],
        },
    })
    return states


def stage(folder, dest, spec, icon):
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
    write_json(dest / "manifest.json", manifest)
    shutil.copyfile(KIT / "platform/permissions.json", dest / "permissions.json")
    states = write_resources(dest / "rhmiData", spec, icon)

    js = dest / "javascript"
    runtime = js / "kit"
    (runtime / "fonts").mkdir(parents=True)
    # Copy only packaged JS and baked fonts. No host files, tests, SDK or service binaries.
    for path in folder.glob("*.js"):
        if not path.name.startswith(".") and not path.name.endswith(".test.js"):
            shutil.copyfile(path, js / ("app.js" if path.name == "main.js" else path.name))
    if not (folder / "main.js").is_file() or (folder / "app.js").exists():
        raise ValueError("Expected main.js as the app entry, with app.js reserved for packaging")
    for pattern in ("*.js", "locale.json", "qrlog-dict-1.txt", "fonts/*.json"):
        for path in (KIT / "runtime").glob(pattern):
            shutil.copyfile(path, runtime / path.relative_to(KIT / "runtime"))
    for notice in ("LICENSE", "NOTICE.md"):
        shutil.copyfile(KIT / notice, runtime / notice)
    if missing:
        write_json(runtime / "missing-interfaces.json", missing)
    data = {key: spec.get(key) for key in ("id", "title", "version", "screens", "settings", "config")}
    data["stateIds"] = states
    write_json(runtime / "app-spec.json", data)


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
    parser.add_argument("app", nargs="?", default="active_grille")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--package-only", action="store_true", help="build the Store archive only")
    mode.add_argument("--preview-only", action="store_true", help="stage the offline preview only")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", args.app):
        parser.error("invalid app id")
    folder = ROOT / "apps" / args.app
    spec, icon = read_spec(folder), read_icon(folder)
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist) as temp:
        source = Path(temp) / "source"
        stage(folder, source, spec, icon)
        if not args.package_only:
            shutil.copytree(source, dist / args.app / "source", dirs_exist_ok=True)
        if not args.preview_only:
            package = dist / (args.app + "@" + spec["version"] + ".tgz")
            archive(source, package)
            print(package.name, hashlib.sha256(package.read_bytes()).hexdigest())
            if not args.package_only:
                usb_catalog(dist / "usb", package, spec, icon)


if __name__ == "__main__":
    main()
