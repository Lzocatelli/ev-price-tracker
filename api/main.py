"""
EV Price Tracker: API (em /api) + site (páginas HTML).

Rodar:   uvicorn api.main:app --reload
Site:    http://localhost:8000
Docs:    http://localhost:8000/docs  (Swagger gerado automaticamente)
"""

import csv
import hashlib
from pathlib import Path
from typing import Literal

import psycopg
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from api.db import get_conn
from api.schemas import (
    Brand, BrandStats, Category, ModelPage, Overview, PricePoint, Vehicle, VehicleDetail,
)

WEB_DIR = Path(__file__).resolve().parent.parent / "web"

app = FastAPI(
    title="EV Price Tracker",
    description="Preços FIPE e autonomia de carros elétricos no Brasil",
    version="0.2.0",
)
PRESS_DIR = WEB_DIR / "static" / "img" / "modelos"
PRESS_EXTS = (".webp", ".jpg", ".jpeg", ".png")
CREDITS_CSV = WEB_DIR.parent / "database" / "seeds" / "press_images.csv"
COMMONS_CSV = WEB_DIR.parent / "database" / "seeds" / "commons_photos.csv"


LOGO_DIR = WEB_DIR / "static" / "img" / "marcas"


def brand_logo(slug: str) -> str | None:
    """Logo em web/static/img/marcas/<slug>.svg, se existir."""
    return f"/static/img/marcas/{slug}.svg" if (LOGO_DIR / f"{slug}.svg").exists() else None


def read_by_slug(path: Path) -> dict[str, dict]:
    """Lê um CSV de fotos (slug -> linha)."""
    if not path.exists():
        return {}
    with open(path, encoding="utf-8") as f:
        return {r["model_slug"]: r for r in csv.DictReader(f) if r.get("model_slug")}


def with_press_image(row: dict, credits: dict[str, dict], links: dict[str, dict]) -> dict:
    """Escolhe a foto do modelo, nesta ordem:
    1. arquivo em web/static/img/modelos/<slug>.*
    2. link escolhido a dedo em commons_photos.csv
    3. foto principal da Wikipédia, que já vem do banco
    """
    for ext in PRESS_EXTS:
        if (PRESS_DIR / f"{row['model_slug']}{ext}").exists():
            row["image_url"] = f"/static/img/modelos/{row['model_slug']}{ext}"
            credit = credits.get(row["model_slug"], {})
            row["image_credit"] = credit.get("credit") or "Divulgação"
            row["image_source_url"] = credit.get("source_url") or None
            return row
    link = links.get(row["model_slug"], {})
    if link.get("image_url"):
        row["image_url"] = link["image_url"]
        row["image_credit"] = link["credit"]
        row["image_source_url"] = link["source_url"]
    return row


def apply_press_images(rows: list[dict]) -> list[dict]:
    credits, links = read_by_slug(CREDITS_CSV), read_by_slug(COMMONS_CSV)
    return [with_press_image(r, credits, links) for r in rows]


app.mount("/static", StaticFiles(directory=WEB_DIR / "static"), name="static")
templates = Jinja2Templates(directory=WEB_DIR / "templates")
# Links das páginas passam por url(): aqui o site roda na raiz, e o
# scripts/build_static_site.py troca por uma versão com o prefixo do GitHub Pages.


def asset(path: str) -> str:
    """Endereço de um CSS/JS com um código do conteúdo: /static/js/app.js?v=3f2a9c1b

    O navegador guarda CSS e JS em cache. Sem o código, logo depois de uma
    atualização ele junta o HTML novo com o CSS antigo e a página quebra. Com o
    código, arquivo alterado = endereço novo = o navegador baixa de novo.
    """
    content = (WEB_DIR / path.lstrip("/")).read_bytes()
    url = templates.env.globals["url"]   # no site estático, acrescenta o prefixo do GitHub Pages
    return f"{url(path)}?v={hashlib.md5(content).hexdigest()[:8]}"


templates.env.globals.update(base="", static_site=False, url=lambda path: path, asset=asset)
api = APIRouter(prefix="/api")

