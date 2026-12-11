"""Navigation service using Google Maps APIs when configured, with OpenStreetMap/OSRM fallback."""

import html
import logging
import re
from typing import List, Optional
import httpx
from fastapi import HTTPException, status

from app.config import Settings
from app.models.navigation import (
    DestinationCategory,
    DestinationSearchResponse,
    NavigationDestination,
    RoutePlanResponse,
    RouteStep,
)

logger = logging.getLogger(__name__)


def _strip_html(raw: str) -> str:
    unescaped = html.unescape(raw)
    return re.sub(r"<[^>]+>", " ", unescaped).strip()


def _category_query(query: str, category: DestinationCategory) -> str:
    q = query.strip()
    if category == "hospital" and "hospital" not in q.lower():
        return f"hospital {q}".strip()
    if category == "railway_station" and "station" not in q.lower():
        return f"railway station {q}".strip()
    if category == "bus_station" and "bus" not in q.lower():
        return f"bus station {q}".strip()
    return q or category.replace("_", " ")


async def search_navigation_destinations(
    query: str,
    category: DestinationCategory,
    lat: Optional[float],
    lng: Optional[float],
    settings: Settings,
) -> DestinationSearchResponse:
    """Search destinations, hospitals, railway stations, or bus stations."""
    effective_query = _category_query(query, category)

    if settings.google_maps_configured:
        place_type_map = {
            "hospital": "hospital",
            "railway_station": "train_station",
            "bus_station": "bus_station",
            "general": "",
        }
        url = "https://maps.googleapis.com/maps/api/place/textsearch/json"
        params = {"query": effective_query, "key": settings.google_maps_api_key}
        if lat is not None and lng is not None:
            params["location"] = f"{lat},{lng}"
            params["radius"] = "8000"
        if place_type_map[category]:
            params["type"] = place_type_map[category]

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(url, params=params)
            if resp.status_code == 200:
                results = (resp.json() or {}).get("results") or []
                destinations: List[NavigationDestination] = []
                for item in results[:5]:
                    loc = (item.get("geometry") or {}).get("location") or {}
                    if "lat" not in loc or "lng" not in loc:
                        continue
                    destinations.append(
                        NavigationDestination(
                            id=str(item.get("place_id", "")),
                            name=str(item.get("name", "Destination")),
                            address=str(item.get("formatted_address") or item.get("vicinity") or ""),
                            latitude=float(loc["lat"]),
                            longitude=float(loc["lng"]),
                            category=category,
                        )
                    )
                if destinations:
                    names = ", ".join(f"{idx + 1}: {d.name}" for idx, d in enumerate(destinations[:3]))
                    return DestinationSearchResponse(
                        destinations=destinations,
                        provider="google_maps",
                        spoken_summary=f"Found {len(destinations)} destinations. {names}. Say the option number or select one.",
                    )
        except httpx.RequestError as exc:
            logger.warning("Google Places navigation error (%s); falling back to OpenStreetMap.", exc)

    # OpenStreetMap Nominatim fallback (works without Google Maps API key)
    params = {
        "q": effective_query,
        "format": "jsonv2",
        "limit": 5,
    }
    if lat is not None and lng is not None:
        delta = 0.12
        params["viewbox"] = f"{lng - delta},{lat + delta},{lng + delta},{lat - delta}"

    try:
        async with httpx.AsyncClient(
            timeout=12.0,
            headers={"User-Agent": "TrinetraAssistivePlatform/1.0"},
        ) as client:
            resp = await client.get("https://nominatim.openstreetmap.org/search", params=params)
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach destination search service.",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Destination search failed with HTTP {resp.status_code}.",
        )

    items = resp.json() or []
    destinations = [
        NavigationDestination(
            id=str(item.get("place_id", idx)),
            name=str(item.get("name") or str(item.get("display_name", "Destination")).split(",")[0]),
            address=str(item.get("display_name") or ""),
            latitude=float(item["lat"]),
            longitude=float(item["lon"]),
            category=category,
        )
        for idx, item in enumerate(items[:5])
        if "lat" in item and "lon" in item
    ]

    if not destinations:
        return DestinationSearchResponse(
            destinations=[],
            provider="openstreetmap",
            spoken_summary=f"No destinations found for {effective_query}. Try including your city name.",
        )

    names = ", ".join(f"Option {idx + 1}: {d.name}" for idx, d in enumerate(destinations[:3]))
    return DestinationSearchResponse(
        destinations=destinations,
        provider="openstreetmap",
        spoken_summary=f"Found {len(destinations)} destinations. {names}. Say an option number or select one.",
    )


