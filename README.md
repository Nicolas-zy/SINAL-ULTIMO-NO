# SINAL // ÚLTIMO NÓ

Jogo de sobrevivência espacial (top-down shooter) feito em HTML5 Canvas +
JavaScript puro, sem dependências externas.

## Como rodar

Abra `index.html` direto no navegador. Não precisa de servidor nem de
instalação — é só dar duplo clique ou arrastar pro navegador.

> O salvamento de progresso usa `localStorage`, então funciona rodando o
> arquivo de verdade no navegador. Não funciona dentro de pré-visualizações
> de artifact (ex: dentro do chat da Claude).

## Estrutura de pastas

```
sinal-ultimo-no/
├── index.html              # estrutura da página, carrega o CSS e o JS
├── src/
│   ├── css/
│   │   └── style.css       # todo o visual (HUD, telas, cores)
│   ├── js/
│   │   └── game.js         # toda a lógica do jogo
│   └── assets/
│       ├── sprites/        # imagens (vazio por enquanto — formas
│       │                   # geométricas são usadas como placeholder)
│       └── audio/          # sons/música (vazio por enquanto)
├── docs/
│   └── historia.md         # história, worldbuilding e planejamento de fases
└── README.md                # este arquivo
```

## Como trocar as formas geométricas por sprites

No topo de `src/js/game.js` tem um objeto `ASSETS` e uma função
`loadSprite(chave, url)`. Coloque a imagem em `src/assets/sprites/` e
descomente/ajuste a linha correspondente:

```js
loadSprite('player', 'src/assets/sprites/nave.png');
```

O jogo passa a desenhar a imagem automaticamente no lugar da forma
geométrica — não precisa mexer em mais nada.

## Sistema de fases

As fases ficam definidas no array `LEVELS` em `src/js/game.js`. Cada uma tem
nome, número de ondas e um multiplicador de dificuldade. Adicionar uma fase
nova é só acrescentar um objeto nessa lista (veja `docs/historia.md` pra
contexto de história de cada fase).

## Controles

- **WASD** ou setas: mover
- **Mouse**: mirar (o tiro é automático, sempre na direção do cursor)
- **ESC**: pausar

## Próximos passos (ideias em aberto)

Veja `docs/historia.md` pra acompanhar o planejamento da história e das
fases futuras.
