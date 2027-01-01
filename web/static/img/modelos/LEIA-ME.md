# Fotos oficiais dos modelos

Coloque aqui as fotos de divulgação das montadoras, com o **slug do modelo** como nome:

| Modelo | Nome do arquivo |
| --- | --- |
| BYD Dolphin Mini | `byd-dolphin-mini.jpg` |
| BYD Seal | `byd-seal.jpg` |
| Volvo EX30 | `volvo-ex30.jpg` |
| GWM Ora 03 | `gwm-ora-03.jpg` |

Vale `.jpg`, `.jpeg`, `.webp` ou `.png`. A lista completa de slugs está em `http://localhost:8000/api/models` (ou na URL da página do modelo, `/modelo/<slug>`).

Quando a foto existir aqui, o site usa ela no lugar da imagem da Wikimedia. Não precisa reiniciar nada.

## Crédito

Adicione uma linha em `database/seeds/press_images.csv` dizendo de onde veio a foto. Ela aparece na página do modelo.

## Onde achar

- Volvo: Volvo Cars Global Newsroom (media galleries)
- BYD Brasil: sala de imprensa / material de imprensa do site oficial
- GWM Brasil: área de imprensa do site oficial
- BMW: BMW Group PressClub (newsroom.bmwgroup.com)
- Mercedes-Benz: Mercedes-Benz Group Media (media.mercedes-benz.com)
- Porsche: Porsche Newsroom (newsroom.porsche.com)
- Audi: Audi MediaCenter (audi.com), fotos de estúdio com fundo branco
- Chevrolet, Renault, Kia e Hyundai: páginas dos modelos nos sites oficiais do Brasil
- MG e Zeekr: páginas dos modelos nos sites oficiais europeus

## Sem foto oficial? Use a Wikimedia Commons

1. Procure o carro em <https://commons.wikimedia.org> e confira se é a geração certa.
2. Adicione uma linha em `database/seeds/commons_photos.csv` com o slug e o nome do arquivo. Use a coluna `note` quando a foto for de uma versão vendida com outro nome ou com outro motor.
3. Rode `python scrapers/commons_links.py`.

As fotos da Wikimedia que estão nesta pasta tiveram o fundo trocado por um estúdio escuro. Por isso o crédito em `press_images.csv` termina com "fundo trocado por estúdio": a licença Creative Commons pede para avisar quando a foto foi editada. Um arquivo nesta pasta sempre vence o link.

O script só preenche o link, o autor e a licença, sem baixar a imagem. Para trocar uma foto, mude o `commons_file` e apague o `image_url` da linha antes de rodar.

Use fotos liberadas para uso editorial e cite a fonte. Prefira imagens horizontais, de pelo menos 1600 px de largura.
