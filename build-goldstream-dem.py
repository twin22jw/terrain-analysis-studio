"""Extract a 1.5 km Goldstream–Mount Finlayson teaching crop from LidarBC 2023 DEM.

Install rasterio and numpy, then run this file. The source GeoTIFF is streamed
with HTTP range requests; only the compact classroom crop is published.
"""
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

URL = "https://nrs.objectstore.gov.bc.ca/gdwuts/092/092b/2023/dem/bc_092b043_xli1m_utm10_20231117_20231126.tif"
BOUNDS = (459200, 5368900, 460700, 5370400)
SIZE = 151

with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
    with rasterio.open("/vsicurl/" + URL) as source:
        window = from_bounds(*BOUNDS, transform=source.transform).round_offsets().round_lengths()
        heights = source.read(1, window=window, out_shape=(SIZE, SIZE), resampling=Resampling.bilinear)
        if np.any(~np.isfinite(heights)) or np.any(heights == source.nodata):
            raise RuntimeError("The selected crop contains invalid elevation cells")
        result = {
            "source": "LidarBC 2023 LiDAR-derived bare-earth DEM, BCGS 092b043",
            "url": URL,
            "index": "https://www.arcgis.com/home/item.html?id=5f6a1f31212a4cb2826743d2e52ef02a",
            "sourceResolutionMetres": 1,
            "publishedSampleSpacingMetres": 10,
            "crs": str(source.crs),
            "verticalDatum": "CGVD2013",
            "bounds": {"xmin": BOUNDS[0], "ymin": BOUNDS[1], "xmax": BOUNDS[2], "ymax": BOUNDS[3]},
            "size": SIZE,
            "min": round(float(heights.min()), 1),
            "max": round(float(heights.max()), 1),
            "heights": np.round(heights, 1).tolist(),
        }

output = Path(__file__).with_name("goldstream-dem.json")
output.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
print(f"{output}: {output.stat().st_size} bytes; {result['min']}–{result['max']} m")
