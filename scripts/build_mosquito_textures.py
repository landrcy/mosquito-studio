#!/usr/bin/env python3
"""Derive high-contrast seamless photographic & entomological PBR textures for Aedes aegypti Mosquito Studio.
Includes:
  - Pixel-aligned 1:1 thorax_lyre (diff/nor/rough) and abdomen_tergite (diff/nor/rough)
  - Crisp individual tiled chitin scales for dark legs/head AND snow-white Aedes scale bands
  - High-contrast hexagonal convex ommatidia lenses
  - Microscope-derived transparent veined wings
  - Museum-grade biological tissue PBR packs (blood pleura, striated flight muscles, wet cellular organs, spiral tracheal rings)
"""
import math
import os
import random
import shutil
from collections import deque
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/0660c3f6-ec87-40e8-84ff-77c829070fad"
OUT_DIR = "/home/antigravity/landrcy/mosquito-studio/public/assets"
TEX_DIR = os.path.join(OUT_DIR, "textures")
os.makedirs(TEX_DIR, exist_ok=True)


def make_seamless(img: Image.Image, size: int = 1024) -> Image.Image:
    im = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    half = size // 2
    shifted = ImageChops.offset(im, half, half)
    mask = Image.new("L", (size, size), 0)
    px = mask.load()
    for y in range(size):
        vy = 1.0 - abs((y / (size - 1)) * 2.0 - 1.0)
        wy = min(1.0, vy * 2.8)
        for x in range(size):
            vx = 1.0 - abs((x / (size - 1)) * 2.0 - 1.0)
            wx = min(1.0, vx * 2.8)
            px[x, y] = int(255 * (wx * wy))
    mask = mask.filter(ImageFilter.GaussianBlur(radius=size // 28))
    return Image.composite(im, shifted, mask)


def sobel_normal(gray: Image.Image, strength: float = 3.0) -> Image.Image:
    w, h = gray.size
    g = gray.filter(ImageFilter.GaussianBlur(radius=0.65))
    src = g.load()
    out = Image.new("RGB", (w, h))
    dst = out.load()
    for y in range(h):
        ym = (y - 1) % h
        yp = (y + 1) % h
        for x in range(w):
            xm = (x - 1) % w
            xp = (x + 1) % w
            tl = src[xm, ym] / 255.0
            tc = src[x, ym] / 255.0
            tr = src[xp, ym] / 255.0
            ml = src[xm, y] / 255.0
            mr = src[xp, y] / 255.0
            bl = src[xm, yp] / 255.0
            bc = src[x, yp] / 255.0
            br = src[xp, yp] / 255.0
            dx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl)
            dy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr)
            nx = -dx * strength
            ny = dy * strength
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            dst[x, y] = (
                max(0, min(255, int((nx * inv * 0.5 + 0.5) * 255))),
                max(0, min(255, int((ny * inv * 0.5 + 0.5) * 255))),
                max(0, min(255, int((nz * inv * 0.5 + 0.5) * 255))),
            )
    return out


def make_roughness(gray: Image.Image, lo: float = 0.28, hi: float = 0.74) -> Image.Image:
    w, h = gray.size
    src = gray.load()
    out = Image.new("L", (w, h))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            v = 1.0 - (src[x, y] / 255.0)
            r = lo + v * (hi - lo)
            dst[x, y] = max(0, min(255, int(r * 255)))
    return out


def tile_2x2(im: Image.Image, size: int = 1024) -> Image.Image:
    half = size // 2
    small = im.resize((half, half), Image.Resampling.LANCZOS)
    out = Image.new("RGB", (size, size))
    out.paste(small, (0, 0))
    out.paste(small, (half, 0))
    out.paste(small, (0, half))
    out.paste(small, (half, half))
    return out


