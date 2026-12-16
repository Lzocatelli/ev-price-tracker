"""
Busca o histórico mensal de preços FIPE de cada versão do CSV mais recente
e salva em data/raw/fipe_historico.csv (mesmo formato dos CSVs mensais).

Assim o histórico fica guardado no Git e o banco pode ser recriado do zero
a qualquer momento com `python scrapers/load_fipe.py`.

Uso:
    python scrapers/fipe_history.py
    python scrapers/fipe_history.py --limite-minutos 20   # para depois de 20 min e salva o que tiver

Faz 1 requisição por versão (as respostas ficam em cache em data/cache).
Sem token, a API devolve os últimos 3 meses.
"""

import argparse
import csv
import os
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fipe_client import OUTPUT_DIR, cache_path, get_json  # noqa: E402

# Na FIPE, o código de combustível "4" é Elétrico (ex.: ano "2025-4").
ELECTRIC_FUEL_CODE = 4
HISTORY_CSV = OUTPUT_DIR / "fipe_historico.csv"
FIELDS = ["brand", "model_raw", "model_year", "is_zero_km", "fuel",
          "fipe_code", "price_raw", "reference_month"]


def latest_monthly_csv() -> Path:
    return max(OUTPUT_DIR.glob("fipe_eletricos_*.csv"))


def main(limite_minutos: float | None = None) -> None:
    prazo = time.monotonic() + limite_minutos * 60 if limite_minutos else None
    session = requests.Session()
    token = os.getenv("FIPE_TOKEN")
    if token:
        session.headers["X-Subscription-Token"] = token

    # Junta o que já existe com o que vier agora (chave: código + ano + mês).
    rows: dict[tuple, dict] = {}
    if HISTORY_CSV.exists():
        with open(HISTORY_CSV, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                rows[(r["fipe_code"], r["model_year"], r["reference_month"])] = r

    with open(latest_monthly_csv(), encoding="utf-8") as f:
        versions = list(csv.DictReader(f))

    novos = pulados = 0
    for v in versions:
        year_id = f"{v['model_year']}-{ELECTRIC_FUEL_CODE}"
        path = f"/{v['fipe_code']}/years/{year_id}/history"
        # Passou do tempo? Só usa o que já está em cache (a próxima execução continua).
        if prazo and time.monotonic() > prazo and not cache_path(path).exists():
            pulados += 1
            continue
        try:
            data = get_json(session, path)
        except (RuntimeError, requests.RequestException) as err:
            print(f"  pulando {v['fipe_code']} {year_id}: {err}")
            continue
        for item in data.get("priceHistory", []):
            key = (v["fipe_code"], v["model_year"], item["month"])
            if key not in rows:
                novos += 1
            rows[key] = {**{k: v[k] for k in FIELDS},
                         "price_raw": item["price"], "reference_month": item["month"]}

    with open(HISTORY_CSV, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(sorted(rows.values(), key=lambda r: (r["brand"], r["model_raw"], r["model_year"])))

    print(f"{novos} novos registros. Histórico em {HISTORY_CSV} ({len(rows)} linhas).")
    if pulados:
        print(f"{pulados} versões ficaram para a próxima execução (limite de tempo).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limite-minutos", type=float)
    main(parser.parse_args().limite_minutos)
