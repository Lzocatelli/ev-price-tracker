"""
Baixa fotos da Wikimedia Commons escolhidas a dedo e guarda no repositório.

A lista fica em database/seeds/commons_photos.csv:
    model_slug    slug do modelo no site (ex.: nissan-leaf)
    commons_file  nome do arquivo na Commons (o que vem depois de "File:")
    note          opcional: avisa quando a foto é da versão vendida fora com outro nome

Para cada linha sem foto em web/static/img/modelos/, o script baixa a imagem,
converte para .webp e anota autor e licença em database/seeds/press_images.csv.
As licenças Creative Commons exigem esse crédito.

Uso:
    python scrapers/fetch_commons_photos.py
"""

import csv
import html
import io
import re
import time
from pathlib import Path

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
LIST_CSV = ROOT / "database" / "seeds" / "commons_photos.csv"
CREDITS_CSV = ROOT / "database" / "seeds" / "press_images.csv"
PHOTO_DIR = ROOT / "web" / "static" / "img" / "modelos"

API = "https://commons.wikimedia.org/w/api.php"
HEADERS = {"User-Agent": "EVPriceTracker/0.3 (python-requests)"}
WIDTH = 1280
PAUSE = 4   # segundos entre pedidos: a Wikimedia bloqueia quem tem pressa


def get(url: str, **params) -> requests.Response:
    """GET com pausa. No erro 429 ("devagar"), espera o que o servidor pedir e tenta de novo."""
    for tentativa in range(1, 9):
        resp = requests.get(url, params=params or None, headers=HEADERS, timeout=40)
        if resp.status_code != 429:
            resp.raise_for_status()
            time.sleep(PAUSE)
            return resp
        time.sleep(int(resp.headers.get("Retry-After", 5)) + tentativa)
    raise RuntimeError(f"A Wikimedia continuou recusando: {url}")


def clean(text: str) -> str:
    """Tira as tags HTML e os espaços repetidos do nome do autor."""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", text or "")).split())


def file_info(names: list[str]) -> dict[str, dict]:
    """Endereço, autor e licença de até 50 arquivos numa consulta só."""
    data = get(API, action="query", format="json", prop="imageinfo", iiprop="url|size|extmetadata",
               iiextmetadatafilter="Artist|LicenseShortName",
               titles="|".join(f"File:{n}" for n in names)).json()["query"]
    return {p["title"].removeprefix("File:"): p["imageinfo"][0]
            for p in data["pages"].values() if "imageinfo" in p}


def photo_url(info: dict) -> str:
    """Versão reduzida (1280 px) quando o original é maior que isso."""
    url = info["url"].split("?")[0]
    if info["width"] <= WIDTH:
        return url
    return url.replace("/commons/", "/commons/thumb/") + f"/{WIDTH}px-{url.rsplit('/', 1)[-1]}"


def main() -> None:
    with open(LIST_CSV, encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if not (PHOTO_DIR / f"{r['model_slug']}.webp").exists()]
    with open(CREDITS_CSV, encoding="utf-8") as f:
        credits = {r["model_slug"]: r for r in csv.DictReader(f)}

    names = sorted({r["commons_file"] for r in rows})
    infos = {}
    for i in range(0, len(names), 50):
        infos |= file_info(names[i:i + 50])

    for r in rows:
        slug, info = r["model_slug"], infos.get(r["commons_file"])
        if info is None:
            print(f"  não existe na Commons: {slug} ({r['commons_file']})")
            continue
        try:
            img = Image.open(io.BytesIO(get(photo_url(info)).content)).convert("RGB")
        except (requests.RequestException, RuntimeError) as erro:
            print(f"  falhou, rode de novo para tentar: {slug} ({erro})", flush=True)
            continue
        img.thumbnail((WIDTH, WIDTH))
        img.save(PHOTO_DIR / f"{slug}.webp", quality=80, method=6)

        meta = {k: clean(v["value"]) for k, v in info["extmetadata"].items()}
        parts = [meta.get("Artist") or "Autor na página da foto", meta.get("LicenseShortName"),
                 "Wikimedia Commons", r["note"]]
        credits[slug] = {"model_slug": slug, "credit": " · ".join(p for p in parts if p),
                         "source_url": info["descriptionurl"]}
        with open(CREDITS_CSV, "w", encoding="utf-8", newline="") as f:   # grava a cada foto
            w = csv.DictWriter(f, ["model_slug", "credit", "source_url"], lineterminator="\n")
            w.writeheader()
            w.writerows(credits.values())
        print(f"{slug}: {credits[slug]['credit']}", flush=True)


if __name__ == "__main__":
    main()
