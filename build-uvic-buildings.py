"""Fetch OSM building footprints for the UVic LiDAR teaching crop.

This is a separate, current map layer, not a classification in the 2019 LAZ.
Run: python build-uvic-buildings.py
"""
import json
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

BBOX = (48.46290, -123.31586, 48.47104, -123.30368)
url = ('https://api.openstreetmap.org/api/0.6/map?bbox='
       f'{BBOX[1]},{BBOX[0]},{BBOX[3]},{BBOX[2]}')
request = urllib.request.Request(url, headers={
    'User-Agent': 'TerrainAnalysisStudio/1.0 (GEOG 328 teaching)'})
with urllib.request.urlopen(request, timeout=45) as response:
    source = ET.parse(response).getroot()

nodes = {node.attrib['id']: [float(node.attrib['lon']), float(node.attrib['lat'])]
         for node in source.findall('node')}
ways = {way.attrib['id']: way for way in source.findall('way')}

def tags_for(element):
    return {tag.attrib['k']: tag.attrib['v'] for tag in element.findall('tag')}

def ring_for(way):
    return [nodes[nd.attrib['ref']] for nd in way.findall('nd')
            if nd.attrib['ref'] in nodes]

features = []
for element in ways.values():
    tags = tags_for(element)
    if 'building' not in tags:
        continue
    coords = ring_for(element)
    if len(coords) < 4 or coords[0] != coords[-1]:
        continue
    features.append({'type': 'Feature', 'properties': {
        'osm_id': element.attrib['id'], 'name': tags.get('name', '')
    }, 'geometry': {'type': 'Polygon', 'coordinates': [coords]}})

for element in source.findall('relation'):
    tags = tags_for(element)
    if tags.get('type') != 'multipolygon' or 'building' not in tags:
        continue
    outers, inners = [], []
    for member in element.findall('member'):
        if member.attrib.get('type') != 'way':
            continue
        way = ways.get(member.attrib['ref'])
        if way is None:
            continue
        ring = ring_for(way)
        if len(ring) < 4 or ring[0] != ring[-1]:
            continue
        (inners if member.attrib.get('role') == 'inner' else outers).append(ring)
    for outer in outers:
        features.append({'type': 'Feature', 'properties': {
            'osm_id': element.attrib['id'], 'name': tags.get('name', '')
        }, 'geometry': {'type': 'Polygon', 'coordinates': [outer, *inners]}})

output = Path(__file__).with_name('uvic-buildings.geojson')
output.write_text(json.dumps({'type': 'FeatureCollection', 'features': features},
                             separators=(',', ':')), encoding='utf-8')
print(json.dumps({'features': len(features), 'bytes': output.stat().st_size,
                  'cornett': [(f['properties']['osm_id'], f['properties']['name'])
                              for f in features if 'cornett' in f['properties']['name'].lower()]}))