# Base usada pelas listagens: o preço FIPE mais recente de cada versão,
# junto com ficha técnica e o custo por km de autonomia.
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
           v.battery_kwh,
           v.range_inmetro_km,
           v.specs_source_url,
           ROUND(p.price_brl / NULLIF(v.range_inmetro_km, 0), 2) AS price_per_km,
           p.price_brl,
           p.reference_month,
           m.image_url,
           m.image_credit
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
    "range_desc": "range_inmetro_km DESC NULLS LAST, price_brl",
    "price_per_km": "price_per_km ASC NULLS LAST",
    "name": "brand, model, version, model_year NULLS FIRST",
}


# ---------------------------------------------------------------- API

@api.get("/health")
def health():
    return {"status": "ok"}


@api.get("/overview", response_model=Overview)
def overview(conn: psycopg.Connection = Depends(get_conn)):
    """Números do topo da página inicial (sempre considerando carros 0 km)."""
    return conn.execute(
        f"""WITH latest AS ({LATEST_PRICES_SQL}),
                 zero AS (SELECT * FROM latest WHERE is_zero_km),
                 cheapest AS (SELECT * FROM zero ORDER BY price_brl LIMIT 1),
                 longest AS (SELECT * FROM zero WHERE range_inmetro_km IS NOT NULL
                             ORDER BY range_inmetro_km DESC LIMIT 1)
            SELECT (SELECT COUNT(*) FROM latest)                   AS versions,
                   (SELECT COUNT(DISTINCT brand) FROM latest)      AS brands,
                   (SELECT COUNT(DISTINCT model_slug) FROM latest) AS models,
                   (SELECT price_brl FROM cheapest)                AS cheapest_price,
                   (SELECT brand || ' ' || model || ' ' || version FROM cheapest) AS cheapest_label,
                   (SELECT range_inmetro_km FROM longest)          AS longest_range_km,
                   (SELECT brand || ' ' || model FROM longest)     AS longest_range_label,
                   (SELECT MAX(reference_month) FROM latest)       AS reference_month"""
    ).fetchone()


@api.get("/brands", response_model=list[Brand])
def list_brands(conn: psycopg.Connection = Depends(get_conn)):
    rows = conn.execute(
        """SELECT b.id, b.name, b.slug, COUNT(m.id) AS models_count
           FROM brands b LEFT JOIN models m ON m.brand_id = b.id
           GROUP BY b.id ORDER BY b.name"""
    ).fetchall()
    return [{**r, "logo_url": brand_logo(r["slug"])} for r in rows]


@api.get("/brands/stats", response_model=list[BrandStats])
def brand_stats(conn: psycopg.Connection = Depends(get_conn)):
    """Marcas frente a frente: preço e autonomia médios dos carros 0 km."""
    return conn.execute(
        f"""SELECT brand AS name, brand_slug AS slug,
                   COUNT(*)                           AS versions,
                   MIN(price_brl)                     AS min_price,
                   ROUND(AVG(price_brl), 0)           AS avg_price,
                   MAX(price_brl)                     AS max_price,
                   ROUND(AVG(range_inmetro_km), 0)    AS avg_range_km,
                   MAX(range_inmetro_km)              AS max_range_km,
                   ROUND(AVG(price_per_km), 0)        AS avg_price_per_km
            FROM ({LATEST_PRICES_SQL}) t
            WHERE is_zero_km
            GROUP BY brand, brand_slug
            ORDER BY avg_price"""
    ).fetchall()


@api.get("/categories", response_model=list[Category])
def list_categories(conn: psycopg.Connection = Depends(get_conn)):
    return conn.execute(
        """SELECT c.id, c.name, c.slug, COUNT(m.id) AS models_count
           FROM categories c LEFT JOIN models m ON m.category_id = c.id
           GROUP BY c.id HAVING COUNT(m.id) > 0 ORDER BY c.display_order"""
    ).fetchall()


