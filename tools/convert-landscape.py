#!/usr/bin/env python3
"""Convert Stellarium desktop landscapes to HiPS format for stellarium-web-engine.

Supports:
  - old_style: cylindrical side panels + ground texture
  - spherical: equirectangular panorama (optionally cropped)

Usage:
  python3 convert-landscape.py <input_landscape_dir> <output_dir>

Example:
  python3 convert-landscape.py /path/to/stellarium/landscapes/ocean public/skydata/landscapes/ocean
"""

import os
import sys
import math
import configparser
from PIL import Image

TILE_SIZE = 512
ALLSKY_TILE = 64
EQ_W = 4096
EQ_H = 2048

# HEALPix face offsets (from healpix.c)
FACES = [
    (1, 0), (3, 0), (5, 0), (7, 0),
    (0, -1), (2, -1), (4, -1), (6, -1),
    (1, -2), (3, -2), (5, -2), (7, -2),
]


def healpix_xy2_z_phi(x, y):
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
    qpi = math.pi / 4.0
    ox = FACES[face][0] * qpi
    oy = FACES[face][1] * qpi
    hx = ox + u * qpi + v * (-qpi)
    hy = oy + u * qpi + v * qpi
    return healpix_xy2ang(hx, hy)


def sample_bilinear(img, x, y):
    """Bilinear sample from PIL image (RGBA), wrapping x."""
    w, h = img.size
    x = x % w
    x0, y0 = int(x), int(y)
    x1 = (x0 + 1) % w
    y1 = min(y0 + 1, h - 1)
    y0 = max(0, min(h - 1, y0))
    fx, fy = x - int(x), y - int(y)
    if fx < 0:
        fx += 1
    if fy < 0:
        fy += 1

    p00 = img.getpixel((x0, y0))
    p10 = img.getpixel((x1, y0))
    p01 = img.getpixel((x0, y1))
    p11 = img.getpixel((x1, y1))

    r = int(p00[0]*(1-fx)*(1-fy) + p10[0]*fx*(1-fy) + p01[0]*(1-fx)*fy + p11[0]*fx*fy)
    g = int(p00[1]*(1-fx)*(1-fy) + p10[1]*fx*(1-fy) + p01[1]*(1-fx)*fy + p11[1]*fx*fy)
    b = int(p00[2]*(1-fx)*(1-fy) + p10[2]*fx*(1-fy) + p01[2]*(1-fx)*fy + p11[2]*fx*fy)
    a = int(p00[3]*(1-fx)*(1-fy) + p10[3]*fx*(1-fy) + p01[3]*(1-fx)*fy + p11[3]*fx*fy)
    return (r, g, b, a)


