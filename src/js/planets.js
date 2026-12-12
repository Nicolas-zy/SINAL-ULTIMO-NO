// planets.js — configuração dos planetas de SINAL // ÚLTIMO NÓ.
// Carregue ANTES do script principal do jogo:
//   <script src="planets.js"></script>
// Cada planeta é só dados (zonas, chefe, parallax, mecânica). Para criar um novo:
// copie um bloco de PLANETS, troque o id e os valores. A lógica das mecânicas
// (type: 'darkness' | 'space') e o desenho dos chefes (boss.look) ficam no script principal.

// Sprites do planeta (opcionais). Coloque os arquivos nestes caminhos e eles passam a aparecer sozinhos no lugar do
// desenho vetorial; se o arquivo não existir, o jogo continua com o desenho por código (nada quebra).
//   src/assets/planet/<id>/sprites/<chave>.png
// Chaves: boss (virado pra ESQUERDA), drone (virado pra ESQUERDA), tower (em pé), obstacle0/1/2 (por zona),
// spike0/1/2 (apontando pra CIMA; é espelhado no teto). A sprite do Nó (global, usada nas cenas finais) fica em
// src/assets/planet/no/no.png (centralizada, de frente).
function planetSprites(id){
  const o = {};
  ['boss', 'drone', 'tower', 'obstacle0', 'obstacle1', 'obstacle2', 'spike0', 'spike1', 'spike2'].forEach(k => { o[k] = `src/assets/planet/${id}/sprites/${k}.png`; });
  return o;
}

// Parallax padrão para planetas novos. Por enquanto desenha só por código
// (art:false, sem pedir arquivo nenhum). Quando a arte chegar, coloque em
//   src/assets/planet/<id>/01_sky, 02_far, 03_mid, 04_near, 05_detail, 06_ground
// (.png/.jpg/.jpeg/.webp) e troque `art` para true — nada mais muda.
// Uso: parallax: planetParallax('materia', { skyTop:'#..', far:'#..', ground:'#..' })
function planetParallax(id, c){
  const dir = `src/assets/planet/${id}/`;
  const P = Object.assign({ skyTop:'#120a1e', skyBottom:'#2e1238', far:'#241536', mid:'#2f1a42', ground:'#1c0f24' }, c || {});
  return { art: false, layers: [
    { key: 'sky',           path: dir+'01_sky',    speed: 0.05, fallback: { type: 'gradient', top: P.skyTop, bottom: P.skyBottom } },
    { key: 'mountainsFar',  path: dir+'02_far',    speed: 0.25, fallback: { type: 'mountains', scroll: 0.5,  baseY: 420, amp1: 60, freq1: 0.004, amp2: 25, freq2: 0.011, color: P.far, alpha: 0.8 } },
    { key: 'mountainsMid',  path: dir+'03_mid',    speed: 0.45, fallback: { type: 'mountains', scroll: 0.72, baseY: 480, amp1: 45, freq1: 0.006, amp2: 18, freq2: 0.016, color: P.mid, alpha: 0.9 } },
    { key: 'mountainsNear', path: dir+'04_near',   speed: 0.6 },
    { key: 'detail',        path: dir+'05_detail', speed: 0.8 },
    { key: 'groundFg',      path: dir+'06_ground', speed: 0.95, fallback: { type: 'ground', color: P.ground } },
  ] };
}

