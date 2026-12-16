"""
Preenche autonomia (Inmetro/PBEV) e bateria das versões a partir de
database/seeds/specs.csv.

Cada linha do CSV vale para as versões daquele modelo cujo nome contém
`version_contains` (vazio = todas as versões do modelo; começando com ^ =
o nome precisa começar com aquele texto). Linhas mais específicas ganham.

Uso:
    python scrapers/load_specs.py
"""

import csv
import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from load_fipe import DATABASE_URL, ROOT  # noqa: E402


def pattern(text: str) -> str:
    """'GS' -> '%GS%' (contém) e '^E 3p' -> 'E 3p%' (começa com)."""
    return f"{text[1:]}%" if text.startswith("^") else f"%{text}%"


def main() -> None:
    with open(ROOT / "database/seeds/specs.csv", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    # Genéricas primeiro, específicas depois (a última a gravar vence).
    rows.sort(key=lambda r: len(r["version_contains"]))

    with psycopg.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        cur.execute((ROOT / "database/schema.sql").read_text(encoding="utf-8"))
        for r in rows:
            cur.execute(
                """UPDATE vehicle_versions v
                   SET battery_kwh      = COALESCE(%s, v.battery_kwh),
                       range_inmetro_km = %s,
                       specs_source_url = %s
                   FROM models m JOIN brands b ON b.id = m.brand_id
                   WHERE v.model_id = m.id AND b.name = %s AND m.name = %s
                     AND v.version_name ILIKE %s""",
                (r["battery_kwh"] or None, int(r["range_inmetro_km"]), r["source_url"],
                 r["brand"], r["model"], pattern(r["version_contains"])),
            )
        cur.execute("SELECT COUNT(*) FILTER (WHERE range_inmetro_km IS NOT NULL), COUNT(*) FROM vehicle_versions")
        com, total = cur.fetchone()
    print(f"{com} de {total} versões com autonomia preenchida.")


if __name__ == "__main__":
    main()
