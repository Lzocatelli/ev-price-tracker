"""Formatos de resposta da API (o FastAPI usa isso para validar e documentar)."""

from datetime import date
from decimal import Decimal

from pydantic import BaseModel


class Brand(BaseModel):
    id: int
    name: str
    slug: str
    logo_url: str | None = None
    models_count: int


class Category(BaseModel):
    id: int
    name: str
    slug: str
    models_count: int


class Vehicle(BaseModel):
    version_id: int
    brand: str
    brand_slug: str
    model: str
    model_slug: str
    category: str | None
    version: str
    model_year: int | None   # None quando é 0 km
    is_zero_km: bool
    fipe_code: str
    price_brl: Decimal
    reference_month: date
    image_url: str | None = None


class PricePoint(BaseModel):
    reference_month: date
    price_brl: Decimal
    source_type: str


class VehicleDetail(Vehicle):
    fipe_name: str
    history: list[PricePoint]
    change_pct_3m: Decimal | None   # variação % desde o mês mais antigo do histórico
