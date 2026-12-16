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
import time
from datetime import date
from pathlib import Path

import requests

BASE_URL = "https://fipe.parallelum.com.br/api/v2/cars"

# Marcas que vendem elétricos no Brasil (nomes como aparecem na FIPE, em minúsculas).
EV_BRANDS = {
    "byd", "gwm", "volvo", "renault", "geely", "bmw", "jac", "caoa chery",
    "chevrolet", "nissan", "peugeot", "porsche", "audi", "mercedes-benz",
    "mini", "zeekr", "neta", "tesla", "fiat", "kia", "hyundai", "jaguar",
}

ELECTRIC_WORDS = ("elétrico", "eletrico", "electric")

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "data" / "raw"


CACHE_DIR = Path(__file__).resolve().parent.parent / "data" / "cache"


def get_json(session: requests.Session, path: str):
    """Faz um GET na API e devolve o JSON.

    - Guarda cada resposta em data/cache, então se o script cair no meio,
      rodar de novo não repete as requisições que já deram certo.
    - Tenta de novo em caso de timeout, erro do servidor ou limite (429).
    """
    cache_file = CACHE_DIR / (path.strip("/").replace("/", "_") + ".json")
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    url = f"{BASE_URL}{path}"
    for tentativa in range(5):
        try:
            resp = session.get(url, timeout=30)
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
    alvo = marcas or EV_BRANDS
    brands = get_json(session, "/brands")
    for brand in brands:
        if not todas_marcas and brand["name"].lower() not in alvo:
            continue
        print(f"Marca: {brand['name']}")
        models = get_json(session, f"/brands/{brand['code']}/models")
        for model in models:
            years = get_json(session, f"/brands/{brand['code']}/models/{model['code']}/years")
            for year in years:
                # O nome do ano costuma vir como "2024 Elétrico"; filtramos antes de pedir o preço.
                if not is_electric(year["name"]):
                    continue
                info = get_json(
                    session,
                    f"/brands/{brand['code']}/models/{model['code']}/years/{year['code']}",
                )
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


def save_csv(rows: list[dict]) -> Path:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUTPUT_DIR / f"fipe_eletricos_{date.today().isoformat()}.csv"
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