@api.get("/vehicles", response_model=list[Vehicle])
def list_vehicles(
    brand: str | None = Query(None, description="slug da marca, ex.: byd"),
    category: str | None = Query(None, description="slug da categoria, ex.: suv"),
    min_price: float | None = Query(None, ge=0),
    max_price: float | None = Query(None, ge=0),
    min_range: int | None = Query(None, ge=0, description="autonomia mínima (km)"),
    zero_km: bool | None = Query(None, description="true = só 0 km, false = só usados"),
    q: str | None = Query(None, description="busca por marca, modelo ou versão"),
    order: Literal["price_asc", "price_desc", "range_desc", "price_per_km", "name"] = "price_asc",
    limit: int = Query(100, ge=1, le=1000),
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
    if min_range is not None:
        filters.append("range_inmetro_km >= %s"); params.append(min_range)
    if zero_km is not None:
        filters.append("is_zero_km = %s"); params.append(zero_km)
    # Cada palavra precisa aparecer em algum lugar: "byd dolphin" acha marca + modelo.
    # O slug entra na conta porque não tem acento: "citroen" acha "Citroën".
    for word in (q or "").split():
        filters.append("CONCAT_WS(' ', brand, model, version, model_slug) ILIKE %s"); params.append(f"%{word}%")

    where = f"WHERE {' AND '.join(filters)}" if filters else ""
    sql = f"SELECT * FROM ({LATEST_PRICES_SQL}) t {where} ORDER BY {ORDER_OPTIONS[order]} LIMIT %s"
    return apply_press_images(conn.execute(sql, [*params, limit]).fetchall())


@api.get("/vehicles/{version_id}", response_model=VehicleDetail)
def get_vehicle(version_id: int, conn: psycopg.Connection = Depends(get_conn)):
    row = conn.execute(
        f"SELECT * FROM ({LATEST_PRICES_SQL}) t WHERE version_id = %s", [version_id]
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Versão não encontrada")
    row = apply_press_images([row])[0]

    history = price_history(version_id, conn)
    change = None
    if len(history) >= 2 and history[0]["price_brl"]:
        first, last = history[0]["price_brl"], history[-1]["price_brl"]
        change = round(100 * (last - first) / first, 2)
    return {**row, "history": history, "change_pct_3m": change}


@api.get("/vehicles/{version_id}/history", response_model=list[PricePoint])
def get_history(version_id: int, conn: psycopg.Connection = Depends(get_conn)):
    history = price_history(version_id, conn)
    if not history:
        raise HTTPException(status_code=404, detail="Sem histórico para essa versão")
    return history


@api.get("/models")
def list_models(conn: psycopg.Connection = Depends(get_conn)):
    """Lista de modelos com o slug (útil para nomear as fotos oficiais)."""
    rows = conn.execute(
        """SELECT m.slug AS model_slug, b.name AS brand, m.name AS model,
                  m.image_url, m.image_credit
           FROM models m JOIN brands b ON b.id = m.brand_id ORDER BY b.name, m.name"""
    ).fetchall()
    return apply_press_images(rows)


@api.get("/models/{slug}", response_model=ModelPage)
def get_model(slug: str, conn: psycopg.Connection = Depends(get_conn)):
    versions = conn.execute(
        f"""SELECT * FROM ({LATEST_PRICES_SQL}) t WHERE model_slug = %s
            ORDER BY is_zero_km DESC, model_year DESC NULLS FIRST, price_brl""",
        [slug],
    ).fetchall()
    if not versions:
        raise HTTPException(status_code=404, detail="Modelo não encontrado")
    versions = apply_press_images(versions)
    v = versions[0]
    return {
        "brand": v["brand"], "brand_slug": v["brand_slug"], "model": v["model"],
        "slug": slug, "category": v["category"], "image_url": v["image_url"],
        "image_credit": v["image_credit"], "image_source_url": v.get("image_source_url"), "versions": versions,
    }


def price_history(version_id: int, conn: psycopg.Connection) -> list[dict]:
    return conn.execute(
        """SELECT reference_month, price_brl, source_type
           FROM price_records WHERE version_id = %s
           ORDER BY reference_month""",
        [version_id],
    ).fetchall()


app.include_router(api)


# ---------------------------------------------------------------- Páginas

@app.get("/", response_class=HTMLResponse, include_in_schema=False)
def home(request: Request):
    return templates.TemplateResponse(request, "index.html", {"page": "home"})


@app.get("/comparar", response_class=HTMLResponse, include_in_schema=False)
def compare_page(request: Request):
    return templates.TemplateResponse(request, "compare.html", {"page": "compare"})


@app.get("/modelo/{slug}", response_class=HTMLResponse, include_in_schema=False)
def model_page(request: Request, slug: str):
    return templates.TemplateResponse(request, "model.html", {"page": "model", "slug": slug})
