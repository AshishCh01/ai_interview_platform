"""
Generate ProbeAI brand assets (light/dark transparent logos, favicons, PWA icons,
maskable icon, site.webmanifest, and 1200x630 social preview image) from
frontend/public/ProbeAI.png.

Run from repo root:
    backend/venv/Scripts/python.exe scripts/generate_brand_assets.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT / "frontend" / "public"
SRC_LOGO = PUBLIC_DIR / "ProbeAI.png"

# Extracted source palette from ProbeAI.png
SRC_BG = (243, 246, 250)      # #F3F6FA
SRC_BLUE = (28, 63, 96)       # #1C3F60
SRC_DARK = (11, 19, 32)       # #0B1320

# Accessible theme variants (hue-matched 209 deg)
LIGHT_ACCENT = (28, 63, 96)   # #1C3F60 (10.88:1 on #FFFFFF)
LIGHT_INK = (11, 19, 32)      # #0B1320
DARK_ACCENT = (90, 160, 224)  # #5AA0E0 (6.98:1 on #090D16)
DARK_INK = (241, 245, 249)    # #F1F5F9
DARK_BG = (9, 13, 22)         # #090D16


def _dist(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(c1, c2)))


def extract_transparent_logo(
    src_path: Path,
    blue_target: tuple[int, int, int],
    ink_target: tuple[int, int, int],
) -> Image.Image:
    """Remove #F3F6FA background using linear color-distance un-premultiplication
    and recolor the two shapes cleanly without edge halos."""
    im = Image.open(src_path).convert("RGB")
    w, h = im.size
    src_px = im.load()

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out_px = out.load()

    d_bg_blue = _dist(SRC_BLUE, SRC_BG)
    d_bg_dark = _dist(SRC_DARK, SRC_BG)

    for y in range(h):
        for x in range(w):
            rgb = src_px[x, y]
            d_bg = _dist(rgb, SRC_BG)
            if d_bg < 3.0:
                continue

            # Alpha-invariant hue ratio:
            # Blue-to-BG line has (B - R) / (BG_R - R) ~= 0.316
            # Dark-to-BG line has (B - R) / (BG_R - R) ~= 0.091
            dr = max(1, SRC_BG[0] - rgb[0])
            blue_ratio = (rgb[2] - rgb[0]) / dr

            if blue_ratio > 0.20:
                alpha = min(1.0, d_bg / d_bg_blue)
                r, g, b = blue_target
            else:
                alpha = min(1.0, d_bg / d_bg_dark)
                r, g, b = ink_target

            a = max(0, min(255, int(round(alpha * 255))))
            if a > 0:
                out_px[x, y] = (r, g, b, a)

    bbox = out.getbbox()
    if bbox:
        out = out.crop(bbox)
    return out


def fit_on_canvas(
    mark: Image.Image,
    size: int,
    pad_ratio: float = 0.08,
    bg_color: tuple[int, int, int, int] | None = None,
) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), bg_color or (0, 0, 0, 0))
    max_dim = int(round(size * (1.0 - 2.0 * pad_ratio)))
    scale = min(max_dim / mark.width, max_dim / mark.height)
    new_w = max(1, int(round(mark.width * scale)))
    new_h = max(1, int(round(mark.height * scale)))
    resized = mark.resize((new_w, new_h), Image.Resampling.LANCZOS)
    offset = ((size - new_w) // 2, (size - new_h) // 2)
    canvas.paste(resized, offset, resized)
    return canvas


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
    ]
    for path in candidates:
        p = Path(path)
        if p.exists():
            return ImageFont.truetype(str(p), size=size)
    return ImageFont.load_default()


def generate_og_image(dark_mark: Image.Image, out_path: Path) -> None:
    w, h = 1200, 630
    img = Image.new("RGBA", (w, h), (*DARK_BG, 255))
    draw = ImageDraw.Draw(img)

    # Subtle structural card frame
    margin = 48
    draw.rounded_rectangle(
        [margin, margin, w - margin, h - margin],
        radius=20,
        fill=(15, 21, 34, 255),
        outline=(30, 41, 59, 255),
        width=2,
    )

    # Left-aligned brand mark
    mark_size = 148
    fitted_mark = fit_on_canvas(dark_mark, mark_size, pad_ratio=0.04)
    img.paste(fitted_mark, (104, 152), fitted_mark)

    # Typography
    title_font = load_font(76, bold=True)
    sub_font = load_font(30, bold=False)
    pill_font = load_font(21, bold=False)

    draw.text((284, 162), "ProbeAI", font=title_font, fill=(248, 250, 252, 255))
    draw.text(
        (284, 256),
        "Adaptive AI interview practice, resume analysis,",
        font=sub_font,
        fill=(148, 163, 184, 255),
    )
    draw.text(
        (284, 298),
        "company prep, and personalized career roadmaps.",
        font=sub_font,
        fill=(148, 163, 184, 255),
    )

    # Feature pills at bottom of card
    pills = ["Voice & Text Interviews", "ATS Resume Scoring", "Job Match & Roadmap", "DSA Practice"]
    px = 104
    py = 452
    for label in pills:
        bbox = draw.textbbox((0, 0), label, font=pill_font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        pw = tw + 36
        ph = th + 24
        draw.rounded_rectangle(
            [px, py, px + pw, py + ph],
            radius=10,
            fill=(22, 31, 48, 255),
            outline=(45, 62, 88, 255),
            width=1,
        )
        draw.text((px + 18, py + 9), label, font=pill_font, fill=(203, 213, 225, 255))
        px += pw + 14

    # Subtle accent bar at top of frame
    draw.rounded_rectangle([104, 96, 176, 102], radius=3, fill=(*DARK_ACCENT, 255))

    img.convert("RGB").save(out_path, format="PNG", optimize=True)


def write_manifest(out_path: Path) -> None:
    manifest = {
        "name": "ProbeAI",
        "short_name": "ProbeAI",
        "description": "AI interview preparation, resume analysis, job matching, and career roadmaps.",
        "start_url": "/",
        "display": "standalone",
        "background_color": "#090D16",
        "theme_color": "#1C3F60",
        "icons": [
            {
                "src": "/android-chrome-192x192.png",
                "sizes": "192x192",
                "type": "image/png",
                "purpose": "any",
            },
            {
                "src": "/android-chrome-512x512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "any",
            },
            {
                "src": "/maskable-icon-512x512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "maskable",
            },
        ],
    }
    out_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    if not SRC_LOGO.exists():
        raise FileNotFoundError(f"Source logo not found: {SRC_LOGO}")

    light_mark = extract_transparent_logo(SRC_LOGO, LIGHT_ACCENT, LIGHT_INK)
    dark_mark = extract_transparent_logo(SRC_LOGO, DARK_ACCENT, DARK_INK)

    # Primary transparent logos (512px for large displays + 64px for crisp UI icons)
    fit_on_canvas(light_mark, 512, pad_ratio=0.06).save(PUBLIC_DIR / "logo-light.png", optimize=True)
    fit_on_canvas(dark_mark, 512, pad_ratio=0.06).save(PUBLIC_DIR / "logo-dark.png", optimize=True)
    fit_on_canvas(light_mark, 64, pad_ratio=0.06).save(PUBLIC_DIR / "logo-light-64.png", optimize=True)
    fit_on_canvas(dark_mark, 64, pad_ratio=0.06).save(PUBLIC_DIR / "logo-dark-64.png", optimize=True)

    # Favicons (tight padding for crisp 16/32 legibility)
    fav16 = fit_on_canvas(light_mark, 16, pad_ratio=0.04)
    fav32 = fit_on_canvas(light_mark, 32, pad_ratio=0.04)
    fav48 = fit_on_canvas(light_mark, 48, pad_ratio=0.04)
    fav16.save(PUBLIC_DIR / "favicon-16x16.png", optimize=True)
    fav32.save(PUBLIC_DIR / "favicon-32x32.png", optimize=True)
    fav48.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    # Apple touch & PWA icons
    fit_on_canvas(light_mark, 180, pad_ratio=0.16, bg_color=(*SRC_BG, 255)).convert("RGB").save(
        PUBLIC_DIR / "apple-touch-icon.png", optimize=True
    )
    fit_on_canvas(light_mark, 192, pad_ratio=0.10).save(PUBLIC_DIR / "android-chrome-192x192.png", optimize=True)
    fit_on_canvas(light_mark, 512, pad_ratio=0.10).save(PUBLIC_DIR / "android-chrome-512x512.png", optimize=True)
    fit_on_canvas(dark_mark, 512, pad_ratio=0.22, bg_color=(*DARK_BG, 255)).convert("RGB").save(
        PUBLIC_DIR / "maskable-icon-512x512.png", optimize=True
    )

    # Manifest & OG image
    write_manifest(PUBLIC_DIR / "site.webmanifest")
    generate_og_image(dark_mark, PUBLIC_DIR / "og-image.png")

    print("Generated all ProbeAI brand assets in", PUBLIC_DIR)


if __name__ == "__main__":
    main()
