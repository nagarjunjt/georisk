"""Built-in Indian landslide-prone study area presets and geometry helpers."""

import math


def make_polygon_geojson(lat_lng_ring):
    """Build a closed GeoJSON Polygon from [lat, lng] ring coordinates."""
    coords = [[float(p[1]), float(p[0])] for p in lat_lng_ring]
    if coords and (coords[0][0] != coords[-1][0] or coords[0][1] != coords[-1][1]):
        coords.append(list(coords[0]))
    return {"type": "Polygon", "coordinates": [coords]}


def create_circle_geojson(lat, lng, radius_km, sides=32):
    """Generate a geodesic circular GeoJSON Polygon around (lat, lng)."""
    coords = []
    lat_rad = math.radians(lat)
    d_lat = radius_km / 110.574
    cos_lat = max(0.05, math.cos(lat_rad))
    d_lng = radius_km / (111.320 * cos_lat)
    for i in range(sides + 1):
        angle = (i / sides) * 2.0 * math.pi
        coords.append([
            round(lng + d_lng * math.cos(angle), 5),
            round(lat + d_lat * math.sin(angle), 5),
        ])
    return {"type": "Polygon", "coordinates": [coords]}


STUDY_AREA_PRESETS = [
    {
        "id": "kodagu",
        "name": "Kodagu, Karnataka",
        "shortLabel": "Kodagu (Default)",
        "region": "Western Ghats, Karnataka",
        "center": [12.355, 75.735],
        "baseElev": 960,
        "reliefScale": 820,
        "geojson": make_polygon_geojson([
            [12.742, 75.650], [12.710, 75.810], [12.635, 75.945], [12.505, 76.005],
            [12.365, 75.990], [12.230, 76.015], [12.065, 75.955], [11.965, 75.855],
            [12.005, 75.710], [12.115, 75.595], [12.245, 75.465], [12.385, 75.405],
            [12.535, 75.475], [12.665, 75.545],
        ]),
        "hotspots": [
            {"name": "Hattihole Valley Slide", "region": "Somwarpet", "date": "2018-08-15", "lat": 12.5344, "lng": 75.7590, "slope": 36, "rain": 176, "severity": "Very High"},
            {"name": "Makkanduru Main Escarpment", "region": "Madikeri", "date": "2018-08-16", "lat": 12.4882, "lng": 75.7254, "slope": 38, "rain": 192, "severity": "Very High"},
            {"name": "Jodupala NH-275 Debris Flow", "region": "Madikeri", "date": "2018-08-17", "lat": 12.4436, "lng": 75.6225, "slope": 36, "rain": 210, "severity": "Very High"},
            {"name": "Madenadu Ghat Cut-Slope", "region": "Madikeri", "date": "2018-08-17", "lat": 12.4495, "lng": 75.6710, "slope": 33, "rain": 168, "severity": "Very High"},
            {"name": "Kaloor Steep Coffee Slope", "region": "Madikeri", "date": "2018-08-16", "lat": 12.4675, "lng": 75.6890, "slope": 34, "rain": 158, "severity": "High"},
            {"name": "Mukkodlu Estate Escarpment", "region": "Madikeri", "date": "2018-08-16", "lat": 12.5210, "lng": 75.7142, "slope": 41, "rain": 185, "severity": "Very High"},
            {"name": "Talacauvery Brahmagiri Hill", "region": "Madikeri", "date": "2020-08-06", "lat": 12.3854, "lng": 75.4908, "slope": 42, "rain": 245, "severity": "Very High"},
            {"name": "Galibeedu Upper Ridge", "region": "Madikeri", "date": "2018-08-17", "lat": 12.4795, "lng": 75.6620, "slope": 34, "rain": 164, "severity": "High"},
            {"name": "Tora Village Hillslide", "region": "Virajpet", "date": "2019-08-09", "lat": 12.1645, "lng": 75.7720, "slope": 34, "rain": 188, "severity": "Very High"},
            {"name": "Sampaje Ghat Km-14", "region": "Madikeri", "date": "2022-07-12", "lat": 12.4680, "lng": 75.5655, "slope": 37, "rain": 132, "severity": "High"},
            {"name": "Bhagamandala Triveni Road", "region": "Madikeri", "date": "2020-08-07", "lat": 12.3885, "lng": 75.5315, "slope": 28, "rain": 215, "severity": "High"},
            {"name": "Makutta Ghat Hairpin-3", "region": "Virajpet", "date": "2022-07-18", "lat": 12.0840, "lng": 75.7245, "slope": 35, "rain": 144, "severity": "High"},
        ],
    },
    {
        "id": "wayanad",
        "name": "Wayanad, Kerala",
        "shortLabel": "Wayanad",
        "region": "Western Ghats, Kerala",
        "center": [11.685, 76.132],
        "baseElev": 880,
        "reliefScale": 940,
        "geojson": make_polygon_geojson([
            [11.965, 75.950], [11.945, 76.220], [11.795, 76.425], [11.565, 76.410],
            [11.455, 76.180], [11.475, 75.960], [11.625, 75.815], [11.815, 75.825],
        ]),
        "hotspots": [
            {"name": "Mundakkai – Chooralmala Runout", "region": "Vythiri", "date": "2024-07-30", "lat": 11.4845, "lng": 76.1618, "slope": 41, "rain": 372, "severity": "Very High"},
            {"name": "Puthumala Escarpment Failure", "region": "Meppadi", "date": "2019-08-08", "lat": 11.5038, "lng": 76.1432, "slope": 39, "rain": 285, "severity": "Very High"},
            {"name": "Kurichermala Tea Slope", "region": "Vythiri", "date": "2018-08-14", "lat": 11.5880, "lng": 75.9840, "slope": 35, "rain": 218, "severity": "High"},
            {"name": "Thamarassery Ghat Pass", "region": "Lakkidi", "date": "2022-08-02", "lat": 11.5125, "lng": 76.0215, "slope": 37, "rain": 196, "severity": "High"},
            {"name": "Banasura Hill Footslope", "region": "Padinharethara", "date": "2019-08-09", "lat": 11.6940, "lng": 75.9080, "slope": 33, "rain": 204, "severity": "High"},
        ],
    },
    {
        "id": "chikkamagaluru",
        "name": "Chikkamagaluru, Karnataka",
        "shortLabel": "Chikkamagaluru",
        "region": "Malnad / Western Ghats",
        "center": [13.316, 75.772],
        "baseElev": 1040,
        "reliefScale": 920,
        "geojson": make_polygon_geojson([
            [13.780, 75.420], [13.760, 75.980], [13.520, 76.280], [13.150, 76.220],
            [12.940, 75.860], [12.990, 75.420], [13.240, 75.150], [13.560, 75.200],
        ]),
        "hotspots": [
            {"name": "Charmadi Ghat Km-82", "region": "Mudigere", "date": "2019-08-09", "lat": 13.0815, "lng": 75.4580, "slope": 40, "rain": 235, "severity": "Very High"},
            {"name": "Durgadahalli – Balehole", "region": "Kalasa", "date": "2019-08-10", "lat": 13.2240, "lng": 75.3620, "slope": 36, "rain": 212, "severity": "Very High"},
            {"name": "Mullayanagiri Approach Road", "region": "Chikkamagaluru", "date": "2022-07-19", "lat": 13.3905, "lng": 75.7210, "slope": 37, "rain": 165, "severity": "High"},
            {"name": "Kudremukh – Sringeri Cut", "region": "Sringeri", "date": "2023-07-24", "lat": 13.2485, "lng": 75.2520, "slope": 35, "rain": 198, "severity": "High"},
        ],
    },
    {
        "id": "shivamogga",
        "name": "Shivamogga, Karnataka",
        "shortLabel": "Shivamogga",
        "region": "Malnad / Sahyadri",
        "center": [13.929, 75.568],
        "baseElev": 680,
        "reliefScale": 680,
        "geojson": make_polygon_geojson([
            [14.520, 74.920], [14.540, 75.640], [14.180, 75.950], [13.680, 75.880],
            [13.480, 75.320], [13.540, 74.960], [13.960, 74.740], [14.320, 74.760],
        ]),
        "hotspots": [
            {"name": "Agumbe Ghat Sunset Hairpin", "region": "Thirthahalli", "date": "2022-07-14", "lat": 13.5025, "lng": 75.0880, "slope": 38, "rain": 264, "severity": "Very High"},
            {"name": "Hulikal Ghat Cut-Slope", "region": "Hosanagara", "date": "2023-07-22", "lat": 13.7120, "lng": 75.0040, "slope": 36, "rain": 242, "severity": "Very High"},
            {"name": "Jog Falls – Kargal Ghat", "region": "Sagara", "date": "2021-07-25", "lat": 14.2290, "lng": 74.8125, "slope": 35, "rain": 195, "severity": "High"},
        ],
    },
    {
        "id": "idukki",
        "name": "Idukki, Kerala",
        "shortLabel": "Idukki / Munnar",
        "region": "High Range, Kerala",
        "center": [9.918, 77.102],
        "baseElev": 1180,
        "reliefScale": 1280,
        "geojson": make_polygon_geojson([
            [10.350, 76.820], [10.320, 77.310], [9.950, 77.380], [9.520, 77.260],
            [9.380, 76.960], [9.640, 76.680], [10.040, 76.640],
        ]),
        "hotspots": [
            {"name": "Pettimudi Debris Flow (Munnar)", "region": "Devikulam", "date": "2020-08-06", "lat": 10.1680, "lng": 77.0185, "slope": 42, "rain": 310, "severity": "Very High"},
            {"name": "Adimali – Munnar NH-85", "region": "Devikulam", "date": "2018-08-15", "lat": 10.0215, "lng": 76.9640, "slope": 37, "rain": 224, "severity": "Very High"},
            {"name": "Kootickal – Kokkayar Belt", "region": "Peermade", "date": "2021-10-16", "lat": 9.5960, "lng": 76.8980, "slope": 34, "rain": 248, "severity": "Very High"},
            {"name": "Cheruthoni Dam Slope", "region": "Idukki", "date": "2018-08-16", "lat": 9.8495, "lng": 76.9715, "slope": 33, "rain": 192, "severity": "High"},
        ],
    },
    {
        "id": "nilgiris",
        "name": "Nilgiris, Tamil Nadu",
        "shortLabel": "Nilgiris / Ooty",
        "region": "Nilgiri Biosphere, TN",
        "center": [11.410, 76.695],
        "baseElev": 1620,
        "reliefScale": 1150,
        "geojson": make_polygon_geojson([
            [11.710, 76.380], [11.680, 76.880], [11.420, 77.010], [11.200, 76.880],
            [11.180, 76.480], [11.380, 76.220], [11.600, 76.240],
        ]),
        "hotspots": [
            {"name": "Coonoor – Burliar Ghat NH-181", "region": "Coonoor", "date": "2023-12-05", "lat": 11.3420, "lng": 76.8285, "slope": 40, "rain": 185, "severity": "Very High"},
            {"name": "Avalanche – Upper Bhavani", "region": "Udhagamandalam", "date": "2019-08-08", "lat": 11.2990, "lng": 76.5880, "slope": 36, "rain": 340, "severity": "Very High"},
            {"name": "Kotagiri – Mettupalayam Road", "region": "Kotagiri", "date": "2022-11-12", "lat": 11.4185, "lng": 76.8650, "slope": 35, "rain": 156, "severity": "High"},
        ],
    },
    {
        "id": "gaganbawada",
        "name": "Gaganbawada, Maharashtra",
        "shortLabel": "Gaganbawada",
        "region": "Sahyadri Escarpment, MH",
        "center": [16.544, 73.832],
        "baseElev": 610,
        "reliefScale": 740,
        "geojson": create_circle_geojson(16.544, 73.832, 18, 28),
        "hotspots": [
            {"name": "Karul Ghat Escarpment", "region": "Gaganbawada", "date": "2023-07-20", "lat": 16.5350, "lng": 73.8110, "slope": 42, "rain": 265, "severity": "Very High"},
            {"name": "Bhuibawada Ghat Hairpin", "region": "Gaganbawada", "date": "2021-07-22", "lat": 16.5640, "lng": 73.7980, "slope": 38, "rain": 230, "severity": "High"},
        ],
    },
    {
        "id": "joshimath",
        "name": "Joshimath, Uttarakhand",
        "shortLabel": "Joshimath",
        "region": "Garhwal Himalayas, UK",
        "center": [30.556, 79.564],
        "baseElev": 1920,
        "reliefScale": 1650,
        "geojson": create_circle_geojson(30.556, 79.564, 14, 28),
        "hotspots": [
            {"name": "Marwari Subsidence & Toe Slip", "region": "Joshimath", "date": "2023-01-05", "lat": 30.5625, "lng": 79.5565, "slope": 39, "rain": 145, "severity": "Very High"},
            {"name": "Singhdhar – Gandhinagar Zone", "region": "Joshimath", "date": "2023-01-08", "lat": 30.5540, "lng": 79.5655, "slope": 35, "rain": 132, "severity": "Very High"},
            {"name": "Helang – NH-7 Cut-Slope", "region": "Chamoli", "date": "2023-07-15", "lat": 30.5215, "lng": 79.5145, "slope": 43, "rain": 168, "severity": "Very High"},
        ],
    },
]

PRESET_BY_ID = {p["id"]: p for p in STUDY_AREA_PRESETS}
