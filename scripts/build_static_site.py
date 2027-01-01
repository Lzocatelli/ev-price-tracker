"""
Gera uma versão estática do site (HTML + JSON) para publicar no GitHub Pages.

O GitHub Pages só serve arquivos, sem Python nem banco. Então este script
roda as mesmas consultas da API uma vez, salva as respostas em JSON e gera
as páginas a partir dos mesmos templates. No navegador, o app.js lê esses
JSONs e aplica os filtros da vitrine ali mesmo.

Precisa do banco carregado (load_fipe.py, load_specs.py e, se quiser as fotos
da Wikimedia, fetch_images.py).

Uso:
    python scripts/build_static_site.py                          # gera em _site/
    python scripts/build_static_site.py --base /ev-price-tracker # prefixo do GitHub Pages
    python -m http.server -d _site 8001                          # ver no navegador
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

import psycopg
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from pydantic import TypeAdapter

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from api import main  # noqa: E402
from api.db import DATABASE_URL  # noqa: E402
from api.schemas import Vehicle  # noqa: E402


def write_json(out: Path, rel: str, data, base: str) -> None:
    """Salva em out/api/<rel>.json, trocando /static/... por <base>/static/..."""
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if base:
        text = text.replace('"/static/', f'"{base}/static/')
    path = out / "api" / f"{rel}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def render(name: str, out_file: Path, **ctx) -> None:
    html = main.templates.env.get_template(name).render(**ctx)
    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_file.write_text(html, encoding="utf-8")


def build(out: Path, base: str) -> None:
    base = base.rstrip("/")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "web" / "static", out / "static",
                    ignore=shutil.ignore_patterns("LEIA-ME.md"))
    (out / ".nojekyll").touch()   # o Pages serve os arquivos como estão, sem Jekyll

    client = TestClient(main.app)

    def get(path: str):
        resp = client.get(f"/api{path}")
        resp.raise_for_status()
        return resp.json()

    for path in ("/overview", "/brands", "/brands/stats", "/categories"):
        write_json(out, path.lstrip("/"), get(path), base)

    # Todas as versões de uma vez (a API limita a 1000 por chamada; aqui não há limite).
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        rows = conn.execute(f"SELECT * FROM ({main.LATEST_PRICES_SQL}) t ORDER BY price_brl").fetchall()
    adapter = TypeAdapter(list[Vehicle])
    vehicles = adapter.dump_python(adapter.validate_python(main.apply_press_images(rows)), mode="json")
    write_json(out, "vehicles", vehicles, base)

    for v in vehicles:
        write_json(out, f"vehicles/{v['version_id']}", get(f"/vehicles/{v['version_id']}"), base)

    slugs = sorted({v["model_slug"] for v in vehicles})
    for slug in slugs:
        write_json(out, f"models/{slug}", get(f"/models/{slug}"), base)

    # Páginas. Cada rota vira uma pasta com index.html (/comparar -> comparar/index.html).
    def url(path: str) -> str:
        if path.startswith("/static/") or "#" in path or path == "/":
            return f"{base}{path}"
        return f"{base}{path}/"

    main.templates.env.globals.update(base=base, static_site=True, url=url)
    render("index.html", out / "index.html", page="home")
    render("compare.html", out / "comparar" / "index.html", page="compare")
    for slug in slugs:
        render("model.html", out / "modelo" / slug / "index.html", page="model", slug=slug)

    print(f"Site estático em {out}: {len(vehicles)} versões, {len(slugs)} modelos.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ROOT / "_site")
    parser.add_argument("--base", default="", help="prefixo das URLs, ex.: /ev-price-tracker")
    args = parser.parse_args()
    build(args.out, args.base)
