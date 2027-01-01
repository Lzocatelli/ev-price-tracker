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


class BrandStats(BaseModel):
    name: str
    slug: str
    versions: int
    min_price: Decimal
    avg_price: Decimal
    max_price: Decimal
    avg_range_km: Decimal | None
    max_range_km: int | None
    avg_price_per_km: Decimal | None


class Overview(BaseModel):
    versions: int
    brands: int
    models: int
    cheapest_price: Decimal
    cheapest_label: str
    longest_range_km: int | None
    longest_range_label: str | None
    reference_month: date


class ModelPage(BaseModel):
    brand: str
    brand_slug: str
    model: str
    slug: str
    category: str | None
    image_url: str | None
    image_credit: str | None
    image_source_url: str | None = None
    versions: list["Vehicle"]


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
    category_slug: str | None = None
    version: str
    model_year: int | None   # None quando é 0 km
    is_zero_km: bool
    fipe_code: str
    price_brl: Decimal
    reference_month: date
    battery_kwh: Decimal | None = None
    range_inmetro_km: int | None = None
    price_per_km: Decimal | None = None   # R$ por km de autonomia
    image_url: str | None = None
    image_credit: str | None = None


class PricePoint(BaseModel):
    reference_month: date
    price_brl: Decimal
    source_type: str


class VehicleDetail(Vehicle):
    fipe_name: str
    specs_source_url: str | None = None
    history: list[PricePoint]
    change_pct_3m: Decimal | None   # variação % desde o mês mais antigo do histórico


ModelPage.model_rebuild()