def build_chitin_maps():
    dark_src = Image.open(os.path.join(ART_DIR, "mosquito_dark_chitin_1798002218486.jpg"))
    dark_base = make_seamless(dark_src, 1024)
    # Enhance micro-ridge scale contrast & brightness so individual overlapping mosquito scales pop clearly!
    dark_base = ImageEnhance.Brightness(dark_base).enhance(1.52)
    dark_base = ImageEnhance.Contrast(dark_base).enhance(1.34)
    dark_base = ImageEnhance.Sharpness(dark_base).enhance(1.45)

    # Save seamless 1024 dark scale map for legs, proboscis, head
    dark_base.save(os.path.join(TEX_DIR, "chitin_dark_diff.jpg"), quality=92)
    dg = dark_base.convert("L")
    sobel_normal(dg, 3.8).save(os.path.join(TEX_DIR, "chitin_dark_nor.jpg"), quality=90)
    make_roughness(dg, 0.30, 0.76).save(os.path.join(TEX_DIR, "chitin_dark_rough.jpg"), quality=88)

    # Higher-frequency 2x2 tiled micro-scales for thorax & abdomen (pixel-aligned diffuse + normal + roughness!)
    fine_dark = tile_2x2(dark_base, 1024)
    fg = fine_dark.convert("L")

    # Crisp snow-white scales preserving deep dark scale crevices (NEVER flat solid white!)
    silver_base = Image.new("RGB", (1024, 1024))
    dgp = dg.load()
    sbp = silver_base.load()
    for y in range(1024):
        for x in range(1024):
            v = dgp[x, y] / 255.0
            # Strong dark borders between overlapping silver scales so leg bands look unmistakably scaly!
            c = int(115 + 140 * math.pow(max(0.0, min(1.0, v * 1.45)), 0.72))
            sbp[x, y] = (min(255, c), min(255, int(c * 1.01)), min(255, int(c * 1.03)))
    silver_base.save(os.path.join(TEX_DIR, "chitin_silver_diff.jpg"), quality=92)
    sobel_normal(silver_base.convert("L"), 3.6).save(os.path.join(TEX_DIR, "chitin_silver_nor.jpg"), quality=90)

    fine_silver = tile_2x2(silver_base, 1024)

    # Also keep stripe_nor for backward compatibility
    stripe_src = Image.open(os.path.join(ART_DIR, "mosquito_chitin_macro_1798002182754.jpg"))
    stripe_tile = make_seamless(stripe_src, 1024)
    sobel_normal(stripe_tile.convert("L"), 3.2).save(os.path.join(TEX_DIR, "chitin_stripe_nor.jpg"), quality=90)

    # ── 1:1 PIXEL-ALIGNED AEDES AEGYPTI THORAX SCUTUM (SILVERY-WHITE LYRE + MATCHED NORMAL & ROUGHNESS!) ──
    S = 1024
    thorax_mask = Image.new("L", (S, S), 0)
    draw = ImageDraw.Draw(thorax_mask)
    for side in (-1, 1):
        pts = []
        for i in range(80):
            t = i / 79.0
            u = 0.08 + t * 0.82
            bow = 0.048 + 0.095 * math.sin(math.pow(t, 0.76) * math.pi) * (1.0 - 0.30 * t)
            v = 0.50 + side * bow
            pts.append((u * S, v * S))
        draw.line(pts, fill=255, width=22, joint="curve")

        sub_pts = []
        for i in range(40):
            t = i / 39.0
            u = 0.14 + t * 0.68
            v = 0.50 + side * 0.022
            sub_pts.append((u * S, v * S))
        draw.line(sub_pts, fill=248, width=10)

        pleural_spots = [
            (0.24, 0.50 + side * 0.21, 30, 22),
            (0.42, 0.50 + side * 0.26, 38, 24),
            (0.58, 0.50 + side * 0.22, 34, 22),
            (0.72, 0.50 + side * 0.18, 28, 18),
            (0.35, 0.50 + side * 0.34, 30, 20),
            (0.55, 0.50 + side * 0.33, 32, 20),
            (0.89, 0.50 + side * 0.055, 22, 16),
        ]
        for su, sv, rx, ry in pleural_spots:
            cx, cy = su * S, sv * S
            draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=250)

    thorax_mask = thorax_mask.filter(ImageFilter.GaussianBlur(radius=1.8))
    tm_px = thorax_mask.load()
    fg_px = fg.load()
    for y in range(S):
        for x in range(S):
            m = tm_px[x, y]
            if m > 4:
                scale_edge = min(1.0, max(0.0, (fg_px[x, y] - 28) / 50.0))
                tm_px[x, y] = int(m * (0.20 + 0.80 * scale_edge))
    thorax_diff = Image.composite(fine_silver, fine_dark, thorax_mask)
    thorax_diff.save(os.path.join(TEX_DIR, "thorax_lyre_diff.jpg"), quality=93)
    # Exact 1:1 UV-aligned normal + roughness from the SAME fine_dark scale heightfield!
    sobel_normal(fg, 4.0).save(os.path.join(TEX_DIR, "thorax_lyre_nor.jpg"), quality=90)
    make_roughness(fg, 0.30, 0.74).save(os.path.join(TEX_DIR, "thorax_lyre_rough.jpg"), quality=88)

    # ── 1:1 PIXEL-ALIGNED BANDED ABDOMEN TERGITES ──
    abd_mask = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(abd_mask)
    ad.rectangle((0, int(0.28 * S), int(0.23 * S), int(0.72 * S)), fill=250)
    for side in (-1, 1):
        cy = (0.50 + side * 0.24) * S
        ad.ellipse((int(0.10 * S), int(cy - 62), int(0.60 * S), int(cy + 62)), fill=255)
        cy2 = (0.50 + side * 0.38) * S
        ad.ellipse((int(0.18 * S), int(cy2 - 34), int(0.48 * S), int(cy2 + 34)), fill=224)
    abd_mask = abd_mask.filter(ImageFilter.GaussianBlur(radius=2.0))
    am_px = abd_mask.load()
    for y in range(S):
        for x in range(S):
            m = am_px[x, y]
            if m > 4:
                scale_edge = min(1.0, max(0.0, (fg_px[x, y] - 28) / 50.0))
                am_px[x, y] = int(m * (0.20 + 0.80 * scale_edge))
    abd_diff = Image.composite(fine_silver, fine_dark, abd_mask)
    abd_diff.save(os.path.join(TEX_DIR, "abdomen_tergite_diff.jpg"), quality=93)
    sobel_normal(fg, 3.8).save(os.path.join(TEX_DIR, "abdomen_tergite_nor.jpg"), quality=90)
    make_roughness(fg, 0.32, 0.74).save(os.path.join(TEX_DIR, "abdomen_tergite_rough.jpg"), quality=88)


