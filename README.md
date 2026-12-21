# Bora de Carro

Página que calcula quanto custa a viagem de carro: pedágio e combustível, em reais. Roda inteira no navegador, sem servidor, sem conta e sem chave de API.

- Digite a origem, as paradas e o destino, e marque "ida e volta" se for o caso.
- Informe o consumo do carro (km/l) e o preço do litro. Nada de preço inventado.
- Praças duvidosas aparecem em "a conferir", fora da soma, com uma caixinha para somar.
- "Compartilhar rota" gera um link que abre a mesma rota em outro celular.
- No iPhone, use Safari → Compartilhar → Adicionar à Tela de Início.

## Fontes

- Pedágios: [RotaFrete-Pedagios](https://github.com/Fiscotrans/RotaFrete-Pedagios), baixada a cada 12 h, com uma cópia de reserva neste repositório. Praças do Sem Parar (CC BY 4.0) e © colaboradores do OpenStreetMap (ODbL). Uma estrada sem praça listada pode ter pedágio mesmo assim.
- Rotas: servidor público do OSRM (dados OpenStreetMap), com o routing.openstreetmap.de de reserva.
- Busca de lugares: Photon (komoot).
- Mapa: Leaflet com mapa do OpenStreetMap.

Conferido em Curitiba → Florianópolis: 301,5 km, 4 praças, R$ 23,60. O QualP dá o mesmo valor.
