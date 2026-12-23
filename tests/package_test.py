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
    # A branch build must also work without Node or other host tools.
    env = dict(os.environ, PATH="", MGU_SOMEIP_CATALOG=str(folder / "absent-catalog"))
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
        self.assertEqual(item["texts"], self.spec["texts"])
        # Some Store versions replace non-ASCII characters with '?' in the app listing.
        self.assertTrue(self.spec["description"].isascii())
        self.assertEqual(item["description"], self.spec["description"])
        for language, entry in item["texts"].items():
            with self.subTest(language=language):
                self.assertEqual(entry["description"], item["description"])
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

    def test_compatibility_is_visible_before_installation(self):
        catalog = load(self.checkout / "dist/usb/catalog.json")["components"][0]
        for language, path in (("ru", "README.md"), ("be", "docs/README.be.md"), ("en", "docs/README.en.md")):
            with self.subTest(language=language):
                entry = catalog["texts"][language]
                readme = (ROOT / path).read_text(encoding="utf-8")
                for requirement in ("iDrive 7", "DME8FF_R", "0F 25 A2"):
                    self.assertIn(requirement, entry["description"])
                    self.assertIn(requirement, readme)
                self.assertIn("SGBD Index", readme)
                self.assertIn("Active-Grille-" + self.spec["version"] + "-USB.zip", readme)

    def test_runtime_and_licenses(self):
        package = json.loads(self.files["package.json"])
        self.assertEqual((package["name"], package["version"]), (APP, self.spec["version"]))
        self.assertEqual(package["description"], self.spec["description"])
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
        self.assertEqual(app["defaultLanguage"], "en_GB")
        screen = self.spec["screens"][0]
        labels = screen["buttonTexts"]
        self.assertEqual(set(labels), {"be", "ru", "en"})
        self.assertEqual(labels["ru"][:7], ["Состояние", "Ошибки", "Тест", "Показатели", "Счётчики", "Журнал", "Данные DME"])
        self.assertEqual(labels["ru"][7:], ["Назад", "Верхние", "Нижние"])
        self.assertEqual(labels["ru"], [label for _, label in screen["buttons"]])
        self.assertEqual(len(labels["be"]), len(screen["buttons"]))
        self.assertTrue(any("і" in label for label in labels["be"]))
        buttons = {c["name"]: c for state in states.values() for c in state["components"].values()}
        state = next(v for v in states.values() if v["name"] == "MAIN")
        groups = {g.attrib["name"]: [state["components"][c.attrib["id"]]["name"]
                                     for c in g.findall("component")]
                  for g in xml.find("container").findall("layoutGroup")}
        self.assertEqual(groups["Bar"], [name for name, _ in screen["buttons"]])
        self.assertEqual(groups["List"], ["MAIN_GFX", "TEST_PHASE", "TEST_VALUES",
                                          "TEST_RECENT", "TEST_PARK", "TEST_CLEAR",
                                          "BTN_START_UPPER", "BTN_START_LOWER", "BTN_STOP",
                                          "BTN_PREVIOUS", "BTN_NEXT"])
        self.assertIn("BTN_BACK", screen["hiddenButtons"])
        for name in groups["List"][1:]:
            self.assertEqual(buttons[name]["properties"]["Visible"]["value"], 0)
            if name.startswith("BTN_"):
                self.assertEqual(buttons[name]["type"], "button")
                self.assertEqual(set(buttons[name]["rows"][0]), {"Text1stCol", "Text2ndCol"})
                self.assertEqual(buttons[name]["properties"]["Focusable"]["value"], 2)
        for name, _ in screen["buttons"]:
            properties = buttons[name]["properties"]
            self.assertEqual(properties["Visible"]["value"], int(name not in screen["hiddenButtons"]))
            self.assertEqual(properties["Focusable"]["value"], 3)
        text_ids = [buttons[name]["rows"][0]["Text"]["value"] for name, _ in screen["buttons"]]
        texts = (Path("rhmiData") / variants["stringsPath"]).as_posix()
        languages = {Path(p).stem for p in self.files if p.startswith(texts + "/")}
        self.assertEqual(len(languages), 33)
        self.assertTrue({"ru_RU", "en_GB", "en_US"} <= languages)
        self.assertNotIn("be_BY", languages)
        for language in languages:
            bundle = read(Path(variants["stringsPath"]) / (language + ".json"))
            self.assertEqual(bundle[entry["textId"]], self.spec["title"])
            expected = labels["ru" if language == "ru_RU" else "en"]
            self.assertEqual([bundle[key] for key in text_ids], expected, language)

    def test_language_resources(self):
        runtime = json.loads(self.files["javascript/kit/app-spec.json"])
        self.assertEqual(runtime["screens"], self.spec["screens"])
        self.assertEqual(json.loads(self.files["javascript/kit/locale.json"])["language"], "ru")
        for source in (self.checkout / "apps" / APP).glob("*.js"):
            if not source.name.endswith(".test.js"):
                name = "app.js" if source.name == "main.js" else source.name
                self.assertEqual(self.files["javascript/" + name], source.read_bytes())

    @unittest.skipUnless(shutil.which("node"), "Node.js is needed to check the native button bar")
    def test_buttons_remain_visible_with_a_renderer(self):
        # No GPU socket or car connection. Simulate an ID7 renderer after constructing the display.
        code = """
            const assert = require('assert');
            const {Display} = require('./kit/runtime/display');
            const spec = require('./apps/active_grille/app.json');
            const {EventEmitter} = require('events');
            const components = new Map(spec.screens[0].buttons.map(([id])=>[id,new EventEmitter()]));
            const ui = {onVisible(){},isVisible:id=>id==='MAIN',rhmi:{getByName: id=>components.get(id)}};
            const screen = new Display(ui, {info(){}}, spec, {get(){}, onChange(){}}, () => {});
            screen.gpu = {ready:true, native:true, touch:true, screen:{w:1920, h:720},
                visible:true,show(v){this.visible=v;}};
            assert.strictEqual(screen.ownable(), false);
            screen.barVisible('MAIN_GFX',false);
            assert.strictEqual(screen.gpu.visible,false);
            assert.strictEqual(screen._shown(),false);
            screen.barVisible('MAIN_GFX',true);
            assert.strictEqual(screen._shown(),true);
            const buttons = screen.buttons();
            assert.deepStrictEqual(buttons.map(b => b.id), ['BTN_STATUS','BTN_FAULTS','BTN_TEST','BTN_DRIVES',
                'BTN_COUNTS','BTN_LOG','BTN_RAW']);
            assert(buttons[buttons.length-1].x + buttons[buttons.length-1].w > 1920);
            for (const b of buttons.concat(buttons.slice().reverse())) {
                components.get(b.id).emit('focus',{value:true});
                assert.strictEqual(screen.focused,b.id);
                assert(b.x - screen.barOff >= 132);
                assert(b.x + b.w - screen.barOff <= 1920);
            }
            assert.strictEqual(screen.barOff,0);
        """
        subprocess.run(["node", "-e", code], cwd=self.checkout, check=True,
                       env=dict(os.environ, MGU_RENDERER="software"))

    @unittest.skipUnless(shutil.which("node"), "Node.js is needed to draw the first frame")
    def test_offline_start_and_saved_language(self):
        code = """
            const assert = require('assert');
            const fs = require('fs');
            const path = require('path');
            const {headUnit} = require(process.argv[1]);
            process.on('unhandledRejection', error => { throw error; });
            const initial = process.argv[2];
            const stage = path.resolve("dist/active_grille");
            const labels = {}, enabled = {};
            fs.writeFileSync(path.join(stage, 'language.txt'), initial);
            let rendered = 0, clock = Date.now();
            Date.now = () => clock;
            const hu = headUnit(stage, {
                dataDir: stage,
                image(name, cv) {
                    const png = cv.png();
                    assert.strictEqual(name, 'MAIN_GFX');
                    assert.strictEqual(png.readUInt32BE(16), 1600);
                    assert.strictEqual(png.readUInt32BE(20), 520);
                    rendered++;
                }
            });
            hu.ui.isVisible = id => id === 'MAIN';
            hu.ui.text = async (id, value) => { labels[id] = value; };
            hu.ui.enabled = async (id, value) => { enabled[id] = value; };
            const bar = () => hu.display.buttons().map(b => labels[b.id]);
            const home = hu.spec.screens[0].buttonTexts;
            const press = async id => {
                hu.handlers[id]();
                clock += 250;
                await hu.loopFn();
            };
            hu.start();
            setImmediate(async () => {
                await hu.loopFn();
                assert.deepStrictEqual(bar(), home[initial].slice(0,7));
                assert.strictEqual(enabled.BTN_FAULTS, false);
                assert.strictEqual(enabled.BTN_TEST, false);
                await press('BTN_TEST');
                assert.deepStrictEqual(bar(), home[initial].slice(0,7));
                await press('BTN_LOG');
                assert.deepStrictEqual(bar(), home[initial].slice(0,7));
                assert.strictEqual(enabled.BTN_BACK,undefined);
                await press('BTN_STATUS');
                assert.deepStrictEqual(bar(), home[initial].slice(0,7));
                assert.strictEqual(rendered,3);
                hu.shutdown();
            });
        """
        for current in ["ru", "be", "en"]:
            subprocess.run(["node", "-e", code, str(ROOT / "kit/tools/hu-stub.js"), current],
                           cwd=self.checkout, check=True, timeout=15, env=dict(os.environ, MGU_RENDERER="software"))

    def test_packaged_alphabets(self):
        font = json.loads(self.files["javascript/kit/fonts/cyrillic.json"])
        self.assertTrue(font["sizes"])
        # Check both alphabets, punctuation and all non-ASCII characters in the packaged app.
        app_text = json.dumps(self.spec, ensure_ascii=False) + "".join(
            body.decode() for path, body in self.files.items()
            if re.fullmatch(r"javascript/[^/]+[.]js", path)
        )
        letters = {ch for ch in app_text if ord(ch) > 127}
        self.assertTrue(set("іўё") <= letters)
        letters.update(chr(n) for n in range(ord("А"), ord("я") + 1))
        letters.update(chr(n) for n in range(32, 127))
        letters.update("ЁёІіЎў’ʼ")
        for size in font["sizes"]:
            pixels = zlib.decompress(base64.b64decode(size["alpha"]))
            self.assertEqual(len(pixels), size["atlasW"] * size["atlasH"])
            missing = {ch for ch in letters if str(ord(ch)) not in size["glyphs"]}
            self.assertFalse(missing, f"Missing glyphs in Cyrillic atlas: {missing}")
        for family in ("label", "bold", "num", "light"):
            latin = json.loads(self.files["javascript/kit/fonts/" + family + ".json"])
            # Large number atlases are intentionally sparse. fonts.js selects
            # a complete size in the same family for strings containing words.
            self.assertTrue(any(all(str(n) in size["glyphs"] for n in range(32, 127))
                                for size in latin["sizes"]), family)


if __name__ == "__main__":
    unittest.main(verbosity=2)