class OldStyleSampler:
    """Direct sampler for old_style landscapes - samples from source panels."""

    def __init__(self, landscape_dir, config):
        ls = config['landscape']
        self.nbside = int(ls.get('nbside', 8))
        self.decor_alt_angle = float(ls.get('decor_alt_angle', 40))
        self.decor_angle_shift = float(ls.get('decor_angle_shift', -22.5))
        self.decor_angle_rotatez = float(ls.get('decor_angle_rotatez', 0))
        self.draw_ground_first = ls.get('draw_ground_first', '0') == '1'

        self.panels = []
        self.sides = []
        for i in range(self.nbside):
            tex_file = ls.get(f'tex{i}', '')
            if tex_file:
                img = Image.open(os.path.join(landscape_dir, tex_file)).convert('RGBA')
                self.panels.append(img)
            else:
                self.panels.append(None)

            side_val = ls.get(f'side{i}', f'tex{i}:0:0:1:1')
            parts = side_val.split(':')
            if len(parts) >= 5:
                self.sides.append((float(parts[1]), float(parts[2]),
                                   float(parts[3]), float(parts[4])))
            else:
                self.sides.append((0.0, 0.0, 1.0, 1.0))

        self.alt_bottom = self.decor_angle_shift
        self.alt_top = self.decor_angle_shift + self.decor_alt_angle

        # Ground texture
        self.ground_img = None
        groundtex = ls.get('groundtex', '')
        if groundtex:
            self.ground_img = Image.open(
                os.path.join(landscape_dir, groundtex)).convert('RGBA')
            self.ground_angle_shift = float(ls.get('ground_angle_shift', -45))
            self.ground_angle_rotatez = float(ls.get('ground_angle_rotatez', 0))

    def sample(self, az_deg, alt_deg):
        """Sample color at given azimuth/altitude. Returns (R,G,B,A) tuple."""
        # Try side panels first (or ground first if draw_ground_first)
        if self.draw_ground_first:
            c = self._sample_ground(az_deg, alt_deg)
            if c[3] > 0:
                return c
            return self._sample_sides(az_deg, alt_deg)
        else:
            c = self._sample_sides(az_deg, alt_deg)
            if c[3] > 0:
                return c
            return self._sample_ground(az_deg, alt_deg)

    def _sample_sides(self, az_deg, alt_deg):
        if alt_deg < self.alt_bottom or alt_deg > self.alt_top:
            return (0, 0, 0, 0)

        # v: 0=top, 1=bottom of panel
        v = 1.0 - (alt_deg - self.alt_bottom) / (self.alt_top - self.alt_bottom)

        # Find which panel
        panel_az = (az_deg - self.decor_angle_rotatez) % 360.0
        panel_idx = int(panel_az / (360.0 / self.nbside))
        panel_idx = min(panel_idx, self.nbside - 1)

        panel = self.panels[panel_idx]
        if panel is None:
            return (0, 0, 0, 0)

        # u within panel
        panel_start = panel_idx * 360.0 / self.nbside
        u = (panel_az - panel_start) / (360.0 / self.nbside)
        u = max(0.0, min(1.0, u))

        # Apply side crop
        sx0, sy0, sx1, sy1 = self.sides[panel_idx]
        pu = sx0 + u * (sx1 - sx0)
        pv = sy0 + v * (sy1 - sy0)

        pw, ph = panel.size
        px = pu * (pw - 1)
        py = pv * (ph - 1)
        px = max(0.0, min(pw - 1.0, px))
        py = max(0.0, min(ph - 1.0, py))

        return sample_bilinear(panel, px, py)

    def _sample_ground(self, az_deg, alt_deg):
        if self.ground_img is None:
            return (0, 0, 0, 0)
        if alt_deg > self.ground_angle_shift:
            return (0, 0, 0, 0)

        # r: 0=center(nadir), 1=edge(boundary at ground_angle_shift)
        r = (90.0 + alt_deg) / (90.0 + self.ground_angle_shift)
        angle = (az_deg - self.ground_angle_rotatez) * math.pi / 180.0

        gw, gh = self.ground_img.size
        gx = (0.5 + r * 0.5 * math.sin(angle)) * (gw - 1)
        gy = (0.5 + r * 0.5 * math.cos(angle)) * (gh - 1)
        gx = max(0.0, min(gw - 1.0, gx))
        gy = max(0.0, min(gh - 1.0, gy))

        return sample_bilinear(self.ground_img, gx, gy)


class SphericalSampler:
    """Direct sampler for spherical landscapes."""

    def __init__(self, landscape_dir, config):
        ls = config['landscape']
        maptex = ls.get('maptex', '')
        if not maptex:
            raise ValueError("No maptex specified for spherical landscape")

        self.maptex_top = float(ls.get('maptex_top', 90))
        self.maptex_bottom = float(ls.get('maptex_bottom', -90))
        self.angle_rotatez = float(ls.get('angle_rotatez', 0))
        self.src = Image.open(os.path.join(landscape_dir, maptex)).convert('RGBA')

    def sample(self, az_deg, alt_deg):
        if alt_deg > self.maptex_top or alt_deg < self.maptex_bottom:
            return (0, 0, 0, 0)

        src_w, src_h = self.src.size
        sy = (self.maptex_top - alt_deg) / (self.maptex_top - self.maptex_bottom) * (src_h - 1)
        src_az = (az_deg - self.angle_rotatez) % 360.0
        sx = src_az / 360.0 * (src_w - 1)

        return sample_bilinear(self.src, sx, sy)


