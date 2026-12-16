"""
API do EV Price Tracker.

Rodar:   uvicorn api.main:app --reload
Docs:    http://localhost:8000/docs  (Swagger gerado automaticamente)
"""

from typing import Literal

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Query

from api.db import get_conn
from api.schemas import Brand, Category, PricePoint, Vehicle, VehicleDetail

app = FastAPI(
    title="EV Price Tracker",
    description="Preços FIPE de carros elétricos no Brasil",
    version="0.1.0",
)

# Base usada pelas listagens: o preço FIPE mais recente de cada versão.
LATEST_PRICES_SQL = """
    SELECT DISTINCT ON (v.id)
           v.id                AS version_id,
           b.name              AS brand,
           b.slug              AS brand_slug,
           m.name              AS model,
           m.slug              AS model_slug,
           c.name              AS category,
           c.slug              AS category_slug,
           v.version_name      AS version,
           CASE WHEN v.is_zero_km THEN NULL ELSE v.model_year END AS model_year,
           v.is_zero_km,
           v.fipe_code,
           v.fipe_name,
           p.price_brl,
           p.reference_month,
           m.image_url
    FROM vehicle_versions v
    JOIN models m           ON m.id = v.model_id
    JOIN brands b           ON b.id = m.brand_id
    LEFT JOIN categories c  ON c.id = m.category_id
    JOIN price_records p    ON p.version_id = v.id AND p.source_type = 'FIPE'
    WHERE v.is_active
    ORDER BY v.id, p.reference_month DESC
"""

ORDER_OPTIONS = {
    "price_asc": "price_brl ASC",
    "price_desc": "price_brl DESC",
    "name": "brand, model, version, model_year NULLS FIRST",
}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/brands", response_model=list[Brand])
def list_brands(conn: psycopg.Connection = Depends(get_conn)):
    return conn.execute(
        """SELECT b.id, b.name, b.slug, b.logo_url, COUNT(m.id) AS models_count
           FROM brands b LEFT JOIN models m ON m.brand_id = b.id
           GROUP BY b.id ORDER BY b.name"""
    ).fetchall()


@app.get("/categories", response_model=list[Category])
def list_categories(conn: psycopg.Connection = Depends(get_conn)):
    return conn.execute(
        """SELECT c.id, c.name, c.slug, COUNT(m.id) AS models_count
           FROM categories c LEFT JOIN models m ON m.category_id = c.id
           GROUP BY c.id ORDER BY c.display_order"""
    ).fetchall()


@app.get("/vehicles", response_model=list[Vehicle])
def list_vehicles(
    brand: str | None = Query(None, description="slug da marca, ex.: byd"),
    category: str | None = Query(None, description="slug da categoria, ex.: suv"),
    min_price: float | None = Query(None, ge=0),
    max_price: float | None = Query(None, ge=0),
    zero_km: bool | None = Query(None, description="true = só 0 km, false = só usados"),
    q: str | None = Query(None, description="busca por modelo ou versão"),
    order: Literal["price_asc", "price_desc", "name"] = "price_asc",
    limit: int = Query(100, ge=1, le=500),
    conn: psycopg.Connection = Depends(get_conn),
):
    # Filtros montados com parâmetros (%s), nunca colando texto do usuário no SQL.
    filters, params = [], []
    if brand:
        filters.append("brand_slug = %s"); params.append(brand)
    if category:
        filters.append("category_slug = %s"); params.append(category)
    if min_price is not None:
        filters.append("price_brl >= %s"); params.append(min_price)
    if max_price is not None:
        filters.append("price_brl <= %s"); params.append(max_price)
    if zero_km is not None:
        filters.append("is_zero_km = %s"); params.append(zero_km)
    if q:
        filters.append("(model ILIKE %s OR version ILIKE %s)"); params += [f"%{q}%"] * 2

    where = f"WHERE {' AND '.join(filters)}" if filters else ""
    sql = f"SELECT * FROM ({LATEST_PRICES_SQL}) t {where} ORDER BY {ORDER_OPTIONS[order]} LIMIT %s"
    return conn.execute(sql, [*params, limit]).fetchall()


@app.get("/vehicles/{version_id}", response_model=VehicleDetail)
def get_vehicle(version_id: int, conn: psycopg.Connection = Depends(get_conn)):
    row = conn.execute(
        f"SELECT * FROM ({LATEST_PRICES_SQL}) t WHERE version_id = %s", [version_id]
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Versão não encontrada")

    history = price_history(version_id, conn)
    change = None
    if len(history) >= 2 and history[0]["price_brl"]:
        first, last = history[0]["price_brl"], history[-1]["price_brl"]
        change = round(100 * (last - first) / first, 2)
    return {**row, "history": history, "change_pct_3m": change}


@app.get("/vehicles/{version_id}/history", response_model=list[PricePoint])
def get_history(version_id: int, conn: psycopg.Connection = Depends(get_conn)):
    history = price_history(version_id, conn)
    if not history:
        raise HTTPException(status_code=404, detail="Sem histórico para essa versão")
    return history


def price_history(version_id: int, conn: psycopg.Connection) -> list[dict]:
    return conn.execute(
        """SELECT reference_month, price_brl, source_type
           FROM price_records WHERE version_id = %s
           ORDER BY reference_month""",
        [version_id],
    ).fetchall()
