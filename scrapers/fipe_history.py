"""
Busca o histórico mensal de preços FIPE de cada versão já cadastrada no banco
e grava em price_records. Assim o gráfico de evolução já nasce com meses de dados.

Uso:
    python scrapers/fipe_history.py

Faz 1 requisição por versão (as respostas ficam em cache em data/cache).
"""

import os
import sys
from pathlib import Path

import psycopg
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fipe_client import get_json  # noqa: E402
from load_fipe import DATABASE_URL, parse_price, parse_reference_month  # noqa: E402

# Na FIPE, o código de combustível "4" é Elétrico (ex.: ano "2025-4").
ELECTRIC_FUEL_CODE = 4


def main() -> None:
    session = requests.Session()
    token = os.getenv("FIPE_TOKEN")
    if token:
        session.headers["X-Subscription-Token"] = token

    with psycopg.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        cur.execute("SELECT id, fipe_code, model_year FROM vehicle_versions ORDER BY id")
        versions = cur.fetchall()

        total = 0
        for version_id, fipe_code, model_year in versions:
            year_id = f"{model_year}-{ELECTRIC_FUEL_CODE}"
            try:
                data = get_json(session, f"/{fipe_code}/years/{year_id}/history")
            except requests.HTTPError as err:
                print(f"  pulando {fipe_code} {year_id}: {err}")
                continue

            for item in data.get("priceHistory", []):
                cur.execute(
                    """INSERT INTO price_records (version_id, source_type, price_brl, reference_month)
                       VALUES (%s, 'FIPE', %s, %s)
                       ON CONFLICT (version_id, source_type, reference_month) DO NOTHING""",
                    (version_id, parse_price(item["price"]), parse_reference_month(item["month"])),
                )
                total += cur.rowcount
            conn.commit()  # salva a cada versão, para não perder tudo se cair
            print(f"{data['model']} {model_year}: {len(data.get('priceHistory', []))} meses")

    print(f"\n{total} novos registros de histórico gravados.")


if __name__ == "__main__":
    main()
