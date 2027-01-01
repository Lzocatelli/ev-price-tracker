"""
Preenche os links das fotos da Wikimedia Commons (não baixa nenhuma imagem).

Você escolhe a foto em database/seeds/commons_photos.csv:
    model_slug    slug do modelo no site (ex.: nissan-leaf)
    commons_file  nome do arquivo na Commons (o que vem depois de "File:")
    note          opcional: avisa quando a foto é de uma versão com outro nome ou motor

e o script completa o resto da linha:
    image_url     link da imagem em 1280 px, que o navegador do visitante abre
    credit        autor e licença (as licenças Creative Commons exigem)
    source_url    página da foto na Commons

Uso:
    python scrapers/commons_links.py
"""

import csv
import html
import re
import time
from pathlib import Path

import requests

LIST_CSV = Path(__file__).resolve().parent.parent / "database" / "seeds" / "commons_photos.csv"
FIELDS = ["model_slug", "commons_file", "note", "image_url", "credit", "source_url"]

API = "https://commons.wikimedia.org/w/api.php"
HEADERS = {"User-Agent": "EVPriceTracker/0.3 (python-requests)"}
WIDTH = 1280


def get(**params) -> dict:
    """Consulta a API. No erro 429 ("devagar"), espera o que o servidor pedir."""
    for tentativa in range(1, 9):
        resp = requests.get(API, params=params, headers=HEADERS, timeout=40)
        if resp.status_code != 429:
            resp.raise_for_status()
            return resp.json()
        time.sleep(int(resp.headers.get("Retry-After", 5)) + tentativa)
    raise RuntimeError("A Wikimedia continuou recusando. Tente mais tarde.")


def clean(text: str) -> str:
    """Tira as tags HTML e os espaços repetidos do nome do autor."""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", text or "")).split())


def file_info(names: list[str]) -> dict[str, dict]:
    """Endereço, autor e licença de até 50 arquivos numa consulta só."""
    data = get(action="query", format="json", prop="imageinfo", iiprop="url|size|extmetadata",
               iiextmetadatafilter="Artist|LicenseShortName",
               titles="|".join(f"File:{n}" for n in names))["query"]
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
        rows = list(csv.DictReader(f))

    names = sorted({r["commons_file"] for r in rows if not r.get("image_url")})
    infos = {}
    for i in range(0, len(names), 50):
        infos |= file_info(names[i:i + 50])

    for r in rows:
        if r.get("image_url"):
            continue
        info = infos.get(r["commons_file"])
        if info is None:
            print(f"  não existe na Commons: {r['model_slug']} ({r['commons_file']})")
            continue
        meta = {k: clean(v["value"]) for k, v in info["extmetadata"].items()}
        parts = [meta.get("Artist") or "Autor na página da foto", meta.get("LicenseShortName"),
                 "Wikimedia Commons", r["note"]]
        r["image_url"] = photo_url(info)
        r["credit"] = " · ".join(p for p in parts if p)
        r["source_url"] = info["descriptionurl"]

    with open(LIST_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, FIELDS, restval="", lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    print(f"{sum(bool(r.get('image_url')) for r in rows)} de {len(rows)} fotos com link")


if __name__ == "__main__":
    main()
