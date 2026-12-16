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

Use fotos liberadas para uso editorial e cite a fonte. Prefira imagens horizontais, de pelo menos 1600 px de largura.
