"""Build the on-demand Iran street atlas from a Geofabrik OSM PBF using pyosmium."""

import argparse
import base64
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

import osmium

# The overview map uses east = (longitude - 54) * .106 and south = (32 - latitude) / 8.
UNIT = 100_000
CELL = 5_000
ORIGIN = -150_000
LAYERS = ("major", "secondary", "local", "waterways", "green", "water", "labels")
MAJOR = {"motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link"}
SECONDARY = {"secondary", "tertiary", "secondary_link", "tertiary_link"}
LOCAL = {"residential", "living_street", "unclassified", "pedestrian"}
PLACES = {"city": 0, "town": 1, "suburb": 2, "quarter": 2, "neighbourhood": 3, "village": 3}


def project(lon, lat):
    return round((lon - 54) * .106 * UNIT), round((32 - lat) / 8 * UNIT)


def cell(value):
    return (value - ORIGIN) // CELL


def encode(points):
    result = []
    x = y = 0
    for px, py in points:
        result.extend((px - x, py - y))
        x, y = px, py
    return result


def pack_polyline(points):
    """Split at grid crossings so adjacent tiles contain no overlapping road pieces."""
    tile = None
    line = []
    for (x, y), (px, py) in zip(points, points[1:]):
        if (x, y) == (px, py):
            continue
        crossings = {0, 1}
        for start, end in ((x, px), (y, py)):
            low, high = sorted((start, end))
            for n in range(cell(low) + 1, cell(high) + 1):
                crossings.add((ORIGIN + n * CELL - start) / (end - start))
        stops = sorted(crossings)
        for start, end in zip(stops, stops[1:]):
            middle = (start + end) / 2
            key = cell(x + middle * (px - x)), cell(y + middle * (py - y))
            key = tuple(map(int, key))
            a = round(x + start * (px - x)), round(y + start * (py - y))
            b = round(x + end * (px - x)), round(y + end * (py - y))
            if a == b:
                continue
            if tile == key:
                if line[-1] != a:
                    yield tile, encode(line)
                    line = [a]
                line.append(b)
            else:
                if line:
                    yield tile, encode(line)
                line = [a, b]
                tile = key
    if line:
        yield tile, encode(line)


class StreetAtlas(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.tiles = defaultdict(lambda: {layer: [] for layer in LAYERS})
        self.places = []

    def node(self, node):
        rank = PLACES.get(node.tags.get("place"))
        if rank is None or not node.location.valid():
            return
        fa = node.tags.get("name:fa") or node.tags.get("name")
        en = node.tags.get("name:en") or node.tags.get("name:latin") or fa
        if not (fa and en):
            return
        x, z = project(node.location.lon, node.location.lat)
        point = [fa, en, x, z, rank]
        self.tiles[(cell(x), cell(z))]["labels"].append(point)
        if rank < 2:
            self.places.append(point)

    def way(self, way):
        tags = way.tags
        highway = tags.get("highway")
        closed = way.is_closed() and len(way.nodes) >= 4
        if highway in MAJOR:
            layer = "major"
        elif highway in SECONDARY:
            layer = "secondary"
        elif highway in LOCAL and tags.get("area") != "yes":
            layer = "local"
        elif tags.get("waterway") in {"river", "canal", "stream"}:
            layer = "waterways"
        elif closed and (tags.get("natural") == "water" or tags.get("waterway") == "riverbank"):
            layer = "water"
        elif closed and (tags.get("leisure") in {"park", "garden", "nature_reserve"}
                         or tags.get("natural") == "wood" or tags.get("landuse") in {"forest", "recreation_ground"}):
            layer = "green"
        else:
            return

        points = [project(node.lon, node.lat) for node in way.nodes if node.location.valid()]
        if len(points) < 2:
            return
        if layer in {"water", "green"}:
            if len(points) < 4 or points[0] != points[-1]:
                return
            x, z = zip(*points)
            if (max(x) - min(x)) * (max(z) - min(z)) < 45:
                return
            path = encode(points)
            for column in range(cell(min(x)), cell(max(x)) + 1):
                for row in range(cell(min(z)), cell(max(z)) + 1):
                    self.tiles[(column, row)][layer].append(path)
        else:
            for tile, path in pack_polyline(points):
                self.tiles[tile][layer].append(path)


def tile_record(x, z):
    if not in_map_grid(x, z):
        raise ValueError(f"Street tile outside the atlas: {x}, {z}")
    return 5000 + x * 64 + z


def in_map_grid(x, z):
    return 0 <= x < 64 and 0 <= z < 64


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def write_atlas(output, index, compressed_tiles):
    # The existing authenticated, versioned atlas endpoint can serve the extra records.
    # Store pre-compressed geometry to avoid recompressing it for each new browser.
    temporary = output.with_suffix(".tmp")
    with ZipFile(output) as current, ZipFile(temporary, "w") as atlas:
        for info in current.infolist():
            record = info.filename.removesuffix(".json")
            if record == "index" or (record.isdecimal() and int(record) < 4999):
                atlas.writestr(info, current.read(info))
        atlas.writestr("4999.json", compact(index))
        for x, z, compressed in compressed_tiles:
            atlas.writestr(f"{tile_record(x, z)}.json", b'"' + base64.b64encode(compressed) + b'"')
    with ZipFile(temporary) as atlas:
        if atlas.testzip():
            raise ValueError("Invalid generated atlas")
    temporary.replace(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("output", type=Path, help="Existing iran-counties.pack to update")
    args = parser.parse_args()
    layer = StreetAtlas()
    layer.apply_file(str(args.pbf), locations=True, idx="sparse_mem_array")
    print(f"Processed {len(layer.tiles)} tiles and {len(layer.places)} cities and towns", flush=True)
    tiles_in_map = [(x, z) for x, z in sorted(layer.tiles) if in_map_grid(x, z)]
    index = {
        "source": args.pbf.name,
        "places": sorted((p for p in layer.places if in_map_grid(cell(p[2]), cell(p[3]))),
                         key=lambda p: (p[4], p[0], p[2], p[3])),
        "cells": [f"{x}-{z}" for x, z in tiles_in_map],
    }
    tiles = ((x, z, gzip.compress(compact(layer.tiles[x, z]), compresslevel=5, mtime=0))
             for x, z in tiles_in_map)
    write_atlas(args.output, index, tiles)


if __name__ == "__main__":
    main()
