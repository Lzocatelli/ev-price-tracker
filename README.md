# EV Price Tracker 🇧🇷⚡

Plataforma para comparar preços de carros elétricos no Brasil, usando a Tabela FIPE como fonte principal.

## Roadmap

- [x] **Passo 1: Coleta da FIPE.** Script Python que consulta a [API FIPE](https://fipe.api.br) e salva só os carros elétricos em CSV.
- [ ] **Passo 2: Banco PostgreSQL.** Tabelas de marcas, modelos, versões e histórico de preços.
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

## Fonte dos dados

Preços médios da [Tabela FIPE](https://veiculos.fipe.org.br/), via API pública [fipe.api.br](https://fipe.api.br) (MIT).
