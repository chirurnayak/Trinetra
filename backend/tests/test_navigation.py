"""Tests for GPS Navigation search and turn-by-turn routing endpoints."""

from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app


def test_navigation_search_osm_fallback() -> None:
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = [
        {
            "place_id": 501,
            "name": "Mangalore Central Railway Station",
            "display_name": "Mangalore Central Railway Station, Hampankatta, Mangalore",
            "lat": "12.8634",
            "lon": "74.8423",
        }
    ]
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_client.__aenter__.return_value = mock_client

    with patch("app.services.navigation_service.httpx.AsyncClient", return_value=mock_client):
        client = TestClient(app)
        resp = client.get("/api/v1/navigation/search?query=central&category=railway_station")
        assert resp.status_code == 200
        data = resp.json()
        assert data["provider"] == "openstreetmap"
        assert len(data["destinations"]) == 1
        assert data["destinations"][0]["name"] == "Mangalore Central Railway Station"


def test_navigation_route_warns_ordinary_gps_not_verified_accessible() -> None:
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "routes": [
            {
                "distance": 450,
                "duration": 330,
                "legs": [
                    {
                        "steps": [
                            {
                                "distance": 450,
                                "duration": 330,
                                "name": "MG Road",
                                "maneuver": {
                                    "type": "turn",
                                    "modifier": "right",
                                    "location": [74.856, 12.914],
                                },
                            }
                        ]
                    }
                ],
            }
        ]
    }
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_client.__aenter__.return_value = mock_client

    with patch("app.services.navigation_service.httpx.AsyncClient", return_value=mock_client):
        client = TestClient(app)
        resp = client.get(
            "/api/v1/navigation/route?origin_lat=12.91&origin_lng=74.85&dest_lat=12.914&dest_lng=74.856&destination_name=Hospital"
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["accessible_pedestrian_verified"] is False
        assert "obstacle-free" in data["safety_notice"].lower()
        assert len(data["steps"]) == 1
