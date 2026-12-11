"""Navigation REST endpoints."""

from typing import Optional
from fastapi import APIRouter, Depends, Query

from app.config import Settings, get_settings
from app.models.navigation import (
    DestinationCategory,
    DestinationSearchResponse,
    RoutePlanResponse,
)
from app.services.navigation_service import (
    generate_navigation_route,
    search_navigation_destinations,
)

router = APIRouter(prefix="/navigation", tags=["navigation"])


@router.get("/search", response_model=DestinationSearchResponse)
async def search_destinations(
    query: str = Query(default="hospital", max_length=150),
    category: DestinationCategory = Query(default="general"),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    settings: Settings = Depends(get_settings),
) -> DestinationSearchResponse:
    """Search destinations, hospitals, railway stations, or bus stations."""
    return await search_navigation_destinations(
        query=query,
        category=category,
        lat=lat,
        lng=lng,
        settings=settings,
    )


@router.get("/route", response_model=RoutePlanResponse)
async def get_route(
    origin_lat: float = Query(...),
    origin_lng: float = Query(...),
    dest_lat: float = Query(...),
    dest_lng: float = Query(...),
    destination_name: str = Query(default="Destination", max_length=160),
    settings: Settings = Depends(get_settings),
) -> RoutePlanResponse:
    """Generate turn-by-turn route guidance with ordinary-GPS safety disclaimer."""
    return await generate_navigation_route(
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        destination_name=destination_name,
        settings=settings,
    )
