"""
Busca imagens dos modelos e logos das marcas na Wikipédia / Wikimedia Commons
(licenças abertas) e grava a URL e o crédito no banco.

O mapeamento modelo -> página da Wikipédia fica em database/seeds/wikipedia_pages.csv
(no exterior, vários carros têm outro nome: o Dolphin Mini é o "BYD Seagull").

Uso:
    python scrapers/fetch_images.py
"""

import csv
import re
import time
import sys
from pathlib import Path
from urllib.parse import quote, unquote

import psycopg
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from load_fipe import DATABASE_URL, ROOT  # noqa: E402

# A Wikimedia pede um User-Agent que identifique o app e como contatar o autor.
HEADERS = {"User-Agent": "EVPriceTracker/0.2 (https://github.com/Lzocatelli/ev-price-tracker)"}
SUMMARY_URL = "https://en.wikipedia.org/api/rest_v1/page/summary/{}"
# A API da Wikipédia também responde sobre arquivos do Commons.
FILE_API = "https://en.wikipedia.org/w/api.php"


def get(url: str, **params) -> requests.Response | None:
    """GET educado: espera entre chamadas e tenta de novo se a Wikimedia pedir calma (429)."""
    for tentativa in range(4):
        resp = requests.get(url, headers=HEADERS, params=params or None, timeout=20)
        if resp.status_code == 429:
            # Respeita o Retry-After (segundos) que a Wikimedia manda junto com o 429.
            espera = int(resp.headers.get("Retry-After", 10 * (tentativa + 1)))
            time.sleep(min(espera, 120))
            continue
        time.sleep(1)
        return resp
    return None


def strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text or "").strip()


def page_image(title: str) -> tuple[str, str] | None:
    """Devolve (url_da_imagem, crédito) da imagem principal da página."""
    resp = get(SUMMARY_URL.format(quote(title.replace(" ", "_"))))
    if resp is None or resp.status_code != 200:
        return None
    data = resp.json()
    img = data.get("originalimage") or data.get("thumbnail")
    if not img:
        return None

    # Pede o autor e a licença ao Commons, para mostrar o crédito no site.
    file_name = unquote(img["source"].split("?")[0].rsplit("/", 1)[-1])
    if re.match(r"^\d+px-", file_name):
        file_name = file_name.split("-", 1)[1]
    resp = get(FILE_API, action="query", format="json", prop="imageinfo",
               iiprop="extmetadata|url", iiurlwidth=1280, titles=f"File:{file_name}")
    meta = resp.json() if resp is not None and resp.ok else {}
    page = next(iter(meta.get("query", {}).get("pages", {}).values()), {})
    info = (page.get("imageinfo") or [{}])[0]
    ext = info.get("extmetadata", {})
    artist = strip_html(ext.get("Artist", {}).get("value", "")) or "Wikimedia Commons"
    license_ = strip_html(ext.get("LicenseShortName", {}).get("value", ""))
    url = info.get("thumburl") or img["source"].split("?")[0]
    return url, f"{artist} · {license_} · Wikimedia Commons".replace(" ·  ·", " ·")


def main() -> None:
    with open(ROOT / "database/seeds/wikipedia_pages.csv", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    with psycopg.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        for r in rows:
            result = page_image(r["wikipedia_title"])
            label = f'{r["brand"]} {r["model"]}'.strip()
            if not result:
                print(f"  sem imagem: {label}")
                continue
            url, credit = result
            if r["kind"] == "brand":
                cur.execute("UPDATE brands SET logo_url=%s, logo_credit=%s WHERE name=%s",
                            (url, credit, r["brand"]))
            else:
                cur.execute(
                    """UPDATE models m SET image_url=%s, image_credit=%s
                       FROM brands b WHERE b.id=m.brand_id AND b.name=%s AND m.name=%s""",
                    (url, credit, r["brand"], r["model"]),
                )
            conn.commit()  # grava a cada imagem, sem segurar o banco
            print(f"{label}: {credit}")


if __name__ == "__main__":
    main()
