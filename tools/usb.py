"""Build and validate the self-contained USB folder for MGU Store."""
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "dist" / "usb"
PREFIX = "mgu-repo/Active-Grille/"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    subprocess.run([sys.executable, "-B", "kit/tools/build.py"], cwd=ROOT, check=True)
    spec = json.loads((ROOT / "apps/active_grille/app.json").read_text(encoding="utf-8"))
    catalog = (FOLDER / "catalog.json").read_bytes()
    item, = json.loads(catalog)["components"]
    name = "active_grille@" + spec["version"] + ".tgz"
    icon = (FOLDER / "active_grille.png").read_bytes()
    app = (FOLDER / name).read_bytes()
    if (item["id"] != "active_grille" or item["version"] != spec["version"]
            or item["icon"] != "active_grille.png" or item["iconSha256"] != digest(icon)
            or item["artifact"] != dict(name=name, url=name, sha256=digest(app), size=len(app))):
        raise ValueError("Catalog mismatch")
    files = {"catalog.json": catalog, "active_grille.png": icon, name: app}
    out = ROOT / "downloads" / ("Active-Grille-" + spec["version"] + "-USB.zip")
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w") as archive:
        for filename, data in files.items():
            entry = zipfile.ZipInfo(PREFIX + filename, date_time=(2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    with zipfile.ZipFile(out) as archive:
        if {path: archive.read(path) for path in archive.namelist()} != {
                PREFIX + path: data for path, data in files.items()}:
            raise ValueError("USB verification failed")
    checksum = digest(out.read_bytes()) + "  " + out.name + "\n"
    out.with_suffix(".zip.sha256").write_text(checksum, encoding="ascii")
    print(checksum, end="")


if __name__ == "__main__":
    main()
