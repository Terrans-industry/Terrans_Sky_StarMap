#!/usr/bin/env python3
"""Extract all searchable object names from stellarium-web-engine eph tiles.

Parses the binary EPH format used by HiPS surveys (stars, dso) and outputs
a JSON file with all names suitable for offline search.

Also includes planets (hardcoded in engine), constellations from skyculture,
comets from CometEls.txt, and minor planets from mpcorb.dat.
"""

import struct
import zlib
import json
import os
import re
import glob

SKYDATA = os.path.join(os.path.dirname(__file__), 'public', 'skydata')


def parse_eph_names(filepath):
    """Parse an EPH tile file and extract all object names."""
    with open(filepath, 'rb') as f:
        data = f.read()

    if data[:4] != b'EPHE':
        return []
    version = struct.unpack_from('<i', data, 4)[0]
    if version != 2:
        return []

    names = []
    pos = 8
    while pos < len(data):
        chunk_type = data[pos:pos+4].decode('ascii', errors='replace')
        chunk_size = struct.unpack_from('<i', data, pos+4)[0]
        chunk_data = data[pos+8:pos+8+chunk_size]

        if chunk_type in ('STAR', 'GAIA', 'DSO '):
            names.extend(parse_tile_chunk(chunk_data, chunk_type))

        pos += chunk_size + 12  # type(4) + size(4) + data + crc(4)

    return names


def parse_tile_chunk(data, chunk_type):
    """Parse a STAR/GAIA/DSO tile chunk to extract names."""
    results = []
    ofs = 0

    if len(data) < 28:
        return results

    # Tile header: version(4) + nuniq(8)
    tile_version = struct.unpack_from('<i', data, ofs)[0]
    ofs += 12

    if ofs + 16 > len(data):
        return results

    # Table header
    flags = struct.unpack_from('<i', data, ofs)[0]
    row_size = struct.unpack_from('<i', data, ofs+4)[0]
    n_col = struct.unpack_from('<i', data, ofs+8)[0]
    n_row = struct.unpack_from('<i', data, ofs+12)[0]

    # Parse column definitions
    columns = []
    col_ofs = ofs + 16
    ids_col = None
    hip_col = None
    vmag_col = None
    names_col = None  # for DSO

    for i in range(n_col):
        col_name = data[col_ofs:col_ofs+4].rstrip(b'\x00').decode('ascii', errors='replace')
        col_type = data[col_ofs+4:col_ofs+8].rstrip(b'\x00').decode('ascii', errors='replace')
        col_unit = struct.unpack_from('<i', data, col_ofs+8)[0]
        col_start = struct.unpack_from('<i', data, col_ofs+12)[0]
        col_size = struct.unpack_from('<i', data, col_ofs+16)[0]
        columns.append({
            'name': col_name, 'type': col_type, 'unit': col_unit,
            'start': col_start, 'size': col_size
        })
        if col_name == 'ids':
            ids_col = columns[-1]
        if col_name == 'hip':
            hip_col = columns[-1]
        if col_name == 'vmag':
            vmag_col = columns[-1]
        col_ofs += 20

    ofs = ofs + 16 + n_col * 20

    # Compressed data block
    uncomp_size = struct.unpack_from('<i', data, ofs)[0]
    comp_size = struct.unpack_from('<i', data, ofs+4)[0]
    comp_data = data[ofs+8:ofs+8+comp_size]

    try:
        table_data = zlib.decompress(comp_data)
    except zlib.error:
        return results

    # Unshuffle if needed
    if flags & 1:
        table_data = unshuffle(table_data, row_size, n_row)

    for i in range(n_row):
        row_start = i * row_size
        entry = {'module': 'stars' if chunk_type in ('STAR', 'GAIA') else 'dso'}

        # Extract ids
        if ids_col:
            raw = table_data[row_start + ids_col['start']:
                             row_start + ids_col['start'] + ids_col['size']]
            ids_str = raw.split(b'\x00')[0].decode('utf-8', errors='replace')
            if ids_str:
                entry['names'] = [n.strip() for n in ids_str.split('|') if n.strip()]

        # Extract HIP number as fallback
        if hip_col and not entry.get('names'):
            hip = struct.unpack_from('<i', table_data,
                                     row_start + hip_col['start'])[0]
            if hip > 0:
                entry['names'] = [f'HIP {hip}']

        # Extract vmag
        if vmag_col:
            vmag = struct.unpack_from('<f', table_data,
                                      row_start + vmag_col['start'])[0]
            import math
            if not math.isnan(vmag):
                entry['vmag'] = round(vmag, 2)

        if entry.get('names'):
            results.append(entry)

    return results


