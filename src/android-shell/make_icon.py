# -*- coding: utf-8 -*-
"""
把这张猫脸做成 Android 启动图标（自适应图标 + 老式方图）。

两个坑，都踩过：

1. 直接贴原图 → 耳朵和胡须被裁。
   Android 8 起图标是自适应图标：108dp 画布只露出中间 72dp，
   原图里猫宽约占 78%、高约占 92%，整张塞进去必然切边。

2. 按底色泛洪去背 → 猫身被一起吃穿。
   猫身 (247,238,218) 和米色底 (228,216,195) 只差二十几个色阶，
   容差调大身体就没了，调小右上角会留一块渐变高光（那块亮斑还连在猫身上，
   连通块分析删不掉）。所以改成「以黑色描边为墙」：从边界向内泛洪所有
   非深色像素，描边把身体封在里面，出来的猫干净且完整。

尺寸：猫高取画布 54%（58dp），刚好塞进 72dp 可见圆而不切耳尖。
"""
import os
from collections import deque

from PIL import Image, ImageDraw

SRC = r"C:\Users\Administrator\.workbuddy\clipboard-images\clipboard-2026-12-04T08-55-36-503Z-7689d435.png"
HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "res")

DENS = {
    "mdpi": (108, 48),
    "hdpi": (162, 72),
    "xhdpi": (216, 96),
    "xxhdpi": (324, 144),
    "xxxhdpi": (432, 192),
}

SUBJECT_H = 0.46   # 猫高占 108dp 画布的比例（实测最大半径 88% 圆半径，胡须刚好不贴边）
BG_FALLBACK = (228, 216, 195)


def cutout(img):
    """以深色描边为边界，从画面四边泛洪，剩下的就是猫。"""
    w, h = img.size
    px = img.load()

    def dark(x, y):
        r, g, b = px[x, y][:3]
        return (r * 299 + g * 587 + b * 114) // 1000 < 120

    outside = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not dark(x, y):
                outside[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not dark(x, y):
                outside[y][x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not outside[ny][nx] and not dark(nx, ny):
                outside[ny][nx] = True
                q.append((nx, ny))

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if not outside[y][x]:
                r, g, b = px[x, y][:3]
                dst[x, y] = (r, g, b, 255)
    return out.crop(out.getbbox())


def build_foreground(cat, size):
    """透明底，猫按高度缩放到画布 54%，水平垂直居中。"""
    target_h = int(size * SUBJECT_H)
    w = max(1, round(target_h * cat.width / cat.height))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(cat.resize((w, target_h), Image.LANCZOS),
                 ((size - w) // 2, (size - target_h) // 2))
    return canvas


def main():
    src = Image.open(SRC).convert("RGB")
    bg = src.getpixel((2, 2)) or BG_FALLBACK
    cat = cutout(src)
    print("抠图后猫的尺寸", cat.size)

    for name, (fg_px, icon_px) in DENS.items():
        d = os.path.join(RES, "drawable-" + name)
        os.makedirs(d, exist_ok=True)
        build_foreground(cat, fg_px).save(os.path.join(d, "ic_launcher_foreground.png"))

        # 老式图标：原图整张（带米色底）缩进去，四周留一点边
        d = os.path.join(RES, "mipmap-" + name)
        os.makedirs(d, exist_ok=True)
        square = Image.new("RGB", (icon_px, icon_px), bg)
        w = int(icon_px * 0.94)
        h = max(1, round(w * src.height / src.width))
        square.paste(src.resize((w, h), Image.LANCZOS), ((icon_px - w) // 2, (icon_px - h) // 2))
        square.save(os.path.join(d, "ic_launcher.png"))

        big = square.resize((icon_px * 4, icon_px * 4), Image.LANCZOS).convert("RGBA")
        mask = Image.new("L", big.size, 0)
        ImageDraw.Draw(mask).ellipse((0, 0, big.size[0] - 1, big.size[1] - 1), fill=255)
        big.putalpha(mask)
        big.resize((icon_px, icon_px), Image.LANCZOS).save(os.path.join(d, "ic_launcher_round.png"))
        print("  %-8s fg=%d icon=%d" % (name, fg_px, icon_px))

    vals = os.path.join(RES, "values")
    os.makedirs(vals, exist_ok=True)
    with open(os.path.join(vals, "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n')
        f.write('    <color name="ic_launcher_background">#%02X%02X%02X</color>\n' % bg)
        f.write('</resources>\n')

    anydpi = os.path.join(RES, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    for fname in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi, fname), "w", encoding="utf-8") as f:
            f.write('<?xml version="1.0" encoding="utf-8"?>\n')
            f.write('<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n')
            f.write('    <background android:drawable="@color/ic_launcher_background" />\n')
            f.write('    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n')
            f.write('</adaptive-icon>\n')

    # ---- 预览：按系统规则只取中间 72/108，再套圆形 / 方圆 / 方形遮罩 ----
    fg = Image.open(os.path.join(RES, "drawable-xxxhdpi", "ic_launcher_foreground.png")).convert("RGBA")
    side = fg.size[0]
    vis = int(side * 72 / 108)
    off = (side - vis) // 2
    fg = fg.crop((off, off, off + vis, off + vis))

    prev = Image.new("RGB", (3 * 280 + 40, 300), (243, 238, 228))
    for i, shape in enumerate(["circle", "squircle", "square"]):
        plate = Image.new("RGB", fg.size, bg)
        plate.paste(fg, (0, 0), fg)
        if shape != "square":
            mask = Image.new("L", plate.size, 0)
            dr = ImageDraw.Draw(mask)
            if shape == "circle":
                dr.ellipse((0, 0, plate.size[0] - 1, plate.size[1] - 1), fill=255)
            else:
                dr.rounded_rectangle((0, 0, plate.size[0] - 1, plate.size[1] - 1),
                                     radius=int(plate.size[0] * 0.28), fill=255)
            out = Image.new("RGB", plate.size, (243, 238, 228))
            out.paste(plate, (0, 0), mask)
            plate = out
        plate.thumbnail((240, 240), Image.LANCZOS)
        prev.paste(plate, (20 + i * 280, 30))
    prev.save(os.path.join(HERE, "icon-preview.png"))
    print("预览 → icon-preview.png（圆 / 方圆 / 方）")


if __name__ == "__main__":
    main()
