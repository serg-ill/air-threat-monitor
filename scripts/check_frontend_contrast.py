"""Check rendered text against the actual screenshot background."""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

from PIL import Image


def luminance(rgb: list[float] | tuple[int, ...]) -> float:
    values = [value / 255 for value in rgb]
    values = [
        value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4
        for value in values
    ]
    return sum(
        value * weight
        for value, weight in zip(values, [0.2126, 0.7152, 0.0722], strict=True)
    )


def check(root: Path) -> None:
    data = json.loads((root / "render-results.json").read_text())
    failures = []
    count = 0
    for case in data["cases"]:
        image = Image.open(root / (case["id"] + "-background.png")).convert("RGB")
        shield = case.get("statusImageBox")
        if shield and case["state"] in ("yellow-empty", "red-empty"):
            box = (
                math.floor(shield["x"]), math.floor(shield["y"]),
                math.ceil(shield["right"]), math.ceil(shield["bottom"]),
            )
            pixels = [
                pixel for pixel in image.crop(box).getdata()
                if pixel[0] > 80 and pixel[2] < pixel[0] * 0.5
            ]
            ratio = sum(g / r for r, g, _b in pixels) / max(1, len(pixels))
            yellow = case["state"] == "yellow-empty"
            if len(pixels) < 100 or (ratio < 0.7 if yellow else ratio > 0.6):
                failures.append({"case": case["id"], "shield_color_ratio": ratio})
        for text in case["texts"]:
            rgb = [float(value) for value in re.findall(r"[\d.]+", text["color"])]
            alpha = rgb[3] if len(rgb) == 4 else 1
            bounds = text["textBox"]
            box = (
                max(0, math.floor(bounds["x"])),
                max(0, math.floor(bounds["y"])),
                min(image.width, math.ceil(bounds["x"] + bounds["width"])),
                min(image.height, math.ceil(bounds["y"] + bounds["height"])),
            )
            if box[2] <= box[0] or box[3] <= box[1]:
                continue
            large = text["fontSize"] >= 24 or (
                text["fontSize"] >= 18.66 and text["fontWeight"] >= 700
            )
            minimum = 21.0
            for background in set(image.crop(box).getdata()):
                foreground = [
                    rgb[i] * alpha + background[i] * (1 - alpha) for i in range(3)
                ]
                low, high = sorted([luminance(foreground), luminance(background)])
                minimum = min(minimum, (high + 0.05) / (low + 0.05))
            count += 1
            if minimum < (3 if large else 4.5) or text["overflow"]:
                failures.append({
                    "case": case["id"], "text": text["text"],
                    "contrast": minimum, "overflow": text["overflow"],
                })
    report = {"checks": count, "failures": failures}
    (root / "contrast-results.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    check(Path(sys.argv[1]))
