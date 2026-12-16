-- Consultas de exemplo para explorar o banco.
-- Rode com:  psql postgresql://ev:ev@localhost:5432/ev_prices -f database/queries/exemplos.sql

-- 1. Os 10 elétricos 0 km mais baratos
SELECT b.name AS marca, m.name AS modelo, v.version_name AS versao, p.price_brl AS preco
FROM price_records p
JOIN vehicle_versions v ON v.id = p.version_id
JOIN models m           ON m.id = v.model_id
JOIN brands b           ON b.id = m.brand_id
WHERE v.is_zero_km
  AND p.source_type = 'FIPE'
  AND p.reference_month = (SELECT MAX(reference_month) FROM price_records)
ORDER BY p.price_brl
LIMIT 10;

-- 2. Preço médio, mínimo e máximo por categoria (0 km)
SELECT c.name AS categoria,
       COUNT(*)                   AS versoes,
       ROUND(AVG(p.price_brl), 0) AS preco_medio,
       MIN(p.price_brl)           AS preco_min,
       MAX(p.price_brl)           AS preco_max
FROM price_records p
JOIN vehicle_versions v ON v.id = p.version_id
JOIN models m           ON m.id = v.model_id
JOIN categories c       ON c.id = m.category_id
WHERE v.is_zero_km
GROUP BY c.name, c.display_order
ORDER BY c.display_order;

-- 3. Desvalorização: quanto a versão usada vale a menos que a 0 km do mesmo código FIPE
WITH zero_km AS (
    SELECT v.fipe_code, p.price_brl AS preco_0km
    FROM vehicle_versions v
    JOIN price_records p ON p.version_id = v.id
    WHERE v.is_zero_km
)
SELECT m.name AS modelo, v.version_name AS versao, v.model_year AS ano,
       p.price_brl AS preco_usado, z.preco_0km,
       ROUND(100 * (1 - p.price_brl / z.preco_0km), 1) AS desvalorizacao_pct
FROM vehicle_versions v
JOIN price_records p ON p.version_id = v.id
JOIN models m        ON m.id = v.model_id
JOIN zero_km z       ON z.fipe_code = v.fipe_code
WHERE NOT v.is_zero_km
ORDER BY desvalorizacao_pct DESC
LIMIT 10;

-- 4. Ranking de preço dentro de cada marca (função de janela)
SELECT b.name AS marca, m.name AS modelo, v.version_name AS versao, p.price_brl,
       RANK() OVER (PARTITION BY b.id ORDER BY p.price_brl) AS posicao_na_marca
FROM price_records p
JOIN vehicle_versions v ON v.id = p.version_id
JOIN models m           ON m.id = v.model_id
JOIN brands b           ON b.id = m.brand_id
WHERE v.is_zero_km
ORDER BY b.name, posicao_na_marca;