def build_biological_tissue_maps():
    """Generate crisp tactile biological PBR maps for blood sac, striated flight muscles, organs & tracheal rings."""
    S = 512
    rng = random.Random(2026)

    # 1. Blood-engorged pleated pleural membrane with dark branching capillary striations
    blood = Image.new("RGB", (S, S))
    bpx = blood.load()
    for y in range(S):
        for x in range(S):
            pleat = math.sin(y * math.tau / 32.0 + math.sin(x * math.tau / 128.0) * 1.4)
            vein = abs(math.sin((x * 0.048 + math.sin(y * 0.032) * 2.2) * 3.0))
            vein_mask = max(0.0, 1.0 - vein * 7.0)
            mottle = math.sin(x * 0.035) * math.cos(y * 0.042) * 18
            rr = int(170 + pleat * 26 + mottle - vein_mask * 75 + rng.gauss(0, 4))
            gg = int(34 + pleat * 12 - vein_mask * 22 + rng.gauss(0, 2))
            bb = int(40 + pleat * 12 - vein_mask * 20 + rng.gauss(0, 2))
            bpx[x, y] = (max(48, min(235, rr)), max(10, min(90, gg)), max(12, min(95, bb)))
    blood = blood.filter(ImageFilter.GaussianBlur(radius=0.45))
    blood.save(os.path.join(TEX_DIR, "blood_pleura_diff.jpg"), quality=92)
    sobel_normal(blood.convert("L"), 3.2).save(os.path.join(TEX_DIR, "blood_pleura_nor.jpg"), quality=90)

    # 2. Striated insect fibrillar flight muscle bundles
    musc = Image.new("RGB", (S, S))
    mpx = musc.load()
    row_off = [rng.uniform(0, math.tau) for _ in range(S)]
    for y in range(S):
        fiber = math.sin(y * 0.78) * 18 + math.sin(y * 0.24) * 14 + rng.gauss(0, 5)
        for x in range(S):
            sarcomere = math.sin(x * 0.55 + row_off[y] * 0.25) * 11
            v = fiber + sarcomere
            rr = max(125, min(242, int(208 + v)))
            gg = max(84, min(204, int(146 + v * 0.85)))
            bb = max(68, min(182, int(118 + v * 0.78)))
            mpx[x, y] = (rr, gg, bb)
    musc.save(os.path.join(TEX_DIR, "muscle_fibers_diff.jpg"), quality=92)
    sobel_normal(musc.convert("L"), 3.4).save(os.path.join(TEX_DIR, "muscle_fibers_nor.jpg"), quality=90)

    # 3. Cellular / acinar wet biological organ tissue (neutral bright tintable base for brain, glands, crops, midgut)
    org = Image.new("RGB", (S, S))
    opx = org.load()
    # Voronoi-like organic lobule cells
    cells = [(rng.uniform(0, S), rng.uniform(0, S)) for _ in range(95)]
    for y in range(S):
        for x in range(S):
            best = 1e9
            second = 1e9
            for cx, cy in cells:
                dx = abs(x - cx)
                dy = abs(y - cy)
                if dx > S * 0.5: dx = S - dx
                if dy > S * 0.5: dy = S - dy
                d2 = dx * dx + dy * dy
                if d2 < best:
                    second = best
                    best = d2
                elif d2 < second:
                    second = d2
            edge = math.sqrt(second) - math.sqrt(best)
            bump = min(1.0, edge / 11.0)
            v = int(152 + 92 * math.pow(bump, 0.55) + rng.gauss(0, 4))
            v = max(108, min(248, v))
            opx[x, y] = (v, max(100, v - 3), max(95, v - 6))
    org = org.filter(ImageFilter.GaussianBlur(radius=0.5))
    org.save(os.path.join(TEX_DIR, "organ_tissue_diff.jpg"), quality=92)
    sobel_normal(org.convert("L"), 3.6).save(os.path.join(TEX_DIR, "organ_tissue_nor.jpg"), quality=90)

    # 4. Helical taenidia spiral rings along silvery tracheal air tubes
    trach = Image.new("RGB", (S, S))
    tpx = trach.load()
    for y in range(S):
        for x in range(S):
            ring = math.sin((x * 0.42 + y * 0.07))
            v = int(188 + ring * 52 + rng.gauss(0, 3))
            v = max(110, min(252, v))
            tpx[x, y] = (v, min(255, v + 4), min(255, v + 10))
    trach.save(os.path.join(TEX_DIR, "trachea_spiral_diff.jpg"), quality=92)
    sobel_normal(trach.convert("L"), 3.4).save(os.path.join(TEX_DIR, "trachea_spiral_nor.jpg"), quality=90)


