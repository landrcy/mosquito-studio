#!/usr/bin/env python3
"""Derive seamless photographic & entomological PBR textures for Aedes aegypti Mosquito Studio."""
import math
import os
import shutil
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageChops

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/0660c3f6-ec87-40e8-84ff-77c829070fad"
OUT_DIR = "/home/antigravity/landrcy/mosquito-studio/public/assets"
TEX_DIR = os.path.join(OUT_DIR, "textures")
os.makedirs(TEX_DIR, exist_ok=True)


def make_seamless(img: Image.Image, size: int = 1024) -> Image.Image:
    im = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    # Mirror-free offset blend for smooth tileability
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


def sobel_normal(gray: Image.Image, strength: float = 2.6) -> Image.Image:
    w, h = gray.size
    g = gray.filter(ImageFilter.GaussianBlur(radius=0.8))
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
            ny = dy * strength  # OpenGL +Y up
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            dst[x, y] = (
                int((nx * inv * 0.5 + 0.5) * 255),
                int((ny * inv * 0.5 + 0.5) * 255),
                int((nz * inv * 0.5 + 0.5) * 255),
            )
    return out


def make_roughness(gray: Image.Image, lo: float = 0.28, hi: float = 0.72) -> Image.Image:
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


def build_chitin_maps():
    dark_src = Image.open(os.path.join(ART_DIR, "mosquito_dark_chitin_1798002218486.jpg"))
    dark_tile = make_seamless(dark_src, 1024)
    # Deepen slightly so obsidian chitin reads crisp under studio HDRI
    dark_tile = ImageEnhance.Contrast(dark_tile).enhance(1.12)
    dark_tile.save(os.path.join(TEX_DIR, "chitin_dark_diff.jpg"), quality=92)
    g = dark_tile.convert("L")
    sobel_normal(g, 2.8).save(os.path.join(TEX_DIR, "chitin_dark_nor.jpg"), quality=90)
    make_roughness(g, 0.24, 0.62).save(os.path.join(TEX_DIR, "chitin_dark_rough.jpg"), quality=88)

    # Silvery-white scale tile derived from real macro striped scales (brightened cleanly)
    stripe_src = Image.open(os.path.join(ART_DIR, "mosquito_chitin_macro_1798002182754.jpg"))
    stripe_tile = make_seamless(stripe_src, 1024)
    stripe_tile.save(os.path.join(TEX_DIR, "chitin_stripe_diff.jpg"), quality=92)
    sg = stripe_tile.convert("L")
    sobel_normal(sg, 2.6).save(os.path.join(TEX_DIR, "chitin_stripe_nor.jpg"), quality=90)

    # Build pure silvery-white scale albedo from the texture microstructure
    silver = Image.new("RGB", (1024, 1024))
    sp = sg.load()
    dp = silver.load()
    for y in range(1024):
        for x in range(1024):
            # Map scale ridge shading into luminous metallic silver-white [205..252]
            v = sp[x, y] / 255.0
            c = int(198 + 54 * (0.45 + 0.55 * v))
            dp[x, y] = (min(255, c), min(255, int(c * 1.005)), min(255, int(c * 1.02)))
    silver.save(os.path.join(TEX_DIR, "chitin_silver_diff.jpg"), quality=92)

    # ── CUSTOM UV-MAPPED AEDES AEGYPTI THORAX SCUTUM (ICONIC SILVERY-WHITE LYRE MARKING!) ──
    # In our SphereGeometry rotated so poles sit along X (front=-X at u/v, dorsal top=+Y):
    # Standard SphereGeometry UV: u in [0,1] wraps around Y axis (theta from +X -> +Z -> -X -> -Z -> +X)
    # Wait: we'll map a clean cylindrical/planar dorsal-to-ventral UV on our custom sculpted Thorax mesh:
    # u in [0, 1] = anterior (head, 0.0) -> posterior (scutellum, 1.0)
    # v in [0, 1] = circumference around thorax axis: v=0.5 is DORSAL TOP (+Y), v=0.25 & v=0.75 are LEFT/RIGHT PLEURA, v=0/1 is VENTRAL!
    S = 1024
    thorax_mask = Image.new("L", (S, S), 0)
    draw = ImageDraw.Draw(thorax_mask)

    # 1. Twin outer curved LYRE arcs on dorsal scutum (smooth continuous organic curve!)
    for side in (-1, 1):
        pts = []
        for i in range(80):
            t = i / 79.0
            u = 0.08 + t * 0.82
            # Smooth continuous lyre contour: broad graceful anterior arch tapering smoothly toward scutellum
            bow = 0.048 + 0.095 * math.sin(math.pow(t, 0.76) * math.pi) * (1.0 - 0.30 * t)
            v = 0.50 + side * bow
            pts.append((u * S, v * S))
        draw.line(pts, fill=255, width=20, joint="curve")

        # 2. Twin fine parallel submedian silvery lines down dorsal centerline
        sub_pts = []
        for i in range(40):
            t = i / 39.0
            u = 0.14 + t * 0.68
            v = 0.50 + side * 0.022
            sub_pts.append((u * S, v * S))
        draw.line(sub_pts, fill=240, width=9)

        # 3. Bold silvery-white pleural scale patches along the sides (exact match to Aedes aegypti reference!)
        pleural_spots = [
            (0.24, 0.50 + side * 0.21, 30, 22),
            (0.42, 0.50 + side * 0.26, 38, 24),
            (0.58, 0.50 + side * 0.22, 34, 22),
            (0.72, 0.50 + side * 0.18, 28, 18),
            (0.35, 0.50 + side * 0.34, 30, 20),
            (0.55, 0.50 + side * 0.33, 32, 20),
            (0.89, 0.50 + side * 0.055, 22, 16),  # Scutellum silvery lobes
        ]
        for su, sv, rx, ry in pleural_spots:
            cx, cy = su * S, sv * S
            draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=250)

    # Crisp individual-scale-modulated mask (dark chitin seams break up the silver edges naturally!)
    thorax_mask = thorax_mask.filter(ImageFilter.GaussianBlur(radius=2.2))
    tm_px = thorax_mask.load()
    g_px = g.load()
    for y in range(S):
        for x in range(S):
            m = tm_px[x, y]
            if m > 4:
                # Preserve dark outline seams between individual overlapping scales
                scale_edge = min(1.0, max(0.0, (g_px[x, y] - 24) / 42.0))
                tm_px[x, y] = int(m * (0.28 + 0.72 * scale_edge))
    thorax_diff = Image.composite(silver, dark_tile, thorax_mask)
    thorax_diff.save(os.path.join(TEX_DIR, "thorax_lyre_diff.jpg"), quality=93)

    # ── BANDED TERGITE TEXTURE FOR EACH ABDOMINAL SEGMENT ──
    abd_mask = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(abd_mask)
    ad.rectangle((0, int(0.30 * S), int(0.20 * S), int(0.70 * S)), fill=250)
    for side in (-1, 1):
        cy = (0.50 + side * 0.24) * S
        ad.ellipse((int(0.10 * S), int(cy - 62), int(0.60 * S), int(cy + 62)), fill=255)
        cy2 = (0.50 + side * 0.38) * S
        ad.ellipse((int(0.18 * S), int(cy2 - 34), int(0.48 * S), int(cy2 + 34)), fill=220)
    abd_mask = abd_mask.filter(ImageFilter.GaussianBlur(radius=2.6))
    am_px = abd_mask.load()
    for y in range(S):
        for x in range(S):
            m = am_px[x, y]
            if m > 4:
                scale_edge = min(1.0, max(0.0, (g_px[x, y] - 24) / 42.0))
                am_px[x, y] = int(m * (0.28 + 0.72 * scale_edge))
    abd_diff = Image.composite(silver, dark_tile, abd_mask)
    abd_diff.save(os.path.join(TEX_DIR, "abdomen_tergite_diff.jpg"), quality=93)


