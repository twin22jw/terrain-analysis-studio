"""Build a 1 m teaching DEM on Mount Tolmie's eastern slope from BC LiDAR.

Run with laspy[lazrs], numpy, and scipy installed:
  python build-mount-tolmie-dem.py path/to/bc_092b044_3_2_2_xyes_8_utm10_2019.laz
The original LAZ is intentionally not published with the site.
"""
import json
import gzip
import sys
from pathlib import Path

import laspy
import numpy as np
from scipy.interpolate import griddata

SOURCE = Path(sys.argv[1])
XMIN, YMIN, SIZE = 476000, 5366800, 500
grid_sum = np.zeros((SIZE, SIZE), dtype=np.float64)
grid_count = np.zeros((SIZE, SIZE), dtype=np.int32)
crop_points = ground_points = 0

with laspy.open(SOURCE) as reader:
    for chunk in reader.chunk_iterator(1_000_000):
        x, y, z = np.asarray(chunk.x), np.asarray(chunk.y), np.asarray(chunk.z)
        inside = (x >= XMIN) & (x < XMIN + SIZE) & (y >= YMIN) & (y < YMIN + SIZE)
        crop_points += int(inside.sum())
        ground = inside & (np.asarray(chunk.classification) == 2)
        ground_points += int(ground.sum())
        if not np.any(ground):
            continue
        col = np.floor(x[ground] - XMIN).astype(np.int32)
        row = np.floor(y[ground] - YMIN).astype(np.int32)
        np.add.at(grid_sum, (row, col), z[ground])
        np.add.at(grid_count, (row, col), 1)

observed = grid_count > 0
values = np.divide(grid_sum, grid_count, out=np.zeros_like(grid_sum), where=observed)
rows, cols = np.indices(values.shape)
points = np.column_stack((cols[observed], rows[observed]))
missing = np.column_stack((cols[~observed], rows[~observed]))
interpolated = griddata(points, values[observed], missing, method='linear')
outside = ~np.isfinite(interpolated)
if outside.any():
    interpolated[outside] = griddata(points, values[observed], missing[outside], method='nearest')
values[~observed] = interpolated

# Raster rows are north to south in the published file.
values = np.flipud(values)
observed = np.flipud(observed)
output = {
    "location": "Mount Tolmie eastern slope, Greater Victoria, BC",
    "source": "2019 NDMP Vancouver Island LidarBC classified point cloud",
    "source_url": "https://nrs.objectstore.gov.bc.ca/gdwuts/092/092b/2019/pointcloud/" + SOURCE.name,
    "crs": "NAD83(CSRS) / UTM zone 10N",
    "vertical_datum": "CGVD2013",
    "xmin": XMIN, "ymin": YMIN, "size": SIZE, "cell_size_metres": 1,
    "ground_points_in_crop": ground_points, "points_in_crop": crop_points,
    "observed_cells": int(observed.sum()),
    "elevation_metres": np.round(values, 2).ravel().tolist(),
    "observed_mask": np.packbits(observed.ravel()).tolist(),
}
path = Path(__file__).with_name('mount-tolmie-dem-1m.json.gz')
path.write_bytes(gzip.compress(json.dumps(output, separators=(',', ':')).encode('utf-8'), compresslevel=9, mtime=0))
print(json.dumps({"output": str(path), "bytes": path.stat().st_size,
                  "ground_points": ground_points, "observed_cells": int(observed.sum()),
                  "coverage": round(float(observed.mean()), 3),
                  "elevation_range": [round(float(values.min()), 2), round(float(values.max()), 2)]}))