def build_wing_rgba():
    """Convert real microscope slide mosquito wing photo into crisp high-contrast RGBA PNG + normal map."""
    src = Image.open(os.path.join(ART_DIR, "mosquito_wing_macro_1798002187935.jpg")).convert("RGB")
    w, h = src.size
    px = src.load()
    min_x, min_y, max_x, max_y = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if r < 244 or g < 244 or b < 244:
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y

    pad = 16
    crop = src.crop((max(0, min_x - pad), max(0, min_y - pad), min(w, max_x + pad), min(h, max_y + pad)))
    tw, th = 1024, 512
    cw, ch = crop.size
    scale = min((tw - 16) / cw, (th - 16) / ch)
    nw, nh = int(cw * scale), int(ch * scale)
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (tw, th), (255, 255, 255))
    ox = 8
    oy = (th - nh) // 2
    canvas.paste(resized, (ox, oy))

    cpx = canvas.load()
    is_bg = [[False] * tw for _ in range(th)]
    q = deque()
    for x in range(tw):
        q.append((x, 0)); q.append((x, th - 1))
    for y in range(th):
        q.append((0, y)); q.append((tw - 1, y))
    while q:
        x, y = q.popleft()
        if is_bg[y][x]:
            continue
        r, g, b = cpx[x, y]
        if r >= 242 and g >= 242 and b >= 242:
            is_bg[y][x] = True
            if x > 0 and not is_bg[y][x - 1]: q.append((x - 1, y))
            if x + 1 < tw and not is_bg[y][x + 1]: q.append((x + 1, y))
            if y > 0 and not is_bg[y - 1][x]: q.append((x, y - 1))
            if y + 1 < th and not is_bg[y + 1][x]: q.append((x, y + 1))

    rgba = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    rpx = rgba.load()
    gray_vein = Image.new("L", (tw, th), 128)
    gpx = gray_vein.load()

    for y in range(th):
        for x in range(tw):
            r, g, b = cpx[x, y]
            lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            if is_bg[y][x]:
                darkness = max(0.0, 1.0 - lum)
                if darkness < 0.02:
                    rpx[x, y] = (170, 165, 160, 0)
                else:
                    a = min(245, int(darkness * 920))
                    rpx[x, y] = (int(r * 0.55), int(g * 0.50), int(b * 0.46), a)
            else:
                darkness = max(0.0, 1.0 - lum)
                if darkness > 0.11:
                    alpha = min(255, int(175 + darkness * 240))
                    rr = max(18, int(r * 0.58))
                    gg = max(16, int(g * 0.52))
                    bb = max(14, int(b * 0.46))
                    rpx[x, y] = (rr, gg, bb, alpha)
                    gpx[x, y] = max(0, min(255, int(128 + darkness * 125)))
                else:
                    alpha = int(80 + darkness * 420)
                    rr = int(r * 0.78 + 14)
                    gg = int(g * 0.80 + 18)
                    bb = int(b * 0.84 + 22)
                    rpx[x, y] = (min(255, rr), min(255, gg), min(255, bb), min(255, alpha))
                    gpx[x, y] = 128

    rgba.save(os.path.join(TEX_DIR, "wing_rgba.png"))
    sobel_normal(gray_vein, 3.6).save(os.path.join(TEX_DIR, "wing_nor.jpg"), quality=90)


