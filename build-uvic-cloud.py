"""Create a small teaching sample from the LidarBC 2019 UVic LAZ tile.

Run with laspy[lazrs], numpy, scipy installed:
    python build-uvic-cloud.py path/to/bc_092b044_3_2_4_xyes_8_utm10_2019.laz
The source file is not included in the website; its official URL is in README.md.
"""
import json
import sys
from pathlib import Path

import laspy
import numpy as np
from scipy.ndimage import distance_transform_edt

source = Path(sys.argv[1])
output = Path(__file__).with_name("uvic-cloud.json")
xmin, ymin, width, spacing = 476650, 5367800, 900, 5
size = width // spacing
ground_sum = np.zeros((size, size), dtype=np.float64)
ground_count = np.zeros((size, size), dtype=np.int32)
surface_max = np.full((size, size), -np.inf, dtype=np.float64)
class_counts = {}
in_crop = 0
rng = np.random.default_rng(328)
raw_ground, raw_first = [], []

with laspy.open(source) as reader:
    total = reader.header.point_count
    for chunk in reader.chunk_iterator(1_000_000):
        x, y, z = np.asarray(chunk.x), np.asarray(chunk.y), np.asarray(chunk.z)
        inside = ((x >= xmin) & (x < xmin + width) &
                  (y >= ymin) & (y < ymin + width))
        if not np.any(inside):
            continue
        x, y, z = x[inside], y[inside], z[inside]
        cls = np.asarray(chunk.classification)[inside]
        returns = np.asarray(chunk.return_number)[inside]
        in_crop += len(z)
        for value, count in zip(*np.unique(cls, return_counts=True)):
            key = str(int(value))
            class_counts[key] = class_counts.get(key, 0) + int(count)
        cx = np.floor((x - xmin) / spacing).astype(np.int32)
        cy = np.floor((y - ymin) / spacing).astype(np.int32)
        ground = cls == 2
        np.add.at(ground_sum, (cy[ground], cx[ground]), z[ground])
        np.add.at(ground_count, (cy[ground], cx[ground]), 1)
        top = ((cls == 1) | (cls == 2)) & (returns == 1)
        np.maximum.at(surface_max, (cy[top], cx[top]), z[top])
        for keep, target in [(ground & (rng.random(len(z)) < .008), raw_ground),
                             (top & (rng.random(len(z)) < .0025), raw_first)]:
            target.extend([
                [round(float(px - xmin), 1), round(float(py - ymin), 1), round(float(pz), 1)]
                for px, py, pz in zip(x[keep], y[keep], z[keep])
            ])

valid = ground_count > 0
if not np.any(valid):
    raise RuntimeError("No ground points in the selected campus crop")
dtm = np.divide(ground_sum, ground_count, out=np.zeros_like(ground_sum), where=valid)
nearest = distance_transform_edt(~valid, return_distances=False, return_indices=True)
dtm[~valid] = dtm[tuple(nearest[:, ~valid])]
surface_valid = np.isfinite(surface_max)
dsm = np.where(surface_valid, np.maximum(surface_max, dtm), dtm)

# Compact point triples in local metres. One point per 5 m cell centre.
points = lambda values: [
    [round((col + .5) * spacing, 1), round((row + .5) * spacing, 1), round(float(values[row, col]), 2)]
    for row in range(size) for col in range(size)
]
data = {
    "source": {
        "name": "bc_092b044_3_2_4_xyes_8_utm10_2019.laz",
        "url": "https://nrs.objectstore.gov.bc.ca/gdwuts/092/092b/2019/pointcloud/bc_092b044_3_2_4_xyes_8_utm10_2019.laz",
        "index": "https://www.arcgis.com/home/item.html?id=5f6a1f31212a4cb2826743d2e52ef02a",
        "year": 2019,
        "classification_counts_in_crop": class_counts,
        "point_count_source": total,
        "point_count_crop": in_crop,
        "crs": "NAD83(CSRS) / UTM zone 10N + CGVD2013 height",
    },
    "grid": {"xmin": xmin, "ymin": ymin, "width_metres": width,
             "spacing_metres": spacing, "size": size,
             "ground_cells_observed": int(valid.sum()),
             "surface_cells_observed": int(surface_valid.sum())},
    "dtm": points(dtm),
    "dsm": points(dsm),
    "raw_ground": raw_ground,
    "raw_first": raw_first,
}
output.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
print(json.dumps({"output": str(output), "bytes": output.stat().st_size,
                  "source_points": total, "crop_points": in_crop,
                  "class_counts": class_counts,
                  "ground_cells": int(valid.sum()),
                  "surface_cells": int(surface_valid.sum()),
                  "dtm_range": [float(dtm.min()), float(dtm.max())],
                  "dsm_range": [float(dsm.min()), float(dsm.max())]}, indent=2))
