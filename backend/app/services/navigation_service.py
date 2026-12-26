"""Navigation service using Google Maps APIs when configured, with OpenStreetMap/OSRM fallback."""

import html
import logging
import math
import re
from typing import Any, Dict, List, Optional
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


def _haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return int(round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))))


def _format_distance_spoken(meters: Optional[int]) -> str:
    if meters is None:
        return ""
    if meters >= 1000:
        km = round(meters / 1000.0, 1)
        return f"approximately {km} kilometres away"
    return f"approximately {meters} metres away"


def _build_spoken_search_summary(
    destinations: List[NavigationDestination],
    category: DestinationCategory,
) -> str:
    ordinals = ["first", "second", "third"]
    label = category.replace("_", " ") if category != "general" else "place"
    plural = f"{label}s" if not label.endswith("s") else label
    parts: List[str] = [f"I found {len(destinations)} {plural} near you."]
    for idx, d in enumerate(destinations[:3]):
        dist_phrase = _format_distance_spoken(d.distance_meters)
        if dist_phrase:
            parts.append(f"The {ordinals[idx]} is {d.name}, {dist_phrase}.")
        else:
            parts.append(f"The {ordinals[idx]} is {d.name}.")
    parts.append(f"Which {label} would you like to navigate to?")
    return " ".join(parts)


async def _fetch_google_place_details(
    client: httpx.AsyncClient,
    place_id: str,
    api_key: str,
) -> Dict[str, Any]:
    if not place_id:
        return {}
    try:
        resp = await client.get(
            "https://maps.googleapis.com/maps/api/place/details/json",
            params={
                "place_id": place_id,
                "fields": "formatted_phone_number,opening_hours,rating",
                "key": api_key,
            },
        )
        if resp.status_code == 200:
            return (resp.json() or {}).get("result") or {}
    except httpx.RequestError:
        pass
    return {}


def _strip_html(raw: str) -> str:
    unescaped = html.unescape(raw)
    return re.sub(r"<[^>]+>", " ", unescaped).strip()


def _category_query(query: str, category: DestinationCategory) -> str:
    q = query.strip()
    category_keywords = {
        "hospital": "hospital",
        "pharmacy": "pharmacy",
        "railway_station": "railway station",
        "bus_station": "bus station",
        "atm": "atm",
        "restaurant": "restaurant",
        "petrol_station": "petrol station",
        "shopping_mall": "shopping mall",
    }
    kw = category_keywords.get(category, "")
    if kw and kw not in q.lower():
        return f"{kw} {q}".strip()
    return q or category.replace("_", " ")


async def search_navigation_destinations(
    query: str,
    category: DestinationCategory,
    lat: Optional[float],
    lng: Optional[float],
    settings: Settings,
) -> DestinationSearchResponse:
    """Search destinations, sort by distance when GPS is available, and return real details."""
    effective_query = _category_query(query, category)

    if settings.google_maps_configured:
        place_type_map = {
            "hospital": "hospital",
            "pharmacy": "pharmacy",
            "railway_station": "train_station",
            "bus_station": "bus_station",
            "atm": "atm",
            "restaurant": "restaurant",
            "petrol_station": "gas_station",
            "shopping_mall": "shopping_mall",
            "general": "",
        }
        url = "https://maps.googleapis.com/maps/api/place/textsearch/json"
        params = {"query": effective_query, "key": settings.google_maps_api_key}
        if lat is not None and lng is not None:
            params["location"] = f"{lat},{lng}"
            params["radius"] = "8000"
        if place_type_map.get(category):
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
                        d_lat = float(loc["lat"])
                        d_lng = float(loc["lng"])
                        dist_m = _haversine_meters(lat, lng, d_lat, d_lng) if (lat is not None and lng is not None) else None
                        est_min = round(dist_m / 80.0, 1) if dist_m is not None else None
                        place_id = str(item.get("place_id", ""))
                        details = await _fetch_google_place_details(client, place_id, settings.google_maps_api_key)
                        opening = details.get("opening_hours") or item.get("opening_hours") or {}
                        opening_text = None
                        if isinstance(opening, dict):
                            if "open_now" in opening:
                                opening_text = "Open now" if opening["open_now"] else "Currently closed"
                            weekday_text = opening.get("weekday_text")
                            if isinstance(weekday_text, list) and weekday_text:
                                opening_text = "; ".join(str(x) for x in weekday_text[:2])
                        rating_val = details.get("rating", item.get("rating"))
                        destinations.append(
                            NavigationDestination(
                                id=place_id,
                                name=str(item.get("name", "Destination")),
                                address=str(item.get("formatted_address") or item.get("vicinity") or ""),
                                latitude=d_lat,
                                longitude=d_lng,
                                category=category,
                                distance_meters=dist_m,
                                estimated_minutes=est_min,
                                phone_number=details.get("formatted_phone_number"),
                                opening_hours=opening_text,
                                rating=float(rating_val) if rating_val is not None else None,
                            )
                        )
                    if destinations:
                        if lat is not None and lng is not None:
                            destinations.sort(key=lambda d: d.distance_meters if d.distance_meters is not None else 10**9)
                        return DestinationSearchResponse(
                            destinations=destinations,
                            provider="google_maps",
                            spoken_summary=_build_spoken_search_summary(destinations, category),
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
    destinations = []
    for idx, item in enumerate(items[:5]):
        if "lat" not in item or "lon" not in item:
            continue
        d_lat = float(item["lat"])
        d_lng = float(item["lon"])
        dist_m = _haversine_meters(lat, lng, d_lat, d_lng) if (lat is not None and lng is not None) else None
        est_min = round(dist_m / 80.0, 1) if dist_m is not None else None
        destinations.append(
            NavigationDestination(
                id=str(item.get("place_id", idx)),
                name=str(item.get("name") or str(item.get("display_name", "Destination")).split(",")[0]),
                address=str(item.get("display_name") or ""),
                latitude=d_lat,
                longitude=d_lng,
                category=category,
                distance_meters=dist_m,
                estimated_minutes=est_min,
            )
        )

    if not destinations:
        return DestinationSearchResponse(
            destinations=[],
            provider="openstreetmap",
            spoken_summary=f"No destinations found for {effective_query}. Try including your city or area name.",
        )

    if lat is not None and lng is not None:
        destinations.sort(key=lambda d: d.distance_meters if d.distance_meters is not None else 10**9)

    return DestinationSearchResponse(
        destinations=destinations,
        provider="openstreetmap",
        spoken_summary=_build_spoken_search_summary(destinations, category),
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