def make_landscape_tile(sampler, face, tile_size):
    """Render one HEALPix tile by directly sampling from landscape source.

    The engine rendering pipeline for landscape tiles:
    1. Geometry UV is computed from HEALPix (non-swapped)
    2. rg2h matrix flips Y component (negates phi)
    3. uv_swap is applied to get texture UV: tex_u=geo_v, tex_v=geo_u

    So texture pixel (tx, ty) corresponds to:
      geo_u = ty/size, geo_v = tx/size  (inverse of uv_swap)
      theta, phi from HEALPix(geo_u, geo_v)
      displayed at (theta, -phi) due to rg2h
    """
    tile = Image.new('RGBA', (tile_size, tile_size), (0, 0, 0, 0))
    pixels = []

    for ty in range(tile_size):
        for tx in range(tile_size):
            # Undo uv_swap: geo_u = tex_v = ty, geo_v = tex_u = tx
            geo_u = (ty + 0.5) / tile_size
            geo_v = (tx + 0.5) / tile_size

            theta, phi = tile_uv_to_angles(face, geo_u, geo_v)

            # Apply rg2h compensation: negate phi
            phi = -phi

            # theta: 0=north pole(+90alt), pi=south pole(-90alt)
            alt_deg = 90.0 - theta * 180.0 / math.pi
            az_deg = phi * 180.0 / math.pi
            if az_deg < 0:
                az_deg += 360.0

            color = sampler.sample(az_deg, alt_deg)
            pixels.append(color)

    tile.putdata(pixels)
    return tile


def make_allsky(tiles):
    cols, rows = 3, 4
    allsky = Image.new('RGBA', (cols * ALLSKY_TILE, rows * ALLSKY_TILE), (0, 0, 0, 0))
    for ipix in range(12):
        row = ipix // cols
        col = ipix % cols
        thumb = tiles[ipix].resize((ALLSKY_TILE, ALLSKY_TILE), Image.LANCZOS)
        allsky.paste(thumb, (col * ALLSKY_TILE, row * ALLSKY_TILE))
    return allsky


def write_properties(out_dir, name):
    props = f"""hips_order            = 0
hips_order_min        = 0
hips_tile_width       = {TILE_SIZE}
hips_tile_format      = webp
dataproduct_type      = image
obs_title             = {name}
hips_release_date     = 2025-01-01T00:00Z
source_md5            = 0
type                  = landscape
"""
    with open(os.path.join(out_dir, 'properties'), 'w') as f:
        f.write(props)


def parse_landscape_ini(ini_path):
    """Parse landscape.ini, handling ; comments."""
    config = configparser.ConfigParser(inline_comment_prefixes=(';',))
    config.read(ini_path)
    return config


def convert_landscape(input_dir, output_dir):
    ini_path = os.path.join(input_dir, 'landscape.ini')
    if not os.path.exists(ini_path):
        print(f"Error: {ini_path} not found")
        sys.exit(1)

    config = parse_landscape_ini(ini_path)
    ls_type = config['landscape'].get('type', '')
    ls_name = config['landscape'].get('name', os.path.basename(input_dir))

    print(f"Converting landscape: {ls_name} (type: {ls_type})")

    if ls_type == 'old_style':
        sampler = OldStyleSampler(input_dir, config)
    elif ls_type == 'spherical':
        sampler = SphericalSampler(input_dir, config)
    else:
        print(f"Error: Unsupported landscape type '{ls_type}'")
        print("Supported types: old_style, spherical")
        sys.exit(1)

    # Create output directories
    tile_dir = os.path.join(output_dir, 'Norder0', 'Dir0')
    os.makedirs(tile_dir, exist_ok=True)

    # Generate HEALPix tiles
    print("  Generating HEALPix tiles...")
    tiles = {}
    for ipix in range(12):
        print(f"    Npix{ipix}...", end=' ', flush=True)
        tile = make_landscape_tile(sampler, ipix, TILE_SIZE)
        tiles[ipix] = tile
        tile.save(os.path.join(tile_dir, f'Npix{ipix}.webp'), 'WEBP', quality=90)
        print("done")

    # Generate Allsky
    allsky = make_allsky(tiles)
    allsky.save(os.path.join(output_dir, 'Norder0', 'Allsky.webp'), 'WEBP', quality=90)
    print("  Allsky.webp done")

    # Write properties
    write_properties(output_dir, ls_name)
    print(f"  properties done")
    print(f"\nOutput: {output_dir}")


def main():
    if len(sys.argv) < 3:
        print("Usage: python3 convert-landscape.py <input_landscape_dir> <output_dir>")
        print("")
        print("Example:")
        print("  python3 convert-landscape.py /path/to/landscapes/ocean public/skydata/landscapes/ocean")
        sys.exit(1)

    input_dir = sys.argv[1]
    output_dir = sys.argv[2]
    convert_landscape(input_dir, output_dir)


if __name__ == '__main__':
    main()
