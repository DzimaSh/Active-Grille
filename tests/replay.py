"""Compare a real mgu-render replay with the RHMI output of the same packaged process."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageStat

renderer = Path(sys.argv[1]).resolve()
out = Path("build/replay").resolve()
out.mkdir(parents=True, exist_ok=True)
os.environ.update(EGL_PLATFORM="surfaceless", LIBGL_ALWAYS_SOFTWARE="1")
app = json.loads(Path("apps/active_grille/app.json").read_text())

for lang in ["en", "ru", "be"]:
    folder = Path("build") if lang == "en" else Path("build") / lang
    package = folder / "{id}@{version}.tgz".format(**app)
    capture = str(out / lang)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["tar", "-xzf", package, "-C", tmp], check=True)
        subprocess.run(["node", "tests/boot.js", tmp + "/package", capture], check=True, timeout=15)
    subprocess.run([renderer, "--replay", capture + ".bin", "--out", capture + ".pam"], check=True)
    header, data = Path(capture + ".pam").read_bytes().split(b"ENDHDR\n", 1)
    assert b"WIDTH 1600" in header and b"HEIGHT 520" in header, header
    gpu = Image.frombytes("RGBA", (1600, 520), data).convert("RGB")
    gpu.save(capture + "-gpu.png")
    fallback = Image.open(capture + ".png").convert("RGB")
    # Small differences in edges and glyph filtering are expected. Check each region
    # independently so a missing row cannot hide behind an unchanged background.
    for box in [(0, 0, 1600, 86), (0, 86, 670, 448), (670, 86, 1600, 274),
                (670, 274, 1600, 448), (0, 448, 930, 520), (930, 448, 1600, 520)]:
        a, b = gpu.crop(box), fallback.crop(box)
        delta = max(ImageStat.Stat(ImageChops.difference(a, b)).mean)
        bright = [sum(region.convert("L").histogram()[171:]) for region in (a, b)]
        assert delta < 8 and min(bright) > 200, (lang, box, delta, bright)
        print(lang, box, "mean channel error", round(delta, 2), "bright pixels", bright)
