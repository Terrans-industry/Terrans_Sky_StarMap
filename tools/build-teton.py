"""Build a local mountain mesh from the USGS / Mapzen N43W111 Skadi elevations.

Run from the project root with Python, NumPy and a copy of this public tile:
https://s3.amazonaws.com/elevation-tiles-prod/skadi/N43/N43W111.hgt.gz
python tools/build-teton.py dist/N43W111.hgt.gz
"""
import gzip
import struct
import sys
from pathlib import Path

import numpy as np


def build(source, output):
    with gzip.open(source, 'rb') as f:
        grid = np.frombuffer(f.read(), '>i2').reshape(3601, 3601)
    # Valley east of the Teton Range. Rotate the diorama to frame the main peaks.
    yaw = 0.39
    c, s = np.cos(yaw), np.sin(yaw)

    def height(x, z):
        u = 1084 + (z*c - x*s) / 22.36
        v = 970 - (x*c + z*s) / 30.86
        i, j = u.astype(int), v.astype(int)
        a, b = u-i, v-j
        return ((grid[j, i]*(1-a) + grid[j, i+1]*a)*(1-b) +
                (grid[j+1, i]*(1-a) + grid[j+1, i+1]*a)*b - 2050)

    # Denser sections across the high western range, fewer on the flatter side.
    with output.open('wb') as f:
        f.write(b'TET2')
        # Apparent ridgeline at the tripod, in radians, clockwise from north.
        # Use the same rotation and sampling as the rendered mountains.
        bearings = np.arange(1440)[:, None] * np.pi / 720
        ranges = np.arange(900, 22600, 42)[None, :]
        skyline = height(np.sin(bearings)*ranges, -np.cos(bearings)*ranges)
        f.write(np.arctan(np.maximum(0, (skyline/ranges).max(axis=1))).astype('<f4').tobytes())
        for sector in range(12):
            step = 42 if sector in (0, 1, 2, 10, 11) else 75
            count = 192 if step == 42 else 100
            theta = np.linspace(sector, sector+1, count+1)[:, None] * np.pi/6
            radius = np.arange(900, 22600, step)[None, :]
            x, z = np.sin(theta)*radius, -np.cos(theta)*radius
            y = height(x, z)
            # Cull terrain hidden from the entire 1.6 m orbit, retaining a guard
            # band to cover interpolation between radial samples.
            angle = y/radius
            horizon = np.maximum.accumulate(angle, axis=1)
            keep = (angle > 0.0005) & (angle > horizon-0.0011)
            cells = keep[:-1, :-1] | keep[:-1, 1:] | keep[1:, :-1] | keep[1:, 1:]
            used = np.zeros_like(keep)
            for di in (0, 1):
                for dj in (0, 1):
                    used[di:di+count, dj:dj+cells.shape[1]] |= cells
            n = int(used.sum())
            if not n:
                continue
            assert n < 65536
            ids = np.cumsum(used).reshape(used.shape)-1
            i, j = np.nonzero(cells)
            a, b, d, e = ids[i, j], ids[i+1, j], ids[i, j+1], ids[i+1, j+1]
            triangles = np.column_stack((a, b, d, d, b, e)).astype('<u2')
            x, z, y = x[used], z[used], y[used]
            # Preserve world normals and relief so the sky can light the
            # mountains from any azimuth, including in moonlight.
            dx = (height(x+21, z)-height(x-21, z))/42
            dz = (height(x, z+21)-height(x, z-21))/42
            length = np.sqrt(1+dx*dx+dz*dz)
            relief = np.zeros_like(y)
            for r in (48, 120, 280, 580, 1100):
                relief += (4*y-height(x+r, z)-height(x-r, z)-height(x, z+r)-height(x, z-r))/(4*r)
            attributes = np.column_stack((1/length, .52+.43*relief, (-dx/length+1)*.5, (-dz/length+1)*.5))
            f.write(struct.pack('<II', n, triangles.size))
            f.write(np.column_stack((x, y, z)).round().astype('<i2').tobytes())
            f.write((255*np.clip(attributes, 0, 1)).round().astype('u1').tobytes())
            f.write(triangles.tobytes())
            print(sector, n, len(i)*2, round(np.degrees(np.arctan(angle.max())), 1))


if __name__ == '__main__':
    build(sys.argv[1], Path('public/mount/alpine/teton.bin'))
