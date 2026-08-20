# SINAL // ÚLTIMO NÓ — Documento de História

> Rascunho vivo. Vai crescendo conforme decidimos mais coisas.

## Premissa central

O universo segue a lógica da **Teoria da Floresta Negra**: toda civilização é
um caçador silencioso escondido no escuro. Emitir um sinal — se revelar — é
assinar sua sentença de morte, porque nunca dá pra saber se quem escuta é
amigo ou predador, e a desconfiança entre civilizações se multiplica sem fim.

A civilização do jogador cometeu esse erro. Em algum momento do passado,
emitiram um sinal (talvez sem querer, talvez num pedido de socorro
desesperado) e isso atraiu os invasores que destruíram o planeta natal.

O que restou desse povo vive agora dentro de uma **nave-mãe / arca** — o
"Nó" que dá nome ao jogo — o último elo entre os sobreviventes e tudo que
restou de casa.

## Arco narrativo (visão geral)

1. **Fuga** — o planeta caiu, a arca escapou avariada.
2. **Recuperação (Fase 1)** — a arca está parada, se reparando, enquanto
   restos da ameaça (ou detritos hostis) ainda rondam. O jogador defende um
   ponto fixo.
3. **Escolta (Fase 2+)** — a arca volta a se mover, rumo a um planeta
   candidato a novo lar. O jogador escolta enquanto ela avança.
4. **Assentamento** — chegada ao novo planeta. Tensão: reconstruir em
   silêncio, ou arriscar emitir sinal de novo?
5. **Virada** — um evento (ainda a definir) faz a civilização decidir parar
   de fugir e começar a caçar de volta.
6. **Ápice — Caçador da Floresta** — o jogador (agora representando a própria
   civilização) invade e destrói os invasores que os acharam da primeira vez.
   Ironia central do jogo: pra sobreviver na Floresta Negra, eles se tornam
   aquilo que os destruiu.

### Em aberto / pra decidir depois
- O que exatamente causou o momento de virada (fase 5)? Um ataque grande
  demais pra fugir? Uma descoberta tecnológica? Um "não aguento mais fugir"
  coletivo?
- Se a arca for destruída, é game over (decidido: **sim**, game over).
- Nome/identidade da civilização inimiga (os "caçadores" originais).

## Estrutura de fases (jogabilidade)

Modelo híbrido, pra permitir uma campanha longa sem exigir desenho manual de
centenas de fases:

- **Fases de história** (feitas à mão): marcam os pontos de virada do arco
  acima. Têm objetivo próprio (defender um ponto fixo, escoltar, invadir),
  talvez diálogo/texto entre elas, e às vezes um chefe.
- **Fases procedurais** (geradas): preenchem o caminho entre marcos de
  história, com dificuldade escalando (reaproveita o sistema
  `LEVELS[].difficulty` já existente no código, expandido pra gerar infinito
  em vez de lista fixa).

### Fases definidas até agora

| # | Nome | Objetivo | Notas |
|---|------|----------|-------|
| 1 | Órbita Baixa | Defender a arca parada (reparo) | primeira fase, tutorial |
| 2 | Cinturão de Detritos | Escolta em movimento (início) | |
| 3 | Zona Cega | Escolta em movimento | |
| 4 | Núcleo do Nó | Chegada ao planeta candidato | pode ganhar chefe |

*(fases 2–4 hoje são genéricas no código; podem virar as fases de escolta
descritas no arco quando dermos nome/contexto a cada uma)*

## Tom e estilo

- Visual: vetor minimalista (placeholder geométrico hoje, sprites depois),
  paleta escura, grade digital, campo de estrelas.
- Nome do jogo carrega duplo sentido: "sinal" é tanto comunicação quanto o
  próprio erro fatal que causou a tragédia.