async def generate_navigation_route(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    destination_name: str,
    settings: Settings,
) -> RoutePlanResponse:
    """Generate turn-by-turn route guidance using Google Directions or OSRM."""
    if settings.google_maps_configured:
        url = "https://maps.googleapis.com/maps/api/directions/json"
        params = {
            "origin": f"{origin_lat},{origin_lng}",
            "destination": f"{dest_lat},{dest_lng}",
            "mode": "walking",
            "key": settings.google_maps_api_key,
        }
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(url, params=params)
            if resp.status_code == 200:
                routes = (resp.json() or {}).get("routes") or []
                if routes:
                    leg = routes[0]["legs"][0]
                    steps = [
                        RouteStep(
                            instruction=_strip_html(s["html_instructions"]),
                            distance_meters=int(s["distance"]["value"]),
                            duration_seconds=int(s["duration"]["value"]),
                            end_latitude=float(s["end_location"]["lat"]),
                            end_longitude=float(s["end_location"]["lng"]),
                        )
                        for s in leg.get("steps", [])
                    ]
                    total_m = int(leg["distance"]["value"])
                    total_min = round(int(leg["duration"]["value"]) / 60.0, 1)
                    first_step = steps[0].instruction if steps else "Proceed toward destination."
                    return RoutePlanResponse(
                        destination_name=destination_name,
                        total_distance_meters=total_m,
                        total_duration_minutes=total_min,
                        steps=steps,
                        provider="google_maps",
                        accessible_pedestrian_verified=False,
                        spoken_overview=(
                            f"Route to {destination_name} ready. Distance {total_m} meters, about {total_min} minutes. "
                            f"First step: {first_step}. Note: ordinary GPS routing does not guarantee obstacle-free paths."
                        ),
                    )
        except httpx.RequestError as exc:
            logger.warning("Google Directions error (%s); falling back to OSRM.", exc)

    # Free OSRM foot routing fallback
    osrm_url = (
        f"https://router.project-osrm.org/route/v1/foot/"
        f"{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
    )
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(osrm_url, params={"steps": "true", "overview": "false"})
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach route guidance service.",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Route calculation failed with HTTP {resp.status_code}.",
        )

    data = resp.json() or {}
    routes = data.get("routes") or []
    if not routes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No pedestrian route could be found between these coordinates.",
        )

    route = routes[0]
    leg = route["legs"][0]
    steps: List[RouteStep] = []
    for raw_step in leg.get("steps", []):
        maneuver = raw_step.get("maneuver") or {}
        m_type = str(maneuver.get("type", "continue")).replace("_", " ")
        modifier = str(maneuver.get("modifier", "")).strip()
        road = str(raw_step.get("name") or "").strip()
        dist = int(round(raw_step.get("distance", 0)))
        loc = maneuver.get("location") or [dest_lng, dest_lat]
        instr = f"{m_type.capitalize()} {modifier} {f'onto {road}' if road else ''} for {dist} meters".replace("  ", " ").strip()
        steps.append(
            RouteStep(
                instruction=instr,
                distance_meters=dist,
                duration_seconds=int(round(raw_step.get("duration", 0))),
                end_latitude=float(loc[1]),
                end_longitude=float(loc[0]),
            )
        )

    total_m = int(round(route.get("distance", 0)))
    total_min = round(float(route.get("duration", 0)) / 60.0, 1)
    first_step = steps[0].instruction if steps else "Proceed toward destination."

    return RoutePlanResponse(
        destination_name=destination_name,
        total_distance_meters=total_m,
        total_duration_minutes=total_min,
        steps=steps,
        provider="osrm",
        accessible_pedestrian_verified=False,
        spoken_overview=(
            f"Route to {destination_name} ready. Distance {total_m} meters, about {total_min} minutes. "
            f"First step: {first_step}. Note: ordinary GPS routing does not guarantee obstacle-free paths."
        ),
    )
