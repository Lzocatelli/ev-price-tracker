"""Testes da API. Precisam do banco rodando e carregado (load_fipe.py)."""

import re

from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_brands_and_categories():
    brands = client.get("/api/brands").json()
    assert any(b["slug"] == "byd" for b in brands)
    cats = client.get("/api/categories").json()
    assert [c["slug"] for c in cats][:2] == ["subcompacto", "hatch"]


def test_filters():
    rows = client.get("/api/vehicles", params={"category": "suv", "max_price": 300000, "zero_km": True}).json()
    assert rows, "esperava ao menos um SUV 0 km até R$ 300 mil"
    for r in rows:
        assert r["category"] == "SUV" and r["is_zero_km"] and float(r["price_brl"]) <= 300000
    prices = [float(r["price_brl"]) for r in rows]
    assert prices == sorted(prices)


def test_search_matches_every_word_and_ignores_accents():
    rows = client.get("/api/vehicles", params={"q": "byd dolphin"}).json()
    assert rows and all(r["brand"] == "BYD" and "Dolphin" in r["model"] for r in rows)
    assert any(r["brand"] == "Citroën" for r in client.get("/api/vehicles", params={"q": "citroen"}).json())
    assert client.get("/api/vehicles", params={"q": "byd taycan"}).json() == []


def test_vehicle_detail_and_history():
    first = client.get("/api/vehicles", params={"limit": 1}).json()[0]
    detail = client.get(f"/api/vehicles/{first['version_id']}").json()
    assert detail["history"], "histórico vazio"
    months = [h["reference_month"] for h in detail["history"]]
    assert months == sorted(months)


def test_not_found():
    assert client.get("/api/vehicles/999999").status_code == 404


def test_invalid_order_is_rejected():
    assert client.get("/api/vehicles", params={"order": "drop table"}).status_code == 422


def test_overview_and_brand_stats():
    o = client.get("/api/overview").json()
    assert o["versions"] > 0 and o["cheapest_price"]
    stats = client.get("/api/brands/stats").json()
    assert {s["slug"] for s in stats} >= {"byd"}


def test_order_by_range():
    rows = client.get("/api/vehicles", params={"order": "range_desc", "zero_km": True}).json()
    ranges = [r["range_inmetro_km"] for r in rows if r["range_inmetro_km"]]
    assert ranges == sorted(ranges, reverse=True)


def test_model_page_and_html():
    assert client.get("/api/models/byd-dolphin-mini").json()["model"] == "Dolphin Mini"
    for path in ["/", "/comparar", "/modelo/byd-dolphin-mini"]:
        r = client.get(path)
        assert r.status_code == 200 and "volt" in r.text


def test_local_photo_overrides_wikimedia(tmp_path, monkeypatch):
    # Pasta temporária no lugar da real: o teste não depende de quais carros já têm foto.
    (tmp_path / "byd-d1.jpg").write_bytes(b"fake")
    monkeypatch.setattr("api.main.PRESS_DIR", tmp_path)
    m = client.get("/api/models/byd-d1").json()
    assert m["image_url"] == "/static/img/modelos/byd-d1.jpg"
    rows = client.get("/api/vehicles", params={"q": "D1", "brand": "byd"}).json()
    assert any(r["image_url"] == "/static/img/modelos/byd-d1.jpg" for r in rows)


def test_every_photo_has_credit_and_source():
    from api.main import CREDITS_CSV, PRESS_DIR, PRESS_EXTS, read_by_slug
    credits = read_by_slug(CREDITS_CSV)
    for photo in PRESS_DIR.iterdir():
        if photo.suffix in PRESS_EXTS:
            row = credits.get(photo.stem)
            assert row and row["credit"] and row["source_url"].startswith("https://"), photo.name


def test_every_model_has_photo_with_credit():
    for m in client.get("/api/models").json():
        page = client.get(f"/api/models/{m['model_slug']}").json()
        assert page["image_url"] and page["image_credit"], m["model_slug"]
        if "wikimedia.org" in page["image_url"]:
            assert page["image_source_url"].startswith("https://commons.wikimedia.org/"), m["model_slug"]


def test_brand_logos():
    brands = {b["slug"]: b for b in client.get("/api/brands").json()}
    assert brands["volvo"]["logo_url"] == "/static/img/marcas/volvo.svg"
    assert client.get(brands["volvo"]["logo_url"]).status_code == 200
    # Marca sem SVG fica sem logo (o site mostra um selo com as iniciais).
    assert brands["byd"]["logo_url"] is None


def test_css_and_js_urls_change_with_content():
    """Todo CSS/JS das páginas leva ?v=<código do conteúdo>, para o cache não servir versão antiga."""
    for path in ["/", "/comparar", "/modelo/byd-dolphin-mini"]:
        links = re.findall(r'(?:href|src)="(/static/[^"]+\.(?:css|js)[^"]*)"', client.get(path).text)
        assert links
        for link in links:
            assert re.search(r"\?v=[0-9a-f]{8}$", link), link
            assert client.get(link).status_code == 200