def build_wing_rgba():
    """Convert real microscope slide mosquito wing photo on white into crisp RGBA PNG + normal map."""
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
    from collections import deque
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
                    rpx[x, y] = (200, 195, 190, 0)
                else:
                    a = min(230, int(darkness * 750))
                    rpx[x, y] = (int(r * 0.8), int(g * 0.78), int(b * 0.75), a)
            else:
                darkness = max(0.0, 1.0 - lum)
                if darkness > 0.14:
                    alpha = min(255, int(125 + darkness * 240))
                    rr = max(0, int(r * 0.85))
                    gg = max(0, int(g * 0.82))
                    bb = max(0, int(b * 0.78))
                    rpx[x, y] = (rr, gg, bb, alpha)
                    gpx[x, y] = max(0, min(255, int(128 + darkness * 125)))
                else:
                    alpha = int(58 + darkness * 340)
                    rr = min(255, int(r * 0.90 + 18))
                    gg = min(255, int(g * 0.92 + 20))
                    bb = min(255, int(b * 0.95 + 24))
                    rpx[x, y] = (rr, gg, bb, min(255, alpha))
                    gpx[x, y] = 128

    rgba.save(os.path.join(TEX_DIR, "wing_rgba.png"))
    sobel_normal(gray_vein, 3.2).save(os.path.join(TEX_DIR, "wing_nor.jpg"), quality=90)


def build_compound_eye_maps():
    """Analytically exact seamless equilateral hexagonal convex ommatidia lens array."""
    S = 512
    # Equilateral hex lattice has row_pitch = col_pitch * sqrt(3)/2 => rows = round(cols / 0.866025)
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

    # Precompute all hex centers (including wrap-around copies for exact seamlessness)
    centers = []
    for ry in range(-1, rows + 2):
        for rx in range(-1, cols + 2):
            cx = (rx + (0.5 if (ry % 2) else 0.0)) * dx
            cy = ry * dy
            centers.append((cx, cy))

    hex_r = dx * 0.54
    for y in range(S):
        for x in range(S):
            # Local grid lookup (only check 3x3 nearby cells!)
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
            # Convex spherical microlens normal!
            dome_k = 0.88
            nx = (best_dx / hex_r) * dome_k
            ny = -(best_dy / hex_r) * dome_k
            nz = math.sqrt(max(0.08, 1.0 - min(0.92, nx * nx + ny * ny)))

            # Deep obsidian-burgundy iridescent ommatidium shading with crisp dark inter-facet groove
            edge = max(0.0, min(1.0, (1.0 - t) * 4.5))
            r_col = int(14 + 34 * edge)
            g_col = int(8 + 16 * edge)
            b_col = int(14 + 22 * edge)
            dpx[x, y] = (r_col, g_col, b_col)
            npx[x, y] = (
                int((nx * 0.5 + 0.5) * 255),
                int((ny * 0.5 + 0.5) * 255),
                int((nz * 0.5 + 0.5) * 255),
            )
            # Glossy smooth center (0.12), matte dark crease between facets (0.68)
            r_val = 0.12 + (1.0 - edge) * 0.56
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
    print("Building chitin & Aedes aegypti lyre/tergite PBR maps...")
    build_chitin_maps()
    print("Building photographic transparent forewing RGBA + normal map...")
    build_wing_rgba()
    print("Building hexagonal convex ommatidia compound eye PBR maps...")
    build_compound_eye_maps()
    copy_hdri()
    print("All Mosquito Studio PBR assets ready in", OUT_DIR)
