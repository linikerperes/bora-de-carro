# Bora de Carro

Planejador de viagem de carro que roda inteiro no navegador. Não tem servidor, conta nem chave de API, e funciona com o computador desligado.

Endereço: https://linikerperes.github.io/bora-de-carro/

## Abas

- **Rota**: origem, paradas e destino, com ida e volta. Mostra pedágio, combustível, mapa, trechos e praças. Abre a rota no Google Maps e no Waze e tem um link para conferir no QualP.
- **Dias**:
  - data e hora de saída, "voltar até", máximo de horas ao volante por dia e pausas de 15 min a cada 2 h;
  - noites em cada cidade;
  - plano de cada dia dividido em manhã, tarde e noite;
  - quando um dia passa do limite, sugere uma cidade para dormir no caminho e põe com um toque.
- **Explorar**:
  - cachoeiras, mirantes, praias, natureza, museus, atrações para crianças e outras, ao longo da rota, perto de uma cidade ou perto de você (GPS);
  - mostra quanto o desvio acrescenta (km e minutos), o combustível a mais, a nova hora de chegada, as horas ao volante e o orçamento, tudo antes de você aceitar;
  - "Pôr no roteiro" recalcula a viagem.
- **Gastos**:
  - pedágio e combustível calculados;
  - hospedagem, comida, passeios e outros gastos com os valores que você digita, marcados como estimado, confirmado ou pago;
  - reserva em %, custo por pessoa e quanto sobra do orçamento.
- **Suas viagens**: toque no nome da viagem, no topo, para criar, copiar, renomear ou apagar.
- **Compartilhar com a família**: gera um link que abre a viagem inteira em outro celular.

No iPhone: Safari → Compartilhar → Adicionar à Tela de Início.

A página não inventa preço de nada.
- Combustível = km ÷ consumo × preço do litro que você informou.
- Hospedagem, comida e passeios usam só o que você digita.
- Praças de pedágio duvidosas ficam "a conferir", fora da soma, até você marcar.

## Fontes (todas grátis e abertas)

- **Pedágios**: [RotaFrete-Pedagios](https://github.com/Fiscotrans/RotaFrete-Pedagios).
  - A página baixa a base de novo a cada 12 h e guarda uma cópia de reserva neste repositório.
  - Os dados vêm das praças do Sem Parar (CC BY 4.0) e do OpenStreetMap (© colaboradores, ODbL).
  - Uma estrada sem praça listada pode ter pedágio mesmo assim.
- **Rotas**: servidor público do OSRM, com o routing.openstreetmap.de de reserva. Respeita o limite de 1 pedido por segundo.
- **Lugares e atrações**: Photon (komoot), com dados do OpenStreetMap.
- **Fotos e resumos**: Wikipédia. Só entram quando a página fica a menos de 5 km do lugar.
- **Mapa**: Leaflet, com mapa do OpenStreetMap.

Tudo fica guardado só no aparelho, no localStorage.

## Código

O código fica em `js/`, em módulos:

| Arquivo | O que faz |
|---|---|
| `main.js` | Abas, cálculo automático e compartilhar |
| `modelo.js` | Viagens salvas e link `#t=` |
| `plano.js` | Dias, gastos e avisos |
| `servicos.js` | Chamadas a OSRM, Photon, Wikipédia e base de pedágios |
| `ui-*.js` | Uma tela por aba |

O `calc.js` cruza a rota com as praças de pedágio.

Para rodar localmente, sirva a pasta e abra http://localhost:8790:

```bash
python3 -m http.server 8790
```

Conferido em Curitiba → Florianópolis: 301,5 km, 4 praças, R$ 23,60, o mesmo valor do QualP.