def unshuffle(data, row_size, n_row):
    """Reverse the byte-shuffle compression optimization."""
    data = bytearray(data)
    buf = bytearray(len(data))
    total = row_size * n_row
    for j in range(row_size):
        for i in range(n_row):
            if j * n_row + i < total and i * row_size + j < total:
                buf[i * row_size + j] = data[j * n_row + i]
    return bytes(buf)


def get_planets():
    """Hardcoded planet names (always available in engine)."""
    return [
        {'module': 'planets', 'names': ['NAME Sun', 'Sun']},
        {'module': 'planets', 'names': ['NAME Moon', 'Moon']},
        {'module': 'planets', 'names': ['NAME Mercury', 'Mercury']},
        {'module': 'planets', 'names': ['NAME Venus', 'Venus']},
        {'module': 'planets', 'names': ['NAME Mars', 'Mars']},
        {'module': 'planets', 'names': ['NAME Jupiter', 'Jupiter']},
        {'module': 'planets', 'names': ['NAME Saturn', 'Saturn']},
        {'module': 'planets', 'names': ['NAME Uranus', 'Uranus']},
        {'module': 'planets', 'names': ['NAME Neptune', 'Neptune']},
        {'module': 'planets', 'names': ['NAME Pluto', 'Pluto']},
    ]


def get_constellations():
    """Extract constellation names from skyculture data."""
    results = []
    index_path = os.path.join(SKYDATA, 'skycultures', 'western', 'index.json')
    if not os.path.exists(index_path):
        return results
    with open(index_path, encoding='utf-8') as f:
        data = json.load(f)
    for c in data.get('constellations', []):
        cid = c.get('id', '')
        # e.g. "CON western Aql" -> "Aql"
        abbr = cid.split()[-1] if cid else ''
        common = c.get('common_name', {}).get('english', '')
        iau = c.get('iau', '')
        names = []
        if common:
            names.append(f'NAME {common}')
        if iau:
            names.append(iau)
        if abbr:
            names.append(abbr)
        if names:
            results.append({'module': 'constellations', 'names': names})
    return results


def get_comets():
    """Extract comet names from CometEls.txt (MPC one-line format)."""
    results = []
    path = os.path.join(SKYDATA, 'CometEls.txt')
    if not os.path.exists(path):
        return results
    with open(path, errors='replace') as f:
        for line in f:
            line = line.rstrip()
            if len(line) < 103:
                continue
            # Comet name is in columns 102-158
            name = ' '.join(line[102:].split())
            if name:
                results.append({'module': 'comets', 'names': [f'NAME {name}', name]})
    return results


def get_minor_planets():
    """Extract minor planet names from mpcorb.dat (MPC format)."""
    results = []
    path = os.path.join(SKYDATA, 'mpcorb.dat')
    if not os.path.exists(path):
        return results
    header_done = False
    with open(path, errors='replace') as f:
        for line in f:
            line = line.rstrip()
            if not header_done:
                if line.startswith('-----'):
                    header_done = True
                continue
            if len(line) < 20:
                continue
            # Packed designation in first 7 chars, name in 166-194
            desig = line[0:7].strip()
            name = line[166:194].strip() if len(line) >= 194 else ''
            names = []
            if name:
                names.append(f'MPC {name}')
                names.append(name)
            if desig:
                names.append(desig)
            if names:
                results.append({'module': 'minor_planets', 'names': names})
    return results


def main():
    all_names = []

    # Stars from eph tiles
    star_files = glob.glob(os.path.join(SKYDATA, 'stars', '**', '*.eph'), recursive=True)
    for f in sorted(star_files):
        all_names.extend(parse_eph_names(f))

    # DSO from eph tiles
    dso_files = glob.glob(os.path.join(SKYDATA, 'dso', '**', '*.eph'), recursive=True)
    for f in sorted(dso_files):
        all_names.extend(parse_eph_names(f))

    # Planets
    all_names.extend(get_planets())

    # Constellations
    all_names.extend(get_constellations())

    # Comets
    all_names.extend(get_comets())

    # Minor planets
    all_names.extend(get_minor_planets())

    # Summary
    by_module = {}
    for entry in all_names:
        mod = entry['module']
        by_module.setdefault(mod, []).append(entry)

    print(f'Total objects: {len(all_names)}')
    for mod, entries in sorted(by_module.items()):
        print(f'  {mod}: {len(entries)}')

    # Write the index before starting the dev server or building the app.
    out_path = os.path.join(os.path.dirname(__file__), 'public', 'stellarium-names.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(all_names, f, ensure_ascii=False, indent=1)
    print(f'Written to {out_path}')


if __name__ == '__main__':
    main()
