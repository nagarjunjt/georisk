"""Application configuration and constants for GeoRisk."""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "georisk.db"

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000

RISK_COLORS = {
    "Very Low": "#15803d",
    "Low": "#84cc16",
    "Moderate": "#eab308",
    "High": "#f97316",
    "Very High": "#dc2626",
}

DEFAULT_WEIGHTS = {
    "slope": 0.30,
    "rainfall": 0.20,
    "lulc": 0.15,
    "geology": 0.15,
    "soil": 0.10,
    "drainage": 0.10,
}

DEFAULT_THRESHOLDS = {
    "rainMm": 65.0,
    "riskScore": 0.70,
}

FACTOR_KEYS = ["slope", "rainfall", "lulc", "geology", "soil", "drainage"]

MONSOON_DEMO_RAIN = {
    "current24h": 86.0,
    "soilMoisturePct": 44.5,
    "tempC": 20.4,
    "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
    "dailyValues": [42.5, 64.2, 78.4, 86.0, 94.0, 71.5, 53.0],
}
