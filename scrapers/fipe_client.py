"""
Coleta da Tabela FIPE filtrando apenas carros elétricos.

Fonte: API pública FIPE da Parallelum (https://deividfortuna.github.io/fipe/v2/)
Fluxo da API:
    marcas -> modelos da marca -> anos/combustível do modelo -> preço

Uso:
    python scrapers/fipe_client.py                 # marcas da lista EV_BRANDS
    python scrapers/fipe_client.py --marcas byd,volvo  # só algumas marcas
    python scrapers/fipe_client.py --todas-marcas  # varre todas (gasta muitas requisições)

Sem token a API permite poucas requisições por dia. Se tiver um token gratuito,
defina a variável de ambiente FIPE_TOKEN.
"""

import argparse
import csv
import json
import os
import re
import time
from datetime import date
from pathlib import Path

import requests

BASE_URL = "https://fipe.parallelum.com.br/api/v2/cars"

# Marcas com elétricos no Brasil (nomes exatamente como na FIPE, em minúsculas).
# Marcas "nativas" de elétricos/chinesas: varremos todos os modelos.
EV_BRANDS = {
    "byd", "gwm", "volvo", "zeekr", "neta", "geely", "denza", "leapmotor", "gac",
    "seres", "jac", "mg", "omoda", "jaecoo", "mini", "smart", "caoa chery",
}
# Marcas tradicionais têm centenas de modelos a combustão. Para economizar
# requisições, só olhamos os modelos cujo nome sugere que é elétrico.
LEGACY_EV_BRANDS = {
    "renault", "bmw", "audi", "mercedes-benz", "porsche", "peugeot", "citroën", "fiat",
    "nissan", "hyundai", "kia motors", "gm - chevrolet", "vw - volkswagen", "jaguar",
    "ford", "cadillac", "lexus", "toyota",
}
EV_NAME_HINTS = re.compile(
    r"el[ée]tric|electric|\bev\b|e-tech|\bid\.|\bi[3-7]\b|\bix\d?\b|\beq[abcesv]|e-tron|taycan|"
    r"leaf|ariya|ioniq|kona e|spark|bolt|equinox ev|blazer ev|captiva ev|500e|e-?208|e-?2008|zoe|"
    r"megane e|e-?c4|kwid e|niro e|soul e|ev\d|mach-e|lyriq|bz4x|rz\b|i-pace|e-?jumpy|e-?expert",
    re.IGNORECASE,
)

ELECTRIC_WORDS = ("elétrico", "eletrico", "electric")

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "data" / "raw"


# Um cache por mês: no mês seguinte a FIPE muda os preços, então começamos do zero.
CACHE_DIR = Path(__file__).resolve().parent.parent / "data" / "cache" / date.today().strftime("%Y-%m")


def cache_path(path: str) -> Path:
    return CACHE_DIR / (path.strip("/").replace("/", "_") + ".json")


def get_json(session: requests.Session, path: str):
    """Faz um GET na API e devolve o JSON.

    - Guarda cada resposta em data/cache, então se o script cair no meio,
      rodar de novo não repete as requisições que já deram certo.
    - Tenta de novo em caso de timeout, erro do servidor ou limite (429).
    """
    cache_file = cache_path(path)
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    url = f"{BASE_URL}{path}"
    for tentativa in range(3):
        try:
            resp = session.get(url, timeout=15)
        except requests.RequestException:
            time.sleep(3 * (tentativa + 1))
            continue
        if resp.status_code == 429 or resp.status_code >= 500:
            time.sleep(5 * (tentativa + 1))
            continue
        resp.raise_for_status()
        data = resp.json()
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        time.sleep(0.3)
        return data
    raise RuntimeError(f"Falha após várias tentativas em {url}")


def is_electric(fuel: str) -> bool:
    return any(word in fuel.lower() for word in ELECTRIC_WORDS)


def collect(todas_marcas: bool = False, marcas: set[str] | None = None) -> list[dict]:
    session = requests.Session()
    token = os.getenv("FIPE_TOKEN")
    if token:
        session.headers["X-Subscription-Token"] = token

    rows = []
    alvo = marcas or (EV_BRANDS | LEGACY_EV_BRANDS)
    brands = get_json(session, "/brands")
    for brand in brands:
        name = brand["name"].lower()
        if not todas_marcas and name not in alvo:
            continue
        print(f"Marca: {brand['name']}")
        models = get_json(session, f"/brands/{brand['code']}/models")
        if name in LEGACY_EV_BRANDS:
            models = [m for m in models if EV_NAME_HINTS.search(m["name"])]
        for model in models:
            try:
                years = get_json(session, f"/brands/{brand['code']}/models/{model['code']}/years")
            except (RuntimeError, requests.RequestException) as err:
                print(f"  pulando {model['name']}: {err}")
                continue
            for year in years:
                # O nome do ano costuma vir como "2024 Elétrico"; filtramos antes de pedir o preço.
                if not is_electric(year["name"]):
                    continue
                try:
                    info = get_json(
                        session,
                        f"/brands/{brand['code']}/models/{model['code']}/years/{year['code']}",
                    )
                except (RuntimeError, requests.RequestException) as err:
                    print(f"  pulando {model['name']} {year['name']}: {err}")
                    continue
                rows.append({
                    "brand": info["brand"],
                    "model_raw": info["model"],
                    # A FIPE usa o ano 32000 para indicar carro 0 km.
                    "model_year": info["modelYear"],
                    "is_zero_km": info["modelYear"] == 32000,
                    "fuel": info["fuel"],
                    "fipe_code": info["codeFipe"],
                    "price_raw": info["price"],
                    "reference_month": info["referenceMonth"],
                })
                print(f"  {info['model']} {info['modelYear']}: {info['price']}")
    return rows


MESES = {
    "janeiro": 1, "fevereiro": 2, "março": 3, "abril": 4, "maio": 5, "junho": 6,
    "julho": 7, "agosto": 8, "setembro": 9, "outubro": 10, "novembro": 11, "dezembro": 12,
}


def month_key(reference_month: str) -> str:
    """'dezembro de 2026' -> '2026-12'"""
    mes, _, ano = reference_month.strip().lower().split()
    return f"{ano}-{MESES[mes]:02d}"


def save_csv(rows: list[dict]) -> Path:
    """Salva um arquivo por mês de referência: data/raw/fipe_eletricos_2026-12.csv.

    Cada mês vira um arquivo novo no Git, e juntos eles formam o histórico.
    """
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUTPUT_DIR / f"fipe_eletricos_{month_key(rows[0]['reference_month'])}.csv"
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--todas-marcas", action="store_true")
    parser.add_argument("--marcas", help='lista separada por vírgula, ex.: "byd,volvo"')
    args = parser.parse_args()

    marcas = {m.strip().lower() for m in args.marcas.split(",")} if args.marcas else None
    dados = collect(todas_marcas=args.todas_marcas, marcas=marcas)
    if dados:
        print(f"\n{len(dados)} versões elétricas salvas em {save_csv(dados)}")
    else:
        print("Nenhum carro elétrico encontrado.")
