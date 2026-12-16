-- Schema do EV Price Tracker (PostgreSQL)
-- Hierarquia: marca -> modelo -> versão (ano) -> registros de preço

CREATE TABLE IF NOT EXISTS brands (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    slug        VARCHAR(100) NOT NULL UNIQUE,
    logo_url    TEXT,
    logo_credit TEXT
);

CREATE TABLE IF NOT EXISTS categories (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL UNIQUE,
    slug          VARCHAR(100) NOT NULL UNIQUE,
    display_order INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS models (
    id           SERIAL PRIMARY KEY,
    brand_id     INT NOT NULL REFERENCES brands(id),
    category_id  INT REFERENCES categories(id),
    name         VARCHAR(150) NOT NULL,
    slug         VARCHAR(150) NOT NULL UNIQUE,
    image_url    TEXT,
    image_credit TEXT,
    UNIQUE (brand_id, name)
);

-- Uma linha por versão + ano-modelo (o mesmo código FIPE aparece em vários anos).
CREATE TABLE IF NOT EXISTS vehicle_versions (
    id           SERIAL PRIMARY KEY,
    model_id     INT NOT NULL REFERENCES models(id),
    version_name VARCHAR(150) NOT NULL,
    fipe_code    VARCHAR(20) NOT NULL,
    fipe_name    VARCHAR(200) NOT NULL,   -- nome original como vem da FIPE
    model_year   INT NOT NULL,            -- 32000 = 0 km na FIPE
    is_zero_km   BOOLEAN NOT NULL DEFAULT FALSE,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (fipe_code, model_year)
);

-- Ficha técnica (a FIPE não traz). Preenchida por database/seeds/specs.csv.
ALTER TABLE vehicle_versions ADD COLUMN IF NOT EXISTS battery_kwh      NUMERIC(6,2);
ALTER TABLE vehicle_versions ADD COLUMN IF NOT EXISTS range_inmetro_km INT;
ALTER TABLE vehicle_versions ADD COLUMN IF NOT EXISTS specs_source_url TEXT;

-- Série temporal de preços. Hoje só FIPE; depois MSRP das montadoras e anúncios.
CREATE TABLE IF NOT EXISTS price_records (
    id              BIGSERIAL PRIMARY KEY,
    version_id      INT NOT NULL REFERENCES vehicle_versions(id),
    source_type     VARCHAR(30) NOT NULL,   -- 'FIPE', 'MSRP_FABRICA', 'PROMO', 'MARKETPLACE'
    price_brl       NUMERIC(12,2) NOT NULL,
    reference_month DATE NOT NULL,          -- primeiro dia do mês de referência
    source_url      TEXT,
    collected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (version_id, source_type, reference_month)
);

CREATE INDEX IF NOT EXISTS idx_price_records_version_month
    ON price_records (version_id, reference_month);
