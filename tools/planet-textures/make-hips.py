#!/usr/bin/env python3
"""Convert equirectangular planet textures to HiPS HEALPix tiles.

Uses the exact same HEALPix math as stellarium-web-engine (src/algos/healpix.c).

Texture convention: no UNPACK_FLIP_Y in engine (src/utils/texture.c:76),
so glTexImage2D treats image row 0 as the BOTTOM of the texture (v=0).
Therefore: image pixel (tx, ty) -> texture (u, v) = (tx/size, ty/size).
"""

import os
import math
from PIL import Image

TILE_SIZE = 512
ALLSKY_TILE = 64

# From healpix.c line 50-52
FACES = [
    (1, 0), (3, 0), (5, 0), (7, 0),
    (0, -1), (2, -1), (4, -1), (6, -1),
    (1, -2), (3, -2), (5, -2), (7, -2),
]


def healpix_xy2_z_phi(x, y):
    """Exact port of healpix.c healpix_xy2_z_phi()."""
    if abs(y) > math.pi / 4:
        sigma = 2.0 - abs(y * 4) / math.pi
        z = (1 if y > 0 else -1) * (1.0 - sigma * sigma / 3.0)
        xc = -math.pi + (2 * math.floor((x + math.pi) * 4 / (2 * math.pi)) + 1) * math.pi / 4
        phi = (xc + (x - xc) / sigma) if sigma else x
    else:
        phi = x
        z = y * 8.0 / (math.pi * 3.0)
    return z, phi


def healpix_xy2ang(x, y):
    z, phi = healpix_xy2_z_phi(x, y)
    theta = math.acos(max(-1.0, min(1.0, z)))
    return theta, phi


def tile_uv_to_angles(face, u, v):
    """Map tile UV to spherical (theta, phi).
    Standard (non-swapped) HEALPix mapping from healpix_get_mat3().
    """
    qpi = math.pi / 4.0
    ox = FACES[face][0] * qpi
    oy = FACES[face][1] * qpi
    hx = ox + u * qpi + v * (-qpi)
    hy = oy + u * qpi + v * qpi
    return healpix_xy2ang(hx, hy)


def sample_equirect(img, theta, phi, w, h):
    x = (phi / (2.0 * math.pi)) * w
    x = x % w
    y = (theta / math.pi) * h
    y = max(0.0, min(h - 1.0, y))

    x0, y0 = int(x), int(y)
    x1, y1 = (x0 + 1) % w, min(y0 + 1, h - 1)
    fx, fy = x - x0, y - y0

    p00 = img.getpixel((x0, y0))
    p10 = img.getpixel((x1, y0))
    p01 = img.getpixel((x0, y1))
    p11 = img.getpixel((x1, y1))

    r = int(p00[0]*(1-fx)*(1-fy) + p10[0]*fx*(1-fy) + p01[0]*(1-fx)*fy + p11[0]*fx*fy)
    g = int(p00[1]*(1-fx)*(1-fy) + p10[1]*fx*(1-fy) + p01[1]*(1-fx)*fy + p11[1]*fx*fy)
    b = int(p00[2]*(1-fx)*(1-fy) + p10[2]*fx*(1-fy) + p01[2]*(1-fx)*fy + p11[2]*fx*fy)
    return (r, g, b)


def make_tile(src_img, face, tile_size, swap, flip_y):
    """Render one HEALPix tile with the given convention."""
    w, h = src_img.size
    tile = Image.new('RGB', (tile_size, tile_size))
    qpi = math.pi / 4.0
    ox = FACES[face][0] * qpi
    oy = FACES[face][1] * qpi

    pixels = []
    for ty in range(tile_size):
        for tx in range(tile_size):
            u = (tx + 0.5) / tile_size
            if flip_y:
                v = 1.0 - (ty + 0.5) / tile_size
            else:
                v = (ty + 0.5) / tile_size

            if swap:
                hx = ox + u * (-qpi) + v * qpi
                hy = oy + u * qpi + v * qpi
            else:
                hx = ox + u * qpi + v * (-qpi)
                hy = oy + u * qpi + v * qpi

            theta, phi = healpix_xy2ang(hx, hy)
            color = sample_equirect(src_img, theta, phi, w, h)
            pixels.append(color)

    tile.putdata(pixels)
    return tile