window.PLANETS = {
  eco: {
    id: 'eco',
    sprites: planetSprites('eco'),
    gameover: { title: 'O ECO SE APAGOU', boss: 'o guardião do planeta não deixou ninguém passar. o eco do Nó continua lá embaixo, sem resposta.', run: 'o sinal se apagou em {zone}, antes de chegar ao coração do planeta.' },
    // Parallax: cada camada tenta a imagem em `path` (sem extensão); se não
    // houver (ou art:false), desenha por código com `fallback`.
    parallax: { art: true, layers: [
      { key: 'sky',           path: 'src/assets/planet/01_sky_planet',     speed: 0.05, fallback: { type: 'gradient', top: '#120a1e', bottom: '#2e1238' } },
      { key: 'mountainsFar',  path: 'src/assets/planet/02_mountains_far',  speed: 0.25, fallback: { type: 'mountains', scroll: 0.5,  baseY: 420, amp1: 60, freq1: 0.004, amp2: 25, freq2: 0.011, color: '#241536', alpha: 0.8 } },
      { key: 'mountainsMid',  path: 'src/assets/planet/03_mountains_mid',  speed: 0.45, fallback: { type: 'mountains', scroll: 0.72, baseY: 480, amp1: 45, freq1: 0.006, amp2: 18, freq2: 0.016, color: '#2f1a42', alpha: 0.9 } },
      { key: 'mountainsNear', path: 'src/assets/planet/04_mountains_near', speed: 0.6 },
      { key: 'crystals',      path: 'src/assets/planet/05_crystals_big',   speed: 0.8 },
      { key: 'groundFg',      path: 'src/assets/planet/06_ground_fg',      speed: 0.95, fallback: { type: 'ground', color: '#1c0f24' } },
    ] },
    bossAt: 7500, // distância (px) em que o chefe aparece — fase curta de propósito
    boss: {
      hp: 40, r: 70, reward: 200, introTime: 2.6,
      enrageAt: 0.5, enrageCdMult: 0.75, // abaixo de 50% de vida os ataques vêm 25% mais rápido
      attacks: ['fan', 'burst', 'charge'], // ordem do ciclo (o primeiro disparo é o 2º da lista)
      fan:   { offsets: [-0.28, 0, 0.28], speed: 300, bulletR: 6, cd: 1.7 },
      burst: { count: 5, speed: 400, bulletR: 5, interval: 0.14, cd: 2.8 },
    },
    zones: [
      { x: 0, name: 'CAMPOS DE CRISTAL', weights: [0.38,0.37,0.25,0], spawnMult: 1, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'crystal', float:false, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#2a5f7a', spikeEdge:'#8fe3ff', rock:'#7fd0e8', rockEdge:'#d8f6ff' } },
      { x: 3000, name: 'CREPÚSCULO', weights: [0.20,0.32,0.28,0.20], spawnMult: 0.85, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#3b2a5c', spikeEdge:'#b58cff', rock:'#4a3868', rockEdge:'#9d7fd6' } },
      { x: 5500, name: 'ZONA VERMELHA', weights: [0.12,0.30,0.30,0.28], spawnMult: 0.7, towerCd: 1.7, dronePairChance: 0.4, ceilingSpikes: true, embers: true,
        style: { shape:'rock', float:false, cracks:true, spikeGlow:true },
        pal: { spikeFill:'#2a1618', spikeEdge:'#ff6a3d', rock:'#241416', rockEdge:'#ff6a3d' } },
    ],
    // Cor de ambiente por cima do cenário, interpolada pela distância:
    // azul (dia) -> roxo (crepúsculo) -> vermelho (chefe).
    tints: [
      { x: 0,    c: [0, 0, 0, 0] },
      { x: 2300, c: [0, 0, 0, 0] },
      { x: 3800, c: [150, 60, 190, 0.30] },
      { x: 5200, c: [150, 60, 190, 0.30] },
      { x: 6800, c: [220, 80, 60, 0.36] },
    ],
    outro: [
      { text: 'a atmosfera ficou para trás. o guardião do planeta não vai mais nos seguir.' },
      { text: 'o Nó espera em órbita. lá embaixo, ainda há muito sem resposta.' },
    ],
  },

  // NADA — planeta escuro: só se vê dentro do círculo de luz da nave.
  nada: {
    id: 'nada',
    sprites: planetSprites('nada'),
    gameover: { title: 'A LUZ SE APAGOU', boss: 'a Sombra levou a luz da nave. no nada, ninguém ouviu.', run: 'a escuridão engoliu o sinal em {zone}.' },
    intro: [
      { text: '— o que você guarda aí embaixo?' },
      { text: '— nada.' },
      { text: '— e o que o nada guarda de nós?' },
      { text: '— tudo o que a luz já esqueceu. desça e veja.' },
    ],
    parallax: planetParallax('nada', { skyTop:'#020308', skyBottom:'#0a0d18', far:'#0b0f1a', mid:'#10151f', ground:'#07090f' }),
    mechanic: { type: 'darkness', radius: [260, 210, 165], softness: 0.55, dark: 0.97, bossLight: 1.8, blackoutScale: 0.4,
      drain: { range: 450, min: 0.55 }, // sugador de luz: perto do chefe a luz encolhe até 55%
      pitchScale: 0.35,                  // dentro de uma mancha de breu a luz cai a 35%
      echo: { interval: 2.5, speed: 900, range: 700, glow: 1.5, fade: 0.6 } }, // ping de eco automático
    bossAt: 7500,
    boss: {
      look: 'void', // visual do chefe: vazio com espinhos de sombra e um olho
      hp: 40, r: 70, reward: 200, introTime: 2.6,
      enrageAt: 0.5, enrageCdMult: 0.75,
      attacks: ['fan', 'burst', 'pitch', 'decoys', 'blackout'], // o 1º disparo é o 2º da lista
      fan:      { offsets: [-0.28, 0, 0.28], speed: 300, bulletR: 6, cd: 1.7 },
      burst:    { count: 5, speed: 400, bulletR: 5, interval: 0.14, cd: 2.8 },
      blackout: { time: 3, cd: 2.4 }, // apaga a luz da nave por `time` s (ver mechanic.blackoutScale)
      decoys:   { time: 7, cd: 2.2 }, // 2 vultos falsos por `time` s; o eco mostra qual é o real
      pitch:    { count: 3, r: 120, time: 7, cd: 2.4 }, // manchas de breu
    },
    zones: [
      { x: 0, name: 'VÁCUO', weights: [0.38,0.37,0.25,0], spawnMult: 1, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:false, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#0d1117', spikeEdge:'#6b7a99', rock:'#10141c', rockEdge:'#5c6b8a' } },
      { x: 3000, name: 'BREU', weights: [0.20,0.32,0.28,0.20], spawnMult: 0.85, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#0d1117', spikeEdge:'#7f8fb3', rock:'#141a26', rockEdge:'#7f8fb3' } },
      { x: 5500, name: 'ABISMO', weights: [0.12,0.30,0.30,0.28], spawnMult: 0.7, towerCd: 1.7, dronePairChance: 0.4, ceilingSpikes: true, embers: false,
        style: { shape:'rock', float:false, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#0a0c12', spikeEdge:'#9fb4ff', rock:'#0c1018', rockEdge:'#9fb4ff' } },
    ],
    tints: [
      { x: 0,    c: [0, 0, 0, 0] },
      { x: 6800, c: [40, 50, 90, 0.20] },
    ],
    outro: [
      { text: 'o nada ficou para trás. a luz voltou a ser só luz.' },
      { text: 'o Nó espera em órbita. lá embaixo, ainda há muito sem resposta.' },
    ],
  },

  // ESPAÇO — o espaço não é confiável: correntes de gravidade, dobras e escala distorcida.
  espaco: {
    id: 'espaco',
    sprites: planetSprites('espaco'),
    gameover: { title: 'O ESPAÇO TE DOBROU', boss: 'o guardião da dobra torceu o caminho. ninguém voltou por ele.', run: 'o espaço se dobrou sobre o sinal em {zone}.' },
    intro: [
      { text: '— onde estamos?' },
      { text: '— em lugar nenhum que você já tenha medido.' },
      { text: '— então por que ele dobra?' },
      { text: '— porque quem mede o espaço é medido por ele. cuidado onde pisa.' },
    ],
    parallax: planetParallax('espaco', { skyTop:'#05071a', skyBottom:'#1a1246', far:'#1b1b4d', mid:'#262166', ground:'#0c0a26' }),
    mechanic: { type: 'space',
      bands:  { gap: [1100, 1700], force: 900, invertChance: 0.3 }, // correntes de gravidade
      portal: { gap: [1900, 2700], invuln: 0.6 },                    // dobras (entrada azul, saída dourada)
      warp:   { gap: [2600, 3600], fast: 1.5, slow: 0.6, smallScale: 0.7, bigScale: 1.35 }, // escala distorcida
      well:   { force: 520 },                                        // poço do chefe
      axisFlip: { at: 0.5, grace: 1.5 }, // com o chefe em 50% da vida, os dois eixos invertem até o fim da luta
    },
    bossAt: 7500,
    boss: {
      look: 'warp',
      hp: 45, r: 70, reward: 250, introTime: 2.6,
      enrageAt: 0.5, enrageCdMult: 0.75,
      attacks: ['fan', 'warp', 'well', 'burst'], // o 1º disparo é o 2º da lista
      fan:   { offsets: [-0.28, 0, 0.28], speed: 300, bulletR: 6, cd: 1.7 },
      burst: { count: 5, speed: 400, bulletR: 5, interval: 0.14, cd: 2.8 },
      warp:  { hold: 3.5, cd: 2.0 },                 // salto de dobra: fica `hold` s no novo ponto
      well:  { time: 4.5, range: 380, cd: 2.4 },     // poço gravitacional
    },
    zones: [
      { x: 0, name: 'MARGEM', weights: [0.38,0.37,0.25,0], spawnMult: 1, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'crystal', float:true, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#1b1a4d', spikeEdge:'#7fe8ff', rock:'#2a2a78', rockEdge:'#9d8bff' } },
      { x: 3000, name: 'DOBRA', weights: [0.20,0.32,0.28,0.20], spawnMult: 0.85, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#2a1a5c', spikeEdge:'#c58bff', rock:'#3a2a86', rockEdge:'#d8b8ff' } },
      { x: 5500, name: 'HORIZONTE', weights: [0.12,0.30,0.30,0.28], spawnMult: 0.7, towerCd: 1.7, dronePairChance: 0.4, ceilingSpikes: true, embers: false,
        style: { shape:'crystal', float:false, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#3a1a40', spikeEdge:'#ffc46b', rock:'#44205a', rockEdge:'#ffc46b' } },
    ],
    tints: [
      { x: 0,    c: [0, 0, 0, 0] },
      { x: 6800, c: [120, 90, 255, 0.22] },
    ],
    outro: [
      { text: 'o espaço se desdobrou de novo. o guardião da dobra caiu.' },
      { text: 'o Nó espera em órbita. lá embaixo, ainda há muito sem resposta.' },
    ],
  },

  // ENERGIA — esfriou até não ser visto. Cena VERTICAL: a nave desce por uma caverna de gelo.
  // (vertical: true gira o desenho e os controles; a lógica da cena continua a mesma.)
  energia: {
    id: 'energia',
    sprites: planetSprites('energia'),
    gameover: { title: 'O FRIO TE ALCANÇOU', boss: 'o Coração de Gelo fechou as pétalas. o sinal esfriou e parou.', run: 'o sinal esfriou até parar em {zone}.' },
    vertical: true,
    cave: { amp: 95, // paredes serpenteando: a caverna alarga e estreita
      sections: [ { x: 1700, len: 650, k: 55 }, { x: 3900, len: 900, k: -100 }, { x: 5200, len: 600, k: 55 } ] }, // estreitamento, câmara ampla, estreitamento
    answer: 'quem não gasta energia não é visto: o frio é o esconderijo que não pede nada.', // vai para o Diário ao vencer o chefe
    // Mecânica do SINAL: atirar e se mover rápido sobem o medidor; ficar quieto esfria. Sinal alto acorda
    // as sentinelas de gelo, faz as faíscas te buscarem e acelera o chefe.
    mechanic: { type: 'signal',
      shootRate: 26, moveRate: 9, cool: 16,   // por segundo: atirando, em movimento, resfriando
      wake: 45,                               // acima deste sinal tudo acorda
      seek: 90,                               // quanto as faíscas buscam você com o sinal no máximo
      bossHaste: 0.5,                         // com sinal 100 o chefe recarrega 50% mais rápido
      sentinel: { gap: [650, 1000], hp: 3, r: 26, cdMax: 2.4, cdMin: 1.0, speed: 230 },
      freeze: { drag: 3 }, // congelamento do chefe: arrasto da nave
    },
    intro: [
      { text: '— o que você gasta para existir?' },
      { text: '— nada. eu parei de gastar.' },
      { text: '— e o que sobra de quem para?' },
      { text: '— o frio. e o frio não é visto. desça devagar.' },
    ],
    bossAt: 7500,
    boss: {
      look: 'frost', // Coração de Gelo: pétalas de gelo que fecham e abrem
      hp: 40, r: 70, reward: 200, introTime: 2.6,
      enrageAt: 0.5, enrageCdMult: 0.75,
      attacks: ['fan', 'burst', 'icicles', 'freeze'], // o 1º disparo é o 2º da lista
      fan:   { offsets: [-0.28, 0, 0.28], speed: 300, bulletR: 6, cd: 1.7 },
      burst: { count: 5, speed: 400, bulletR: 5, interval: 0.14, cd: 2.8 },
      freeze: { time: 3, signalPulse: 25, cd: 2.6 }, // pulso de gelo: +25 de sinal e nave pesada por 3 s
      icicles: { count: 3, warn: 0.9, speed: 560, r: 9, cd: 2.2 }, // estalactites: lanças de gelo por faixas avisadas (+2 faixas na fúria)
      petals: { closed: 2.8, open: 3.2, shardSpeed: 210 }, // fechado = imune; aberto = vulnerável e solta 8 estilhaços ao abrir
    },
    zones: [
      { x: 0, name: 'GELEIRA', weights: [0.38,0.37,0.25,0], spawnMult: 1, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:false, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#2c5f86', spikeEdge:'#bdf2ff', rock:'#17324f', rockEdge:'#8fd8ff' } },
      { x: 3000, name: 'CÂMARA GELADA', weights: [0.28,0.40,0.32,0], spawnMult: 0.85, towerCd: 2.1, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:false, cracks:false, spikeGlow:false },
        pal: { spikeFill:'#35508f', spikeEdge:'#d6e4ff', rock:'#1c2a5a', rockEdge:'#a9bfff' } },
      { x: 5500, name: 'NÚCLEO FRIO', weights: [0.22,0.42,0.36,0], spawnMult: 0.7, towerCd: 1.7, dronePairChance: 0.4, ceilingSpikes: true, embers: false,
        style: { shape:'rock', float:false, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#16405c', spikeEdge:'#7fffe6', rock:'#0e2a3f', rockEdge:'#7fffe6' } },
    ],
    tints: [
      { x: 0,    c: [0, 0, 0, 0] },
      { x: 6800, c: [90, 180, 255, 0.16] },
    ],
    outro: [
      { text: 'o frio ficou para trás. o guardião do gelo não vai mais nos seguir.' },
      { text: 'o Nó espera em órbita. lá embaixo, ainda há muito sem resposta.' },
    ],
  },
  // MATÉRIA — corrida longa em escala enorme: sem inimigos e sem chefe, só hazards (mecânica 'matter').
  // Cada zona é uma etapa da matéria: `mix` = peso de cada padrão (swarm, gate, jaws, crush, bars, spinner,
  // cubes, field, atom, lanes, mono), `osc` = quanto a passagem dos portões oscila, `say` = legendas que
  // aparecem ao entrar (a dúvida do player). Cada zona nova vira checkpoint e cura 1 de vida.
  // vh = altura virtual do mundo (maior = tudo menor na tela; padrão 800). move sobrescreve a física da
  // nave só aqui. noSpawn/noBoss desligam o spawn padrão e o chefe: ao chegar em bossAt a fase termina.
  materia: {
    id: 'materia',
    sprites: planetSprites('materia'),
    gameover: { title: 'A MATÉRIA TE ESMAGOU', boss: '', run: 'a matéria desabou sobre o sinal em {zone}.' },
    answer: 'quem é só forma não deixa assinatura: a matéria se esconde sendo simples.', // vai para o Diário ao terminar a fase
    vh: 1600,
    // musicTrack: 'assets/audio/arquivo.mp3', // opcional: trilha em arquivo deste planeta (sem isso toca a trilha sintetizada)
    noSpawn: true, noBoss: true,
    move: { scrollSpeed: 720, accel: 2400, maxVx: 520, maxVy: 780, minX: 500, maxX: 1100 },
    // fundo geométrico por código (type 'geo' = drawMatterGeo): muda a cada zona; scroll = parallax, cell = largura da célula (px)
    parallax: { art: false, layers: [
      { key: 'sky',     path: 'src/assets/planet/materia/01_sky',    speed: 0.05, fallback: { type: 'gradient', top: '#0a0c12', bottom: '#1b2130' } },
      { key: 'geoFar',  path: 'src/assets/planet/materia/02_far',    speed: 0.25, fallback: { type: 'geo', layer: 'far', scroll: 0.12, cell: 420 } },
      { key: 'geoMid',  path: 'src/assets/planet/materia/03_mid',    speed: 0.45, fallback: { type: 'geo', layer: 'mid', scroll: 0.3,  cell: 300 } },
      { key: 'groundFg', path: 'src/assets/planet/materia/06_ground', speed: 0.95, fallback: { type: 'ground', color: '#10131b' } },
    ] },
    intro: [ // a nave "interroga" o planeta antes da descida
      { text: '— por que tudo aqui parece figura geométrica?' },
      { text: '— porque é o que sobra quando se tira o resto.' },
      { text: '— e o que sobra de quem se reduz a forma?' },
      { text: '— nenhuma assinatura. corra: a matéria não gosta de quem passa.' },
    ],
    mechanic: { type: 'matter',
      invuln: 0.45,                              // invulnerabilidade após o golpe (s): curta, pois a corrida é rápida
      dmg: { light: 1, mid: 2, heavy: 3 },       // vida tirada: leve / médio / pesado
      gap: { gate: 300, move: 260, jaws: 240, bridge: 340 }, // altura da passagem dos portões, mandíbulas e pontes
      beam: { lanes: 5, warn: 1.5, fire: 0.35 }, // feixes: nº de faixas, tempo de aviso e de disparo (s)
      ring: { speed: 1050, w: 40, gap: 1.0, enrage: 1.3, dmg: 'mid' }, // chefes: anéis (velocidade px/s, espessura, brecha em rad, aceleração na 2ª metade da luta, dano)
      arms: { len: 1150, w: 28, dmg: 'heavy' },  // chefes: hastes giratórias (comprimento, espessura, dano)
      boss: { sway: 0.9, amp: 350 },             // chefes: o centro sobe e desce (velocidade e amplitude): mais difícil de prever
      first: 2400, shardChance: 0.2,             // onde começa o 1º hazard; chance de um fragmento que cura 1
    },
    bossAt: 168000, // comprimento da corrida (px): ~3,9 min na velocidade atual
    zones: [
      { x: 0,      name: 'PONTOS',     spawnMult: 1, osc: 0,   mix: { swarm: 6, gate: 3, field: 1 },
        say: ['"o que sobra quando se tira o resto." será?', 'o planeta começa em pontos. estilhaços, sem forma ainda.'] },
      { x: 22000,  name: 'LINHAS',     spawnMult: 1, osc: 0,   mix: { bars: 5, swarm: 2, gate: 2, jaws: 1, lanes: 2 },
        say: ['agora são linhas. nada aqui tem espessura, só direção.'] },
      { x: 52000,  name: 'PLANOS',     spawnMult: 1, osc: 160, mix: { spinner: 5, gate: 3, jaws: 2, bars: 1, bridge: 2 },
        say: ['superfícies sobre superfícies. nenhuma textura, nenhum detalhe.'] },
      { x: 82000,  name: 'SÓLIDOS',    spawnMult: 1, osc: 200, mix: { cubes: 5, crush: 3, spinner: 1, gate: 2, bridge: 1 },
        say: ['volumes. será que o planeta é assim, ou o sensor do Nó só entende formas simples?'] },
      { x: 116000, name: 'REDE',       spawnMult: 1, osc: 220, mix: { atom: 5, field: 3, lanes: 2, cubes: 1 },
        say: ['tudo ligado a tudo. e nada deixa assinatura.'] },
      { x: 148000, name: 'O MONÓLITO', spawnMult: 1, osc: 240, mix: { mono: 6, lanes: 2, jaws: 2, bridge: 2 },
        say: ['o monólito se desmonta para nos deixar passar. ou para nos esconder.'] },
    ],
    // Chefes de desvio: aparecem em `x`, pausam os hazards comuns e duram `dur` s; sem vida para tirar, é só sobreviver.
    // script: { at: segundo, do: 'arms' (n hastes, dur, w) | 'ring' | 'lanes' | 'jaws' | 'swarm' }. ax = posição na tela (px virtuais).
    sets: [
      { id: 'cubo', name: 'O CUBO', look: 'cube', x: 90000, dur: 38, ax: 2000,
        say: 'um cubo do tamanho de uma montanha. tudo gira em volta dele. aguente até ele se cansar.',
        script: [
          { at: 0.5, do: 'arms', n: 2, dur: 10, w: 1.2 },
          { at: 3, do: 'ring' }, { at: 5, do: 'ring' }, { at: 7, do: 'ring' },
          { at: 11.5, do: 'lanes' }, { at: 13.5, do: 'jaws' },
          { at: 15.5, do: 'arms', n: 3, dur: 8, w: 1.0 },
          { at: 17, do: 'ring' }, { at: 18.6, do: 'ring' }, { at: 20.2, do: 'ring' },
          { at: 23.5, do: 'lanes' }, { at: 25, do: 'jaws' },
          { at: 26, do: 'ring' }, { at: 27.4, do: 'ring' }, { at: 28.6, do: 'lanes' },
          { at: 30, do: 'ring' }, { at: 31.4, do: 'ring' }, { at: 32.8, do: 'ring' },
          { at: 34, do: 'arms', n: 4, dur: 3.8, w: 1.1 }, { at: 35.5, do: 'jaws' }, { at: 36.6, do: 'lanes' },
        ] },
      { id: 'nucleo', name: 'O NÚCLEO', look: 'core', x: 124000, dur: 38, ax: 2000,
        say: 'o núcleo de tudo isso. quanto mais perto, mais a matéria se dobra.',
        script: [
          { at: 0.5, do: 'ring' }, { at: 1.8, do: 'ring' }, { at: 3.1, do: 'ring' },
          { at: 5, do: 'arms', n: 4, dur: 9, w: 0.9 },
          { at: 7.5, do: 'ring' }, { at: 9, do: 'ring' }, { at: 10.5, do: 'ring' },
          { at: 14.5, do: 'lanes' }, { at: 16, do: 'swarm' }, { at: 17.5, do: 'lanes' },
          { at: 19, do: 'arms', n: 3, dur: 9, w: 1.5 },
          { at: 21, do: 'ring' }, { at: 22.5, do: 'ring' }, { at: 24, do: 'ring' },
          { at: 26, do: 'swarm' }, { at: 27.2, do: 'lanes' },
          { at: 29.5, do: 'ring' }, { at: 30.8, do: 'ring' }, { at: 32, do: 'lanes' },
          { at: 34, do: 'arms', n: 4, dur: 3.8, w: 1.2 }, { at: 36, do: 'swarm' },
        ] },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] } ],
    outro: [
      { text: 'a matéria ficou para trás. o monólito se desfez sem nos seguir.' },
      { text: 'o Nó espera em órbita. lá embaixo, ainda há muito sem resposta.' },
    ],
  },
  // INFORMAÇÃO — corrida em escala enorme com ECO: uma cópia fantasma refaz o seu caminho com atraso e tira vida.
  // O eco chega pela direita e pode ser destruído a tiros (ver `shot` e `ghost`). Usa a mesma mecânica 'matter' da Matéria; `ghost` na mecânica liga o eco e
  // `ghost: [atrasos em s]` em cada zona diz quantos fantasmas há ali. Padrões novos: pixels, sinetube, code.
  informacao: {
    id: 'informacao',
    sprites: planetSprites('informacao'),
    gameover: { title: 'O ARQUIVO TE GUARDOU', boss: '', run: 'o eco te alcançou em {zone}.' },
    answer: 'tudo o que é gravado pode ser achado: quem sobrevive é quem se apaga.', // vai para o Diário ao terminar a fase
    vh: 1600,
    // musicTrack: 'assets/audio/arquivo.mp3', // opcional: trilha em arquivo deste planeta (sem isso toca a trilha sintetizada)
    noSpawn: true, noBoss: true,
    move: { scrollSpeed: 720, accel: 2400, maxVx: 520, maxVy: 780, minX: 500, maxX: 1100 },
    shot: { speed: 1100, interval: 0.14, r: 6 }, // tiro mais rápido e mais largo neste planeta (px/s, s entre tiros, raio): é com ele que se destrói o eco
    // fundo geométrico por código (theme 'info' = drawInfoStyle): terminal verde/ciano que muda a cada zona
    parallax: { art: false, layers: [
      { key: 'sky',      path: 'src/assets/planet/informacao/01_sky',    speed: 0.05, fallback: { type: 'gradient', top: '#050a0c', bottom: '#0b1d1f' } },
      { key: 'geoFar',   path: 'src/assets/planet/informacao/02_far',    speed: 0.25, fallback: { type: 'geo', theme: 'info', layer: 'far', scroll: 0.12, cell: 420 } },
      { key: 'geoMid',   path: 'src/assets/planet/informacao/03_mid',    speed: 0.45, fallback: { type: 'geo', theme: 'info', layer: 'mid', scroll: 0.3,  cell: 300 } },
      { key: 'groundFg', path: 'src/assets/planet/informacao/06_ground', speed: 0.95, fallback: { type: 'ground', color: '#07100f' } },
    ] },
    intro: [ // a nave "interroga" o planeta antes da descida
      { text: '— por que você repete tudo o que eu faço?' },
      { text: '— porque eu guardo tudo.' },
      { text: '— guardar tudo não é perigoso?' },
      { text: '— só para quem deixa rastro. corra: eu já lembro de você.' },
    ],
    mechanic: { type: 'matter',
      invuln: 0.45,
      dmg: { light: 1, mid: 2, heavy: 3 },
      gap: { gate: 300, move: 260, jaws: 240, bridge: 340 },
      beam: { lanes: 5, warn: 1.5, fire: 0.35 },
      ring: { speed: 1050, w: 40, gap: 1.0, enrage: 1.3, dmg: 'mid' },
      arms: { len: 1150, w: 28, dmg: 'heavy' },
      boss: { sway: 0.9, amp: 350 },
      shock: { r: 260, cd: 2 , dur: 0.4 },        // onda de choque (ESPAÇO): raio (px virtuais), recarga (s) e duração da animação (s); destrói ecos dentro do raio
      round: 16,                                 // cantos arredondados nos obstáculos (0 = quinas, como na Matéria)
      ghost: { dmg: 1, r: 16, hp: 3, respawn: 8, from: 1400, approach: 450 }, // eco: dano (1 de vida), raio de contato, acertos para destruir, s para voltar, distância de onde chega pela direita e velocidade (px/s) com que se aproxima
      first: 2400, shardChance: 0.2,
    },
    bossAt: 150000, // comprimento da corrida (px): ~3,5 min
    zones: [
      { x: 0,      name: 'BITS',    spawnMult: 1, osc: 0,   mix: { pixels: 5, swarm: 2, gate: 3 },
        say: ['tudo aqui é feito de quadradinhos que acendem.', 'parece que o planeta me avisa antes de agir.'] },
      { x: 22000,  name: 'SINAL',   spawnMult: 1, osc: 160, mix: { sinetube: 4, bars: 2, gate: 2, lanes: 2 }, ghost: [6],
        say: ['uma onda. o planeta não fala: ele transmite.', 'algo atrás de mim repete o meu caminho.'] },
      { x: 52000,  name: 'CÓDIGO',  spawnMult: 1, osc: 180, mix: { code: 5, pixels: 2, jaws: 2, bridge: 2 }, ghost: [5],
        say: ['linhas e mais linhas. alguém escreveu tudo isso.'] },
      { x: 82000,  name: 'ECO',     spawnMult: 1, osc: 200, mix: { pixels: 3, sinetube: 2, code: 2, lanes: 2, bridge: 1, jaws: 1 }, ghost: [4, 8],
        say: ['mais de um eco agora. quanto mais eu me mexo, mais ele guarda.'] },
      { x: 112000, name: 'ARQUIVO', spawnMult: 1, osc: 220, mix: { code: 3, pixels: 3, sinetube: 2, jaws: 2, lanes: 2, bridge: 1 }, ghost: [3.5, 7],
        say: ['o arquivo de tudo o que já passou por aqui.'] },
    ],
    // Chefe de desvio (ver Matéria): 'echo' liga ecos extras por `dur` s, com os atrasos em `delays`.
    sets: [
      { id: 'arquivo', name: 'O ARQUIVO', look: 'archive', x: 118000, dur: 30, ax: 2000,
        say: 'o arquivo guarda cada passo. tudo o que é gravado pode ser achado.',
        script: [
          { at: 0.5, do: 'ring' }, { at: 2, do: 'ring' }, { at: 3.5, do: 'ring' },
          { at: 6, do: 'echo', delays: [2.5, 5], dur: 10 },
          { at: 8, do: 'lanes' },
          { at: 11, do: 'arms', n: 2, dur: 8, w: 1.3 },
          { at: 12, do: 'ring' }, { at: 13.5, do: 'ring' }, { at: 15, do: 'ring' },
          { at: 17, do: 'lanes' }, { at: 18.5, do: 'jaws' },
          { at: 20, do: 'echo', delays: [3, 6, 9], dur: 9 },
          { at: 21, do: 'ring' }, { at: 22.5, do: 'ring' },
          { at: 24, do: 'swarm' }, { at: 25.5, do: 'lanes' },
          { at: 27, do: 'ring' }, { at: 28, do: 'ring' },
        ] },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] } ],
    outro: [
      { text: 'o arquivo ficou para trás. o que foi gravado lá não nos seguiu.' },
      { text: 'o sinal do Nó está mais nítido. ainda faltam respostas.' },
    ],
  },
  // VIDA — "acordar a floresta": sem inimigos. Mecânica 'bloom' (games.js). A barra "floresta acordada" sobe ao acordar
  // botões (tocar ou atirar um pulso), seguir a seiva, encadear nuvens de pólen e acender lanternas; a névoa seca tira
  // 1 de luz (vida) e murcha flores. Cada zona = um verbo novo (mix). A Árvore-Mãe, no fim, só floresce com a barra em
  // `goal` (senão a corrida se estende com clareiras, até `maxExt` vezes). Cada zona nova cura 1 e vira checkpoint.
  vida: {
    id: 'vida',
    sprites: planetSprites('vida'),
    gameover: { title: 'A FLORESTA ADORMECEU', boss: '', run: 'a luz se apagou em {zone}.' },
    answer: 'a vida não se esconde sendo simples: se esconde sendo muitas.', // vai para o Diário ao terminar a fase
    vh: 1600,
    // musicTrack: 'assets/audio/arquivo.mp3', // opcional: trilha em arquivo deste planeta (sem isso toca a trilha sintetizada)
    noSpawn: true, noBoss: true,
    move: { scrollSpeed: 700, accel: 2400, maxVx: 520, maxVy: 780, minX: 500, maxX: 1100 },
    shot: { speed: 1100, interval: 0.14, r: 6 }, // o tiro vira um pulso de luz: acorda botões e criaturas
    // fundo por código (theme 'life' = drawLifeStyle): pólen, raízes, troncos e samambaias, águas-vivas, casulos; clareia com o progresso
    parallax: { art: false, layers: [
      { key: 'sky',      path: 'src/assets/planet/vida/01_sky',    speed: 0.05, fallback: { type: 'gradient', top: '#04110c', bottom: '#0a2a1f' } },
      { key: 'geoFar',   path: 'src/assets/planet/vida/02_far',    speed: 0.25, fallback: { type: 'geo', theme: 'life', layer: 'far', scroll: 0.12, cell: 420 } },
      { key: 'geoMid',   path: 'src/assets/planet/vida/03_mid',    speed: 0.45, fallback: { type: 'geo', theme: 'life', layer: 'mid', scroll: 0.3,  cell: 300 } },
      { key: 'groundFg', path: 'src/assets/planet/vida/06_ground', speed: 0.95, fallback: { type: 'ground', color: '#06160f' } },
    ] },
    intro: [ // a nave "interroga" o planeta antes da descida
      { text: '— por que aqui nada é reto, nem simples?' },
      { text: '— porque a vida não cabe na régua.' },
      { text: '— você veio me caçar?' },
      { text: '— vim te acordar. acenda um botão de cada vez.' },
    ],
    mechanic: { type: 'bloom',
      invuln: 0.6,                               // invulnerabilidade após o golpe (s)
      dmg: { light: 1, mid: 2, heavy: 3 },       // só a névoa seca machuca (light)
      goal: 380,                                 // unidades de "floresta acordada" para a Árvore-Mãe florescer (a oferta da fase é ~800 com os eventos; menor = mais fácil)
      maxExt: 3,                                 // quantas vezes a corrida se estende (7000 px cada) se a barra não encheu
      bud: 1.5, sapRate: 3, sapW: 90,            // botão acordado; seiva por segundo na trilha e meia-largura da trilha (px)
      cloud: 1, big: 8,                          // nuvem de pólen × posição na sequência; bônus da flor gigante (cadeia completa)
      lamp: 6, lampR: 200, fauna: 1.5,           // lanterna acesa (e raio), criatura acordada
      wither: 4, windV: 220, pushV: 520,         // progresso perdido na névoa seca; vento (px/s) e empurrão das águas-vivas (px/s)
      round: 28, space: 1.0,
      swarm: { cd: 3, travel: 0.45, r: 260 },    // cardume (ESPAÇO): recarga (s), tempo de voo (s) e raio do que acorda (px virtuais)
      guard: { dur: 10, orb: 0.5, reward: 20, sapMul: 1.5, mul: 1.8 }, // Guardião: s de carona, valor de cada orbe, recompensa final, bônus da seiva, velocidade (×)
      song: 1.5, songBonus: 8, markerRel: 1250,  // canto: valor de cada acerto, bônus se acertar ≥70% e posição do anel (px virtuais)
      events: [                                  // eventos em x: 'song' (ritmo, n notas) e 'guardian' (3 lanternas em ordem + carona)
        { id: 'canto1',    x: 64000,  kind: 'song', n: 16, say: ['a floresta quer cantar.', 'clique quando a flor chegar ao anel da faixa onde você está.'] },
        { id: 'guardiao',  x: 90000,  kind: 'guardian', say: ['um Guardião antigo dorme logo à frente.', 'acenda as 3 lanternas na ordem: 1, 2, 3. ESPAÇO manda o cardume até as mais distantes.'] },
        { id: 'canto2',    x: 124000, kind: 'song', n: 24, say: ['a canção da Árvore-Mãe. clique no compasso.'] },
      ],
      first: 2000,
    },
    bossAt: 145000, // comprimento da corrida (px): ~3,5 min; estende-se se a floresta não acordou
    zones: [
      { x: 0,      name: 'SEMENTE',      spawnMult: 1, mix: { buds: 6, glow: 1 },
        say: ['tudo aqui dorme. botões murchos esperam um pulso de luz.', 'toque neles, ou atire: eles florescem.', 'ESPAÇO manda o cardume de vaga-lumes até o mouse: ele acorda o que estiver lá e dispersa a névoa.'] },
      { x: 20000,  name: 'RAIZ',         spawnMult: 1, mix: { sap: 5, buds: 3, glow: 1 },
        say: ['siga a seiva luminosa. onde ela passa, a floresta acorda.'] },
      { x: 48000,  name: 'FLORESTA',     spawnMult: 1, mix: { clouds: 5, wind: 2, buds: 3, mist: 1, glow: 1 },
        say: ['o pólen vem em nuvens. passe por elas em sequência e nascem flores enormes.', 'o vento aqui tem vontade própria. e a névoa seca murcha o que acordou.'] },
      { x: 80000,  name: 'ABISMO',       spawnMult: 1, mix: { lamps: 5, jellies: 3, fauna: 3, mist: 2, buds: 2, glow: 1 },
        say: ['no escuro, lanternas apagadas esperam. chegue perto e elas acendem.', 'águas-vivas gigantes passam. elas só empurram: são gentis.'] },
      { x: 112000, name: 'ÁRVORE-MÃE',   spawnMult: 1, mix: { buds: 4, clouds: 3, lamps: 2, fauna: 2, sap: 2, glow: 1 },
        say: ['a Árvore-Mãe está logo à frente. ela só floresce com a floresta desperta.'] },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] } ],
    outro: [
      { text: 'a floresta acordou. ela nunca foi hostil: só estava dormindo.' },
      { text: 'o sinal do Nó está quase aqui. falta uma resposta.' },
    ],
  },

  // CONSCIÊNCIA — o último planeta: a anomalia. Arena de chefe (o rosto de fragmentos) + mecânica 'pulse'.
  // Pulso = o sinal do Nó: sobe ao atirar e ao matar perto do Nó, desce com o tempo. O humor do rosto
  // (calm / uneasy / furious) vem do pulso e muda falas, intensidade e expressão. 4 fases ecoam outros chefes.
  // Ao vencer, `ending` abre a pergunta final: ESCONDER ou RETALIAR (rejogável pelo mapa; Diário guarda os dois).
  consciencia: {
    id: 'consciencia',
    sprites: planetSprites('consciencia'),
    gameover: { title: 'O ROSTO TE ESQUECEU', boss: 'os fragmentos se fecharam de novo. a anomalia guarda quem fica quieto e apaga quem grita.', run: 'o sinal se perdeu em {zone}.' },
    answer: 'a consciência é o que sobra de todos os esconderijos juntos.', // 7ª resposta, vai para o Diário ao vencer o chefe
    parallax: planetParallax('consciencia', { skyTop:'#05030c', skyBottom:'#150a2a', far:'#1a1034', mid:'#22164a', ground:'#0a0614' }),
    intro: [
      { text: '— que lugar é este, que parece olhar de volta?' },
      { text: '— é onde os esconderijos se encontram.' },
      { text: '— então você é todos eles?' },
      { text: '— sou o que sobrou de quem se escondeu. e você, ainda grita?' },
    ],
    mechanic: { type: 'pulse',
      shootRate: 14, killGain: 6, cool: 12, // por segundo atirando / por inimigo morto / resfriando
      well: { force: 520 },                  // força do poço gravitacional do chefe
      mood: { uneasy: 30, furious: 65 },                    // limites do pulso para cada humor do rosto
      calmCdMult: 1.05, furiousCdMult: 0.7,                 // recarga dos ataques por humor (calmo = mais lento, furioso = mais rápido)
      speechEvery: 9,                                       // intervalo (s) entre falas do rosto
      speech: {
        calm:    ['você guarda o grito. eu reconheço quem se esconde.', 'fique. aqui ninguém vai caçar você.', 'tão quieto... quase parece um de nós.'],
        uneasy:  ['esse pulso... eu já ouvi isso antes.', 'cada anel que você solta chega até aqui.', 'você ainda não decidiu o que é.'],
        furious: ['PARE. eles ouvem tudo.', 'é por isso que fomos caçados.', 'você vai nos mostrar a eles.'],
      },
    },
    bossAt: 1500,
    boss: {
      name: 'A ANOMALIA',
      look: 'face', // rosto de fragmentos: os pedaços se movem e a expressão muda com o humor
      hp: 90, r: 95, reward: 400, introTime: 3.2,
      attacks: ['fan', 'burst'],
      fan:   { offsets: [-0.3, -0.1, 0.1, 0.3], speed: 320, bulletR: 6, cd: 1.4 },
      burst: { count: 6, speed: 420, bulletR: 5, interval: 0.13, cd: 2.3 },
      // cada fase ecoa o ataque de outro planeta; `at` = fração de vida em que a fase começa; `say` = fala do rosto
      phases: [
        { at: 1.00, say: 'eu sou feito do que se escondeu.',        add: [] },
        { at: 0.75, say: 'lembra do escuro? ele também guardou.',   add: ['blackout'] }, // Nada: apaga a luz da nave
        { at: 0.50, say: 'o espaço dobrou para nos proteger.',      add: ['well'] },     // Espaço: poço de gravidade
        { at: 0.25, say: 'o frio e a dobra... tudo cabe em mim.',   add: ['icicles', 'warp'] },  // Energia + Espaço (salto)
      ],
      blackout: { time: 2.5, cd: 4 },
      well:     { range: 380, time: 4, cd: 5 },
      icicles:  { count: 3, warn: 0.9, speed: 560, r: 9, cd: 4 },
      warp:     { hold: 1.2, cd: 4.5 },
    },
    zones: [
      { x: 0, name: 'ARENA', weights: [0.38,0.37,0.25,0], spawnMult: 0.5, towerCd: 2.4, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#241a4a', spikeEdge:'#b79cff', rock:'#1a1238', rockEdge:'#8f7be0' } },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] }, { x: 1200, c: [120, 80, 200, 0.14] } ],
    // pergunta final: o jogador escolhe; os dois finais ficam no Diário e podem ser revistos pelo mapa
    ending: {
      question: [
        { text: 'o rosto se desfaz em sete vozes. cada uma é uma resposta que você carregou.' },
        { text: '— você ainda grita?' },
        { text: '— escolha: ficar, e ser parte de nós. ou gritar, e ser ouvido por todos.' },
      ],
      choices: [
        { id: 'hide', label: 'ESCONDER', hint: 'silenciar o pulso e virar o oitavo esconderijo' },
        { id: 'retaliate', label: 'RETALIAR', hint: 'o pulso máximo: a anomalia se parte, e o sinal revela o Nó' },
      ],
      hide: { title: 'O SILÊNCIO', text: [
        'a nave silencia o pulso. o rosto se fecha sobre ela, devagar, sem pressa.',
        'ninguém ouve. ninguém caça. e, do outro lado do atalho, o Nó também não ouve nada.',
        'o silêncio protege, mas também esconde quem se procura. o Nó continua lá fora.',
      ] },
      retaliate: { title: 'O ÚLTIMO PULSO', text: [
        'a nave emite o maior pulso que já houve. a anomalia se parte em fragmentos.',
        'o sinal cruza o escuro e atravessa o mesmo atalho por onde o Nó se perdeu.',
        'se ele ainda ouve, agora sabe onde estamos. quem caça também. a procura começou.',
      ] },
    },
    outro: [
      { text: 'a anomalia ficou para trás. o Ato 2 chegou ao fim.' },
      { text: 'o Nó entrou no mesmo buraco de minhoca que nós, mas saiu em outro ponto e em outro tempo. a procura de verdade começa agora.' },
    ],
  },

  // TEMPO — o nono planeta (Ato 3): o tempo corre em camadas. Arena de chefe com a mecânica 'chrono':
  // a nave ganha a habilidade de PARAR O TEMPO (barra TEMPO cheia + ESPAÇO). Chefe: O Ancião dos Anéis, em 3 fases
  // (Juventude, Maturidade, Velhice): zonas de tempo, rebobinar que cura (as âncoras cancelam), eco do passado, colunas de areia.
  tempo: {
    id: 'tempo',
    sprites: planetSprites('tempo'),
    gameover: { title: 'O TEMPO TE ALCANÇOU', boss: 'os anéis se fecharam sobre mais um instante. o Ancião já viu esta hora acontecer.', run: 'o sinal se perdeu em {zone}.' },
    answer: 'o único esconderijo que não ocupa lugar é o tempo: quem espera demais deixa de ser procurado.', // 9ª resposta, vai para o Diário ao vencer o chefe
    parallax: planetParallax('tempo', { skyTop:'#0c0a06', skyBottom:'#2a1d0c', far:'#3a2a12', mid:'#4d3818', ground:'#120c05' }),
    intro: [
      { text: 'um planeta onde o tempo corre em camadas. perto do chão, devagar. perto do céu, depressa.' },
      { text: '— quanto tempo você acha que passou?' },
      { text: '— para você, pouco. para mim, o bastante para esquecer o meu nome.' },
    ],
    mechanic: { type: 'chrono',
      startCharge: 60, chargeRate: 6, killCharge: 8, anchorCharge: 25, // barra TEMPO (0 a 100): sobe sozinha, matando e destruindo âncoras
      stopTime: 1.5,                                                    // segundos de tempo parado
      zone: { slow: 0.45, fast: 1.8 },                                  // multiplicador da velocidade dos tiros dentro das zonas de tempo
    },
    bossAt: 1500,
    boss: {
      name: 'O ANCIÃO DOS ANÉIS', look: 'rings',
      hp: 160, r: 100, reward: 600, introTime: 3.5,
      attacks: ['fan', 'burst'],
      fan:   { offsets: [-0.34, -0.17, 0, 0.17, 0.34], speed: 320, bulletR: 6, cd: 1.15 },
      burst: { count: 8, speed: 420, bulletR: 5, interval: 0.11, cd: 1.9 },
      enrageAt: 0.33, enrageCdMult: 0.7, // na Velhice os ataques vêm 30% mais rápido
      // cada fase acrescenta ataques; `at` = fração de vida em que a fase começa; `say` = fala do Ancião
      phases: [
        { at: 1.00, say: 'eu vi esta hora acontecer mil vezes.', add: ['charge', 'zone', 'aimed'] },       // Juventude
        { at: 0.66, say: 'o que você quebra, eu desfaço.',       add: ['rewind', 'chase', 'echo', 'spiral', 'sand'] },    // Maturidade
        { at: 0.33, say: 'tudo envelhece. até o tempo.',         add: ['finale', 'ring', 'charge'] },            // Velhice
      ],
      zone:    { cd: 5, life: 8, count: 2, r: 120 },                                   // bolhas de tempo lento ou rápido
      rewind:  { cd: 7, dur: 2.2, anchors: 3, healFrac: 0.12 },                        // volta o tempo e cura, se as âncoras sobreviverem
      finale:  { cd: 6, dur: 3.0, anchors: 5, healFrac: 0.18 },                        // o último instante: mais âncoras, cura maior
      echo:    { cd: 7, delay: 4, life: 7, fireEvery: 1.0, speed: 260 },               // cópia da nave de 4 s atrás
      sand:    { cd: 6, gap: 170, speed: 250 },                                        // cortina de areia com uma abertura
      aimed:   { cd: 1.8, count: 3, speed: 440, spread: 0.16 },                        // rajada mirada rápida
      spiral:  { cd: 5, dur: 2.8, speed: 235 },                                        // espiral giratória de tiros
      ring:    { cd: 4, count: 18, speed: 215 },                                       // anel de tiros com uma abertura, repetido
      chase:   { cd: 5, dur: 11, mul: 11, spawn: 0.42, fire: 0.95 },                   // PERSEGUIÇÃO: o Ancião foge em alta velocidade; desvie dos obstáculos e atire
    },
    zones: [
      { x: 0, name: 'ARENA', weights: [0.38,0.37,0.25,0], spawnMult: 0.5, towerCd: 2.4, dronePairChance: 0, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#3a2a12', spikeEdge:'#ffc46b', rock:'#2a1d0c', rockEdge:'#c98a3a' } },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] }, { x: 1200, c: [255, 170, 60, 0.1] } ],
    outro: [
      { text: 'o Ancião se desfez em anéis, e cada anel voltou a ser um dia.' },
    ],
  },

  // O NÓ — cena final (Ato 3). Corredor até o Nó e cena de cinema diferente em cada caminho (mecânica 'finale').
  // Silêncio: corredor calmo, sem inimigos; a nave entra no Nó, uma íris se fecha. Último Pulso: perseguição em alta
  // velocidade, o Nó se abre como uma flor e a luz inunda tudo. Depois: cartão FIM DO ATO III e os créditos.
  no: {
    id: 'no',
    sprites: planetSprites('no'),
    gameover: { title: 'O SINAL SE PERDEU', boss: '', run: 'o sinal se perdeu em {zone}.' },
    parallax: planetParallax('no', { skyTop:'#02070a', skyBottom:'#06161c', far:'#0b2a30', mid:'#103a40', ground:'#03090b' }),
    intro: [ { text: 'um corredor até o Nó. siga o sinal.' } ],
    noBoss: true, bossAt: 999999,
    mechanic: { type: 'finale',
      runTime: { silence: 38, pulse: 30 },   // segundos de corredor até o encontro
      cineDur: { silence: 24, pulse: 22 },   // duração da cena de cinema
      pulseSpeed: 3.0, pulseSpawn: 1.5,      // Último Pulso: cenário em alta velocidade e mais inimigos
      encounter: {
        silence: ['o Nó. maior do que a lembrança, menor do que o medo.', '— você veio em silêncio. obrigado.', '— eu me escondi tão bem que nem vocês me acharam.', '— se eu acordar, eles ouvem. se eu dormir, vocês ficam sozinhos. o que você escolheria?'],
        pulse:   ['o Nó. maior do que a lembrança, menor do que o medo.', '— você gritou. eu ouvi. e eles também.', '— não sei se devo agradecer ou te impedir. de um jeito ou de outro, você me trouxe de volta.', '— o cerco é culpa sua. a saída também.'],
      },
      closing: {
        silence: 'a nave fica ao lado do Nó. o silêncio continua. ninguém sabe se isso é um abrigo ou uma jaula.',
        pulse:   'o Nó se abre. dentro dele, a civilização inteira olha para a nave. ninguém sabe se foi resgate ou entrega.',
      },
    },
    zones: [
      { x: 0, name: 'CORREDOR', weights: [0.4,0.35,0.25,0], spawnMult: 0, towerCd: 3, dronePairChance: 0.2, ceilingSpikes: false, embers: false,
        style: { shape:'rock', float:true, cracks:false, spikeGlow:true },
        pal: { spikeFill:'#0b2a30', spikeEdge:'#6fffd3', rock:'#0b2a30', rockEdge:'#3aa890' } },
    ],
    tints: [ { x: 0, c: [0, 0, 0, 0] } ],
    outro: [],
  },
};
