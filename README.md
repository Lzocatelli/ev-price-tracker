# EV Price Tracker 🇧🇷

Plataforma para comparar preços de carros elétricos no Brasil, usando a Tabela FIPE como fonte principal.

**Hoje:** 626 versões elétricas de 33 marcas, autonomia oficial do Inmetro (PBEV 2026) em 405 delas, e coleta automática todo mês.

## Roadmap

- [x] **Passo 1: Coleta da FIPE.** Script Python que consulta a [API FIPE](https://fipe.api.br) e salva só os carros elétricos em CSV.
- [x] **Passo 2: Banco PostgreSQL.** Tabelas de marcas, modelos, versões e histórico de preços.
- [x] **Passo 3: API com FastAPI.** Endpoints de listagem, filtros e histórico.
- [x] **Passo 4: Site.** Vitrine com filtros, marcas frente a frente, comparador, página de modelo, gráficos e imagens.

## Coleta automática (GitHub Actions)

| Workflow | Quando roda | O que faz |
| --- | --- | --- |
| [`coleta-mensal.yml`](.github/workflows/coleta-mensal.yml) | Dia 6 de cada mês (ou no botão *Run workflow*) | Coleta a FIPE, atualiza o histórico e faz commit de `data/raw/fipe_eletricos_AAAA-MM.csv` |
| [`testes.yml`](.github/workflows/testes.yml) | A cada push | Sobe um PostgreSQL, carrega os CSVs e roda o `pytest` |
| [`pages.yml`](.github/workflows/pages.yml) | A cada push na `main` e depois da coleta mensal | Gera a versão estática do site e publica no GitHub Pages |

Cada mês vira um arquivo novo, então o histórico de preços cresce sozinho dentro do Git, e o banco pode ser recriado do zero a qualquer momento com `python scrapers/load_fipe.py`. Se tiver um token da [fipe.api.br](https://fipe.api.br), cadastre como secret `FIPE_TOKEN` no repositório para ter um limite maior de requisições.

## Site no ar (GitHub Pages)

O site também existe em versão estática, sem servidor: **https://lzocatelli.github.io/ev-price-tracker/**

O GitHub Pages só serve arquivos, então o [`scripts/build_static_site.py`](scripts/build_static_site.py) roda as consultas da API uma vez, salva as respostas em JSON (`api/vehicles.json`, `api/models/<slug>.json`...) e gera as páginas com os mesmos templates. No navegador, o `app.js` percebe que está no modo estático e aplica os filtros e ordenações da vitrine em JavaScript, com as mesmas regras do SQL. O workflow `pages.yml` refaz tudo a cada push na `main` e depois da coleta mensal.

Para ativar (uma vez só): **Settings → Pages → Build and deployment → Source: GitHub Actions**. Em repositório privado, o Pages exige plano pago do GitHub; no plano grátis, o repositório precisa ser público.

Para ver a versão estática no seu computador (com o banco carregado):

```bash
python scripts/build_static_site.py
python -m http.server -d _site 8001     # http://localhost:8001
```

## Rodar no Google Colab (sem instalar nada)

Abra [`notebooks/rodar_no_colab.ipynb`](notebooks/rodar_no_colab.ipynb) no Colab (`Arquivo → Abrir notebook → GitHub`) e rode todas as células. Ele instala o Postgres, carrega os dados e abre o site numa aba.

## Rodar tudo do zero

```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r scrapers/requirements.txt -r api/requirements.txt
docker compose up -d                                  # Postgres

python scrapers/fipe_client.py        # 1. coleta preços FIPE (CSV)
python scrapers/load_fipe.py          # 2. carrega no banco
python scrapers/fipe_history.py       # 3. histórico mensal
python scrapers/load_specs.py         # 4. autonomia e bateria
python scrapers/fetch_images.py       # 5. fotos e logos (Wikimedia)

uvicorn api.main:app --reload         # site em http://localhost:8000
```

## O site

| Página | O que tem |
| --- | --- |
| `/` | Hero animado, a **estrada** (rolar a página dirige, e cada carro para no km em que a bateria acaba), vitrine com filtros salvos na URL, marcas frente a frente e gráfico preço × autonomia |
| `/comparar` | Até 3 versões lado a lado, destacando o melhor valor de cada linha, com histórico de preço |
| `/modelo/{slug}` | Foto grande com preço, autonomia e custo por km, todas as versões na FIPE, evolução de preço e modelos parecidos |

Em qualquer página, `/` ou `Ctrl+K` abre a busca por marca e modelo.

Feito com templates Jinja2 servidos pelo próprio FastAPI, JavaScript puro e [Chart.js](https://www.chartjs.org/). Fontes Clash Display e Satoshi do [Fontshare](https://www.fontshare.com/). Referências visuais: MotionSites (hero cinematográfico), CTA Gallery (botões e tabela de comparação), Footer Design (rodapé) e 60fps (microinterações).

**Custo por km** = preço FIPE ÷ autonomia Inmetro. Mostra quanto você paga por cada km de autonomia.

**Fronteira eficiente:** a estrada e a linha verde do gráfico mostram os carros em que nenhum outro é mais barato *e* vai mais longe (função `efficientFrontier` em `web/static/js/app.js`). O cálculo sai dos dados do mês, então se atualiza sozinho.

### Ficha técnica

A FIPE não informa autonomia nem bateria. A autonomia vem da [tabela oficial PBEV 2026 do Inmetro](https://www.gov.br/inmetro/pt-br/assuntos/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular) e fica em `database/seeds/specs.csv` (a bateria, só onde a montadora divulga). Versões sem dado aparecem com "—". Para completar, adicione linhas no CSV e rode `python scrapers/load_specs.py`.

### Imagens

**Fotos oficiais (recomendado):** coloque fotos de divulgação das montadoras em `web/static/img/modelos/<slug-do-modelo>.jpg` (ex.: `byd-dolphin.jpg`) e o crédito em `database/seeds/press_images.csv`. Elas têm prioridade sobre a Wikimedia. Veja `web/static/img/modelos/LEIA-ME.md` e a lista de slugs em `/api/models`.

**Fotos da Wikimedia Commons:** para os modelos sem foto oficial, `database/seeds/commons_photos.csv` guarda o link da foto, o autor e a licença. A imagem não é baixada: o navegador do visitante abre direto da Wikimedia. `python scrapers/commons_links.py` preenche os links.

**Logos das marcas:** ficam em `web/static/img/marcas/<slug-da-marca>.svg` (Simple Icons, CC0). A API devolve `logo_url` em `/api/brands`; marcas sem SVG aparecem com um selo de iniciais. Veja `web/static/img/marcas/LEIA-ME.md`.

**Wikimedia (automático):**

`scrapers/fetch_images.py` usa a página de cada modelo na Wikipédia (mapeada em `database/seeds/wikipedia_pages.csv`) e grava a foto principal com autor e licença. As requisições são sequenciais, com User-Agent identificado e respeitando o `Retry-After` da Wikimedia.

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

### Histórico de preços

```bash
python scrapers/fipe_history.py      # busca o histórico mensal de cada versão
```

Usa o endpoint `/history` da API FIPE. Sem token, ela devolve os últimos 3 meses. A cada mês que você rodar a coleta, o histórico cresce.

## API (FastAPI)

```bash
pip install -r api/requirements.txt
uvicorn api.main:app --reload
```

Abra http://localhost:8000/docs para testar tudo pelo navegador (Swagger).

| Endpoint | O que faz |
| --- | --- |
| `GET /brands` | Marcas com a quantidade de modelos |
| `GET /categories` | Categorias em ordem de exibição |
| `GET /vehicles` | Lista com o preço mais recente. Filtros: `brand`, `category`, `min_price`, `max_price`, `zero_km`, `q`, `order` (`price_asc`, `price_desc`, `name`), `limit` |
| `GET /vehicles/{id}` | Detalhe da versão, histórico e variação % no período |
| `GET /vehicles/{id}/history` | Só a série de preços |

Exemplo: SUVs 0 km até R$ 300 mil, do mais barato ao mais caro:

```
GET /vehicles?category=suv&zero_km=true&max_price=300000
```

### Testes

```bash
pytest tests          # precisa do banco rodando e carregado
```

## Fonte dos dados

Preços médios da [Tabela FIPE](https://veiculos.fipe.org.br/), via API pública [fipe.api.br](https://fipe.api.br) (MIT).
