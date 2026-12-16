"""
Carrega o CSV da coleta FIPE no PostgreSQL.

Etapas:
  1. Cria as tabelas (database/schema.sql), se ainda não existirem.
  2. Cadastra categorias e o catálogo de modelos (database/seeds/).
  3. Para cada linha do CSV: descobre o modelo pelo nome da FIPE, cria a versão
     e grava o preço. Rodar duas vezes não duplica nada (usa ON CONFLICT).

Uso:
    python scrapers/load_fipe.py                       # carrega todos os CSVs de data/raw
    python scrapers/load_fipe.py data/raw/arquivo.csv  # só um arquivo

A conexão vem da variável DATABASE_URL (padrão: o banco do docker-compose).
"""

import csv
import os
import re
import sys
import unicodedata
from datetime import date
from decimal import Decimal
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parent.parent
DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql://ev:ev@localhost:5432/ev_prices"
)

MESES = {
    "janeiro": 1, "fevereiro": 2, "março": 3, "abril": 4, "maio": 5, "junho": 6,
    "julho": 7, "agosto": 8, "setembro": 9, "outubro": 10, "novembro": 11, "dezembro": 12,
}


# Alguns nomes de marca na FIPE são feios para exibir no site.
BRAND_DISPLAY = {
    "GM - Chevrolet": "Chevrolet", "VW - VolksWagen": "Volkswagen", "Kia Motors": "Kia",
    "GEELY": "Geely", "NETA": "Neta", "ZEEKR": "Zeekr", "SERES": "Seres", "MINI": "Mini",
    "smart": "Smart", "GAC": "GAC", "Caoa Chery": "Caoa Chery",
}


# ---------- funções de limpeza ----------

def slugify(text: str) -> str:
    """'Sedã Premium' -> 'seda-premium'"""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def parse_price(raw: str) -> Decimal:
    """'R$ 143.055,00' -> Decimal('143055.00')"""
    return Decimal(raw.replace("R$", "").replace(".", "").replace(",", ".").strip())


def parse_reference_month(raw: str) -> date:
    """'dezembro de 2026' -> date(2026, 12, 1)"""
    mes, _, ano = raw.strip().lower().split()
    return date(int(ano), MESES[mes], 1)


def clean_fipe_name(raw: str) -> str:
    """Tira '(Elétrico)' e espaços duplos do nome da FIPE."""
    text = re.sub(r"\(El[ée]trico\)", "", raw)
    return re.sub(r"\s+", " ", text).strip()


# ---------- catálogo ----------

def load_catalog() -> dict[str, list[dict]]:
    """Lê o mapeamento prefixo FIPE -> modelo, agrupado por marca.

    Os prefixos são ordenados do maior para o menor, para que
    'Dolphin Mini' seja testado antes de 'Dolphin'.
    """
    catalog: dict[str, list[dict]] = {}
    with open(ROOT / "database/seeds/model_catalog.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            catalog.setdefault(row["brand"], []).append(row)
    for rows in catalog.values():
        rows.sort(key=lambda r: len(r["fipe_prefix"]), reverse=True)
    return catalog


def match_model(catalog, brand: str, fipe_name: str) -> tuple[str, str | None, str]:
    """Devolve (modelo, categoria, nome_da_versão) para um nome da FIPE.

    Se não achar no catálogo, usa a primeira palavra como modelo e deixa
    a categoria vazia (aparece no relatório para você completar o CSV).
    """
    name = clean_fipe_name(fipe_name)
    for row in catalog.get(brand, []):
        prefix = row["fipe_prefix"]
        if name.lower().startswith(prefix.lower()):
            version = name[len(prefix):].strip() or "Base"
            return row["model"], row["category"], version
    first, _, rest = name.partition(" ")
    return first, None, rest or "Base"


# ---------- banco ----------

def upsert_id(cur, sql: str, params: tuple) -> int:
    cur.execute(sql, params)
    return cur.fetchone()[0]


def main(csv_paths: list[Path]) -> None:
    catalog = load_catalog()
    sem_catalogo = set()

    with psycopg.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        cur.execute((ROOT / "database/schema.sql").read_text(encoding="utf-8"))

        with open(ROOT / "database/seeds/categories.csv", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                cur.execute(
                    """INSERT INTO categories (name, slug, display_order)
                       VALUES (%s, %s, %s)
                       ON CONFLICT (name) DO UPDATE SET display_order = EXCLUDED.display_order""",
                    (row["name"], slugify(row["name"]), int(row["display_order"])),
                )

        total = 0
        for csv_path in csv_paths:
            with open(csv_path, encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    brand_id = upsert_id(
                        cur,
                        """INSERT INTO brands (name, slug) VALUES (%s, %s)
                           ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
                           RETURNING id""",
                        (BRAND_DISPLAY.get(row["brand"], row["brand"]),
                         slugify(BRAND_DISPLAY.get(row["brand"], row["brand"]))),
                    )

                    model, category, version = match_model(catalog, row["brand"], row["model_raw"])
                    if category is None:
                        sem_catalogo.add(f'{row["brand"]}: {row["model_raw"]}')

                    model_id = upsert_id(
                        cur,
                        """INSERT INTO models (brand_id, category_id, name, slug)
                           VALUES (%s, (SELECT id FROM categories WHERE name = %s), %s, %s)
                           ON CONFLICT (brand_id, name)
                           DO UPDATE SET category_id = COALESCE(EXCLUDED.category_id, models.category_id)
                           RETURNING id""",
                        (brand_id, category, model, slugify(f'{BRAND_DISPLAY.get(row["brand"], row["brand"])}-{model}')),
                    )

                    model_year = int(row["model_year"])
                    version_id = upsert_id(
                        cur,
                        """INSERT INTO vehicle_versions
                               (model_id, version_name, fipe_code, fipe_name, model_year, is_zero_km)
                           VALUES (%s, %s, %s, %s, %s, %s)
                           ON CONFLICT (fipe_code, model_year)
                           DO UPDATE SET version_name = EXCLUDED.version_name, model_id = EXCLUDED.model_id
                           RETURNING id""",
                        (model_id, version, row["fipe_code"], row["model_raw"].strip(),
                         model_year, model_year == 32000),
                    )

                    cur.execute(
                        """INSERT INTO price_records (version_id, source_type, price_brl, reference_month)
                           VALUES (%s, 'FIPE', %s, %s)
                           ON CONFLICT (version_id, source_type, reference_month)
                           DO UPDATE SET price_brl = EXCLUDED.price_brl, collected_at = NOW()""",
                        (version_id, parse_price(row["price_raw"]),
                         parse_reference_month(row["reference_month"])),
                    )
                    total += 1

    print(f"{total} preços carregados de {len(csv_paths)} arquivo(s)")
    if sem_catalogo:
        print("\nModelos sem categoria (adicione em database/seeds/model_catalog.csv):")
        for item in sorted(sem_catalogo):
            print(f"  - {item}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        paths = [Path(p) for p in sys.argv[1:]]
    else:
        # Histórico primeiro e meses em ordem: o dado mais novo sempre vence.
        raw = ROOT / "data/raw"
        paths = sorted(raw.glob("fipe_historico*.csv")) + sorted(raw.glob("fipe_eletricos_*.csv"))
    main(paths)
