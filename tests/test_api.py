"""Testes da API. Precisam do banco rodando e carregado (load_fipe.py)."""

from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_brands_and_categories():
    brands = client.get("/brands").json()
    assert any(b["slug"] == "byd" for b in brands)
    cats = client.get("/categories").json()
    assert [c["slug"] for c in cats][:2] == ["subcompacto", "hatch"]


def test_filters():
    rows = client.get("/vehicles", params={"category": "suv", "max_price": 300000, "zero_km": True}).json()
    assert rows, "esperava ao menos um SUV 0 km até R$ 300 mil"
    for r in rows:
        assert r["category"] == "SUV" and r["is_zero_km"] and float(r["price_brl"]) <= 300000
    prices = [float(r["price_brl"]) for r in rows]
    assert prices == sorted(prices)


def test_vehicle_detail_and_history():
    first = client.get("/vehicles", params={"limit": 1}).json()[0]
    detail = client.get(f"/vehicles/{first['version_id']}").json()
    assert detail["history"], "histórico vazio"
    months = [h["reference_month"] for h in detail["history"]]
    assert months == sorted(months)


def test_not_found():
    assert client.get("/vehicles/999999").status_code == 404


def test_invalid_order_is_rejected():
    assert client.get("/vehicles", params={"order": "drop table"}).status_code == 422
