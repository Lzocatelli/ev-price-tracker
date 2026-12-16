# EV Price Tracker 🇧🇷⚡

Plataforma para comparar preços de carros elétricos no Brasil, usando a Tabela FIPE como fonte principal.

## Roadmap

- [x] **Passo 1: Coleta da FIPE.** Script Python que consulta a [API FIPE](https://fipe.api.br) e salva só os carros elétricos em CSV.
- [x] **Passo 2: Banco PostgreSQL.** Tabelas de marcas, modelos, versões e histórico de preços.
- [ ] **Passo 3: API com FastAPI.** Endpoints de listagem, filtros e histórico.
- [ ] **Passo 4: Site.** Tabela comparativa, filtros, gráfico de evolução de preço e imagens dos modelos.

## Como rodar a coleta

```bash
python -m venv .venv
source .venv/bin/activate          # no Windows: .venv\Scripts\activate
pip install -r scrapers/requirements.txt

python scrapers/fipe_client.py --marcas byd,volvo,gwm   # algumas marcas
python scrapers/fipe_client.py                          # todas as marcas da lista EV_BRANDS
```

O resultado vai para `data/raw/fipe_eletricos_AAAA-MM-DD.csv`. As respostas da API ficam guardadas em `data/cache/`, então se a coleta cair no meio, é só rodar de novo.

### Como o filtro de elétricos funciona

A API segue o caminho marcas → modelos → anos → preço. Cada ano vem com o combustível no nome (ex.: `"2025 Elétrico"`, `"2027 Híbrido"`), então o script só pede o preço dos anos elétricos. Isso economiza requisições. O ano `32000` é como a FIPE marca carro **0 km**.

## Banco de dados (PostgreSQL)

Você precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado e aberto. Depois:

```bash
docker compose up -d                 # sobe o Postgres em segundo plano (só precisa rodar uma vez)
python scrapers/load_fipe.py         # carrega o CSV mais recente no banco
```

O banco fica em `postgresql://ev:ev@localhost:5432/ev_prices` e volta sozinho quando o Docker abre (`restart: unless-stopped`). Os dados ficam salvos num volume do Docker, então desligar o computador não apaga nada.

Para explorar com SQL, rode as consultas de exemplo (mais baratos, preço por categoria, desvalorização e ranking por marca):

```bash
docker exec -i ev_prices_db psql -U ev ev_prices < database/queries/exemplos.sql
```

Ou conecte pelo DBeaver/pgAdmin com usuário `ev`, senha `ev`, banco `ev_prices`.

### Estrutura

| Tabela | O que guarda |
| --- | --- |
| `brands` | Marcas (BYD, Volvo...) e logo |
| `categories` | Subcompacto, Hatch, Sedã, SUV... |
| `models` | Modelos (Dolphin Mini, EX30...), categoria e imagem |
| `vehicle_versions` | Versão + ano-modelo, com o código FIPE |
| `price_records` | Série temporal de preços por fonte e mês |

A FIPE escreve os nomes de um jeito próprio (`XC 40 Twin Ultimate (Elétrico)`). O arquivo `database/seeds/model_catalog.csv` diz qual prefixo corresponde a qual modelo e categoria. Quando aparecer um carro novo, o `load_fipe.py` avisa e é só adicionar uma linha nesse CSV.

## Fonte dos dados

Preços médios da [Tabela FIPE](https://veiculos.fipe.org.br/), via API pública [fipe.api.br](https://fipe.api.br) (MIT).