def make_allsky(tiles):
    cols, rows = 3, 4
    allsky = Image.new('RGB', (cols * ALLSKY_TILE, rows * ALLSKY_TILE))
    for ipix in range(12):
        row = ipix // cols
        col = ipix % cols
        thumb = tiles[ipix].resize((ALLSKY_TILE, ALLSKY_TILE), Image.LANCZOS)
        allsky.paste(thumb, (col * ALLSKY_TILE, row * ALLSKY_TILE))
    return allsky


def write_properties(out_dir, planet_name):
    props = f"""hips_order            = 0
hips_order_min        = 0
hips_tile_width       = {TILE_SIZE}
hips_tile_format      = webp jpeg
dataproduct_type      = image
obs_title             = {planet_name}
hips_release_date     = 2025-01-01T00:00Z
type                  = planet
obs_copyright         = Solar System Scope (CC BY 4.0)
hips_frame            = {planet_name}
hips_status           = public mirror clonableOnce
obs_description       = {planet_name.capitalize()} texture from Solar System Scope."""
    with open(os.path.join(out_dir, 'properties'), 'w') as f:
        f.write(props)


def process_planet(name, src_path, out_base, swap, flip_y, label=''):
    src = Image.open(src_path).convert('RGB')
    out_dir = os.path.join(out_base, name)
    tile_dir = os.path.join(out_dir, 'Norder0', 'Dir0')
    os.makedirs(tile_dir, exist_ok=True)

    tiles = {}
    for ipix in range(12):
        tile = make_tile(src, ipix, TILE_SIZE, swap, flip_y)
        tiles[ipix] = tile
        tile.save(os.path.join(tile_dir, f'Npix{ipix}.webp'), 'WEBP', quality=85)

    allsky = make_allsky(tiles)
    allsky.save(os.path.join(out_dir, 'Norder0', 'Allsky.webp'), 'WEBP', quality=85)
    write_properties(out_dir, name)
    print(f'  {label} -> {out_dir}')


def main():
    import sys
    script_dir = os.path.dirname(os.path.abspath(__file__))
    sso_base = os.path.join(script_dir, '..', '..', 'public', 'skydata', 'surveys', 'sso')

    planets = {
        'mercury': os.path.join(script_dir, 'mercury.jpg'),
        'venus': os.path.join(script_dir, 'venus.jpg'),
        'mars': os.path.join(script_dir, 'mars.jpg'),
        'jupiter': os.path.join(script_dir, 'jupiter.jpg'),
        'saturn': os.path.join(script_dir, 'saturn.jpg'),
    }

    # If called with --variant N, generate only that variant for mars (for testing)
    if len(sys.argv) >= 3 and sys.argv[1] == '--variant':
        variant = int(sys.argv[2])
        variants = [
            (False, True,  'V1: standard + flip_y'),
            (True,  True,  'V2: swapped + flip_y'),
            (False, False, 'V3: standard + no_flip'),
            (True,  False, 'V4: swapped + no_flip'),
        ]
        swap, flip_y, label = variants[variant - 1]
        print(f'Generating {label} for mars only...')
        process_planet('mars', planets['mars'], sso_base, swap, flip_y, label)
        return

    # V4: swap + no_flip
    # Engine renders planet tiles with swap=true (planets.c:691), and
    # glTexImage2D has no UNPACK_FLIP_Y (texture.c:76), so image row 0 = v=0.
    # Tiles must be generated with the swapped mapping to match.
    swap = True
    flip_y = False
    for name, path in planets.items():
        if not os.path.exists(path):
            continue
        print(f'Processing {name}...')
        process_planet(name, path, sso_base, swap, flip_y, 'standard+no_flip')

    print('\nDone!')


if __name__ == '__main__':
    main()
