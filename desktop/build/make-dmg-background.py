#!/usr/bin/env python3
"""Фон окна установщика macOS: background.tiff (660x420 и @2x в одном файле).
Фон светлый: Finder рисует подписи значков чёрным поверх картинки.
Координаты значков должны совпадать с dmg.contents в electron-builder.yml."""
import subprocess, tempfile
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

BUILD = Path(__file__).resolve().parent
BIRD = BUILD.parent.parent / "app/frontend/asset/icon/general/jackdaw-flight-bird.png"
FONTS = Path("/System/Library/Fonts/Supplemental")
W, H = 660, 420
S = 4  # рисуем крупнее и уменьшаем: сглаживание стрелки
PAPER, INK, MUTED, ACCENT = (246, 241, 232), (32, 29, 27), (112, 101, 92), (182, 82, 45)

img = Image.new("RGB", (W * S, H * S), PAPER)
d = ImageDraw.Draw(img)

def text(y, value, font, size, color):
    f = ImageFont.truetype(str(FONTS / font), size * S)
    d.text((W * S / 2, y * S), value, font=f, fill=color, anchor="mm")

def silhouette():
    """Только сама птица: тонкие штрихи и отдельные пятна исходника убираем."""
    a = Image.open(BIRD).convert("RGBA").getchannel("A")
    # открытие (эрозия + расширение) стирает линии тоньше 5 px, не трогая силуэт
    core = a.point(lambda v: 255 if v > 96 else 0).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(7))
    mask = ImageChops.darker(a, core)
    return mask.crop(mask.getbbox())

def bird(cx, cy, width, alpha, flip=False):
    mask = silhouette()
    if flip:
        mask = mask.transpose(Image.FLIP_LEFT_RIGHT)
    mask = mask.resize((width * S, round(width * S * mask.height / mask.width)), Image.LANCZOS)
    mask = mask.point(lambda a: int(a * alpha))
    img.paste(Image.new("RGB", mask.size, INK), (cx * S - mask.width // 2, cy * S - mask.height // 2), mask)

bird(330, 44, 60, 1.0)
text(112, "Jackdaw Mail", "Georgia.ttf", 34, INK)
text(152, "Drag the app into Applications", "Arial.ttf", 15, MUTED)
bird(72, 70, 30, 0.22)
bird(122, 108, 18, 0.14)
bird(588, 318, 38, 0.18, flip=True)
bird(540, 346, 20, 0.12, flip=True)

y = 252
d.line([(272 * S, y * S), (386 * S, y * S)], fill=ACCENT, width=3 * S)
d.line([(372 * S, (y - 13) * S), (387 * S, y * S), (372 * S, (y + 13) * S)], fill=ACCENT, width=3 * S, joint="curve")

with tempfile.TemporaryDirectory() as tmp:
    small, large = Path(tmp) / "bg.png", Path(tmp) / "bg@2x.png"
    img.resize((W, H), Image.LANCZOS).save(small)
    img.resize((W * 2, H * 2), Image.LANCZOS).save(large)
    subprocess.run(["tiffutil", "-cathidpicheck", small, large, "-out", BUILD / "background.tiff"], check=True)
