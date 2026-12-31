"""Build, unpack and boot the actual entry point with local test doubles."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from xml.etree import ElementTree
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = json.loads((ROOT / "apps/active_grille/app.json").read_text())
VERSION = APP["version"]
PREFIX = "mgu-repo/Active-Grille/"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify(lang):
    subprocess.run([sys.executable, "-B", "tools/build.py", "--language", lang], cwd=ROOT, check=True)
    folder = ROOT / "build" if lang == "en" else ROOT / "build" / lang
    path = folder / f"Active-Grille-{VERSION}-{lang}-USB.zip"
    assert path.with_suffix(".zip.sha256").read_text().strip() == digest(path.read_bytes()) + "  " + path.name
    with zipfile.ZipFile(path) as archive:
        catalog = json.loads(archive.read(PREFIX + "catalog.json"))
        assert catalog["schema"] == 2
        item, = catalog["components"]
        assert item["id"] == APP["id"] == "active_grille" and item["version"] == VERSION
        assert item["title"] == "Active Grille" and item["mguHmi"] == ["ID7"]
        assert item["iconSha256"] == digest(archive.read(PREFIX + item["icon"]))
        metadata = item["artifact"]
        raw = archive.read(PREFIX + metadata["url"])
        assert metadata["sha256"] == digest(raw) and metadata["size"] == len(raw)
        assert metadata["url"] == metadata["name"] == f"active_grille@{VERSION}.tgz"
        assert len(archive.namelist()) == 3
    with tempfile.TemporaryDirectory() as tmp, tarfile.open(fileobj=io.BytesIO(raw)) as archive:
        for member in archive:
            name = Path(member.name)
            assert member.isfile() and name.parts[0] == "package" and ".." not in name.parts
            assert not set(name.parts).intersection({"oap-sdk", "node_modules", "tests", "tools", "data"})
            file = Path(tmp) / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(archive.extractfile(member).read())
        base = Path(tmp) / "package"
        config = json.loads((base / "javascript/config.json").read_text())
        pkg = json.loads((base / "package.json").read_text())
        assert pkg["name"] == config["id"] == APP["id"]
        assert pkg["version"] == VERSION and pkg["mguHmi"] == ["ID7"]
        assert lang == config["language"] and (base / pkg["main"]).is_file()
        application = json.loads((base / "rhmiData/application.json").read_text())["application"]
        # Keep the application and launcher identities from the v0.4.6 USB package.
        entry, = application["entryPoints"]
        assert application["name"] == APP["id"] and application["version"] == VERSION
        assert application["uuid"] == "f8fbe752-cfa2-5f89-ad20-50dba1b9866b"
        assert entry["uuid"] == config["entry"] == "d4c0d73a-12d0-5991-9faa-34920152800d"
        assert pkg["oapAppSettings"]["loggingId"] == "AGRL"
        common = base / "rhmiData/variantGroups/Common"
        assert (common / "images" / entry["icon"]).read_bytes() == (ROOT / "apps/active_grille/icon.png").read_bytes()
        assert json.loads((common / "texts/en_GB.json").read_text())[entry["textId"]] == item["title"]
        layout = base / "rhmiData/uiDescriptions/ID7"
        xml = ElementTree.parse(layout / "application.xml")
        assert len(xml.findall("container")) == 1
        assert not xml.findall(".//layoutGroup[@name='Bar']") and not xml.findall(".//component[@type='button']")
        ui = json.loads((layout / "uiDescription.json").read_text())["containers"]["1"]
        assert {k.get("id") for k in xml.findall(".//component")} == set(ui["components"])
        assert ui["components"]["2"]["name"] == "MAIN_GFX"
        assert ui["components"]["3"]["rows"][0]["Text"]["value"] == entry["textId"]
        for file in (base / "javascript").rglob("*.js"):
            assert file.read_bytes() == (ROOT / "src" / file.relative_to(base / "javascript")).read_bytes()
        if lang == "en":
            subprocess.run(["node", str(ROOT / "tests/boot.js"), str(base)], check=True, timeout=12)
    return raw


if __name__ == "__main__":
    assert VERSION == json.loads((ROOT / "package.json").read_text())["version"]
    repo = json.loads((ROOT / "mgu-repo.json").read_text())
    apps = repo["apps"]
    assert list(ROOT.glob(apps["path"] + "/" + apps["manifest"])) == [ROOT / "apps/active_grille/app.json"]
    assert not repo.get("components")
    package = verify("en")
    verify("ru")
    verify("be")
    build = apps["build"]
    args = [arg.format(**APP) for arg in build["args"]]
    subprocess.run([sys.executable, "-B", build["python"], *args], cwd=ROOT, check=True)
    assert package == (ROOT / build["output"].format(**APP)).read_bytes()
    print("Verified USB catalogs, package contents, head unit stub and reproducible Store build")
