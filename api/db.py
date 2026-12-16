"""Conexão com o PostgreSQL. Cada requisição pega uma conexão e devolve no fim."""

import os
from collections.abc import Iterator

import psycopg
from psycopg.rows import dict_row

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://ev:ev@localhost:5432/ev_prices")


def get_conn() -> Iterator[psycopg.Connection]:
    # dict_row faz cada linha vir como dicionário: {"marca": "BYD", ...}
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        yield conn
