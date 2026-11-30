# Terrain Analysis Studio

GEOG 328 teaching activities at [twin22jw.github.io/terrain-analysis-studio](https://twin22jw.github.io/terrain-analysis-studio/).

- **Raster vs. TIN:** Rotate synchronized 3D DEM-grid, TIN-wireframe, and TIN-surface views of an invented mountain landscape. Adjust TIN vertex count and compare uniform with terrain-adaptive vertex placement. The surface is illustrative, not surveyed terrain or LiDAR data.
- **UVic DTM & DSM:** Locate the 900 m × 900 m campus-area crop and Cornett Building on OpenStreetMap or Esri World Imagery, then explore synchronized 3D samples of actual ground-classified and first-return LiDAR points. The Cornett button matches the map location to both point clouds. Zoom and pan the 3D views, select a location to compare heights, or toggle to simplified 5 m DTM and DSM point surfaces. The DSM can filter approximate near-ground, mapped roof, and other elevated returns. This is a classroom subset, not an official terrain product.
- **Real-world examples:** Groups compare raster and TIN and share published DTM, DSM, and CHM examples with source links, representative images where available, and data or sensor information. The instructor view updates while groups work.

The classroom API is hosted separately. The `GEOG328_instructor` group name opens the instructor overview and is not an authentication secret.

## UVic LiDAR source and method

The point-cloud source is the 2019 NDMP Vancouver Island tile `bc_092b044_3_2_4_xyes_8_utm10_2019.laz`, discovered through the [LidarBC Open LiDAR Data Index](https://www.arcgis.com/home/item.html?id=5f6a1f31212a4cb2826743d2e52ef02a) and [downloaded from BC's public object store](https://nrs.objectstore.gov.bc.ca/gdwuts/092/092b/2019/pointcloud/bc_092b044_3_2_4_xyes_8_utm10_2019.laz). It is released under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Coordinates are NAD83(CSRS) UTM zone 10N and elevations use CGVD2013.

`build-uvic-cloud.py` samples raw class-2 ground returns and class-1-or-2 first returns, excluding class-7 noise. It also bins returns into 5 m cells: mean ground height for the classroom DTM display and maximum first-return height for the classroom DSM display. Cells with no ground return use the nearest observed ground-cell height. The derived surfaces and sampled point clouds are published as `uvic-cloud.json`; the original 202 MB LAZ tile is not bundled with the website. Heights are scaled fourfold in the 3D visualization to make vegetation and buildings visible.

The source tile does **not** classify building and vegetation points separately; its classes are 1 (unclassified), 2 (ground), and 7 (noise). The colour filters on the right are estimates: a DSM return less than 1.5 m above the classroom DTM is labelled near-ground; higher returns inside OpenStreetMap building footprints are labelled mapped building roofs; other higher returns are labelled likely vegetation/other. Building footprints come from the OpenStreetMap map API via `build-uvic-buildings.py` and are stored in `uvic-buildings.geojson` (© OpenStreetMap contributors, ODbL). They may represent a different date from the 2019 LiDAR. Cornett is an OSM multipolygon relation with an inner courtyard, which is why a single map-centre coordinate can fall between its roof sections.