def build_compound_eye_maps():
    """Analytically exact seamless equilateral hexagonal convex ommatidia lens array."""
    S = 512
    cols = 24
    rows = 28
    dx = S / cols
    dy = S / rows

    diff = Image.new("RGB", (S, S))
    norm = Image.new("RGB", (S, S))
    rough = Image.new("L", (S, S))
    dpx = diff.load()
    npx = norm.load()
    rpx = rough.load()

    hex_r = dx * 0.54
    for y in range(S):
        for x in range(S):
            gy = int(y / dy)
            gx = int(x / dx)
            best_d2 = 1e9
            best_dx = 0.0
            best_dy = 0.0
            for oy in (-1, 0, 1):
                ry = gy + oy
                cy = ry * dy
                off = 0.5 if (ry % 2) else 0.0
                for ox in (-1, 0, 1):
                    rx = gx + ox
                    cx = (rx + off) * dx
                    ddx = x - cx
                    ddy = y - cy
                    d2 = ddx * ddx + ddy * ddy
                    if d2 < best_d2:
                        best_d2 = d2
                        best_dx = ddx
                        best_dy = ddy

            dist = math.sqrt(best_d2)
            t = min(1.0, dist / hex_r)
            dome_k = 0.92
            nx = (best_dx / hex_r) * dome_k
            ny = -(best_dy / hex_r) * dome_k
            nz = math.sqrt(max(0.06, 1.0 - min(0.94, nx * nx + ny * ny)))

            edge = max(0.0, min(1.0, (1.0 - t) * 4.8))
            r_col = int(20 + 76 * edge)
            g_col = int(10 + 38 * edge)
            b_col = int(22 + 56 * edge)
            dpx[x, y] = (r_col, g_col, b_col)
            npx[x, y] = (
                int((nx * 0.5 + 0.5) * 255),
                int((ny * 0.5 + 0.5) * 255),
                int((nz * 0.5 + 0.5) * 255),
            )
            r_val = 0.12 + (1.0 - edge) * 0.58
            rpx[x, y] = int(r_val * 255)

    diff.save(os.path.join(TEX_DIR, "eye_ommatidia_diff.jpg"), quality=94)
    norm.save(os.path.join(TEX_DIR, "eye_ommatidia_nor.jpg"), quality=94)
    rough.save(os.path.join(TEX_DIR, "eye_ommatidia_rough.jpg"), quality=90)


def copy_hdri():
    src = "/home/antigravity/landrcy/banana-studio/public/assets/photo_studio_01_1k.hdr"
    dst = os.path.join(OUT_DIR, "photo_studio_01_1k.hdr")
    if not os.path.exists(dst):
        shutil.copy2(src, dst)


if __name__ == "__main__":
    print("Building pixel-aligned chitin, lyre & tergite PBR maps...")
    build_chitin_maps()
    print("Building biological organ, muscle, blood & tracheal PBR maps...")
    build_biological_tissue_maps()
    print("Building photographic transparent forewing RGBA + normal map...")
    build_wing_rgba()
    print("Building hexagonal convex ommatidia compound eye PBR maps...")
    build_compound_eye_maps()
    copy_hdri()
    print("All Mosquito Studio v3 PBR assets ready in", OUT_DIR)
