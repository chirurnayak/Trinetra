"""Pydantic schemas for Trinetra GPS Navigation module."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

DestinationCategory = Literal[
    "general",
    "hospital",
    "pharmacy",
    "railway_station",
    "bus_station",
    "atm",
    "restaurant",
    "petrol_station",
    "shopping_mall",
]


class NavigationDestination(BaseModel):
    """Candidate destination returned from Google Places or OpenStreetMap."""

    id: str
    name: str
    address: str
    latitude: float
    longitude: float
    category: DestinationCategory = "general"
    distance_meters: Optional[int] = None
    estimated_minutes: Optional[float] = None
    phone_number: Optional[str] = None
    opening_hours: Optional[str] = None
    rating: Optional[float] = None


class DestinationSearchResponse(BaseModel):
    """Destination search result list with spoken summary."""

    destinations: List[NavigationDestination] = Field(default_factory=list)
    provider: Literal["google_maps", "openstreetmap"]
    spoken_summary: str


class RouteStep(BaseModel):
    """Single turn-by-turn navigation instruction."""

    instruction: str
    distance_meters: int
    duration_seconds: int
    end_latitude: float
    end_longitude: float


class RoutePlanResponse(BaseModel):
    """Turn-by-turn route guidance with explicit pedestrian safety notice."""

    destination_name: str
    total_distance_meters: int
    total_duration_minutes: float
    steps: List[RouteStep] = Field(default_factory=list)
    provider: Literal["google_maps", "osrm"]
    accessible_pedestrian_verified: bool = False
    safety_notice: str = (
        "Ordinary GPS routing does not guarantee obstacle-free accessible pedestrian paths. "
        "Remain alert to curbs, traffic, and obstacles."
    )
    spoken_overview: str
