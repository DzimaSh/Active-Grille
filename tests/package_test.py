"""Offline checks for both Store delivery paths. No SDK, network or vehicle required."""
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = "active_grille"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def run_builder(folder, script, args):
    env = dict(os.environ, MGU_SOMEIP_CATALOG=str(folder / "absent-catalog"))
    subprocess.run([sys.executable, "-B", script, *args], cwd=folder, env=env, check=True)


class StorePackage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.checkout = Path(temp.name)
        repo = load(ROOT / "mgu-repo.json")
        assert repo["schema"] == 1 and not repo.get("tools")
        apps = repo["apps"]
        assert apps["mguHmi"] == ["ID7"] and apps["path"] == "apps/*"
        cls.build = apps["build"]
        assert not cls.build.get("network")
        # A branch install may fetch only these paths, the script and the selected app.
        app_dir = apps["path"].replace("*", APP)
        for relative in [app_dir, cls.build["python"], *cls.build["shared"]]:
            src, dst = ROOT / relative, cls.checkout / relative
            if src.is_dir():
                shutil.copytree(src, dst)
            else:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
        cls.spec = load(cls.checkout / app_dir / apps["manifest"])
        variables = {"id": APP, "version": cls.spec["version"], "dir": app_dir}
        run_builder(cls.checkout, cls.build["python"], [arg.format(**variables) for arg in cls.build["args"]])
        cls.package = cls.checkout / cls.build["output"].format(**variables)
        cls.first = cls.package.read_bytes()
        # A donor directory is private to the Store. Its contents must never enter USB archives.
        donor = cls.checkout / cls.build["sdk"]
        donor.mkdir()
        (donor / "index.js").write_text("private donor marker")
        (donor / "package.json").write_text("{}")
        run_builder(cls.checkout, cls.build["python"], [APP])
        cls.files = {}
        with tarfile.open(cls.package, "r:gz") as tgz:
            for entry in tgz:
                assert entry.isfile() and entry.name.startswith("package/")
                assert ".." not in Path(entry.name).parts
                path = entry.name[len("package/"):]
                assert path not in cls.files
                cls.files[path] = tgz.extractfile(entry).read()

    def test_delivery_paths_match(self):
        usb = self.checkout / "dist/usb"
        catalog = load(usb / "catalog.json")
        self.assertEqual(catalog["schema"], 2)
        item, = catalog["components"]
        self.assertEqual((item["id"], item["version"], item["kind"]), (APP, self.spec["version"], "app"))
        self.assertEqual(item["mguHmi"], ["ID7"])
        self.assertNotIn("build", item)
        self.assertNotIn("requires", item)
        self.assertEqual(self.first, self.package.read_bytes())
        artifact = item["artifact"]
        self.assertEqual(artifact["name"], APP + "@" + self.spec["version"] + ".tgz")
        self.assertEqual(artifact["url"], artifact["name"])
        self.assertEqual((usb / artifact["url"]).read_bytes(), self.first)
        self.assertEqual(artifact["size"], len(self.first))
        self.assertEqual(artifact["sha256"], hashlib.sha256(self.first).hexdigest())
        image = (usb / item["icon"]).read_bytes()
        self.assertEqual(item["iconSha256"], hashlib.sha256(image).hexdigest())
        self.assertEqual(image, (ROOT / "apps" / APP / "icon.png").read_bytes())

    def test_runtime_and_licenses(self):
        package = json.loads(self.files["package.json"])
        self.assertEqual((package["name"], package["version"]), (APP, self.spec["version"]))
        self.assertEqual(package["mguHmi"], ["ID7"])
        self.assertEqual(package["mguAppStartType"], "manually")
        self.assertFalse(package.get("mguInternet"))
        self.assertEqual(package["oapAppSettings"]["loggingId"], self.spec["loggingId"])
        self.assertIn(package["main"], self.files)
        self.assertEqual(self.files[package["main"]], (ROOT / "apps" / APP / "main.js").read_bytes())
        kit = "javascript/kit/"
        self.assertEqual(self.files[kit + "LICENSE"], (ROOT / "kit/LICENSE").read_bytes())
        self.assertIn(b"MIT License", self.files[kit + "LICENSE"])
        self.assertIn(b"Ubuntu", self.files[kit + "NOTICE.md"])
        self.assertIn(b"require('oap-sdk')", self.files[kit + "mgu.js"])
        for path, data in self.files.items():
            self.assertNotRegex(path, r"oap-sdk|node_modules|\.so$|\.pyc?$|^\.git")
            self.assertNotIn(b"private donor marker", data)
            if path.endswith(".js"):
                for line in data.decode().splitlines():
                    if line.lstrip().startswith(("*", "//")):
                        continue
                    for target in re.findall(r"""require\(['"](\./[^'"]+)['"]\)""", line):
                        relative = (Path(path).parent / target).as_posix()
                        self.assertTrue(relative in self.files or relative + ".js" in self.files, relative)
        manifest = json.loads(self.files[package["oapAppSettings"]["someipManifest"]])
        for iface in self.spec["signals"]:
            self.assertIn(iface, manifest["proxies"])
        self.assertIn("masterAccessTable", json.loads(self.files["permissions.json"]))

    def test_id7_ui(self):
        def read(path):
            return json.loads(self.files[(Path("rhmiData") / path).as_posix()])

        app = read("application.json")["application"]
        self.assertEqual((app["name"], app["version"]), (APP, self.spec["version"]))
        ui, = app["uiDescriptions"]
        self.assertEqual(ui["hmi"], ["ID7"])
        states = read(ui["uiDescriptionFilePath"])["containers"]
        xml = ET.fromstring(self.files[(Path("rhmiData") / ui["applicationFilePath"]).as_posix()])
        self.assertEqual(set(states), {elem.attrib["id"] for elem in xml.findall("container")})
        for el in xml.findall("container"):
            state = states[el.attrib["id"]]
            self.assertEqual(set(state["components"]), {c.attrib["id"] for c in el.iter("component")})
        entry, = app["entryPoints"]
        variants, = app["variantGroups"]
        image = Path("rhmiData") / variants["resourcesPath"] / entry["icon"]
        self.assertEqual(self.files[image.as_posix()], (ROOT / "apps" / APP / "icon.png").read_bytes())
        bundle = read(Path(variants["stringsPath"]) / "ru_RU.json")
        self.assertEqual(bundle, read(Path(variants["stringsPath"]) / "en_GB.json"))
        self.assertEqual(bundle[entry["textId"]], self.spec["title"])
        buttons = {c["name"] for state in states.values() for c in state["components"].values()}
        for name, label in self.spec["screens"][0]["buttons"]:
            self.assertIn(name, buttons)
            self.assertIn(label, bundle.values())

    @unittest.skipUnless(shutil.which("node"), "Node.js is needed to check the native button bar")
    def test_buttons_remain_visible_with_a_renderer(self):
        # No GPU socket or car connection. Simulate an ID7 renderer after constructing the display.
        code = """
            const assert = require('assert');
            const {Display} = require('./kit/runtime/display');
            const spec = require('./apps/active_grille/app.json');
            const screen = new Display({onVisible(){}}, {info(){}}, spec, {get(){}, onChange(){}}, () => {});
            screen.gpu = {ready:true, native:true, touch:true, screen:{w:1920, h:720}};
            assert.strictEqual(screen.ownable(), false);
            const buttons = screen.buttons();
            assert.deepStrictEqual(buttons.map(b => b.id), ['BTN_TOP','BTN_BOTTOM','BTN_BOTH','BTN_PAGE']);
            assert(buttons.every(b => b.x + b.w <= 1920));
        """
        subprocess.run(["node", "-e", code], cwd=self.checkout, check=True,
                       env=dict(os.environ, MGU_RENDERER="software"))

    @unittest.skipUnless(shutil.which("node"), "Node.js is needed to draw the first frame")
    def test_offline_start(self):
        code = """
            const assert = require('assert');
            const path = require('path');
            const {headUnit} = require(process.argv[1]);
            const stage = path.resolve("dist/active_grille");
            let rendered = false;
            const hu = headUnit(stage, {
                dataDir: stage,
                image(name, cv) {
                    const png = cv.png();
                    assert.strictEqual(name, 'MAIN_GFX');
                    assert.strictEqual(png.readUInt32BE(16), 1600);
                    assert.strictEqual(png.readUInt32BE(20), 520);
                    rendered = true;
                }
            });
            hu.start();
            setImmediate(async () => {
                await hu.loopFn();
                assert(rendered);
                for (const id of ['BTN_TOP','BTN_BOTTOM','BTN_BOTH','BTN_PAGE']) {
                    assert.strictEqual(typeof hu.handlers[id], 'function');
                }
            });
        """
        subprocess.run(["node", "--unhandled-rejections=strict", "-e", code, str(ROOT / "kit/tools/hu-stub.js")],
                       cwd=self.checkout, check=True, timeout=15, env=dict(os.environ, MGU_RENDERER="software"))

    def test_cyrillic(self):
        self.assertEqual(json.loads(self.files["javascript/kit/locale.json"])["language"], "ru")
        font = json.loads(self.files["javascript/kit/fonts/cyrillic.json"])
        self.assertTrue(font["sizes"])
        # Upstream ships a subset. Verify all app text, not just the presence of the font file.
        app_text = json.dumps(self.spec, ensure_ascii=False) + "".join(
            body.decode() for path, body in self.files.items()
            if re.fullmatch(r"javascript/[^/]+[.]js", path)
        )
        letters = set(re.findall("[А-Яа-яЁё]", app_text))
        self.assertTrue(set("ВерхниеНижниеОбе") <= letters)
        for size in font["sizes"]:
            pixels = zlib.decompress(base64.b64decode(size["alpha"]))
            self.assertEqual(len(pixels), size["atlasW"] * size["atlasH"])
            missing = {ch for ch in letters if str(ord(ch)) not in size["glyphs"]}
            self.assertFalse(missing, f"Missing glyphs in Cyrillic atlas: {missing}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
