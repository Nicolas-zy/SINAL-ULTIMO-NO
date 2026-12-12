(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini.getContext('2d');

  function resize(){
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    // redimensionar o canvas zera estas opções; sem isso imagens grandes reduzidas ficam serrilhadas
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    mini.width = 110; mini.height = 110;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- Assets (sprites) ----------
  // Cada chave começa como null (sem imagem) e o jogo usa a forma geométrica
  // como placeholder. Quando você tiver a arte pronta, chame loadSprite(chave, url)
  // e o jogo passa a desenhar a imagem automaticamente, sem mexer em mais nada.
  const ASSETS = {
    player: null,
    chaser: null,
    orbiter: null,
    brute: null,
    bullet: null,
    core: null,
    background: null
  };

  // JPEG não tem transparência: um sprite ou camada em JPEG chega com um
  // retângulo de fundo e cobre tudo que está atrás (era isso que fazia as
  // camadas "sumirem"). Aqui o fundo liso do JPEG (a cor do canto superior
  // esquerdo) é recortado automaticamente, com borda suave. PNG passa direto.
  // Obs.: só funciona com o jogo aberto por um servidor local (ex.: Live Server);
  // abrindo o arquivo direto, o navegador bloqueia a leitura dos pixels.
  function prepareSpriteImage(img, url, label, keepBackground){
    if(keepBackground || !/\.jpe?g(\?|$)/i.test(url)) return img;
    try{
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      const r0 = px[0], g0 = px[1], b0 = px[2];
      const lo = 28, hi = 80;
      for(let i=0;i<px.length;i+=4){
        const dist = Math.abs(px[i]-r0) + Math.abs(px[i+1]-g0) + Math.abs(px[i+2]-b0);
        if(dist < lo) px[i+3] = 0;
        else if(dist < hi) px[i+3] = Math.round(px[i+3] * (dist-lo)/(hi-lo));
      }
      g.putImageData(d, 0, 0);
      console.log(`[imagem] "${label}" é JPEG: fundo liso recortado automaticamente.`);
      return c;
    } catch(err){
      console.warn(`[imagem] "${label}" é JPEG e não consegui recortar o fundo (abra o jogo por um servidor local). Prefira PNG com transparência.`);
      return img;
    }
  }

  function loadSprite(key, url){
    const img = new Image();
    img.onload = () => { ASSETS[key] = prepareSpriteImage(img, url, key); };
    img.onerror = () => console.warn(`Não consegui carregar a sprite "${key}" em ${url}, mantendo forma geométrica.`);
    img.src = url;
  }
  // Exemplo de uso futuro (descomente e ajuste o caminho quando tiver a arte):
  // loadSprite('player', 'src/assets/sprites/nave.png');
  // loadSprite('chaser', 'src/assets/sprites/virus_rapido.png');
  // loadSprite('orbiter', 'src/assets/sprites/drone.png');
  // loadSprite('brute', 'src/assets/sprites/firewall.png');
  // Sprites da cena do planeta. Cada chave começa null: sem imagem, o jogo
  // usa o desenho vetorial. Chame loadPlanetEntitySprite(chave, url) e ela passa a
  // aparecer sozinha. Orientação esperada: nave apontando pra CIMA (usa o
  // sprite do casco/ASSETS.player), drone e chefe virados pra ESQUERDA (é
  // de onde vêm), torre em pé, espinho apontando pra CIMA (é espelhado no teto).
  const PLANET_SPRITES = {
    drone: null, boss: null, tower: null,
    obstacle0: null, obstacle1: null, obstacle2: null, // por zona: cristal, rocha, basalto
    spike0: null, spike1: null, spike2: null,
    no: null, // o Nó (cenas finais): src/assets/planet/no/no.png
  };
  function loadPlanetEntitySprite(key, url, quiet){
    if(!(key in PLANET_SPRITES)){ console.warn(`loadPlanetEntitySprite: chave "${key}" não existe. Opções: ${Object.keys(PLANET_SPRITES).join(', ')}`); return; }
    const img = new Image();
    img.onload = () => { PLANET_SPRITES[key] = prepareSpriteImage(img, url, key); };
    img.onerror = () => { if(!quiet) console.warn(`Não consegui carregar a sprite "${key}" em ${url}, mantendo desenho vetorial.`); };
    img.src = url;
  }
  // Exemplo: loadPlanetEntitySprite('tower', 'src/assets/sprites/torre.png');
  window.loadPlanetEntitySprite = loadPlanetEntitySprite;
  // Carrega as sprites declaradas em PLANETS[id].sprites (ver planets.js); as que faltarem ficam no desenho vetorial.
  function loadPlanetSprites(cfg){
    for(const k of Object.keys(PLANET_SPRITES)) if(k !== 'no') PLANET_SPRITES[k] = null;
    for(const [k, u] of Object.entries(cfg.sprites || {})) loadPlanetEntitySprite(k, u, true);
  }
  loadPlanetEntitySprite('no', 'src/assets/planet/no/no.png', true);
  window.loadSprite = loadSprite; // permite chamar pelo console do navegador pra testar rápido

  // Camadas de parallax do modo planeta (pacote "Crystal Moon"). Cada uma
  // é null até carregar — o desenho das camadas (drawPlanetParallaxLayer)
  // já sabe cair de volta pro visual vetorial antigo se alguma não tiver
  // carregado, então nunca quebra mesmo faltando um arquivo.
  const PLANET_ASSETS = {}; // chave "planeta:camada" -> imagem (some até carregar)
  const PLANET_STATUS = {}; // diagnóstico por camada — aparece NA TELA do planeta quando algo está errado
  // Aceita PNG, JPG, JPEG ou WEBP: passe o caminho SEM extensão e ele tenta
  // cada formato. O céu pode ser JPEG (é o fundo); as outras camadas
  // precisam de transparência — se vierem em JPEG, o fundo é recortado.
  function loadPlanetSprite(key, basePath){
    const exts = ['png', 'jpg', 'jpeg', 'webp'];
    let i = 0;
    PLANET_STATUS[key] = { ok: false, note: 'carregando…' };
    const tryNext = () => {
      if(i >= exts.length){
        PLANET_STATUS[key] = { ok: false, note: `arquivo não encontrado: ${basePath}.png/.jpg/.jpeg/.webp` };
        console.warn(`[planeta] FALHOU "${key}": não achei ${basePath}.png/.jpg/.jpeg/.webp`);
        return;
      }
      const url = `${basePath}.${exts[i++]}`;
      const img = new Image();
      img.onload = () => {
        const prepared = prepareSpriteImage(img, url, key, key.endsWith(':sky'));
        PLANET_ASSETS[key] = prepared;
        const isJpeg = /\.jpe?g$/i.test(url);
        PLANET_STATUS[key] = { ok: true, warn: (isJpeg && !key.endsWith(':sky') && prepared === img)
          ? 'JPEG sem transparência: cobre as camadas de trás (use PNG ou abra por servidor local)' : '' };
        console.log(`[planeta] "${key}" carregou OK (${img.naturalWidth}x${img.naturalHeight}) — ${url}`);
      };
      img.onerror = tryNext;
      img.src = url;
    };
    tryNext();
  }

  // Carrega a arte de UM casco específico (cada um pode ter a sua,
  // diferente dos outros — diferente do loadSprite genérico acima, que
  // serve só pra nave "padrão"/ASSETS.player).
  // Exemplo: loadHullSprite('prata', 'src/assets/sprites/casco_prata.png');
  function loadHullSprite(hullKey, url){
    const hull = HULL_SKINS.find(h => h.key === hullKey);
    if(!hull){ console.warn(`Casco "${hullKey}" não existe.`); return; }
    const img = new Image();
    img.onload = () => { hull.sprite = img; };
    img.onerror = () => console.warn(`Não consegui carregar a sprite do casco "${hullKey}" em ${url}, mantendo forma vetorial.`);
    img.src = url;
  }
  window.loadHullSprite = loadHullSprite;

  // Carrega a arte de UM tiro específico (arma + skin). Exemplo:
  // loadWeaponSkinSprite('blaster', 'plasma', 'src/assets/sprites/tiro_plasma.png');
  function loadWeaponSkinSprite(weaponKey, skinKey, url){
    const set = WEAPON_SKIN_SETS[weaponKey];
    const skin = set && set.find(s => s.key === skinKey);
    if(!skin){ console.warn(`Skin "${skinKey}" da arma "${weaponKey}" não existe.`); return; }
    const img = new Image();
    img.onload = () => { skin.sprite = img; };
    img.onerror = () => console.warn(`Não consegui carregar a sprite do tiro "${weaponKey}:${skinKey}" em ${url}, mantendo forma vetorial.`);
    img.src = url;
  }
  window.loadWeaponSkinSprite = loadWeaponSkinSprite;

  // ---------- Fases ----------
  // Cada fase tem um número fixo de ondas e um multiplicador de dificuldade.
  // Pra adicionar uma fase nova, é só acrescentar um objeto nessa lista.
  //
  // hints: dicas que aparecem em momentos específicos.
  //   trigger 'start' = mostra assim que a fase começa.
  //   trigger 'hazard:N' = mostra na primeira vez que o jogador entra
  //     no hazard de índice N (posição na lista "hazards" da mesma fase).
  //
  // hazards: zonas de perigo no mapa (posição em coordenadas do mundo,
  //   0 a WORLD.w / WORLD.h). Tipos disponíveis: 'heat' (mais tipos vêm depois).
  const LEVELS = [
    {
      name: 'Órbita Baixa', duration: 60, difficulty: 1.0, coreMaxHp: 10,
      completionCost: 'os motores respondem de novo — mas o casco ficou fino demais pra outro impacto como esse.',
      hints: [
        { trigger: 'start', text: 'defenda o Nó enquanto ele repara os motores. sobreviva até o tempo acabar.' },
        { trigger: 'hazard:0', text: 'zona de calor estelar: não fique parado aí dentro por muito tempo.' },
      ],
      intro: [
        { text: 'a Teoria do Universo Sombrio estava certa. bastou uma transmissão pra atraírem o suficiente.' },
        { text: 'em poucas horas, restou pouco do que éramos. o que sobrou foi selado dentro do Nó — o último fragmento vivo da nossa gente.' },
        { text: 'sua missão é simples: proteja o Nó enquanto ele se repara. sem ele, não sobra mais nada pra proteger.' },
      ],
      hazards: [
        { type: 'heat', x: 1600, y: 700, r: 220 },
      ],
    },
    { name: 'Cinturão de Detritos', duration: 80, difficulty: 1.25, coreMaxHp: 12,
      asteroidCount: 16, debrisRain: { every: [7, 11], rocks: 5 },
      completionCost: 'os escudos seguram, mas gastaram a última reserva de energia extra que tínhamos guardado.',
      hints: [{ trigger: 'start', text: 'os escudos do Nó estão sendo recalibrados aqui. resista até o tempo acabar.' }] },
    { name: 'Zona Cega',            duration: 100, difficulty: 1.5,  coreMaxHp: 14,
      completionCost: 'os sensores voltaram a enxergar — só que agora sabemos exatamente o quanto tem vindo atrás de nós.',
      hints: [{ trigger: 'start', text: 'os sensores de longo alcance estão cegos por enquanto. defenda o Nó no escuro até eles voltarem.' }],
      lore: [
        { text: 'registro de navegação, letra apertada: "a órbita não fechava. recalculamos a rota seis vezes antes de aceitar que o centro de massa tinha se deslocado de vez."', symbol: 'gravidade' },
      ] },
    { name: 'Núcleo do Nó',         duration: 120, difficulty: 1.8,  coreMaxHp: 16,
      completionCost: 'o núcleo estabilizou. o que restou da nossa gente, finalmente, para de morrer aos poucos.',
      hints: [{ trigger: 'start', text: 'o próprio núcleo de energia está exposto durante o reparo. essa é a mais longa das defesas — aguente firme.' }],
      lore: [
        { text: 'inscrição gravada à mão no casco interno do núcleo: "cinquenta vezes reconstruído. cinquenta vezes diferente. nenhuma delas foi a última."', symbol: 'transformacao' },
      ] },
    {
      // Primeira fase de escolta: o Nó já terminou os reparos e agora se
      // desloca rumo ao planeta candidato a novo lar. O jogador precisa
      // acompanhar o movimento, não só ficar parado defendendo um ponto.
      name: 'Travessia', waves: 8, difficulty: 0.5, coreMaxHp: 18,
      completionCost: 'chegamos. o Nó já orbita a nova estrela — mas ainda não sabemos se há algo vivo esperando por nós lá.',
      escort: true,
      escortSpeed: 36,
      path: [
        { x: 400, y: 1800 },
        { x: 1100, y: 1300 },
        { x: 1700, y: 700 },
        { x: 2000, y: 300 },
        // a partir daqui é só distância/cenário — sem hazard novo, o desafio
        // continua vindo das ondas de inimigo, não da rota em si
        { x: 2500, y: 500 },
        { x: 2950, y: 900 },
        { x: 3050, y: 1400 },
        { x: 2900, y: 1670 }, // já chega na distância de órbita (star.y - orbitR), sem passar pelo centro da estrela
      ],
      // ao chegar no fim do caminho, o Nó passa a orbitar essa estrela em
      // vez de simplesmente parar — é isso que marca o fim da fase
      star: { x: 2900, y: 1900, r: 140, orbitR: 230 },
      hints: [
        { trigger: 'start', text: 'o Nó está em movimento rumo ao novo lar — fique por perto e proteja a rota.' },
        { trigger: 'hazard:0', text: 'buraco negro: a atração cresce perto do centro. não se aproxime demais.' },
        { trigger: 'hazard:1', text: 'pulsar: emite pulsos de radiação em intervalos regulares. observe o brilho antes de se aproximar.' },
      ],
      hazards: [
        { type: 'blackhole', x: 1300, y: 1000, r: 260, horizonR: 100 },
        { type: 'pulsar', x: 1850, y: 500, r: 95, period: 3.2, pulseDuration: 0.9 },
        { type: 'star', x: 2900, y: 1900, r: 140 },
      ],
    },
    {
      name: 'Vastidão', exploration: true, difficulty: 0.6,
      completionCost: 'sozinho lá fora, sem o Nó por perto. o silêncio inteiro do vazio ainda ecoa, mesmo de volta.',
      resourceTarget: 12,
      returnPoint: { x: 300, y: 1200 },
      exitPoint: { x: 3000, y: 300 },
      hints: [
        { trigger: 'start', text: 'sem o Nó por perto — só você e o vazio. colete os fragmentos de recurso espalhados pelo setor e volte ao ponto de extração.' },
      ],
      lore: [
        'registro corrompido, voz desconhecida: "...se estão ouvindo isso, não respondam. não transmitam nada. foi assim que eles nos acharam."',
        'anotação da tripulação: "contamos 340 quando saímos. o Nó carrega o que sobrou de todos eles, comprimido, esperando um lugar seguro pra florescer de novo."',
        { text: 'anotação rabiscada na beira do visor: "dividimos o mapa em dois antes de nos separar. cada metade levou um pedaço do caminho de volta — ninguém guardou o mapa inteiro sozinho."', symbol: 'espaco' },
      ],
      hazards: [],
    },
    {
      // Escala bem maior que a Vastidão — feita pra durar minutos de
      // exploração de verdade, não só um desvio rápido. Sem núcleo, com
      // inimigos rondando soltos pelo mapa (não em ondas) e um ponto de
      // retorno fixo, já que é fácil se perder num mundo desse tamanho.
      name: 'Confins', exploration: true, difficulty: 0.7,
      completionCost: 'trouxemos o suficiente pra continuar — mas os Confins guardam muito mais do que conseguimos carregar.',
      worldSize: { w: 9000, h: 7000 },
      resourceTarget: 24,
      resourceSlack: 8,
      asteroidCount: 40,
      roamingEnemies: 18,
      returnPoint: { x: 500, y: 500 },
      hints: [
        { trigger: 'start', text: 'setor vastíssimo — sem o Nó, sem apoio. colete os fragmentos espalhados e use as coordenadas na tela pra achar o caminho de volta ao ponto de retorno (0,0).' },
      ],
      lore: [
        'fragmento de log de bordo: "dia 40 sem contato. os que ficaram pra trás cobrindo a fuga não tinham como saber se dava certo. espero que soubessem que deu."',
        'transmissão antiga, quase ilegível: "...não é uma guerra. eles nem sabem que existimos. é só que existir alto demais, por tempo demais, é o suficiente."',
        'nota manuscrita, sem assinatura: "dei meu lugar na nave pro Nó. alguém precisava ficar com os motores. não me arrependo."',
        'registro técnico: "o Nó não é só um banco de dados. cada compartimento é uma família. perder um compartimento é perder um nome inteiro."',
        { text: 'inventário requisitado às pressas: "restam três cascos ainda rígidos o bastante pra reaproveitar. o resto virou poeira entre os dedos."', symbol: 'materia' },
        { text: 'nota técnica, letra apertada: "o arquivo se partiu em duas cópias incompletas — juntas, talvez dessem uma inteira. separadas, não dizem nada."', symbol: 'informacao' },
      ],
      findWeapon: 'relic',
      hazards: [],
    },
    {
      // Primeira fase 'killTarget': sem núcleo pra proteger (core.x manda
      // pra longe, ver noCore), sem ondas contadas — só rajadas contínuas
      // e propositalmente desbalanceadas até bater a meta de abates. É o
      // contraste caótico depois de Confins, antes do silêncio do Cemitério.
      name: 'Extermínio', killTarget: 40, noCore: true, skipQTE: true, difficulty: 1.1,
      outro: [
        { text: 'o último cai, e por um segundo o silêncio parece errado — como se ainda devesse ter mais vindo.' },
        { text: 'não veio. só destroços girando devagar, e o som da própria respiração de novo.' },
      ],
      intro: [
        { text: 'um alerta seco, sem contexto: hostis convergindo pro seu setor.' },
        { text: 'não tem Nó pra proteger aqui — só você, e o que estiver vindo.' },
        { text: 'em algum momento, para de fazer sentido perguntar de onde vêm tantos. só resta atirar.' },
      ],
      completionCost: 'não sobrou nada pra enterrar. só silêncio, e a sensação de ter sido a coisa mais perigosa daquele pedaço de espaço, por um instante.',
      hints: [
        { trigger: 'start', text: 'sem núcleo pra defender dessa vez. só você, e tudo que vier.' },
      ],
      lore: [
        { text: 'fragmento de diário, data ilegível: "sonhei com os mesmos sete rostos de novo. não sei mais se são lembrança ou aviso."', symbol: 'consciencia' },
      ],
      hazards: [],
    },
    {
      // Segunda fase 'noCore', mas dessa vez reaproveitando o sistema de
      // timer que as fases de defesa já usavam (era só pro Nó — agora
      // funciona igual sem ele). Sem meta de abates: só aguentar o tempo,
      // com a dificuldade subindo sozinha (ver updateTimerPhase).
      name: 'Resistência', asteroidCount: 10, debrisRain: { every: [12, 18], rocks: 4 }, duration: 180, noCore: true, skipQTE: true, difficulty: 1.0,
      outro: [
        { text: 'o relógio chega a zero e nada mais aparece. as mãos ainda tremem um pouco no controle.' },
        { text: 'aguentou. isso já é mais do que dava pra prometer no começo.' },
      ],
      intro: [
        { text: 'avistei um brilho ao longe, e fui investigar o que era.' },
        { text: 'quando me dei conta, estava cercado.' },
        { text: 'devo sobreviver, custe o que custar.' },
      ],
      completionCost: 'não foi bonito, mas você ainda está de pé. às vezes é só isso que importa.',
      hints: [
        { trigger: 'start', text: 'nenhum resgate a caminho dessa vez. só você e o relógio.' },
      ],
      lore: [
        { text: 'relatório de engenharia, manchado: "três núcleos auxiliares ainda respondem. o quarto não liga desde a última sobrecarga."', symbol: 'energia' },
      ],
      hazards: [],
    },
    {
      // Terceira fase 'noCore': um único alvo resistente que foge em vez
      // de perseguir, atira fraco de longe e chama reforço se encurralado
      // (ver spawnEnemy tipo 'hunt' e updateHuntPhase). Tempo limite: sem
      // abater a tempo, o alvo escapa e a fase falha (endGameHunt).
      name: 'Caçada', asteroidCount: 12, hunt: true, huntDuration: 90, noCore: true, skipQTE: true, difficulty: 1.0,
      outro: [
        { text: 'ele para de fugir. não porque desistiu — porque não tinha mais pra onde ir.' },
        { text: 'valeu o tempo? talvez. pelo menos agora tem uma resposta, mesmo que não seja a que se esperava.' },
      ],
      worldSize: { w: 5200, h: 4000 },
      intro: [
        { text: 'tem coisas que valem a pena perseguir, mesmo sem saber exatamente por quê.' },
        { text: 'esse alvo em especial não vai facilitar — mas alguma coisa diz que vale o tempo.' },
      ],
      completionCost: 'não sobrou nada pra interrogar. só os destroços, e a confirmação de que valia a pena persegui-lo.',
      hints: [
        { trigger: 'start', text: 'a bússola vai te apontar a direção dele — mas ele foge, então não vai ser um caminho reto.' },
      ],
      lore: [
        { text: 'anotação nervosa, letra tremida: "é a terceira vez que ele muda de forma. cada vez, menos do que era antes."', symbol: 'entropia' },
      ],
      hazards: [],
    },
    {
      // Quarta e última fase 'noCore' do lote: sem inimigos perseguindo —
      // a ameaça é a parede de perigo avançando (ver escapeWallX),
      // calibrada pra ter bastante folga na velocidade em linha reta,
      // mas apertar de verdade se o jogador ficar catando recurso demais.
      name: 'Fuga', escape: true, noCore: true, skipQTE: true, difficulty: 1.0,
      intro: [
        { text: 'o setor inteiro começou a ceder antes que eu percebesse. não teve alarme — só o chão sumindo atrás de mim.' },
        { text: 'não dá pra parar pra entender o motivo agora. só pra correr.' },
      ],
      worldSize: { w: 7000, h: 3400 },
      returnPoint: { x: 300, y: 1700 },
      escapeExit: { x: 6700, y: 1700 },
      escapeDuration: 42,
      escapeObstacleCount: 14,
      escapeResourcePoints: [
        { x: 1400, y: 700 },
        { x: 2800, y: 2900 },
        { x: 4200, y: 600 },
        { x: 5600, y: 2800 },
      ],
      completionCost: 'saiu, mas não sobrou muito do que ficou pra trás. às vezes escapar já é o suficiente.',
      hints: [
        { trigger: 'start', text: 'não vai dar pra segurar esse setor. corra pra saída — desvie do que vier pela frente, e pegue o que puder no caminho.' },
      ],
      lore: [
        { text: 'aviso de contenção, selo rompido: "sete camadas de blindagem entre nós e aquilo. contamos cada uma, toda vez que passamos perto."', symbol: 'antimateria' },
      ],
      hazards: [],
    },
    {
      // Fecha a "parte 1" (mas não é mais a última fase — ver 'Salto'
      // logo abaixo). Sem núcleo, sem recursos pra coletar — o único
      // objetivo é achar a nave que emite o sinal, escondida em algum
      // lugar do cemitério. Sem indicador de direção: o jogador precisa
      // vasculhar visualmente. Termina com uma cutscene curta (ver
      // phaseState 'graveyard'), sem QTE nem combate.
      name: 'Cemitério', exploration: true, graveyard: true, difficulty: 0.8,
      completionCost: 'a nave respondeu ao contato. o que sobrou dela ainda pode voar — e talvez seja o bastante pra recomeçar.',
      worldSize: { w: 9000, h: 7000 },
      asteroidCount: 55,
      returnPoint: { x: 400, y: 400 },
      shipHintRadius: 260,
      shipActivateRadius: 70,
      hints: [
        { trigger: 'start', text: 'um sinal de rádio fraco veio de algum lugar aqui dentro. sem direção, sem bússola — vasculhe o cemitério até achá-lo.' },
      ],
      lore: [
        'painel arrancado, quase ilegível: "...se alguém encontrar isso, os motores ainda funcionavam quando o abandonamos. só faltava gente pra tripular."',
        'gravação curta, voz cansada: "deixamos ela pra trás porque não dava pra levar peso morto. espero que sirva pra alguém, algum dia."',
        { text: 'lista de tripulação, colada no painel: "sete nomes, sete beliches vazios. a nave tinha lugar pra mais, mas só sete voltaram a tempo de embarcar."', symbol: 'vida' },
      ],
      hazards: [],
    },
    {
      // Abre a "parte 2". O Nó, ainda avariado, é atacado de novo — dessa
      // vez foge na direção de uma anomalia espacial em vez de um destino
      // fixo. Reaproveita 100% o sistema da Travessia (escort + waves);
      // a única diferença real é o final: em vez de orbitar uma estrela,
      // o Nó some na anomalia (ver startWormholeChase), e o jogador
      // precisa alcançar o mesmo ponto sozinho pra fechar a fase.
      name: 'Salto', asteroidCount: 10, debrisRain: { every: [10, 15], rocks: 4 }, waves: 8, difficulty: 1.0, coreMaxHp: 16,
      actTitle: { roman: 'ATO II', sub: 'ALÉM DO SINAL' },
      worldSize: { w: 3200, h: 2700 },
      completionCost: 'não sabemos onde saímos. as estrelas daqui não batem com nenhum mapa que temos.',
      escort: true,
      wormhole: true,
      escortSpeed: 40,
      path: [
        { x: 500, y: 500 },
        { x: 1400, y: 900 },
        { x: 2100, y: 1500 },
        { x: 2600, y: 2100 },
        { x: 2900, y: 2500 },
      ],
      hints: [
        { trigger: 'start', text: 'sinais de ataque de novo — o Nó não aguenta ficar parado. há uma anomalia à frente; talvez seja a única saída que sobrou.' },
      ],
      lore: [
        { text: 'contagem regressiva gravada por cima de outra, mais antiga: "cinco ciclos até a janela fechar. não teremos um sexto."', symbol: 'tempo' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 2: o Nó se perdeu na travessia. Mapa grande; o planeta é um
      // marco (ver updatePlanetLevel). A fase só termina depois da descida —
      // quando o chefe cai (returnToLevelFromPlanet).
      name: 'Eco do Nó', planetLevel: true, noCore: true, skipQTE: true, difficulty: 1.0,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 900 },
      planet: { x: 5100, y: 3500, r: 250 },
      intro: [
        { text: 'o Nó se perdeu de nós na saída do buraco de minhoca. o sinal dele é fraco, intermitente — some e volta.' },
        { text: 'o mapa aqui é maior do que qualquer carta que tínhamos. vamos procurar, e não ficar parados.' },
      ],
      outro: [
        { text: 'o Nó não estava ali. só o que restou do sinal dele, repetido em loop no coração do planeta.' },
        { text: 'mas isso já diz algo: ele continua vivo em algum lugar além daqui.' },
      ],
      completionCost: 'o guardião caiu. o eco do Nó continua em algum lugar além do planeta.',
      hints: [
        { trigger: 'start', text: 'o sinal do Nó some e volta. voe pelo mapa — quando algo grande aparecer no horizonte, é ali.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 3: planeta escuro. Mesmo esquema do Eco do Nó (planeta no mapa,
      // descida, chefe); planetId aponta para PLANETS.nada e planet.look muda o visual.
      name: 'Nada', planetLevel: true, planetId: 'nada', noCore: true, skipQTE: true, difficulty: 1.2,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3600 },
      planet: { x: 5200, y: 1100, r: 250, look: 'eclipse',
        prompt: 'a luz some ali embaixo. descer mesmo assim?',
        spotHint: 'um planeta que apaga as estrelas. o sinal do Nó passa por ali.' },
      intro: [
        { text: 'o sinal do Nó nos trouxe até aqui. à frente, um planeta que não reflete luz nenhuma.' },
        { text: 'lá embaixo o escuro é inteiro. só vamos enxergar o que a nossa própria nave iluminar.' },
      ],
      outro: [
        { text: 'o guardião do escuro caiu. o sinal do Nó ecoou mais perto, mas ainda não era ele.' },
        { text: 'seguimos. ainda há muito sem resposta.' },
      ],
      completionCost: 'o guardião do escuro caiu. o sinal do Nó está mais perto, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure o planeta que apaga as estrelas. o sinal do Nó some e volta.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 4: planeta Espaço (look 'lens'); mesma estrutura do Eco e do Nada.
      name: 'Espaço', planetLevel: true, planetId: 'espaco', noCore: true, skipQTE: true, difficulty: 1.3,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 700, y: 1000 },
      planet: { x: 5300, y: 3500, r: 250, look: 'lens',
        prompt: 'o espaço ali embaixo se dobra. descer mesmo assim?',
        spotHint: 'um planeta que curva a luz em volta. o sinal do Nó passa por ali.' },
      intro: [
        { text: 'o sinal nos levou a um planeta que entorta tudo em volta, até a luz.' },
        { text: 'lá embaixo o espaço não fica parado. vamos aprender a andar nele.' },
      ],
      outro: [
        { text: 'o espaço voltou ao lugar. o sinal do Nó ecoou mais perto.' },
        { text: 'seguimos. ainda há muito sem resposta.' },
      ],
      completionCost: 'o guardião da dobra caiu. o sinal do Nó está mais perto, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure o planeta que curva a luz. o sinal do Nó some e volta.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 5: planeta Energia (look 'frost'); cena vertical (descida pela caverna de gelo).
      name: 'Energia', planetLevel: true, planetId: 'energia', noCore: true, skipQTE: true, difficulty: 1.3,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3700 },
      planet: { x: 5000, y: 1200, r: 250, look: 'frost',
        prompt: 'o frio ali embaixo não tem fim. descer mesmo assim?',
        spotHint: 'um planeta que esfriou por inteiro. o sinal do Nó passa por ali, bem fraco.' },
      intro: [
        { text: 'o sinal do Nó está cada vez mais fraco. à frente, um planeta que parece não emitir calor nenhum.' },
        { text: 'quem esfria por inteiro não aparece para ninguém. vamos descer devagar.' },
      ],
      outro: [
        { text: 'o frio recuou. o guardião do gelo caiu.' },
        { text: 'o sinal do Nó ecoou mais perto. seguimos.' },
      ],
      completionCost: 'o guardião do gelo caiu. o sinal do Nó está mais perto, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure o planeta que esfriou por inteiro. o sinal do Nó some e volta.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 6: planeta Matéria (look 'cubic'); corrida longa de hazards, sem chefe (ver PLANETS.materia).
      name: 'Matéria', planetLevel: true, planetId: 'materia', noCore: true, skipQTE: true, difficulty: 1.3,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 5500, y: 3800 },
      planet: { x: 1200, y: 1100, r: 250, look: 'cubic',
        prompt: 'tudo ali embaixo parece feito de formas simples. descer mesmo assim?',
        spotHint: 'um planeta de arestas e faces, sem nada de orgânico. o sinal do Nó passa por ali.' },
      intro: [
        { text: 'o sinal do Nó nos levou a um planeta que parece desenhado com régua e compasso.' },
        { text: 'lá embaixo não há bicho nem mato: só matéria. e matéria não costuma ficar parada.' },
      ],
      outro: [
        { text: 'o monólito se desfez e ficou para trás. a matéria não nos seguiu.' },
        { text: 'o sinal do Nó ecoou mais perto. seguimos. ainda há muito sem resposta.' },
      ],
      completionCost: 'a matéria ficou para trás. o sinal do Nó está mais perto, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure o planeta de faces e arestas. o sinal do Nó some e volta.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 7: planeta Informação (look 'grid'); corrida com eco-fantasma e chefe de desvio (ver PLANETS.informacao).
      name: 'Informação', planetLevel: true, planetId: 'informacao', noCore: true, skipQTE: true, difficulty: 1.4,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3900 },
      planet: { x: 5300, y: 900, r: 250, look: 'grid',
        prompt: 'o planeta responde a cada movimento nosso. descer mesmo assim?',
        spotHint: 'uma esfera escura riscada por linhas verdes, como uma tela. o sinal do Nó vem dela em pulsos.' },
      intro: [
        { text: 'o sinal do Nó agora chega em pulsos regulares, como se alguém estivesse contando.' },
        { text: 'o planeta que o emite parece responder a cada movimento nosso antes de a gente terminá-lo.' },
      ],
      outro: [
        { text: 'o arquivo ficou para trás. o que foi gravado lá não nos seguiu.' },
        { text: 'o sinal do Nó está mais nítido. ainda faltam respostas.' },
      ],
      completionCost: 'o arquivo ficou para trás. o sinal do Nó está mais nítido, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure a esfera riscada por linhas verdes. o sinal do Nó chega em pulsos.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 8: planeta Vida (look 'bloom'); floresta bioluminescente que desce ao abismo (ver PLANETS.vida).
      name: 'Vida', planetLevel: true, planetId: 'vida', noCore: true, skipQTE: true, difficulty: 1.2,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 800 },
      planet: { x: 5200, y: 3700, r: 250, look: 'bloom',
        prompt: 'tudo ali embaixo dorme, em silêncio. acordar a floresta?',
        spotHint: 'um planeta verde e azul, adormecido, com manchas que pulsam devagar. o sinal do Nó passa por ali como um batimento.' },
      intro: [
        { text: 'o sinal do Nó agora vem como um batimento, lento e vivo.' },
        { text: 'o planeta que o emite não tem arestas: parece crescer na nossa direção.' },
      ],
      outro: [
        { text: 'a floresta ficou para trás. algo lá ainda cresce na direção do nosso rastro.' },
        { text: 'o sinal do Nó está quase aqui. falta uma resposta.' },
      ],
      completionCost: 'a floresta ficou para trás. o sinal do Nó está quase aqui, mas ainda não é ele.',
      hints: [
        { trigger: 'start', text: 'procure o planeta verde e azul. o sinal do Nó chega como um batimento.' },
      ],
      hazards: [],
    },
    {
      // Ato II, fase 9: planeta Consciência (look 'mind'); arena do rosto de fragmentos, com dois finais (ver PLANETS.consciencia).
      name: 'Consciência', planetLevel: true, planetId: 'consciencia', noCore: true, skipQTE: true, difficulty: 1.3,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3900 },
      planet: { x: 5000, y: 1000, r: 250, look: 'mind',
        prompt: 'o sinal do Nó termina ali. algo lá embaixo parece olhar de volta. descer?',
        spotHint: 'um planeta escuro, feito de fragmentos que se movem como um rosto. é daqui que o sinal vem.' },
      intro: [
        { text: 'o sinal do Nó nos trouxe ao fim do caminho: um lugar onde todos os esconderijos parecem se encontrar.' },
        { text: 'não é um planeta. é uma pergunta que ainda não foi feita.' },
      ],
      outro: [
        { text: 'a anomalia ficou para trás. o Ato 2 chegou ao fim.' },
        { text: 'o Nó entrou no mesmo buraco de minhoca que nós, mas saiu em outro ponto e em outro tempo. a procura de verdade começa agora.' },
      ],
      completionCost: 'a anomalia respondeu. o sinal do Nó nunca mais será só nosso.',
      hints: [
        { trigger: 'start', text: 'procure o planeta de fragmentos. o sinal do Nó termina ali.' },
      ],
      hazards: [],
    },
    // ===== ATO III: os mesmos setores nos dois caminhos; `byPath` troca nome, textos e dificuldade conforme o final escolhido
    // na Consciência (silence = O Silêncio, pulse = O Último Pulso). Ver applyAto3Path().
    {
      name: 'Margem', asteroidCount: 12, duration: 120, noCore: true, skipQTE: true, difficulty: 1.1,
      actTitle: { roman: 'ATO III', sub: 'O OUTRO LADO' },
      intro: [
        { text: 'o outro lado do buraco de minhoca não tem pressa. as estrelas estão no lugar, mas não são as mesmas.' },
        { text: 'o pulso do Nó ainda chega. fraco, atrasado, como uma voz que já terminou de ser dita.' },
      ],
      outro: [ { text: 'o eco ficou para trás. o que importa agora está adiante.' } ],
      completionCost: 'o outro lado do atalho não perdoa pressa. você ainda está inteiro.',
      hints: [ { trigger: 'start', text: 'o sinal que você segue é antigo. ele é um eco.' } ],
      byPath: {
        silence: { introAdd: [ { text: 'a nave fica quieta. no silêncio, o eco aparece com mais nitidez.' } ] },
        pulse:   { introAdd: [ { text: 'a nave grita primeiro. o eco responde, e algo no escuro responde junto.' } ] },
      },
      hazards: [],
    },
    {
      name: 'Destroços tardios', asteroidCount: 16, debrisRain: { every: [8, 12], rocks: 5 }, duration: 150, noCore: true, skipQTE: true, difficulty: 1.2,
      intro: [
        { text: 'cascos de uma frota que ninguém reconhece. estão velhos demais para o dia em que o Nó entrou.' },
        { text: 'o buraco de minhoca esticou o tempo. o Nó não estava perdido. estava adiante.' },
      ],
      outro: [ { text: 'entre os destroços, uma marca ainda quente: alguém esteve aqui antes de nós.' } ],
      completionCost: 'o passado cobra caro de quem passa por ele. você passou.',
      hints: [ { trigger: 'start', text: 'tudo aqui envelheceu mais do que deveria.' } ],
      byPath: {
        silence: { introAdd: [ { text: 'tudo aqui dorme. quem se escondeu deixou a luz apagada para que ninguém achasse.' } ] },
        pulse:   { introAdd: [ { text: 'há marcas de fuga recentes. alguém passou por aqui com pressa, e não foi há séculos.' } ] },
      },
      hazards: [],
    },
    {
      // Ato III, fase 3: planeta Tempo (look 'time'); arena do Ancião dos Anéis (ver PLANETS.tempo)
      name: 'Tempo', planetLevel: true, planetId: 'tempo', noCore: true, skipQTE: true, difficulty: 1.4,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3900 },
      planet: { x: 5000, y: 1000, r: 250, look: 'time',
        prompt: 'o tempo corre em camadas lá embaixo. descer?',
        spotHint: 'um planeta de anéis âmbar, como o corte de um tronco antigo. o sinal passa por ele.' },
      intro: [
        { text: 'o sinal atravessa um planeta que parece ter crescido em anéis.' },
        { text: 'quanto mais perto, mais devagar a nave responde. ou mais depressa. é difícil saber.' },
      ],
      outro: [ { text: 'o Ancião se desfez em anéis, e cada anel voltou a ser um dia.' } ],
      completionCost: 'você ganhou um instante. aprendeu a segurá-lo.',
      hints: [ { trigger: 'start', text: 'procure o planeta de anéis. o tempo dele é diferente do seu.' } ],
      hazards: [],
    },
    {
      name: 'Hibernação', asteroidCount: 14, duration: 150, noCore: true, skipQTE: true, difficulty: 1.3,
      intro: [ { text: 'o setor inteiro respira devagar. as máquinas dormem em fileiras, e cada uma guarda um pedaço da civilização.' } ],
      outro: [ { text: 'o silêncio se desfaz atrás de você. o que dormia aqui continua dormindo.' } ],
      completionCost: 'ninguém acordou. isso é uma vitória.',
      hints: [ { trigger: 'start', text: 'o setor está em silêncio. mantenha-o assim.' } ],
      byPath: {
        silence: { name: 'Hibernação', introAdd: [ { text: '— se você fizer barulho, elas acordam. e quem acorda aqui não volta igual.' } ] },
        pulse:   { name: 'Cerco', difficulty: 1.5,
          intro: [ { text: 'o setor está cercado. as luzes dos caçadores fecham o espaço pelos lados, e o caminho de volta se apaga.' }, { text: '— você chamou. eles ouviram. agora corra até onde o sinal nasceu.' } ],
          outro: [ { text: 'a linha de caçadores ficou para trás. por pouco.' } ],
          hints: [ { trigger: 'start', text: 'eles estão perto. não pare.' } ] },
      },
      hazards: [],
    },
    {
      // Ato III, fase 5: o Nó (look 'no'); cena final animada em PLANETS.no (mecânica 'finale'), depois os créditos
      name: 'O Nó', planetLevel: true, planetId: 'no', noCore: true, skipQTE: true, difficulty: 1.3,
      worldSize: { w: 6400, h: 4800 },
      start: { x: 900, y: 3900 },
      planet: { x: 5000, y: 1000, r: 260, look: 'no',
        prompt: 'o sinal termina aqui. aproximar?',
        spotHint: 'uma luz verde-azulada, viva. é ele.' },
      intro: [ { text: 'o sinal fica mais forte a cada instante. algo respira lá na frente.' } ],
      outro: [],
      completionCost: '',
      hints: [ { trigger: 'start', text: 'siga o sinal. ele termina logo à frente.' } ],
      hazards: [],
    },
  ];

  // Ato III: escolhe o caminho pelo último final registrado no Diário e aplica o texto/nome/dificuldade de cada fase.
  function ato3Path(){
    const s = progress.loreRead.map((r, i) => r.startsWith('final “O SILÊNCIO”') ? i : -1).reduce((a, b) => Math.max(a, b), -1);
    const p = progress.loreRead.map((r, i) => r.startsWith('final “O ÚLTIMO PULSO”') ? i : -1).reduce((a, b) => Math.max(a, b), -1);
    return p > s ? 'pulse' : 'silence';
  }
  function applyAto3Path(){
    const path = ato3Path();
    for(const lv of LEVELS){
      if(!lv.byPath) continue;
      if(!lv._base) lv._base = { name: lv.name, intro: lv.intro, outro: lv.outro, hints: lv.hints, difficulty: lv.difficulty };
      const o = lv.byPath[path] || {}, b = lv._base;
      lv.name = o.name || b.name;
      lv.intro = (o.intro || b.intro).concat(o.introAdd || []);
      lv.outro = (o.outro || b.outro).concat(o.outroAdd || []);
      lv.hints = o.hints || b.hints;
      lv.difficulty = o.difficulty || b.difficulty;
    }
  }

  const SAVE_KEY = 'sinalUltimoNo_progresso';

  // Config de melhorias permanentes: cada uma tem um nível atual (guardado
  // em progress.upgrades) e um custo em sucata que cresce por nível.
  const UPGRADES = [
    { key: 'hp', name: 'Blindagem', desc: '+1 coração máximo', maxLevel: 5, baseCost: 15, growth: 1.7 },
    { key: 'speed', name: 'Propulsores', desc: '+8% de velocidade', maxLevel: 5, baseCost: 15, growth: 1.7 },
    { key: 'firerate', name: 'Cadência de Tiro', desc: '-8% no intervalo entre tiros', maxLevel: 5, baseCost: 15, growth: 1.7 },
    // liberadas ao concluir o planeta indicado (a resposta dele fica no Diário): needs = id do planeta
    { key: 'shield', name: 'Escudo do Vazio', desc: 'absorve 1 dano a cada 18 s (-2 s por nível)', maxLevel: 3, baseCost: 30, growth: 1.7, needs: 'nada', needsName: 'Nada' },
    { key: 'pierce', name: 'Tiro Perfurante', desc: 'o tiro atravessa +1 inimigo por nível', maxLevel: 2, baseCost: 40, growth: 1.9, needs: 'energia', needsName: 'Energia' },
    { key: 'scavenger', name: 'Catador de Dados', desc: '+20% de sucata por inimigo por nível', maxLevel: 4, baseCost: 25, growth: 1.6, needs: 'informacao', needsName: 'Informação' },
    { key: 'regen', name: 'Reparo do Nó', desc: 'o Nó recupera 1 de vida a cada 30 s (-7 s por nível)', maxLevel: 3, baseCost: 35, growth: 1.8, needs: 'vida', needsName: 'Vida' },
  ];

  // custo cresce em curva: os primeiros níveis ficam baratos e os últimos pesam
  function upgradeCost(def, currentLevel){
    return Math.round(def.baseCost * Math.pow(def.growth || 1.7, currentLevel));
  }
  // planeta concluído = a fase dele foi vencida (vale para todos) ou a resposta dele já está no Diário
  function planetDone(id){
    const idx = LEVELS.findIndex(l => l.planetId === id);
    if(idx >= 0 && idx < progress.unlocked) return true;
    const p = window.PLANETS && window.PLANETS[id]; return !!(p && p.answer && progress.loreRead.includes(p.answer));
  }
  function upgradeUnlocked(def){ return !def.needs || planetDone(def.needs); }

  // ---------- Armas: acumulam (todas as que você tem disparam juntas) ----------
  // 'shop': compra com sucata na tela de armas. 'find': só aparece quando
  // encontrada num pickup especial dentro da fase indicada (findLevel).
  // cosmetic: true = só aparece visualmente encaixada na nave, não atira.
  // Cascos: puramente cosmético (cor do casco, sem efeito em jogo). O
  // campo 'sprite' começa null — quando tiver a arte de verdade, chame
  // loadSprite(key, url) (mesmo sistema que ASSETS.player já usa) e o
  // desenho troca sozinho pra imagem em vez da forma vetorial.
  // Propulsores: cor do rastro de partículas + frequência do som de voo,
  // juntos na mesma skin (igual as skins de arma juntam cor/formato/som).
  const PROPULSOR_SKINS = [
    { key:'padrao', name:'Padrão', desc:'motor de fábrica — zumbido grave e constante.', cost:0, color:'rgba(120,200,255,0.8)', engineFreq:70, unlock:'default' },
    { key:'igneo', name:'Ígneo', desc:'faísca mais quente, som mais agudo.', cost:25, color:'rgba(120,255,150,0.8)', engineFreq:95, unlock:'shop' },
    { key:'combustao', name:'Combustão', desc:'rastro incandescente, zumbido mais pesado.', cost:25, color:'rgba(255,120,90,0.8)', engineFreq:50, unlock:'shop' },
    { key:'ionico', name:'Iônico', desc:'motor de íon — rastro violeta, som fino e constante.', color:'rgba(190,120,255,0.8)', engineFreq:130, cost: 35, currency: 'real', priceReal: 'R$ 3,90', unlock:'shop' },
  ];

  const HULL_SKINS = [
    { key: 'padrao', name: 'Casco Padrão', desc: 'o casco de fábrica. já vem equipado.', color: '#4fd1c5', cost: 0, unlock: 'default', sprite: null },
    { key: 'prata', name: 'Casco Prata', desc: 'liga polida, reflete mais luz que protege.', color: '#c9d3dc', cost: 25, unlock: 'shop', sprite: null },
    { key: 'carmesim', name: 'Casco Carmesim', desc: 'pintura de guerra antiga, de origem desconhecida.', color: '#d94f4f', cost: 25, unlock: 'shop', sprite: null },
    { key: 'cobalto', name: 'Casco Cobalto', desc: 'tom fosco, quase invisível contra o vazio.', color: '#4f7fd1', cost: 25, unlock: 'shop', sprite: null },
    { key: 'aurea', name: 'Casco Áurea', desc: 'acabamento raro — mais ostentação que função.', color: '#d1a94f', cost: 40, currency: 'real', priceReal: 'R$ 4,90', unlock: 'shop', sprite: null },
  ];

  // Skins de arma: cor, formato do tiro e som, por tipo de arma — não
  // muda dano nem cadência (isso continua vindo de WEAPONS). Cada arma
  // que atira de verdade tem seu próprio conjunto; 'padrao' é sempre
  // grátis e já vem equipada.
  const WEAPON_SKIN_SETS = {
    blaster: [
      { key:'padrao', name:'Padrão', desc:'o tiro de fábrica.', cost:0, color:'#4fd1c5', shape:'circle', sound:{freq:520,type:'triangle'}, unlock:'default', sprite:null },
      { key:'plasma', name:'Plasma', desc:'tiro mais grosso, som mais grave.', cost:20, color:'#4fd94f', shape:'circle', sound:{freq:340,type:'sine'}, unlock:'shop', sprite:null },
      { key:'laser', name:'Laser', desc:'traço fino em vez de bolinha, som agudo.', cost:30, color:'#ff5d9e', shape:'beam', sound:{freq:1000,type:'sawtooth'}, unlock:'shop', sprite:null },
    ],
    twin: [
      { key:'padrao', name:'Padrão', desc:'o tiro de fábrica.', cost:0, color:'#4fd1c5', shape:'circle', sound:{freq:520,type:'triangle'}, unlock:'default', sprite:null },
      { key:'plasma', name:'Plasma', desc:'tiro mais grosso, som mais grave.', cost:20, color:'#4fd94f', shape:'circle', sound:{freq:340,type:'sine'}, unlock:'shop', sprite:null },
      { key:'laser', name:'Laser', desc:'traço fino em vez de bolinha, som agudo.', cost:30, color:'#ff5d9e', shape:'beam', sound:{freq:1000,type:'sawtooth'}, unlock:'shop', sprite:null },
    ],
    heavy: [
      { key:'padrao', name:'Padrão', desc:'o tiro de fábrica.', cost:0, color:'#4fd1c5', shape:'circle', sound:{freq:520,type:'triangle'}, unlock:'default', sprite:null },
      { key:'plasma', name:'Plasma', desc:'tiro mais grosso, som mais grave.', cost:25, color:'#4fd94f', shape:'circle', sound:{freq:280,type:'sine'}, unlock:'shop', sprite:null },
      { key:'laser', name:'Laser', desc:'traço fino em vez de bolinha, som agudo.', cost:35, color:'#ff5d9e', shape:'beam', sound:{freq:800,type:'sawtooth'}, unlock:'shop', sprite:null },
    ],
    rapid: [
      { key:'padrao', name:'Padrão', desc:'o tiro de fábrica.', cost:0, color:'#4fd1c5', shape:'circle', sound:{freq:520,type:'triangle'}, unlock:'default', sprite:null },
      { key:'plasma', name:'Plasma', desc:'tiro mais grosso, som mais grave.', cost:20, color:'#4fd94f', shape:'circle', sound:{freq:420,type:'sine'}, unlock:'shop', sprite:null },
      { key:'laser', name:'Laser', desc:'traço fino em vez de bolinha, som agudo.', cost:30, color:'#ff5d9e', shape:'beam', sound:{freq:1200,type:'sawtooth'}, unlock:'shop', sprite:null },
    ],
  };

  const WEAPONS = [
    { key: 'blaster', name: 'Blaster Padrão', desc: 'tiro único, cadência média. já vem de fábrica.',
      damage: 1, interval: 0.32, bulletSpeed: 420, mount: 'front', color: '--player',
      unlock: 'default', cost: 0 },
    { key: 'twin', name: 'Canhões Gêmeos', desc: 'dois tiros simultâneos, um de cada lado do casco.',
      damage: 1, interval: 0.42, bulletSpeed: 420, mount: 'sides', color: '--player',
      unlock: 'shop', cost: 45 },
    { key: 'heavy', name: 'Canhão Pesado', desc: 'muito mais dano por tiro, mas pesado — cadência bem mais lenta.',
      damage: 3, interval: 0.95, bulletSpeed: 340, mount: 'front-big', color: '#ffb84f',
      unlock: 'shop', cost: 60 },
    { key: 'rapid', name: 'Metralhadora', desc: 'pouquíssimo dano por tiro, mas dispara muito mais rápido.',
      damage: 0.5, interval: 0.11, bulletSpeed: 460, mount: 'top', color: '#4fd1c5',
      unlock: 'shop', cost: 55 },
    { key: 'finial', name: 'Antena Cerimonial', desc: 'puramente visual — não atira, só decora o casco.',
      cosmetic: true, mount: 'top-small', color: '#b26bff',
      unlock: 'shop', cost: 20 },
    { key: 'relic', name: 'Núcleo Relíquia', desc: 'puramente visual — um fragmento encontrado nos Confins, guardado como homenagem.',
      cosmetic: true, mount: 'back', color: '#ffe6b4',
      unlock: 'find', findLevel: 'Confins', cost: 0 },
  ];

  // ---------- Equação (Ξ) ----------
  // Os 11 símbolos que aparecem na tela da equação. 'symbol' é a chave usada
  // em level.lore para vincular um fragmento a esse símbolo (ver runLevel).
  // Preencher/trocar os glifos e rótulos aqui não afeta nenhum outro sistema.
  const EQUATION_SYMBOLS = [
    { key: 'tempo', glyph: '◈', label: 'Tempo' },
    { key: 'energia', glyph: 'ϟ', label: 'Energia' },
    { key: 'materia', glyph: '⟁', label: 'Matéria' },
    { key: 'espaco', glyph: 'ꙮ', label: 'Espaço' },
    { key: 'gravidade', glyph: '⌘', label: 'Gravidade' },
    { key: 'vida', glyph: '⟡', label: 'Vida' },
    { key: 'consciencia', glyph: 'Ϟ', label: 'Consciência' },
    { key: 'entropia', glyph: '△', label: 'Entropia' },
    { key: 'antimateria', glyph: '☍', label: 'Antimatéria' },
    { key: 'informacao', glyph: '⌬', label: 'Informação' },
    { key: 'transformacao', glyph: '∇', label: 'Transformação' },
  ];
  // Equação completa, exatamente como definida — os 11 símbolos acima
  // aparecem embutidos no texto. Cada ocorrência de um símbolo (pode
  // aparecer mais de uma vez) reflete o mesmo estado revelado/apagado.
  const EQUATION_TEXT = 'Ξ = (ϟ²·⟁)/(◈−ꙮ) + √(⌘·⟡+Ϟ) − (△−☍)² + (∇·(⌬+Ϟ))/ϟ + (ꙮ·⟁)³/⌘² − √(☍²−4△⌬) + Ϟ(◈−⟡)';
  // Hash SHA-256 (hex) da resposta certa, normalizada (ver normalizeEquationAnswer).
  const EQUATION_ANSWER_HASH = 'd80eae6e96d148b3b2abbbc6760077b66c4ea071f847dab573d507a32c4d99a5';
  // Épilogo secreto: uma "página" por passo da escada, reaproveitando o
  // mesmo sistema de telas narrativas (playStoryIntro) já usado no jogo.
  const EQUATION_EPILOGUE = [
    { text: 'NADA' }, { text: 'ESPAÇO' }, { text: 'ENERGIA' }, { text: 'MATÉRIA' },
    { text: 'INFORMAÇÃO' }, { text: 'VIDA' }, { text: 'CONSCIÊNCIA' },
  ];

  function defaultProgress(){
    return {
      unlocked: 0,
      scrap: 0,
      upgrades: { hp: 0, speed: 0, firerate: 0, shield: 0, pierce: 0, scavenger: 0, regen: 0 },
      weapons: ['blaster'],
      disabledWeapons: [], // chaves de armas possuídas que o jogador desativou manualmente
      companionUnlocked: false, // vira true ao completar o Cemitério (resgate da nave)
      hullsOwned: ['padrao'], // chaves dos cascos comprados
      equippedHull: 'padrao', // qual casco está ativo agora
      weaponSkinsOwned: [], // chaves compostas "arma:skin" compradas (a skin 'padrao' de cada arma não precisa constar aqui, é sempre grátis)
      equippedWeaponSkins: {}, // { armaKey: skinKey } — arma sem entrada aqui usa 'padrao'
      propulsorsOwned: ['padrao'], // chaves dos propulsores comprados
      equippedPropulsor: 'padrao', // qual propulsor está ativo agora
      loreRead: [], // textos de fragmentos já coletados, pra reler no diário
      equationRevealed: [], // chaves dos símbolos da equação já revelados por fragmentos de lore
      equationClues: {}, // chave do símbolo -> texto do fragmento que revelou ele (a "pista")
      equationSolved: false, // true depois que a resposta certa é confirmada
      equationAnswer: '', // guardada só depois de resolvida — é o que aparece na tela da anomalia
    };
  }

  function loadProgress(){
    try{
      const raw = localStorage.getItem(SAVE_KEY);
      if(!raw) return defaultProgress();
      const parsed = JSON.parse(raw);
      const base = defaultProgress();
      // mescla com o padrão, pra saves antigos (sem sucata/upgrades) não quebrarem
      return {
        unlocked: typeof parsed.unlocked === 'number' ? parsed.unlocked : base.unlocked,
        scrap: typeof parsed.scrap === 'number' ? parsed.scrap : base.scrap,
        upgrades: { ...base.upgrades, ...(parsed.upgrades || {}) },
        weapons: Array.isArray(parsed.weapons) && parsed.weapons.length ? parsed.weapons : base.weapons,
        disabledWeapons: Array.isArray(parsed.disabledWeapons) ? parsed.disabledWeapons : base.disabledWeapons,
        companionUnlocked: !!parsed.companionUnlocked,
        hullsOwned: Array.isArray(parsed.hullsOwned) && parsed.hullsOwned.length ? parsed.hullsOwned : base.hullsOwned,
        equippedHull: typeof parsed.equippedHull === 'string' ? parsed.equippedHull : base.equippedHull,
        weaponSkinsOwned: Array.isArray(parsed.weaponSkinsOwned) ? parsed.weaponSkinsOwned : base.weaponSkinsOwned,
        equippedWeaponSkins: (parsed.equippedWeaponSkins && typeof parsed.equippedWeaponSkins === 'object') ? parsed.equippedWeaponSkins : base.equippedWeaponSkins,
        propulsorsOwned: Array.isArray(parsed.propulsorsOwned) && parsed.propulsorsOwned.length ? parsed.propulsorsOwned : base.propulsorsOwned,
        equippedPropulsor: typeof parsed.equippedPropulsor === 'string' ? parsed.equippedPropulsor : base.equippedPropulsor,
        loreRead: Array.isArray(parsed.loreRead) ? parsed.loreRead : base.loreRead,
        equationRevealed: Array.isArray(parsed.equationRevealed) ? parsed.equationRevealed : base.equationRevealed,
        equationClues: (parsed.equationClues && typeof parsed.equationClues === 'object') ? parsed.equationClues : base.equationClues,
        equationSolved: !!parsed.equationSolved,
        equationAnswer: typeof parsed.equationAnswer === 'string' ? parsed.equationAnswer : '',
      };
    } catch(err){
      console.warn('Não consegui ler o progresso salvo, começando do zero.', err);
      return defaultProgress();
    }
  }

  function saveProgress(progress, force){
    if(!settings.autoSave && !force) return;
    try{
      localStorage.setItem(SAVE_KEY, JSON.stringify(progress));
    } catch(err){
      console.warn('Não consegui salvar o progresso (talvez o navegador esteja bloqueando localStorage).', err);
    }
  }

  let progress = loadProgress();
  let currentLevelIndex = 0;

  // ---------- QTE de fim de fase + cutscene ----------
  // Ao limpar a última onda de uma fase, em vez de ir direto pra tela de
  // "setor concluído", roda um QTE curto (2-3 prompts) e depois uma
  // cutscene automática (enxame final sendo destruído). Errar o QTE não
  // falha a fase: só deixa a cutscene mais arriscada visualmente e aplica
  // uma penalidade temporária de 1 upgrade só na fase seguinte.
  const QTE_PROMPTS = [
    { key: 'w', label: 'W' },
    { key: 'a', label: 'A' },
    { key: 's', label: 'S' },
    { key: 'd', label: 'D' },
  ];
  const QTE_STEP_DURATION = 1.1; // segundos por prompt antes de contar como erro
  let phaseState = null;    // null | 'qte' | 'cutscene' — enquanto não-null, update() normal não roda
  let qteSequence = [];
  let qteStepIndex = 0;
  let qteStepTimer = 0;
  let qteFailedAny = false;
  let cutscene = null;      // não usado mais como objeto — mantido só como marcador de compat
  let qteSwarm = [];        // inimigos do enxame final, marchando até o núcleo
  let qteKillsPerHit = 0;   // quantos inimigos cada acerto no QTE destrói
  let corePulses = [];      // anéis visuais do pulso de defesa do núcleo
  let tempUpgradePenalty = null; // { key, forLevelIndex } — reduz 1 nível de um upgrade só na próxima fase

  // ---------- Fase de exploração livre (sem o Nó, sem ondas) ----------
  let explorationResources = [];
  let loreFragments = [];
  let weaponPickup = null;
  let explorationTarget = 0;
  let explorationCollected = 0;
  let asteroids = [];
  let debris = [], debrisWarn = null, debrisTimer = 0; // chuva de detritos: pedras rápidas com aviso na borda
  let exitPoint = null;
  let exitActive = false;
  let signalShip = null; // { x, y, hintRadius, activateRadius, hintShown, activated, driftAngle, driftSpeed } — só na fase 'graveyard'
  let decorativeWrecks = []; // naves abandonadas de cenário, sem colisão — só na fase 'graveyard'
  let graveyardCutsceneT = 0;
  const GRAVEYARD_CUTSCENE_DURATION = 3;

  function generateDecorativeWrecks(count){
    const wrecks = [];
    for(let i=0;i<count;i++){
      wrecks.push({
        x: Math.random()*WORLD.w,
        y: Math.random()*WORLD.h,
        scale: 1.4 + Math.random()*2.2,
        rot: Math.random()*Math.PI*2,
        broken: Math.random() < 0.5,
        gap: 10 + Math.random()*14,
      });
    }
    return wrecks;
  }

  // Fases de combate: asteroides à deriva (level.asteroidCount) e chuva de
  // detritos (level.debrisRain = { every:[min,max] s, rocks:n }). Fases de
  // exploração geram os próprios asteroides em startExploration.
  function startSpaceObstacles(level){
    debris = []; debrisWarn = null;
    debrisTimer = level.debrisRain ? level.debrisRain.every[0] : 0;
    if(level.exploration) return;
    asteroids = [];
    const n = level.asteroidCount || 0;
    for(let i=0;i<n;i++){
      let x, y, tries = 0;
      do {
        x = 150 + Math.random()*(WORLD.w-300); y = 150 + Math.random()*(WORLD.h-300); tries++;
      } while(tries < 30 && (Math.hypot(x-player.x, y-player.y) < 380 ||
               (!level.noCore && Math.hypot(x-core.x, y-core.y) < 300))); // não nasce em cima da nave nem do Nó
      const angle = Math.random()*Math.PI*2;
      asteroids.push({
        x, y, r: 18 + Math.random()*22,
        vx: Math.cos(angle) * (20+Math.random()*30), vy: Math.sin(angle) * (20+Math.random()*30),
        rot: Math.random()*Math.PI*2, rotSpeed: (Math.random()-0.5)*1.2, dmgCd: 0,
      });
    }
  }

  function updateAsteroids(dt){
    // asteroides à deriva, quicam nas bordas do mundo
    for(const a of asteroids){
      a.x += a.vx*dt; a.y += a.vy*dt;
      a.rot += a.rotSpeed*dt;
      if(a.x < a.r || a.x > WORLD.w-a.r) a.vx *= -1;
      if(a.y < a.r || a.y > WORLD.h-a.r) a.vy *= -1;
      a.x = Math.max(a.r, Math.min(WORLD.w-a.r, a.x));
      a.y = Math.max(a.r, Math.min(WORLD.h-a.r, a.y));
      if(a.dmgCd > 0) a.dmgCd -= dt;
      const d = Math.hypot(player.x-a.x, player.y-a.y);
      if(d < a.r + player.r && a.dmgCd <= 0){
        a.dmgCd = 0.8;
        damagePlayer(1);
      }
    }
  }

  function startDebrisWarning(cfg){
    const dir = Math.floor(Math.random()*4); // 0 esq→dir, 1 dir→esq, 2 cima→baixo, 3 baixo→cima
    const horizontal = dir < 2;
    const base = horizontal ? player.y : player.x, lim = horizontal ? WORLD.h : WORLD.w;
    const lane = Math.max(120, Math.min(lim-120, base + (Math.random()-0.5)*260)); // pista perto da nave
    debrisWarn = { dir, lane, t: 1.6, rocks: cfg.rocks };
  }

  function spawnDebrisRocks(w){
    const speed = 340, spacing = 150, vw = canvas.width, vh = canvas.height;
    for(let i=0;i<w.rocks;i++){
      const lat = (Math.random()-0.5)*90;
      const d = { r: 20 + Math.random()*14, rot: Math.random()*Math.PI*2, rotSpeed: (Math.random()-0.5)*3, dmgCd: 0, x: 0, y: 0, vx: 0, vy: 0 };
      d.life = ((w.dir < 2 ? vw : vh) + 300 + i*spacing) / speed; // some depois de atravessar a tela
      if(w.dir === 0){ d.x = camera.x - 150 - i*spacing; d.y = w.lane + lat; d.vx = speed; }
      else if(w.dir === 1){ d.x = camera.x + vw + 150 + i*spacing; d.y = w.lane + lat; d.vx = -speed; }
      else if(w.dir === 2){ d.y = camera.y - 150 - i*spacing; d.x = w.lane + lat; d.vy = speed; }
      else { d.y = camera.y + vh + 150 + i*spacing; d.x = w.lane + lat; d.vy = -speed; }
      debris.push(d);
    }
  }

  function updateDebrisRain(dt){
    for(const d of debris){
      d.x += d.vx*dt; d.y += d.vy*dt; d.rot += d.rotSpeed*dt; d.life -= dt;
      if(d.dmgCd > 0) d.dmgCd -= dt;
      if(d.dmgCd <= 0 && Math.hypot(player.x-d.x, player.y-d.y) < d.r + player.r){ d.dmgCd = 0.8; damagePlayer(1); }
    }
    debris = debris.filter(d => d.life > 0);
    const cfg = LEVELS[currentLevelIndex].debrisRain;
    if(!cfg) return;
    if(debrisWarn){
      debrisWarn.t -= dt;
      if(debrisWarn.t <= 0){
        spawnDebrisRocks(debrisWarn); debrisWarn = null;
        debrisTimer = cfg.every[0] + Math.random()*(cfg.every[1]-cfg.every[0]);
      }
    } else {
      debrisTimer -= dt;
      if(debrisTimer <= 0) startDebrisWarning(cfg);
    }
  }

  function startExploration(level){
    // fase 'graveyard': sem coleta de recursos, o objetivo é só achar a
    // nave-sinal (ver bloco logo abaixo)
    explorationTarget = level.graveyard ? 0 : (level.resourceTarget || 10);
    explorationCollected = 0;
    exitActive = false;
    exitPoint = level.exitPoint || level.returnPoint || { x: WORLD.w-200, y: 200 };

    explorationResources = [];
    const resourceCount = level.graveyard ? 0 : (explorationTarget + (level.resourceSlack ?? 4)); // um pouco a mais que o alvo, dá folga
    for(let i=0;i<resourceCount;i++){
      explorationResources.push({
        x: 200 + Math.random()*(WORLD.w-400),
        y: 200 + Math.random()*(WORLD.h-400),
        r: 8, collected: false,
      });
    }

    // arma "encontrada": um pickup especial e raro, só spawna se essa fase
    // define uma e o jogador ainda não tem ela
    weaponPickup = null;
    if(level.findWeapon && !progress.weapons.includes(level.findWeapon)){
      weaponPickup = {
        x: 200 + Math.random()*(WORLD.w-400),
        y: 200 + Math.random()*(WORLD.h-400),
        r: 10, collected: false, weaponKey: level.findWeapon,
      };
    }

    asteroids = [];
    const asteroidCount = level.asteroidCount ?? 14;
    for(let i=0;i<asteroidCount;i++){
      const angle = Math.random()*Math.PI*2;
      asteroids.push({
        x: Math.random()*WORLD.w, y: Math.random()*WORLD.h,
        r: 18 + Math.random()*22,
        vx: Math.cos(angle) * (20+Math.random()*30),
        vy: Math.sin(angle) * (20+Math.random()*30),
        rot: Math.random()*Math.PI*2,
        rotSpeed: (Math.random()-0.5)*1.2,
        dmgCd: 0,
      });
    }

    // destroços de cenário: só decoração, sem colisão, dão cara própria
    // pro Cemitério (os asteroides continuam sendo o hazard de verdade)
    decorativeWrecks = level.graveyard ? generateDecorativeWrecks(level.wreckCount || 14) : [];

    // nave-sinal: objetivo único da fase 'graveyard', escondida em algum
    // lugar do mapa. Sem indicador de direção — só os dois raios (hint e
    // ativação) reagem à proximidade do jogador.
    signalShip = null;
    if(level.graveyard){
      signalShip = {
        x: 200 + Math.random()*(WORLD.w-400),
        y: 200 + Math.random()*(WORLD.h-400),
        hintRadius: level.shipHintRadius || 260,
        activateRadius: level.shipActivateRadius || 70,
        hintShown: false, activated: false,
        driftAngle: 0, driftSpeed: 0,
      };
    }

    // inimigos à espreita, espalhados pelo mapa (não em ondas — ficam
    // rondando o setor inteiro até serem destruídos ou a fase acabar)
    if(level.roamingEnemies){
      for(let i=0;i<level.roamingEnemies;i++){
        const roll = Math.random();
        const type = roll > 0.85 ? 'brute' : (roll > 0.55 ? 'orbiter' : 'chaser');
        enemies.push(spawnRoamingEnemy(type));
      }
    }

    // HUD de coordenadas: fica visível durante toda a fase de exploração,
    // mostra a posição do jogador relativa ao ponto de retorno
    document.getElementById('coord-hud').classList.remove('hidden');
  }

  // Posiciona um inimigo em qualquer ponto do mapa (ao contrário de
  // spawnEnemy, que nasce sempre perto do jogador) — usado pra espalhar
  // ameaças por um mundo grande demais pra "cercar" o jogador de perto.
  function spawnRoamingEnemy(type){ return scaleEnemy(spawnRoamingEnemyRaw(type)); }
  function spawnRoamingEnemyRaw(type){
    const x = 300 + Math.random()*(WORLD.w-600);
    const y = 300 + Math.random()*(WORLD.h-600);
    const base = { x, y, type, hitFlash:0 };
    const diff = LEVELS[currentLevelIndex].difficulty;
    if(type === 'chaser'){
      return {...base, r:12, hp:2, speed: 90*diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-chaser').trim()};
    } else if(type === 'orbiter'){
      return {...base, r:11, hp:3, speed: 55*diff, angleOffset: Math.random()*Math.PI*2, shootCd: Math.random()*2, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-orbiter').trim()};
    } else {
      return {...base, r:20, hp:6, speed: 38*diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-brute').trim()};
    }
  }

  // Coleta de fragmentos de lore — roda em QUALQUER fase (ao contrário de
  // updateExploration, que só roda se a fase tiver exploration:true). Os
  // fragmentos são opcionais e não contam pro alvo de nenhum tipo de fase.
  function updateLoreFragments(dt){
    for(const f of loreFragments){
      if(f.collected) continue;
      const d = Math.hypot(player.x-f.x, player.y-f.y);
      if(d < f.r + PICKUP_R*DK.pick){
        f.collected = true;
        SFX.levelComplete();
        spawnParticles(f.x, f.y, '#ffb84f', 16);
        queueHint(f.text);
        if(!progress.loreRead.includes(f.text)){
          progress.loreRead.push(f.text);
          saveProgress(progress);
        }
        if(f.symbol) revealEquationSymbol(f.symbol, f.text);
      }
    }
  }

  function updateExploration(dt){
    updateAsteroids(dt);

    // coleta de recursos
    for(const r of explorationResources){
      if(r.collected) continue;
      const d = Math.hypot(player.x-r.x, player.y-r.y);
      if(d < r.r + PICKUP_R*DK.pick){
        r.collected = true;
        explorationCollected++;
        SFX.qteHit();
        spawnParticles(r.x, r.y, '#4fd1c5', 10);
      }
    }

    // coleta da arma "encontrada", se essa fase tiver uma
    if(weaponPickup && !weaponPickup.collected){
      const d = Math.hypot(player.x-weaponPickup.x, player.y-weaponPickup.y);
      if(d < weaponPickup.r + PICKUP_R*DK.pick){
        weaponPickup.collected = true;
        const weapon = WEAPONS.find(w => w.key === weaponPickup.weaponKey);
        if(weapon && !progress.weapons.includes(weapon.key)){
          progress.weapons.push(weapon.key);
          saveProgress(progress);
        }
        SFX.levelComplete();
        spawnParticles(weaponPickup.x, weaponPickup.y, '#ffe6b4', 20);
        queueHint(`item encontrado: ${weapon ? weapon.name : 'peça desconhecida'} — equipada automaticamente.`);
      }
    }
    const graveyardPhase = LEVELS[currentLevelIndex].graveyard;

    if(!graveyardPhase && explorationCollected >= explorationTarget && !exitActive){
      exitActive = true;
      queueHint('recursos suficientes coletados — volte ao ponto de extração para encerrar o setor.');
    }

    // nave-sinal: raio externo dispara um hint único ao ser cruzado; raio
    // interno (bem mais próximo) ativa a cutscene final da fase.
    if(signalShip && !signalShip.activated){
      const dShip = Math.hypot(player.x-signalShip.x, player.y-signalShip.y);
      if(dShip < signalShip.hintRadius && !signalShip.hintShown){
        signalShip.hintShown = true;
        queueHint('um casco ainda emite calor residual — os motores dessa nave, de alguma forma, ainda respondem.');
      }
      if(dShip < signalShip.activateRadius){
        signalShip.activated = true;
        running = false;
        startGraveyardCutscene();
      }
    }

    document.getElementById('wave-num').textContent = Math.min(explorationCollected, explorationTarget);

    // coordenadas relativas ao ponto de retorno, em "unidades espaciais"
    // (escala reduzida, só pra não jogar números de pixel crus na tela)
    const relX = Math.round((player.x - exitPoint.x) / 10);
    const relY = Math.round((player.y - exitPoint.y) / 10);
    document.getElementById('coord-x').textContent = (relX >= 0 ? '+' : '') + relX;
    document.getElementById('coord-y').textContent = (relY >= 0 ? '+' : '') + relY;

    // ponto de extração: só ativa quando já tem recurso suficiente
    if(exitActive && running){
      const dExit = Math.hypot(player.x-exitPoint.x, player.y-exitPoint.y);
      if(dExit < 60){
        running = false;
        fadeToBlack(1100, completeLevel);
      }
    }
  }

  function unlockNextLevel(levelIndex){
    // 'unlocked' agora pode chegar a LEVELS.length (não só LEVELS.length-1):
    // isso é o que diferencia "última fase desbloqueada" de "jogo concluído".
    if(levelIndex + 1 > progress.unlocked){
      progress.unlocked = levelIndex + 1;
    }
    saveProgress(progress);
  }

  // Helper genérico pra criar elementos SVG (usado pelos dois diagramas abaixo)
  function svgEl(tag, attrs){
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for(const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  let selectedSectorIndex = null;
  let bringCompanionThisRun = false; // escolhido na tela de setor, só quando progress.companionUnlocked

  // Painel "carregamento atual" na tela de Setor — só leitura, mostra o
  // que já está equipado antes do jogador escolher a fase.
  function renderSectorLoadout(){
    const hull = HULL_SKINS.find(h => h.key === progress.equippedHull) || HULL_SKINS[0];
    const propulsor = PROPULSOR_SKINS.find(p => p.key === progress.equippedPropulsor) || PROPULSOR_SKINS[0];

    const hullIcon = document.getElementById('loadout-hull-icon');
    hullIcon.style.background = hull.color;
    document.getElementById('loadout-hull-name').textContent = hull.name;

    const propIcon = document.getElementById('loadout-propulsor-icon');
    propIcon.style.background = propulsor.color;
    document.getElementById('loadout-propulsor-name').textContent = propulsor.name;

    document.getElementById('loadout-weapons').textContent = `${progress.weapons.length}/${WEAPONS.length}`;
    document.getElementById('loadout-companion').textContent = progress.companionUnlocked ? 'DISPONÍVEL' : 'NÃO ENCONTRADA';
    document.getElementById('loadout-scrap').textContent = progress.scrap;
  }

  function renderLevelSelect(){
    applyAto3Path();
    renderSectorLoadout();
    const svg = document.getElementById('sector-route');
    svg.innerHTML = '';

    const NODE_R = 30;
    // rota sinuosa (uma onda suave em vez do zigue-zague seco); a curva é a mesma sempre, então não muda entre aberturas
    const wiGap = LEVELS.findIndex(l => l.wormhole), ciGap = LEVELS.findIndex(l => l.planetId === 'consciencia'); // mais espaço depois do buraco de minhoca e da Consciência
    const points = LEVELS.map((_, i) => ({
      x: Math.round(150 + 68*Math.sin(i*0.85 + 0.6)),
      y: 70 + i * 112 + (wiGap >= 0 && i > wiGap ? 44 : 0) + (ciGap >= 0 && i > ciGap ? 44 : 0),
    }));

    // o "quadro" do desenho (viewBox) cresce sozinho conforme o número de
    // setores existir — assim a rota nunca fica cortada, não importa se
    // são 5, 20 ou 100 setores. O espaço extra no fim é pra caber o rótulo
    // embaixo do último nó.
    const totalHeight = points[points.length-1].y + NODE_R + 40;
    svg.setAttribute('viewBox', `0 0 300 ${totalHeight}`);

    // segmentos do caminho entre setores consecutivos
    for(let i=0; i<points.length-1; i++){
      const a = points[i], b = points[i+1];
      const cleared = i < progress.unlocked;
      const mid = (b.y - a.y)*0.55; // curva em S entre os dois setores
      svg.appendChild(svgEl('path', {
        d: `M ${a.x} ${a.y} C ${a.x} ${a.y + mid}, ${b.x} ${b.y - mid}, ${b.x} ${b.y}`,
        class: 'route-path' + (cleared ? ' cleared' : '')
      }));
    }

    const nodeEls = {};
    LEVELS.forEach((level, i) => {
      const { x, y } = points[i];
      const status = i < progress.unlocked ? 'cleared' : (i === progress.unlocked ? 'current' : 'locked');
      const locked = status === 'locked';

      const R = level.planetLevel ? NODE_R + 5 : NODE_R; // planetas: nó maior, com um anel de órbita pontilhado
      const g = svgEl('g', { class: `diagram-node ${status}` });
      if(level.planetLevel) g.appendChild(svgEl('circle', { cx:x, cy:y, r:R + 7, class:'node-planet-ring' }));
      g.appendChild(svgEl('circle', { cx:x, cy:y, r:R, class:'node-ring' }));

      if(locked){
        const lock = svgEl('g', { class:'lock-icon', transform:`translate(${x-7},${y-8})` });
        lock.appendChild(svgEl('rect', { x:0, y:6, width:14, height:10, rx:2 }));
        lock.appendChild(svgEl('path', { d:'M2,6 V4 a5,5 0 0 1 10,0 V6', fill:'none', stroke:'currentColor', 'stroke-width':2 }));
        g.appendChild(lock);
      } else if(status === 'cleared'){
        g.appendChild(svgEl('path', {
          d: `M ${x-9},${y} l 6,7 l 12,-14`,
          fill:'none', stroke:'#4fd1c5', 'stroke-width':3,
          'stroke-linecap':'round', 'stroke-linejoin':'round'
        }));
      } else {
        const num = svgEl('text', { x, y, class:'node-number' });
        num.textContent = i+1;
        g.appendChild(num);
      }

      const label = svgEl('text', { x, y: y+R+(level.planetLevel ? 25 : 16), class:'node-label' });
      label.textContent = locked ? '???' : level.name.toUpperCase();
      g.appendChild(label);

      if(!locked){
        g.addEventListener('click', () => selectSector(i));
      }
      svg.appendChild(g);
      nodeEls[i] = g;
    });

    // divisores de ato: ATO I no topo; ATO II logo depois do buraco de minhoca
    const actText = (x, y, t, anchor) => { const el = svgEl('text', { x, y, class:'act-label', 'text-anchor': anchor || 'middle' }); el.textContent = t; svg.appendChild(el); };
    actText(14, 22, 'ATO I', 'start');
    const wi = LEVELS.findIndex(l => l.wormhole);
    if(wi >= 0 && wi < LEVELS.length - 1){
      const ay = points[wi].y + 100;
      svg.appendChild(svgEl('line', { x1:20, y1:ay, x2:280, y2:ay, class:'act-line' }));
      actText(150, ay - 8, 'ATO II');
    }
    const ci = LEVELS.findIndex(l => l.planetId === 'consciencia'); // ATO III começa depois da Consciência
    if(ci >= 0 && ci < LEVELS.length - 1){
      const ay = points[ci].y + 100;
      svg.appendChild(svgEl('line', { x1:20, y1:ay, x2:280, y2:ay, class:'act-line' }));
      actText(150, ay - 8, 'ATO III');
    }
    svg._nodeEls = nodeEls; // guarda referência pra selectSector poder marcar 'selected'
    document.getElementById('sector-progress-value').textContent = `${progress.unlocked} / ${LEVELS.length}`;

    // se um setor já estava selecionado antes de re-renderizar, mantém a seleção
    if(selectedSectorIndex !== null && selectedSectorIndex < LEVELS.length){
      selectSector(selectedSectorIndex);
    }
  }

  function selectSector(i){
    selectedSectorIndex = i;
    const svg = document.getElementById('sector-route');
    Object.values(svg._nodeEls || {}).forEach(n => n.classList.remove('selected'));
    if(svg._nodeEls && svg._nodeEls[i]) svg._nodeEls[i].classList.add('selected');

    const panel = document.getElementById('sector-detail-panel');
    panel.classList.remove('empty');
    document.getElementById('sector-detail-content').classList.add('visible');

    const level = LEVELS[i];
    // Imagem de fundo do setor: opcional, definida por fase (level.image).
    // Fases sem imagem simplesmente não mostram nada atrás do texto.
    // o CSS resolve url() de variável relativo à pasta do .css, não do .html — por isso
    // converte pra endereço absoluto antes (o teste de carregamento abaixo usa o do .html)
    const bgUrl = level.image ? new URL(level.image, document.baseURI).href : null;
    panel.style.setProperty('--detail-bg-image', bgUrl ? `url("${bgUrl}")` : 'none');
    const imgWarn = document.getElementById('sector-image-warn');
    panel.dataset.imgFor = String(i);
    if(imgWarn) imgWarn.textContent = '';
    if(level.image){
      // testa o carregamento à parte pra poder avisar NA TELA se o caminho estiver errado
      const probe = new Image();
      probe.onerror = () => { if(imgWarn && panel.dataset.imgFor === String(i)) imgWarn.textContent = `⚠ a imagem do setor não carregou: ${level.image}`; };
      probe.src = level.image;
    }
    const status = i < progress.unlocked ? 'cleared' : (i === progress.unlocked ? 'current' : 'locked');
    const diffDots = '●'.repeat(Math.min(3, Math.round(level.difficulty))) + '○'.repeat(Math.max(0, 3-Math.round(level.difficulty)));

    document.getElementById('sector-detail-num').textContent = `SETOR ${i+1}`;
    document.getElementById('sector-detail-name').textContent = level.name;
    if(level.duration){
      document.getElementById('sector-detail-waves-label').textContent = 'TEMPO';
      const mm = Math.floor(level.duration/60), ss = String(level.duration%60).padStart(2,'0');
      document.getElementById('sector-detail-waves').textContent = `${mm}:${ss}`;
    } else if(level.killTarget){
      document.getElementById('sector-detail-waves-label').textContent = 'ABATES';
      document.getElementById('sector-detail-waves').textContent = level.killTarget;
    } else if(level.hunt){
      document.getElementById('sector-detail-waves-label').textContent = 'TEMPO';
      const mm = Math.floor(level.huntDuration/60), ss = String(level.huntDuration%60).padStart(2,'0');
      document.getElementById('sector-detail-waves').textContent = `${mm}:${ss}`;
    } else if(level.escape){
      document.getElementById('sector-detail-waves-label').textContent = 'TEMPO';
      const mm = Math.floor(level.escapeDuration/60), ss = String(level.escapeDuration%60).padStart(2,'0');
      document.getElementById('sector-detail-waves').textContent = `${mm}:${ss}`;
    } else if(level.exploration){
      document.getElementById('sector-detail-waves-label').textContent = 'RECURSOS';
      document.getElementById('sector-detail-waves').textContent = level.resourceTarget;
    } else {
      document.getElementById('sector-detail-waves-label').textContent = 'ONDAS';
      document.getElementById('sector-detail-waves').textContent = level.waves;
    }
    document.getElementById('sector-detail-difficulty').textContent = diffDots;
    document.getElementById('sector-detail-desc').textContent =
      (level.hints && level.hints[0] && level.hints[0].text) || 'defenda o Nó até a última onda.';

    const companionToggle = document.getElementById('sector-companion-toggle');
    const companionCheckbox = document.getElementById('sector-companion-checkbox');
    companionToggle.classList.toggle('hidden', !progress.companionUnlocked);
    if(progress.companionUnlocked) companionCheckbox.checked = bringCompanionThisRun;

    const btn = document.getElementById('sector-detail-btn');
    btn.className = 'detail-btn' + (status === 'cleared' ? ' replay' : '');
    btn.textContent = status === 'cleared' ? 'JOGAR NOVAMENTE' : 'INICIAR SETOR';
    btn.onclick = () => {
      bringCompanionThisRun = progress.companionUnlocked && companionCheckbox.checked;
      document.getElementById('level-select').classList.add('hidden');
      requestStartLevel(i);
    };
  }

  // (arsenalSelected substitui a antiga selectedUpgradeKey, ver mais abaixo)

  // ---------- Arsenal: tela unificada (Armas + Melhorias na lateral, Cascos/Propulsores na coluna direita) ----------
  let arsenalSelected = null; // { type: 'weapon'|'upgrade', key }

  function renderArsenal(){
    document.getElementById('upgrades-scrap-value').textContent = progress.scrap;
    renderArsenalWeaponsList();
    renderArsenalUpgradesList();
    renderArsenalMiniGrid('arsenal-hulls-list', HULL_SKINS, progress.hullsOwned, progress.equippedHull, (key)=>{
      progress.equippedHull = key; saveProgress(progress); renderArsenal();
    }, 'icon-hull');
    renderArsenalMiniGrid('arsenal-propulsors-list', PROPULSOR_SKINS, progress.propulsorsOwned, progress.equippedPropulsor, (key)=>{
      progress.equippedPropulsor = key; saveProgress(progress); renderArsenal();
    }, 'icon-flame');
    if(arsenalSelected) selectArsenalItem(arsenalSelected.type, arsenalSelected.key);
  }

  function renderArsenalWeaponsList(){
    const list = document.getElementById('arsenal-weapons-list');
    list.innerHTML = '';
    for(const w of WEAPONS){
      const owned = progress.weapons.includes(w.key);
      const row = document.createElement('div');
      row.className = 'arsenal-row' + (arsenalSelected && arsenalSelected.type==='weapon' && arsenalSelected.key===w.key ? ' selected' : '');
      const thumb = document.createElement('div');
      thumb.className = 'arsenal-thumb';
      const gun = document.createElement('div');
      gun.className = 'icon-gun';
      gun.style.background = owned ? resolveWeaponColor(w.color) : '#3a4650';
      thumb.appendChild(gun);
      const info = document.createElement('div');
      const disabled = progress.disabledWeapons.includes(w.key);
      info.innerHTML = `<div class="wname">${w.name}</div><div class="wlevel">${owned ? (w.cosmetic ? 'EQUIPADA' : (disabled ? 'DESATIVADA' : 'ATIVA')) : `⚙ ${w.cost}`}</div>`;
      const side = document.createElement('div');
      if(!owned){
        side.className = 'arsenal-lock';
        side.textContent = '🔒';
      } else if(!w.cosmetic){
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.checked = !disabled;
        toggle.title = 'ativa/desativa essa arma';
        toggle.addEventListener('click', (e)=> e.stopPropagation());
        toggle.addEventListener('change', ()=>{
          const disabledSet = new Set(progress.disabledWeapons);
          if(!toggle.checked){
            const activeShooters = progress.weapons.filter(k=>{
              const wp = WEAPONS.find(x=>x.key===k);
              return wp && !wp.cosmetic && !disabledSet.has(k);
            });
            if(activeShooters.length <= 1){
              toggle.checked = true; // não deixa desligar a última arma ativa
              return;
            }
            disabledSet.add(w.key);
          } else {
            disabledSet.delete(w.key);
          }
          progress.disabledWeapons = [...disabledSet];
          saveProgress(progress);
          renderArsenalWeaponsList();
        });
        side.appendChild(toggle);
      }
      row.appendChild(thumb); row.appendChild(info); row.appendChild(side);
      row.addEventListener('click', ()=> selectArsenalItem('weapon', w.key));
      list.appendChild(row);
    }
  }

  function renderArsenalUpgradesList(){
    const list = document.getElementById('arsenal-upgrades-list');
    list.innerHTML = '';
    for(const def of UPGRADES){
      const level = progress.upgrades[def.key] || 0;
      const row = document.createElement('div');
      row.className = 'arsenal-row' + (arsenalSelected && arsenalSelected.type==='upgrade' && arsenalSelected.key===def.key ? ' selected' : '');
      const thumb = document.createElement('div');
      thumb.className = 'arsenal-thumb';
      const info = document.createElement('div');
      let barsHtml = '<span class="arsenal-bars">';
      for(let i=0;i<def.maxLevel;i++) barsHtml += `<i class="${i<level?'on':''}"></i>`;
      barsHtml += '</span>';
      if(!upgradeUnlocked(def)){ row.classList.add('locked'); info.innerHTML = `<div class="wname">${def.name}</div><div class="wlevel">🔒 conclua ${def.needsName}</div>`; }
      else info.innerHTML = `<div class="wname">${def.name}</div><div class="wlevel">NV. ${level} ${barsHtml}</div>`;
      row.appendChild(thumb); row.appendChild(info); row.appendChild(document.createElement('div'));
      row.addEventListener('click', ()=> selectArsenalItem('upgrade', def.key));
      list.appendChild(row);
    }
  }

  // Card pequeno usado nas mini-grades de Cascos/Propulsores na coluna
  // direita — versão compacta do card de loja, só ícone + clique.
  function renderArsenalMiniGrid(listId, items, ownedList, equippedKey, onPick, iconClass){
    const list = document.getElementById(listId);
    list.innerHTML = '';
    for(const item of items){
      const owned = ownedList.includes(item.key);
      const equipped = equippedKey === item.key;
      const card = document.createElement('div');
      card.className = 'arsenal-mini-card' + (equipped ? ' equipped' : '');
      card.title = item.name;
      const thumb = document.createElement('div');
      thumb.className = 'arsenal-thumb';
      if(item.sprite){
        const imgEl = document.createElement('img');
        imgEl.src = item.sprite.src;
        imgEl.style.cssText = 'width:100%;height:100%;object-fit:contain;';
        thumb.appendChild(imgEl);
      } else {
        const icon = document.createElement('div');
        icon.className = iconClass;
        icon.style.background = item.color;
        thumb.appendChild(icon);
      }
      card.appendChild(thumb);
      if(!owned){
        const price = document.createElement('div');
        price.className = 'lock-price';
        price.textContent = item.currency === 'real' ? item.priceReal : `⚙${item.cost}`;
        card.appendChild(price);
      }
      card.addEventListener('click', ()=>{
        if(equipped) return;
        if(owned){ onPick(item.key); return; }
        if(item.currency === 'real') return; // sem sistema de pagamento ainda
        if(progress.scrap < item.cost) return;
        progress.scrap -= item.cost;
        ownedList.push(item.key);
        onPick(item.key);
      });
      list.appendChild(card);
    }
  }

  function selectArsenalItem(type, key){
    arsenalSelected = { type, key };
    renderArsenalWeaponsList();
    renderArsenalUpgradesList();

    const hero = document.getElementById('arsenal-hero');
    hero.classList.add('has-selection');
    document.getElementById('arsenal-hero-content').classList.add('visible');
    const treePanel = document.getElementById('arsenal-tree-panel');
    const statsEl = document.getElementById('arsenal-stats');
    const statsTitle = document.getElementById('arsenal-stats-title');
    const actionBtn = document.getElementById('arsenal-action-btn');

    if(type === 'weapon'){
      const w = WEAPONS.find(x => x.key === key);
      const owned = progress.weapons.includes(w.key);
      document.getElementById('arsenal-hero-name').textContent = w.name;
      document.getElementById('arsenal-hero-sub').textContent = w.cosmetic ? 'ITEM VISUAL' : 'ARMA';
      document.getElementById('arsenal-hero-desc').textContent = w.desc;
      document.getElementById('arsenal-desc-text').textContent = w.desc;
      treePanel.classList.add('hidden');

      const skinsEl = document.getElementById('arsenal-hero-skins');
      skinsEl.innerHTML = '';
      if(owned && WEAPON_SKIN_SETS[w.key]){
        for(const skin of WEAPON_SKIN_SETS[w.key]){
          const skinOwned = skin.key === 'padrao' || progress.weaponSkinsOwned.includes(`${w.key}:${skin.key}`);
          const equipped = (progress.equippedWeaponSkins[w.key] || 'padrao') === skin.key;
          const chip = document.createElement('button');
          chip.className = 'weapon-skin-chip' + (equipped ? ' equipped' : '');
          chip.style.setProperty('--chip-color', skin.color);
          chip.style.display = 'inline-flex';
          chip.style.alignItems = 'center';
          chip.style.gap = '5px';
          if(skin.sprite){
            const thumb = document.createElement('img');
            thumb.src = skin.sprite.src;
            thumb.style.cssText = 'width:14px;height:14px;object-fit:contain;';
            chip.appendChild(thumb);
          }
          const label = document.createElement('span');
          label.textContent = skinOwned ? skin.name : `${skin.name} (⚙${skin.cost})`;
          chip.appendChild(label);
          chip.addEventListener('click', ()=>{
            if(skinOwned){
              progress.equippedWeaponSkins[w.key] = skin.key;
            } else {
              if(progress.scrap < skin.cost) return;
              progress.scrap -= skin.cost;
              progress.weaponSkinsOwned.push(`${w.key}:${skin.key}`);
              progress.equippedWeaponSkins[w.key] = skin.key;
            }
            saveProgress(progress);
            selectArsenalItem('weapon', w.key);
          });
          skinsEl.appendChild(chip);
        }
      }

      document.getElementById('arsenal-price').textContent = owned ? 'EQUIPADA' : `⚙ ${w.cost}`;
      actionBtn.textContent = owned ? 'JÁ EQUIPADA' : 'COMPRAR';
      actionBtn.disabled = owned || progress.scrap < w.cost;
      actionBtn.onclick = () => {
        if(owned || progress.scrap < w.cost) return;
        progress.scrap -= w.cost;
        progress.weapons.push(w.key);
        saveProgress(progress);
        renderArsenal();
      };

      statsTitle.textContent = 'ESTATÍSTICAS';
      statsEl.innerHTML = '';
      if(!w.cosmetic){
        const maxDamage = Math.max(...WEAPONS.filter(x=>!x.cosmetic).map(x=>x.damage));
        const maxRate = Math.max(...WEAPONS.filter(x=>!x.cosmetic).map(x=>1/x.interval));
        const dmgPct = Math.round(w.damage/maxDamage*100);
        const ratePct = Math.round((1/w.interval)/maxRate*100);
        statsEl.innerHTML = `
          <div class="arsenal-stat"><div class="name">DANO</div><div class="arsenal-track"><div class="arsenal-fill" style="width:${dmgPct}%"></div></div><div class="arsenal-val">${w.damage}</div></div>
          <div class="arsenal-stat"><div class="name">CADÊNCIA</div><div class="arsenal-track"><div class="arsenal-fill" style="width:${ratePct}%"></div></div><div class="arsenal-val">${(1/w.interval).toFixed(1)}</div></div>
        `;
      }
    } else {
      document.getElementById('arsenal-hero-skins').innerHTML = '';
      const def = UPGRADES.find(u => u.key === key);
      const level = progress.upgrades[key] || 0;
      const maxed = level >= def.maxLevel;
      const cost = upgradeCost(def, level), locked = !upgradeUnlocked(def);

      document.getElementById('arsenal-hero-name').textContent = def.name;
      document.getElementById('arsenal-hero-sub').textContent = locked ? `BLOQUEADA — CONCLUA O PLANETA ${def.needsName.toUpperCase()}` : `MELHORIA DA NAVE — NV. ${level}/${def.maxLevel}`;
      document.getElementById('arsenal-hero-desc').textContent = def.desc;
      document.getElementById('arsenal-desc-text').textContent = def.desc;

      treePanel.classList.remove('hidden');
      const nodesEl = document.getElementById('arsenal-nodes');
      nodesEl.innerHTML = '';
      for(let i=0;i<def.maxLevel;i++){
        const wrap = document.createElement('div');
        wrap.className = 'arsenal-nodewrap';
        const box = document.createElement('div');
        box.className = 'arsenal-nodebox';
        const node = document.createElement('div');
        node.className = 'arsenal-node' + (i < level ? ' active' : '');
        node.textContent = i < level ? '✓' : (i === level && !locked ? '➤' : '🔒');
        const label = document.createElement('div');
        label.className = 'arsenal-nlabel';
        label.innerHTML = `<b>NV. ${i+1}</b>`;
        box.appendChild(node); box.appendChild(label);
        wrap.appendChild(box);
        nodesEl.appendChild(wrap);
      }

      document.getElementById('arsenal-price').textContent = (maxed || locked) ? '—' : `⚙ ${cost}`;
      actionBtn.textContent = locked ? 'BLOQUEADA' : maxed ? 'NÍVEL MÁXIMO' : 'MELHORAR';
      actionBtn.disabled = maxed || locked || progress.scrap < cost;
      actionBtn.onclick = () => {
        if(maxed || locked || progress.scrap < cost) return;
        progress.scrap -= cost;
        progress.upgrades[key] = level + 1;
        saveProgress(progress);
        renderArsenal();
      };

      statsTitle.textContent = 'EFEITO POR NÍVEL';
      statsEl.innerHTML = `<div class="arsenal-stat"><div class="name">ATUAL</div><div class="arsenal-track"><div class="arsenal-fill" style="width:${level/def.maxLevel*100}%"></div></div><div class="arsenal-val">${level}/${def.maxLevel}</div></div>`;
    }
  }

  function resetProgress(){
    progress = defaultProgress();
    saveProgress(progress);
    selectedSectorIndex = null;
    renderLevelSelect();
  }

  // ---------- Sistema de dicas ----------
  // Genérico: qualquer fase pode disparar uma dica passando só o texto.
  // Fica numa fila — se duas dicas quiserem aparecer ao mesmo tempo, a
  // segunda espera a primeira ser dispensada.
  const hintBanner = document.getElementById('hint-banner');
  const hintText = document.getElementById('hint-text');
  let hintQueue = [];
  let hintShowing = false;
  let hintAutoTimer = null;

  function queueHint(text){
    hintQueue.push(text);
    if(!hintShowing) showNextHint();
  }

  function showNextHint(){
    if(hintQueue.length === 0){ hintShowing = false; return; }
    hintShowing = true;
    const text = hintQueue.shift();
    hintText.textContent = text;
    hintBanner.classList.remove('hidden');
    clearTimeout(hintAutoTimer);
    hintAutoTimer = setTimeout(dismissHint, Math.max(6000, text.length * 90));
  }

  function dismissHint(){
    clearTimeout(hintAutoTimer);
    hintBanner.classList.add('hidden');
    setTimeout(showNextHint, 250); // pequena pausa antes da próxima, se houver
  }

  document.getElementById('hint-dismiss').addEventListener('click', dismissHint);

  // Controla quais gatilhos "start"/"hazard:N" já dispararam na fase atual,
  // pra dica de hazard não repetir toda vez que o jogador entra e sai da zona.
  let hintsFiredThisLevel = new Set();

  function fireHintTrigger(triggerId){
    if(hintsFiredThisLevel.has(triggerId)) return;
    const level = LEVELS[currentLevelIndex];
    const hint = (level.hints || []).find(h => h.trigger === triggerId);
    if(hint){
      hintsFiredThisLevel.add(triggerId);
      queueHint(hint.text);
    }
  }

  // ---------- Sistema de zonas de perigo (hazards) ----------
  // Cada fase pode ter zonas circulares no mapa com efeitos próprios.
  // Pra criar um tipo novo de hazard, basta:
  //   1) tratar o efeito dele dentro de updateHazards()
  //   2) desenhar ele dentro de drawHazards()
  // O resto (ativar por fase, disparar dica ao entrar) já funciona sozinho.
  let activeHazards = [];
  let playerInHazard = new Set(); // índices de hazards em que o jogador está agora

  function loadHazardsForLevel(level){
    activeHazards = (level.hazards || []).map(h => ({...h}));
    playerInHazard = new Set();
  }

  function updateHazards(dt){
    for(let i=0; i<activeHazards.length; i++){
      const hz = activeHazards[i];
      const dist = Math.hypot(player.x-hz.x, player.y-hz.y);
      const isInside = dist < hz.r;

      if(isInside && !playerInHazard.has(i)){
        playerInHazard.add(i);
        fireHintTrigger(`hazard:${i}`);
      } else if(!isInside && playerInHazard.has(i)){
        playerInHazard.delete(i);
      }

      if(isInside && hz.type === 'heat'){
        hz.dmgTimer = (hz.dmgTimer || 0) + dt;
        if(hz.dmgTimer >= 1.2){
          hz.dmgTimer = 0;
          damagePlayer(1);
          spawnParticles(player.x, player.y, '#ff8a4f', 6);
        }
      }

      if(hz.type === 'blackhole'){
        if(hz.boostTimer > 0) hz.boostTimer -= dt;
        const boostFactor = hz.boostTimer > 0 ? hz.boostTimer/(hz.boostMax||1.6) : 0;
        const effR = hz.r * (1 + 0.25*boostFactor);
        const effHorizon = (hz.horizonR || 40) * (1 + 0.25*boostFactor);
        const distBH = Math.hypot(player.x-hz.x, player.y-hz.y);
        if(distBH < effR){
          // atração cresce quanto mais perto do centro
          const pullStrength = (1 - distBH/effR) * 220;
          const ang = Math.atan2(hz.y-player.y, hz.x-player.x);
          player.x += Math.cos(ang) * pullStrength * dt;
          player.y += Math.sin(ang) * pullStrength * dt;
          // mantém o jogador dentro do mundo mesmo sendo puxado
          player.x = Math.max(player.r, Math.min(WORLD.w-player.r, player.x));
          player.y = Math.max(player.r, Math.min(WORLD.h-player.r, player.y));

          if(distBH < effHorizon){
            hz.dmgTimer = (hz.dmgTimer || 0) + dt;
            if(hz.dmgTimer >= 0.6){
              hz.dmgTimer = 0;
              damagePlayer(2);
              spawnParticles(player.x, player.y, '#b26bff', 10);
            }
          }
        }

        // mesma gravidade puxa inimigos — quem entrar no horizonte é
        // engolido (não conta pontuação, foi o buraco negro que "matou")
        for(const e of enemies){
          if(e.hp <= 0) continue;
          const dE = Math.hypot(e.x-hz.x, e.y-hz.y);
          if(dE < effR){
            const pullE = (1 - dE/effR) * 220;
            const angE = Math.atan2(hz.y-e.y, hz.x-e.x);
            e.x += Math.cos(angE) * pullE * dt;
            e.y += Math.sin(angE) * pullE * dt;
            if(dE < effHorizon){
              e.hp = 0;
              e.hitCore = true; // reaproveita a flag: não conta pontuação
              spawnParticles(e.x, e.y, '#b26bff', 12);
            }
          }
        }
      }

      if(hz.type === 'pulsar'){
        const period = hz.period || 3;
        const pulseDur = hz.pulseDuration || 0.8;
        hz.cycleTimer = (hz.cycleTimer || 0) + dt;
        const t = hz.cycleTimer % period;
        const nowPulsing = t < pulseDur;
        if(nowPulsing && !hz.isPulsing){
          SFX.pulsarWarn();
          // o pulso energiza buracos negros próximos: eles crescem
          // temporariamente, ficando mais perigosos por um instante
          for(const other of activeHazards){
            if(other.type === 'blackhole' && Math.hypot(other.x-hz.x, other.y-hz.y) < 1500){
              other.boostMax = 1.6;
              other.boostTimer = 1.6;
            }
          }
        }
        hz.isPulsing = nowPulsing;
        if(hz.isPulsing && isInside){
          hz.dmgTimer = (hz.dmgTimer || 0) + dt;
          if(hz.dmgTimer >= 0.5){
            hz.dmgTimer = 0;
            damagePlayer(1);
            spawnParticles(player.x, player.y, '#ffb84f', 6);
          }
        }
      }
      // Espaço reservado pra próximos tipos de hazard (asteroide, nebulosa, etc.)
    }
  }

  function drawHazards(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const hz of activeHazards){
      if(hz.type === 'heat'){
        const pulse = 0.5 + 0.15*Math.sin(starClock*2);
        const grad = ctx.createRadialGradient(hz.x, hz.y, hz.r*0.2, hz.x, hz.y, hz.r);
        grad.addColorStop(0, `rgba(255,93,93,${0.22*pulse})`);
        grad.addColorStop(1, 'rgba(255,93,93,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI*2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,93,93,0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if(hz.type === 'blackhole'){
        const boostFactor = hz.boostTimer > 0 ? hz.boostTimer/(hz.boostMax||1.6) : 0;
        const effR = hz.r * (1 + 0.25*boostFactor);
        const discR = effR * 1.7; // disco de acreção visual — só o desenho, não mexe no raio de atração/colisão
        const effHorizon = (hz.horizonR || 40) * (1 + 0.25*boostFactor);
        const pulse = (0.6 + 0.2*Math.sin(starClock*1.5)) + boostFactor*0.3;
        const grad = ctx.createRadialGradient(hz.x, hz.y, discR*0.05, hz.x, hz.y, discR);
        grad.addColorStop(0, `rgba(255,150,60,${0.4*pulse})`);
        grad.addColorStop(0.35, `rgba(255,150,60,${0.24*pulse})`);
        grad.addColorStop(0.7, 'rgba(255,150,60,0.1)');
        grad.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, discR, 0, Math.PI*2);
        ctx.fill();
        // núcleo escuro (horizonte de eventos)
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, effHorizon, 0, Math.PI*2);
        ctx.fillStyle = '#050107';
        ctx.fill();
        ctx.strokeStyle = `rgba(255,150,60,${0.6 + boostFactor*0.35})`;
        ctx.lineWidth = 2 + boostFactor*1.5;
        ctx.stroke();
      }

      if(hz.type === 'pulsar'){
        // núcleo pequeno, muda de cor quando está pulsando
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, 10, 0, Math.PI*2);
        ctx.fillStyle = hz.isPulsing ? '#ffffff' : '#ffb84f';
        ctx.fill();

        if(hz.isPulsing){
          const period = hz.period || 3;
          const pulseDur = hz.pulseDuration || 0.8;
          const t = (hz.cycleTimer || 0) % period;
          const growth = Math.min(1, t/pulseDur);
          ctx.beginPath();
          ctx.arc(hz.x, hz.y, hz.r*growth, 0, Math.PI*2);
          ctx.strokeStyle = `rgba(255,184,79,${0.5*(1-growth)})`;
          ctx.lineWidth = 3;
          ctx.stroke();
        } else {
          // anel fraco mostrando o alcance, mesmo fora do pulso
          ctx.beginPath();
          ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI*2);
          ctx.strokeStyle = 'rgba(255,184,79,0.12)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      if(hz.type === 'star'){
        const pulse = 0.85 + 0.15*Math.sin(starClock*0.8);
        const grad = ctx.createRadialGradient(hz.x, hz.y, hz.r*0.1, hz.x, hz.y, hz.r);
        grad.addColorStop(0, `rgba(255,240,200,${0.55*pulse})`);
        grad.addColorStop(0.45, `rgba(255,200,120,${0.22*pulse})`);
        grad.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI*2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hz.x, hz.y, hz.r*0.16, 0, Math.PI*2);
        ctx.fillStyle = '#fff6e0';
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---------- Mundo ----------
  const DEFAULT_WORLD = { w: 3200, h: 2400 };
  const WORLD = { w: DEFAULT_WORLD.w, h: DEFAULT_WORLD.h }; // sobrescrito por fase em startLevel, se ela definir worldSize

  // ---------- Configurações (settings) ----------
  // Objeto único, salvo à parte do progresso — cobre áudio, vídeo, HUD e
  // atalhos de progresso. Migra os valores antigos de volume/mute (que
  // ficavam soltos em 'sinal_volume'/'sinal_muted') na primeira leitura,
  // pra quem já jogava antes não perder a configuração.
  const SETTINGS_KEY = 'sinal_settings';
  // celular/tablet: tela de toque principal (o jogador pode ligar/desligar os controles de toque em Acessibilidade)
  const IS_TOUCH_DEVICE = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
  const DEFAULT_SETTINGS = {
    masterVolume: 70, musicVolume: 80, sfxVolume: 100, muted: false,
    graphicsQuality: 'high', // 'low' | 'medium' | 'high' | 'auto'
    showFPS: false, screenShake: true, visualEffects: true,
    vibration: true, autoSave: true, showGrid: true, manualFire: false,
    sensitivity: 100, // sensibilidade do toque (50 a 200%): quanto o joystick responde e a rapidez com que a nave gira
    difficulty: 'normal', // 'easy' | 'normal' | 'hard'
    touchAssist: IS_TOUCH_DEVICE, // assistência de toque: tiros e inimigos mais lentos, mais proteção após dano, tiro mais rápido
    autoFullscreen: IS_TOUCH_DEVICE, // celular: entra em tela cheia no primeiro toque (some a barra do navegador)
    touchControls: IS_TOUCH_DEVICE, // joystick e botões na tela (ligado sozinho em aparelhos de toque)
    textScale: 100, textSpeed: 1, highContrast: false, // acessibilidade: tamanho (%), velocidade do texto (0 lento a 3 instantâneo), contraste
  };

  function loadSettings(){
    try{
      const raw = localStorage.getItem(SETTINGS_KEY);
      if(!raw){
        const oldVol = parseFloat(localStorage.getItem('sinal_volume'));
        const oldMuted = localStorage.getItem('sinal_muted') === '1';
        return {
          ...DEFAULT_SETTINGS,
          masterVolume: isNaN(oldVol) ? DEFAULT_SETTINGS.masterVolume : Math.round(oldVol*100),
          muted: oldMuted,
        };
      }
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch(err){
      console.warn('Não consegui carregar as configurações (talvez o navegador esteja bloqueando localStorage).', err);
      return { ...DEFAULT_SETTINGS };
    }
  }

  let settings = loadSettings();

  // Tela cheia (celular) e escala dos menus pela altura da janela: em celular na horizontal sobra pouca altura, então as telas de
  // menu encolhem na proporção (variável CSS --ui-fit, usada com zoom no style.css) para caber inteiras, com todos os botões.
  function fitUI(){ document.documentElement.style.setProperty('--ui-fit', String(Math.max(0.5, Math.min(1, window.innerHeight/600)))); }
  window.addEventListener('resize', fitUI); fitUI();
  function enterFullscreen(){
    const el = document.documentElement; if(document.fullscreenElement || !(el.requestFullscreen || el.webkitRequestFullscreen)) return;
    const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
    if(p && p.then) p.then(() => { if(screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); }).catch(() => {});
  }
  // O navegador só aceita tela cheia depois de um toque SOLTO do jogador (pointerup/click; o pointerdown não conta).
  // Tenta a cada toque até conseguir; depois que entrou, não força de novo se o jogador sair.
  let fullscreenDone = false;
  const syncFsButton = () => {
    const inFs = !!document.fullscreenElement; if(inFs) fullscreenDone = true;
    const b = document.getElementById('fs-btn'); if(b) b.classList.toggle('hidden', inFs || !IS_TOUCH_DEVICE);
  };
  document.addEventListener('fullscreenchange', syncFsButton); syncFsButton();
  document.addEventListener('pointerup', () => { if(!fullscreenDone && IS_TOUCH_DEVICE && settings.autoFullscreen) enterFullscreen(); });
  const fsBtn = document.getElementById('fs-btn'); if(fsBtn) fsBtn.addEventListener('click', enterFullscreen);

  // Acessibilidade: tamanho do texto (variável CSS) e alto contraste (classe no body). Chamada ao carregar e ao mudar a opção.
  const TEXT_SPEED_LABELS = ['Lento', 'Normal', 'Rápido', 'Instantâneo'];
  function applyAccessibility(){
    document.documentElement.style.setProperty('--text-zoom', String((settings.textScale || 100)/100));
    document.body.classList.toggle('acc-contrast', !!settings.highContrast);
  }
  applyAccessibility();

  function saveSettings(){
    try{
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch(err){
      console.warn('Não consegui salvar as configurações (talvez o navegador esteja bloqueando localStorage).', err);
    }
  }

  function resetSettings(){
    settings = { ...DEFAULT_SETTINGS };
    saveSettings();
    SFX.refreshGain();
    applyMenuMusicVolume();
    applyLevelMusicVolume();
  }

  // ---------- Áudio (tudo sintetizado via Web Audio API, sem arquivo) ----------
  const SFX = (function(){
    let ctx = null;
    let master = null, musicGain = null, sfxGain = null;
    let droneNodes = null;
    let engineNodes = null; // som de voo: liga junto do drone, volume varia com a velocidade

    function applyGain(){
      if(!master) return;
      master.gain.value = (settings.muted ? 0 : settings.masterVolume/100) * 0.55;
      if(musicGain) musicGain.gain.value = settings.musicVolume/100;
      if(sfxGain) sfxGain.gain.value = settings.sfxVolume/100;
    }

    function ensureCtx(){
      if(ctx) return;
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      musicGain = ctx.createGain();
      sfxGain = ctx.createGain();
      musicGain.connect(master);
      sfxGain.connect(master);
      applyGain();
      master.connect(ctx.destination);
    }

    // beep simples: oscilador com envelope de volume (ataque rápido, decay)
    function tone(freq, dur, type='sine', vol=0.3, freqEnd=null){
      if(!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if(freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, ctx.currentTime + dur);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      osc.connect(gain); gain.connect(sfxGain);
      osc.start(); osc.stop(ctx.currentTime + dur + 0.02);
    }

    // ruído curto (explosão/impacto), usado nas mortes e no dano
    function noiseBurst(dur, vol=0.3, filterFreq=1200){
      if(!ctx) return;
      const bufferSize = ctx.sampleRate * dur;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for(let i=0;i<bufferSize;i++) data[i] = (Math.random()*2-1) * (1 - i/bufferSize);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(filter); filter.connect(gain); gain.connect(sfxGain);
      src.start();
    }

    // ---- trilha sintetizada dos planetas (usada quando o planeta não tem arquivo em musicTrack) ----
    function toneTo(dest, freq, dur, type='sine', vol=0.1, freqEnd=null){
      if(!ctx) return;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if(freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, ctx.currentTime + dur);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + Math.min(0.05, dur/3));
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      osc.connect(gain); gain.connect(dest); osc.start(); osc.stop(ctx.currentTime + dur + 0.05);
    }
    // root = nota grave (Hz), scale = semitons do arpejo, bpm, pad/arp = timbre, cut = brilho do pad
    const PLANET_MUSIC = {
      eco:        { root: 98.0,  scale: [0, 3, 5, 7, 10], bpm: 78,  pad: 'sine',     arp: 'triangle', cut: 800 },
      nada:       { root: 73.4,  scale: [0, 1, 5, 8],     bpm: 54,  pad: 'sine',     arp: 'sine',     cut: 520 },
      espaco:     { root: 82.4,  scale: [0, 2, 7, 9],     bpm: 66,  pad: 'sawtooth', arp: 'sine',     cut: 600 },
      energia:    { root: 110.0, scale: [0, 4, 7, 11],    bpm: 88,  pad: 'sawtooth', arp: 'triangle', cut: 1100 },
      materia:    { root: 65.4,  scale: [0, 3, 5, 6, 10], bpm: 112, pad: 'sawtooth', arp: 'square',   cut: 900 },
      informacao: { root: 87.3,  scale: [0, 2, 3, 7, 10], bpm: 124, pad: 'triangle', arp: 'square',   cut: 1400 },
      vida:       { root: 110.0, scale: [0, 2, 4, 7, 9],  bpm: 92,  pad: 'sine',     arp: 'triangle', cut: 1500 },
    };
    let planetMusic = null;
    function stopPlanetMusic(){
      if(!planetMusic) return;
      const m = planetMusic; planetMusic = null;
      clearInterval(m.timer);
      if(ctx){ m.out.gain.cancelScheduledValues(ctx.currentTime); m.out.gain.setValueAtTime(m.out.gain.value, ctx.currentTime); m.out.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6); }
      setTimeout(() => { for(const o of m.oscs.concat([m.lfo])){ try{ o.stop(); }catch(e){} } }, 700);
    }
    function startPlanetMusic(id){
      ensureCtx(); if(ctx.state === 'suspended') ctx.resume();
      stopPlanetMusic();
      const P = PLANET_MUSIC[id] || PLANET_MUSIC.eco, ms = 60000/P.bpm/2;
      const out = ctx.createGain(); out.gain.setValueAtTime(0, ctx.currentTime); out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2); out.connect(musicGain);
      const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = P.cut; filt.connect(out);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.12; lg.gain.value = P.cut*0.4; lfo.connect(lg); lg.connect(filt.frequency); lfo.start();
      const oscs = [1, 1.5, 2].map((mul, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = P.pad; o.frequency.value = P.root*mul; o.detune.value = (i - 1)*7; g.gain.value = 0.05; o.connect(g); g.connect(filt); o.start(); return o; });
      let step = 0;
      const timer = setInterval(() => {
        const n = P.scale[(step*3 + (step >> 2)) % P.scale.length], oct = step % 8 < 4 ? 2 : 4;
        toneTo(out, P.root*oct*Math.pow(2, n/12), ms/1000*1.6, P.arp, 0.045);
        if(step % 4 === 0) toneTo(out, P.root, ms/1000*3, 'sine', 0.09, P.root*0.5); // pulso grave
        step++;
      }, ms);
      planetMusic = { oscs, lfo, out, timer, t0: performance.now(), ms };
    }

    return {
      unlock(){ ensureCtx(); if(ctx.state === 'suspended') ctx.resume(); },
      suspendCtx(){ if(ctx && ctx.state === 'running') ctx.suspend(); }, // pausa todo o áudio sintetizado
      resumeCtx(){ if(ctx && ctx.state === 'suspended') ctx.resume(); },
      isMuted(){ return settings.muted; },
      toggleMute(){
        settings.muted = !settings.muted;
        saveSettings();
        applyGain();
        return settings.muted;
      },
      getVolume(){ return settings.masterVolume; },
      setVolume(pct){
        settings.masterVolume = Math.max(0, Math.min(100, pct));
        saveSettings();
        applyGain();
      },
      getMusicVolume(){ return settings.musicVolume; },
      setMusicVolume(pct){
        settings.musicVolume = Math.max(0, Math.min(100, pct));
        saveSettings();
        applyGain();
      },
      getSfxVolume(){ return settings.sfxVolume; },
      setSfxVolume(pct){
        settings.sfxVolume = Math.max(0, Math.min(100, pct));
        saveSettings();
        applyGain();
      },
      // reaplica o ganho nos nós de áudio a partir do 'settings' atual —
      // usado quando 'settings' muda por fora dos setters acima (ex:
      // resetSettings(), que reseta o objeto inteiro de uma vez)
      refreshGain(){ applyGain(); },
      shoot(){ tone(520 + Math.random()*40, 0.045, 'triangle', 0.045, 260); },
      // versão parametrizável, usada pelas skins de arma — o shoot() padrão
      // continua existindo pras armas que não tiverem skin escolhida
      shootSkin(freq, type){ tone(freq + Math.random()*40, 0.045, type, 0.045, freq*0.5); },
      enemyDeath(){ noiseBurst(0.25, 0.22, 1800); tone(180, 0.1, 'sine', 0.1, 60); },
      enemyShoot(){ tone(300 + Math.random()*40, 0.06, 'square', 0.03, 140); },
      explosion(){ noiseBurst(0.5, 0.34, 900); tone(110, 0.35, 'sawtooth', 0.14, 40); },
      bossHit(){ noiseBurst(0.12, 0.2, 1400); tone(240, 0.08, 'square', 0.08, 120); },
      bossDeath(){ noiseBurst(1.2, 0.4, 700); tone(90, 1.0, 'sawtooth', 0.18, 30); },
      pickup(){ tone(660, 0.08, 'sine', 0.12, 990); setTimeout(() => tone(990, 0.1, 'sine', 0.1, 1320), 70); },
      shock(){ noiseBurst(0.3, 0.3, 2200); tone(500, 0.35, 'sine', 0.2, 70); },
      slam(){ noiseBurst(0.25, 0.3, 500); tone(80, 0.25, 'sine', 0.2, 40); },
      beam(){ tone(140, 0.4, 'sawtooth', 0.12, 700); noiseBurst(0.35, 0.18, 3000); },
      zone(){ tone(440, 0.4, 'sine', 0.12, 660); setTimeout(() => tone(660, 0.5, 'sine', 0.1, 880), 180); },
      echoBreak(){ tone(900, 0.2, 'triangle', 0.12, 200); noiseBurst(0.18, 0.18, 2500); },
      startPlanetMusic, stopPlanetMusic,
      musicBeat(){ return planetMusic ? { t0: planetMusic.t0, ms: planetMusic.ms } : null; }, // para sincronizar o canto com a trilha sintetizada
      chime(i){ const sc = [0, 2, 4, 7, 9, 12, 14]; tone(392*Math.pow(2, sc[(i % 7 + 7) % 7]/12), 0.6, 'sine', 0.13); setTimeout(() => tone(784*Math.pow(2, sc[(i % 7 + 7) % 7]/12), 0.4, 'sine', 0.05), 40); },
      send(){ tone(700, 0.3, 'sine', 0.1, 1100); },
      playerHit(){ noiseBurst(0.3, 0.32, 700); tone(120, 0.25, 'sawtooth', 0.15, 50); },
      iceBreak(){ noiseBurst(0.35, 0.3, 2500); tone(1400, 0.15, 'triangle', 0.1, 500); },
      signalAlarm(){ tone(520, 0.12, 'square', 0.07, 520); setTimeout(() => tone(520, 0.12, 'square', 0.07, 520), 160); },
      geyser(){ noiseBurst(0.7, 0.22, 1200); tone(180, 0.5, 'sine', 0.08, 90); },
      iceDrip(){ tone(1800, 0.06, 'sine', 0.08, 1200); },
      freeze(){ tone(300, 0.7, 'sine', 0.14, 80); noiseBurst(0.5, 0.2, 3000); },
      gust(){ noiseBurst(1.4, 0.06, 500); },
      coreHit(){ noiseBurst(0.25, 0.28, 500); },
      pulsarWarn(){ tone(300, 0.5, 'sine', 0.14, 900); },
      qteHit(){ tone(880, 0.12, 'sine', 0.2, 1400); },
      qteMiss(){ tone(160, 0.25, 'sawtooth', 0.18, 90); },
      corePulse(){ tone(220, 0.4, 'sine', 0.16, 700); },
      typeTick(){ tone(1100 + Math.random()*200, 0.03, 'square', 0.05); },
      // cena final do Nó: batimento do coração do Nó (dois toques graves), crescendo, pulso grave e acorde de luz
      heartbeat(v){ v = v == null ? 1 : v; tone(62, 0.16, 'sine', 0.34*v, 38); setTimeout(() => tone(54, 0.2, 'sine', 0.26*v, 34), 170); },
      swell(){ tone(110, 6, 'sine', 0.11, 330); tone(165, 6, 'triangle', 0.05, 495); },
      lowPulse(){ tone(48, 2.4, 'sine', 0.3, 38); },
      whiteChord(){ tone(261.6, 3.2, 'sine', 0.1); tone(392, 3.2, 'sine', 0.08); tone(523.3, 3.2, 'sine', 0.06); noiseBurst(0.8, 0.12, 4000); },
      uiClick(){ tone(520, 0.07, 'sine', 0.12, 700); },
      levelComplete(){
        tone(440, 0.18, 'sine', 0.18, 660);
        setTimeout(()=> tone(660, 0.25, 'sine', 0.18, 880), 140);
      },
      // drone ambiente: dois osciladores graves levemente dessintonizados,
      // dá aquela tensão de fundo sem virar música de verdade
      startDrone(){
        if(!ctx || droneNodes) return;
        const g = ctx.createGain();
        g.gain.value = 0.05;
        g.connect(musicGain);
        const o1 = ctx.createOscillator(); o1.type='sine'; o1.frequency.value=55;
        const o2 = ctx.createOscillator(); o2.type='sine'; o2.frequency.value=55.8;
        o1.connect(g); o2.connect(g);
        o1.start(); o2.start();
        droneNodes = { g, o1, o2 };
      },
      stopDrone(){
        if(!droneNodes) return;
        droneNodes.o1.stop(); droneNodes.o2.stop();
        droneNodes = null;
      },
      // som de voo: um oscilador contínuo, ligado a partir do momento que
      // a fase começa (igual o drone), mas com ganho quase zero em
      // repouso — setEngineIntensity() é quem sobe o volume conforme a
      // nave acelera, chamado a cada frame do update()
      startEngine(){
        if(!ctx || engineNodes) return;
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(sfxGain);
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = 70;
        o.connect(g);
        o.start();
        engineNodes = { g, o };
      },
      stopEngine(){
        if(!engineNodes) return;
        engineNodes.o.stop();
        engineNodes = null;
      },
      setEngineIntensity(t, freq){
        if(!engineNodes) return;
        engineNodes.g.gain.value = Math.max(0, Math.min(1, t)) * 0.06;
        engineNodes.o.frequency.value = freq || 70;
      },
    };
  })();
  const camera = { x: 0, y: 0 };


  // ---------- Campo de estrelas (fundo) ----------
  const STAR_DENSITY = 180 / (DEFAULT_WORLD.w * DEFAULT_WORLD.h); // mesma densidade visual do mapa padrão
  const STAR_COUNT_CAP = 1400; // trava um teto pra mapas muito grandes não pesarem o desenho
  let stars = [];
  function regenerateStars(){
    const count = Math.min(STAR_COUNT_CAP, Math.round(WORLD.w * WORLD.h * STAR_DENSITY));
    stars = [];
    for(let i=0;i<count;i++){
      stars.push({
        x: Math.random()*WORLD.w,
        y: Math.random()*WORLD.h,
        r: Math.random()*1.6 + 0.4,
        tw: Math.random()*Math.PI*2 // fase do "piscar"
      });
    }
  }
  regenerateStars();

  let companion = null; // { x, y, angleOffset, shootCd } — só quando bringCompanionThisRun && progress.companionUnlocked
  // ---------- Qualidade gráfica ----------
  // A única coisa que o jogo tem "de verdade" pra escalar hoje é a
  // quantidade de partículas — não existe glow/blur separado pra desligar.
  // No modo automático, mede a média de FPS dos últimos ~2s e ajusta o
  // tier um degrau por vez (sem ficar oscilando a cada frame).
  const QUALITY_PARTICLE_MULT = { low: 0.35, medium: 0.7, high: 1 };
  let autoQualityTier = 'high';
  let fpsAccum = 0, fpsFrames = 0, fpsCheckT = 0;

  function currentQualityTier(){
    return settings.graphicsQuality === 'auto' ? autoQualityTier : settings.graphicsQuality;
  }

  function updateAutoQuality(dt){
    if(settings.graphicsQuality !== 'auto') return;
    fpsAccum += dt; fpsFrames++;
    fpsCheckT += dt;
    if(fpsCheckT < 2) return;
    const avgFps = fpsFrames / fpsAccum;
    fpsAccum = 0; fpsFrames = 0; fpsCheckT = 0;
    const order = ['low','medium','high'];
    const idx = order.indexOf(autoQualityTier);
    if(avgFps < 45 && idx > 0) autoQualityTier = order[idx-1];
    else if(avgFps > 55 && idx < order.length-1) autoQualityTier = order[idx+1];
  }

  function particleMultiplier(){
    if(!settings.visualEffects) return 0; // efeitos visuais desligados: sem partículas
    return QUALITY_PARTICLE_MULT[currentQualityTier()] ?? 1;
  }

  // ---------- Tremor de tela ----------
  // Só desloca a câmera por um instante durante o render — a próxima
  // chamada de update() já recalcula camera.x/y do zero a partir da
  // posição do jogador, então não precisa "desfazer" nada além do frame.
  let shakeMag = 0, shakeOffsetX = 0, shakeOffsetY = 0;
  function triggerShake(magnitude){
    if(!settings.screenShake) return;
    shakeMag = Math.max(shakeMag, magnitude);
  }
  function updateShake(dt){
    if(shakeMag > 0.05){
      shakeOffsetX = (Math.random()*2-1) * shakeMag;
      shakeOffsetY = (Math.random()*2-1) * shakeMag;
      shakeMag *= Math.max(0, 1 - dt*6);
    } else {
      shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0;
    }
  }

  // ---------- Contador de FPS (HUD) ----------
  let fpsDisplayT = 0, fpsDisplayFrames = 0;
  function updateFpsDisplay(dt){
    const el = document.getElementById('fps-counter');
    if(!settings.showFPS){ el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    fpsDisplayT += dt;
    fpsDisplayFrames++;
    if(fpsDisplayT < 0.4) return; // atualiza o texto uns 2x por segundo, não a cada frame
    el.textContent = Math.round(fpsDisplayFrames/fpsDisplayT) + ' FPS';
    fpsDisplayT = 0; fpsDisplayFrames = 0;
  }

  // ESCALAS: nave e inimigos menores que o tamanho original (Nó, planetas e hazards não mudam).
  // SHIP_SCALE mexe no raio da nave (desenho e colisão juntos); ENEMY_SCALE no raio dos inimigos e dos tiros deles.
  // PICKUP_R mantém o raio de coleta antigo, para pegar fragmentos e itens não ficar mais difícil.
  const SHIP_SCALE = 0.65, ENEMY_SCALE = 0.8, PICKUP_R = 12;
  const scaleEnemy = e => { if(e && e.r) e.r = Math.round(e.r*ENEMY_SCALE*10)/10; if(e && e.speed) e.speed *= DK.enemy; return e; };

  const player = {
    x: WORLD.w/2, y: WORLD.h/2, r: 12*SHIP_SCALE,
    speed: 260, hp: 5, maxHp: 5,
    vx: 0, vy: 0, // velocidade atual — usada pra dar um pouco de inércia ao movimento
    invuln: 0,
    shootCooldown: 0, shootInterval: 0.32
  };

  // Núcleo / nave-mãe: o objetivo que o jogador defende. Fica parado no
  // centro do mapa. Se a integridade dele chegar a zero, é game over
  // independente da vida do jogador.
  const core = {
    x: WORLD.w/2, y: WORLD.h/2, r: 46,
    hp: 10, maxHp: 10,
    hitFlash: 0,
    rotation: 0, reactPulse: 0,
    _path: null, _pathIndex: 0, _escortSpeed: 0
  };

  let bullets = [];
  let enemies = [];
  let particles = [];
  let score = 0;
  const scrapMult = () => { const d = UPGRADES.find(x => x.key === 'scavenger'); return 1 + (upgradeUnlocked(d) ? 0.2*(progress.upgrades.scavenger || 0) : 0); }; // Catador de Dados
  let scrapEarned = 0; // sucata ganha na fase atual, some pro progress.scrap ao fim da fase
  let killCount = 0, killSpawnCd = 0, killSpawned = 0; // fase 'Extermínio' (killTarget): abates feitos, cooldown da próxima rajada e total já gerado
  let huntTimer = 0, huntTargetEnemy = null; // fase 'Caçada' (hunt): tempo restante e referência direta ao alvo
  let escapeElapsed = 0, escapeResources = [], escapeSparkCd = 0, escapeObstacles = []; // fase 'Fuga' (escape): tempo decorrido, recursos opcionais, cooldown das faíscas e obstáculos hitkill
  let wormholeChasing = false, wormholePoint = null; // fase 'wormhole': true depois que o Nó some, até o jogador alcançar o mesmo ponto
  let wave = 1;
  let running = false;
  let gameOverFlag = false;

  // ---------- Modo Planeta (protótipo "Descida") ----------
  // Fica completamente isolado do resto do jogo: gameMode só vira 'planet'
  // quando startPlanetTest() é chamado explicitamente, e o loop() principal
  // detecta isso logo no início e desvia pra updatePlanetTest/renderPlanetTest,
  // sem tocar em nada do fluxo normal de fase espacial.
  let gameMode = 'space';
  const planetCam = { x: 0, y: 0 };
  const PLANET = {
    skyTopY: 40,       // teto do espaço navegável
    scrollSpeed: 150,  // avanço automático da câmera, em px/s — é isso que dá a sensação de voo pra frente
    accel: 950,
    maxVy: 340,
    maxVx: 220,
    dragFactor: 0.94,  // aplicado por frame no eixo sem input ativo, pra desacelerar com inércia em vez de travar na hora
    shipVisualScale: 2.0, // nave desenhada maior que o raio de colisão real (player.r), só visual
  };
  // Altura do "chão" calculada a partir do tamanho real do canvas, em vez
  // de um número fixo — era isso que criava a barreira bem acima da arte
  // do chão quando o canvas não tinha exatamente a altura que eu assumi.
  // O mundo do planeta é desenhado numa altura "virtual" fixa de 800px e depois
  // escalado pra tela (planetScale). Assim nave, inimigos, obstáculos e chefe
  // mantêm a proporção com o cenário em qualquer tamanho de tela — antes eles
  // tinham tamanho fixo em pixels e ficavam pequenos em telas grandes.
  // (Quer tudo maior/menor? Mude PLANET_VH: menor = tudo maior.)
  let PLANET_VH = 800; // cada planeta pode trocar com `vh` (maior = mundo maior e tudo menor na tela)
  // Modo vertical (planetCfg.vertical): a lógica continua horizontal; só o desenho e os
  // controles são girados (x do mundo = para baixo na tela, y do mundo = lado a lado).
  function planetScale(){ return (planetCfg.vertical ? Math.min(canvas.width, canvas.height) : canvas.height) / PLANET_VH; }
  function planetVW(){ return (planetCfg.vertical ? canvas.height : canvas.width) / planetScale(); } // extensão visível ao longo do avanço, em unidades virtuais
  function planetInput(){ const v = inputVector(); return planetCfg.vertical ? { dx: v.dy, dy: v.dx } : v; } // vertical: W/S avançam/freiam, A/D movem de lado
  // Limites jogáveis. Com um x, na cena vertical com `cave`, as paredes serpenteiam: a caverna
  // alarga e estreita com a profundidade (as duas paredes em fases diferentes).
  // Páginas de saída do planeta: o texto da fase + a resposta que o guardião deixa (e que vai para o Diário).
  function planetOutroPages(pages){
    const ans = planetCfg.answer;
    return ans ? pages.concat([{ text: `resposta do planeta: “${ans}” — guardada no Diário.` }]) : pages;
  }
  function planetSaveAnswer(){
    const ans = planetCfg.answer;
    if(ans && !progress.loreRead.includes(ans)){ progress.loreRead.push(ans); saveProgress(progress); }
  }
  function planetWobble(x, k){
    const W = planetCfg.cave;
    if(!(planetCfg.vertical && W)) return 0;
    // três ondas somadas (longa, média, curta), todas fora de fase em x = 0: o começo já não é reto
    let v = W.amp*(0.6*Math.sin(x*0.0021 + 1 + k*2.3) + 0.28*Math.sin(x*0.0058 + 2 + k*1.7) + 0.12*Math.sin(x*0.014 + 3 + k*0.9));
    if(W.sections) for(const sec of W.sections){ // estreitamento (k > 0) ou câmara ampla (k < 0), com entrada e saída suaves
      const t = (x - sec.x)/sec.len;
      if(t > 0 && t < 1){ const b = Math.sin(Math.PI*t); v += (k === 0 ? 1 : -1)*sec.k*b*b; }
    }
    return v;
  }
  function planetGroundY(x){ return PLANET_VH * 0.86 + (x === undefined ? 0 : planetWobble(x, 1)); }
  function planetTopY(x){ return PLANET.skyTopY + (x === undefined ? 0 : planetWobble(x, 0)); }

  // ---------- Teclado (movimento) ----------
  const keys = {};
  window.addEventListener('keydown', e=>{
    keys[e.key.toLowerCase()] = true;
    if(e.key === 'Escape'){
      if(planetGameOver){ /* ESC ignorado na tela de game over */ }
      else if(gameMode === 'planet') togglePlanetPause();
      else if(gameMode === 'approach') exitPlanetTest();
      else if(!planetLvl.active || planetLvl.phase === 'play') togglePause();
    }
    if(e.key.toLowerCase() === 'l' && gameMode === 'planet') planetLite = !planetLite;
    if(gameMode === 'planet' && planetPhase === 'ending') planetEndingKey(e);
    if(gameMode === 'planet' && !planetPaused && planetCfg && planetCfg.mechanic) planetMech('onKey', e);
    if(planetOverlayVisible() || genericGameOverVisible()){
      if(e.key.toLowerCase() === 'r') planetRetry();
      if(e.key.toLowerCase() === 'm') planetGameOverToMap();
    }
    if(planetPromptOpen){
      if(e.key.toLowerCase() === 'b') document.getElementById('planet-choice-yes').click();
      if(e.key.toLowerCase() === 's') document.getElementById('planet-choice-no').click();
    }
    if([' ','w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(e.key.toLowerCase())){
      e.preventDefault();
    }
    if(phaseState === 'qte'){
      const expected = qteSequence[qteStepIndex];
      if(expected && e.key.toLowerCase() === expected.key) handleQTEInput(qteStepIndex);
    }
  });
  window.addEventListener('keyup', e=> keys[e.key.toLowerCase()] = false);

  function inputVector(){
    if(TOUCH.move.x || TOUCH.move.y) return { dx: TOUCH.move.x, dy: TOUCH.move.y }; // joystick virtual (analógico, tamanho até 1)
    let dx = (keys['d']||keys['arrowright']?1:0) - (keys['a']||keys['arrowleft']?1:0);
    let dy = (keys['s']||keys['arrowdown']?1:0) - (keys['w']||keys['arrowup']?1:0);
    const len = Math.hypot(dx,dy);
    if(len>0){ dx/=len; dy/=len; }
    return {dx, dy};
  }

  // ---------- Controles de toque (celular) ----------
  // O joystick escreve em TOUCH.move (lido por inputVector); o controle da direita faz o papel do mouse:
  // nos planetas ele é o botão de atirar (os planetas dependem de controlar o tiro); nas fases do espaço ele
  // aparece só no tiro manual, como analógico de mira. No tiro automático a mira vai sozinha no inimigo mais próximo.
  const TOUCH = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0, on: false }, visible: false };
  // Fatores de jogabilidade: dificuldade (fácil/normal/difícil) e assistência de toque (só com os controles de toque na tela).
  // bullet = velocidade dos tiros inimigos; enemy = velocidade dos inimigos; invuln = proteção depois de levar dano;
  // fire = intervalo entre tiros da nave (menor = mais rápido); pick = raio de coleta.
  const DK = { bullet: 1, enemy: 1, invuln: 1, fire: 1, pick: 1 };
  function recalcDiff(){
    const D = { easy: { bullet: 0.82, enemy: 0.88, invuln: 1.35, fire: 0.9 }, normal: { bullet: 1, enemy: 1, invuln: 1, fire: 1 }, hard: { bullet: 1.15, enemy: 1.1, invuln: 0.8, fire: 1.05 } };
    const d = D[settings.difficulty] || D.normal, a = (settings.touchAssist && TOUCH.visible) ? { bullet: 0.85, enemy: 0.9, invuln: 1.4, fire: 0.85, pick: 1.3 } : { bullet: 1, enemy: 1, invuln: 1, fire: 1, pick: 1 };
    DK.bullet = d.bullet*a.bullet; DK.enemy = d.enemy*a.enemy; DK.invuln = d.invuln*a.invuln; DK.fire = d.fire*a.fire; DK.pick = a.pick;
  }
  const hudLeft = () => TOUCH.visible ? 200 : 16; // com o joystick na tela, os medidores dos planetas saem de baixo dele
  const PLANET_ACTION = { chrono: 'TEMPO', matter: 'ONDA', bloom: 'CARDUME' }; // mecânicas que usam ESPAÇO e o nome do botão de toque
  function setupTouchControls(){
    const root = document.getElementById('touch-controls'); if(!root) return;
    const bindStick = (el, onChange) => {
      const knob = el.querySelector('.tc-knob'), R = 55; let id = null;
      const upd = e => { const r = el.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width/2), dy = e.clientY - (r.top + r.height/2); const len = Math.hypot(dx, dy), k = len > R ? R/len : 1; dx *= k; dy *= k; knob.style.transform = `translate(${dx}px,${dy}px)`; onChange(dx/R, dy/R, true); };
      el.addEventListener('pointerdown', e => { if(id !== null) return; id = e.pointerId; if(el.setPointerCapture) el.setPointerCapture(id); upd(e); e.preventDefault(); SFX.unlock(); });
      el.addEventListener('pointermove', e => { if(e.pointerId === id) upd(e); });
      const end = e => { if(e.pointerId !== id) return; id = null; knob.style.transform = ''; onChange(0, 0, false); };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    };
    bindStick(document.getElementById('tc-move'), (x, y) => { // sensibilidade: com valor alto, metade do curso do joystick já dá a velocidade máxima
      const m = Math.hypot(x, y), s = Math.min(1, m*(settings.sensitivity || 100)/100);
      if(m < 0.1){ TOUCH.move.x = 0; TOUCH.move.y = 0; } else { TOUCH.move.x = x/m*s; TOUCH.move.y = y/m*s; }
    });
    bindStick(document.getElementById('tc-aim'), (x, y, on) => { TOUCH.aim.x = x; TOUCH.aim.y = y; TOUCH.aim.on = on; });
    const press = k => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    document.getElementById('tc-pause').addEventListener('pointerdown', e => { e.preventDefault(); press('Escape'); });
    const act = document.getElementById('tc-action');
    act.addEventListener('pointerdown', e => { e.preventDefault(); keys[' '] = true; press(' '); });
    const actEnd = () => { keys[' '] = false; };
    act.addEventListener('pointerup', actEnd); act.addEventListener('pointercancel', actEnd); act.addEventListener('pointerleave', actEnd);
  }
  setupTouchControls();
  // Chamada a cada quadro: mostra/esconde os controles conforme a tela e converte o toque em mira/tiro.
  function touchUpdate(){
    const root = document.getElementById('touch-controls'); if(!root) return;
    const inPlanet = gameMode === 'planet', storyOpen = !storyIntroEl.classList.contains('hidden');
    const playing = inPlanet ? (!planetPaused && (planetPhase === 'run' || planetPhase === 'boss')) : (running && gameMode !== 'credits');
    const show = !!settings.touchControls && playing && !storyOpen;
    if(show !== TOUCH.visible){
      TOUCH.visible = show; root.classList.toggle('hidden', !show); document.body.classList.toggle('touch-on', show); recalcDiff();
      if(!show){ TOUCH.move.x = TOUCH.move.y = 0; TOUCH.aim.on = false; mouse.held = false; }
    }
    if(!show) return;
    const wantAim = inPlanet || settings.manualFire; // o controle da direita só aparece quando faz falta
    document.getElementById('tc-aim').classList.toggle('hidden', !wantAim);
    const actName = inPlanet && planetCfg && planetCfg.mechanic ? PLANET_ACTION[planetCfg.mechanic.type] : null, actEl = document.getElementById('tc-action');
    actEl.classList.toggle('hidden', !actName); if(actName) actEl.textContent = actName;
    document.getElementById('crosshair').style.display = 'none';
    if(inPlanet){ // planeta: tocar = atirar; a mira (usada pelo cardume da Vida) fica à frente da nave
      mouse.held = TOUCH.aim.on; const sc = planetScale(); mouse.x = (player.x - planetCam.x + 380)*sc; mouse.y = (player.y - planetCam.y)*sc; return;
    }
    if(settings.manualFire){ // tiro manual: analógico de mira
      mouse.held = TOUCH.aim.on;
      if(TOUCH.aim.on){ mouse.x = player.x - camera.x + TOUCH.aim.x*300; mouse.y = player.y - camera.y + TOUCH.aim.y*300; }
    } else { // automático: mira no inimigo mais próximo; sem inimigo, na direção do movimento
      let best = null, bd = Infinity;
      for(const e of enemies){ const d = Math.hypot(e.x - player.x, e.y - player.y); if(d < bd){ bd = d; best = e; } }
      if(best){ mouse.x = best.x - camera.x; mouse.y = best.y - camera.y; }
      else { const v = TOUCH.move.x || TOUCH.move.y ? TOUCH.move : { x: Math.cos(shipAimVis ?? 0), y: Math.sin(shipAimVis ?? 0) }; mouse.x = player.x - camera.x + v.x*300; mouse.y = player.y - camera.y + v.y*300; }
    }
  }

  // ---------- Mouse (mira) ----------
  const crosshair = document.getElementById('crosshair');
  const mouse = { x: window.innerWidth/2, y: window.innerHeight/2, held:false };
  window.addEventListener('mousemove', e=>{
    mouse.x = e.clientX; mouse.y = e.clientY;
    crosshair.style.left = e.clientX + 'px';
    crosshair.style.top = e.clientY + 'px';
    crosshair.style.display = 'block';
  });
  window.addEventListener('mousedown', e=> {
    if(e.button !== 2) return; // só o botão direito aciona o disparo manual
    mouse.held = true; SFX.unlock();
  });
  // Impede o menu de contexto do navegador ao clicar com o botão direito
  // (senão ele abre por cima do jogo toda vez que o jogador tenta atirar).
  window.addEventListener('contextmenu', e=> e.preventDefault());

  // Som de clique em qualquer botão da UI — pego no capture pra tocar mesmo
  // que o próprio handler do botão esconda o elemento logo em seguida.
  // Funciona pra botões criados depois (seleção de setor, upgrades) também,
  // já que é delegado no document, não em cada botão individualmente.
  document.addEventListener('pointerdown', (e)=>{
    if(e.target.closest('button')){ SFX.unlock(); SFX.uiClick(); }
  }, true);
  window.addEventListener('mouseup', e=> { if(e.button === 2) mouse.held = false; });
  window.addEventListener('mouseleave', ()=> crosshair.style.display = 'none');

  // ---------- Pausa ----------
  // Pausa de áudio: segura (ou solta) o áudio sintetizado e as músicas de arquivo que estiverem tocando.
  let audioHeld = false, heldMusic = [], pausedByPlayer = false;
  function holdAudio(hold){
    if(hold === audioHeld) return; audioHeld = hold;
    if(hold){ SFX.suspendCtx(); heldMusic = [levelMusicEl, menuMusicEl].filter(e => e && !e.paused); heldMusic.forEach(e => e.pause()); }
    else { SFX.resumeCtx(); heldMusic.forEach(e => { const p = e.play(); if(p && p.catch) p.catch(() => {}); }); heldMusic = []; }
  }
  document.addEventListener('visibilitychange', () => { // trocou de app ou apagou a tela: silencia; volta ao normal só se o jogador não tinha pausado
    if(document.hidden) holdAudio(true); else if(!pausedByPlayer) holdAudio(false);
  });
  function togglePause(){
    if(!running && !gameOverFlag) return; // ainda na tela inicial
    if(gameOverFlag) return;
    if(phaseState) return; // não pausa no meio do QTE/cutscene de fim de fase
    running = !running;
    pausedByPlayer = !running; holdAudio(!running);
    const msg = document.getElementById('center-msg');
    document.getElementById('pause-config-btn').classList.toggle('hidden', running);
    if(!running){
      msg.querySelector('h1').textContent = 'SINAL PAUSADO';
      msg.querySelector('p:nth-of-type(1)').textContent = 'pressione ESC ou clique para retomar a transmissão';
      msg.querySelector('p:nth-of-type(2)').textContent = `pontos: ${score} · setor ${wave}`;
      document.getElementById('start-btn').textContent = 'CONTINUAR';
      msg.classList.remove('hidden');
    } else {
      msg.classList.add('hidden');
    }
  }

  // ---------- Inimigos ----------
  // Tipos: chaser (triângulo, persegue), orbiter (losango, orbita e atira), brute (quadrado, lento e forte)
  function spawnEnemy(type, distOverride){ return scaleEnemy(spawnEnemyRaw(type, distOverride)); }
  function spawnEnemyRaw(type, distOverride){
    const angle = Math.random() * Math.PI * 2;
    const dist = distOverride || (700 + Math.random()*300);
    const x = player.x + Math.cos(angle)*dist;
    const y = player.y + Math.sin(angle)*dist;
    const base = {
      x: Math.max(20, Math.min(WORLD.w-20, x)),
      y: Math.max(20, Math.min(WORLD.h-20, y)),
      type, hitFlash:0
    };
    const diff = LEVELS[currentLevelIndex].difficulty;
    if(type === 'chaser'){
      return {...base, r:12, hp:2, speed: (95 + wave*4) * diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-chaser').trim()};
    } else if(type === 'orbiter'){
      return {...base, r:11, hp:3, speed: 70 * diff, angleOffset: Math.random()*Math.PI*2, shootCd: Math.random()*2, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-orbiter').trim()};
    } else if(type === 'hunt'){
      return {...base, r:14, hp:80, speed: 105 * diff, shootCd: Math.random()*2+1, reinforceCd: 3, wobbleT: Math.random()*10, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-hunt').trim()};
    } else if(type === 'zigzag'){
      // persegue como o chaser, mas em ziguezague — mais rápido e mais
      // frágil, a dificuldade dele é ser imprevisível, não resistente
      return {...base, r:10, hp:2, speed: (115 + wave*4) * diff, wobbleT: Math.random()*10, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-zigzag').trim()};
    } else if(type === 'sentinel'){
      // mantém distância do alvo e atira de longe — não persegue de perto
      // como os outros, prefere ficar numa faixa de distância fixa
      return {...base, r:12, hp:4, speed: 85 * diff, shootCd: Math.random()*2, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-sentinel').trim()};
    } else if(type === 'splitter'){
      // persegue devagar como um brute, mas ao morrer se parte em 2
      // menores e rápidos (ver o filtro de mortes mais abaixo)
      return {...base, r:17, hp:5, speed: (55 + wave*2) * diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-splitter').trim()};
    } else {
      return {...base, r:20, hp:6, speed: (45 + wave*2) * diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-brute').trim()};
    }
  }

  function startWave(){
    const count = Math.round((3 + wave*2) * LEVELS[currentLevelIndex].difficulty);
    for(let i=0;i<count;i++){
      const roll = Math.random();
      let type = 'chaser';
      if(wave >= 2 && roll > 0.65) type = 'zigzag';
      if(wave >= 2 && roll > 0.78) type = 'orbiter';
      if(wave >= 3 && roll > 0.88) type = 'sentinel';
      if(wave >= 4 && roll > 0.94) type = 'brute';
      if(wave >= 4 && roll > 0.97) type = 'splitter';
      enemies.push(spawnEnemy(type));
    }
    document.getElementById('wave-num').textContent = wave;
  }

  // ---------- Fases de defesa por timer (em vez de ondas fixas) ----------
  // Em vez de "limpe a onda X pra liberar a onda X+1", o Nó precisa
  // sobreviver até o tempo acabar. Inimigos nascem aos poucos e ficam mais
  // frequentes conforme o tempo passa; quando o timer zera, para de nascer
  // gente nova e só espera limpar quem já está na tela antes de encerrar.
  let phaseTimer = 0;
  let timerSpawnCd = 0;
  let timerModeEnded = false;

  function startTimerPhase(level){
    phaseTimer = level.duration;
    timerModeEnded = false;
    timerSpawnCd = 1.4;
    document.getElementById('timer-hud').classList.remove('hidden');
    updateTimerHud();
  }

  function updateTimerHud(){
    const s = Math.max(0, Math.ceil(phaseTimer));
    const mm = Math.floor(s/60);
    const ss = String(s%60).padStart(2, '0');
    document.getElementById('timer-value').textContent = `${mm}:${ss}`;
    document.getElementById('timer-hud').classList.toggle('ending', timerModeEnded);
  }

  function updateTimerPhase(dt){
    if(!timerModeEnded){
      phaseTimer -= dt;
      if(phaseTimer <= 0){
        phaseTimer = 0;
        timerModeEnded = true;
      } else {
        timerSpawnCd -= dt;
        if(timerSpawnCd <= 0){
          const level = LEVELS[currentLevelIndex];
          const elapsedPct = 1 - (phaseTimer/level.duration); // 0 no início, 1 no fim
          const batch = 1 + Math.floor(elapsedPct * 2 * level.difficulty);
          for(let i=0;i<batch;i++){
            const roll = Math.random();
            let type = 'chaser';
            if(elapsedPct > 0.2 && roll > 0.65) type = 'zigzag';
            if(elapsedPct > 0.3 && roll > 0.78) type = 'orbiter';
            if(elapsedPct > 0.5 && roll > 0.88) type = 'sentinel';
            if(elapsedPct > 0.6 && roll > 0.94) type = 'brute';
            if(elapsedPct > 0.75 && roll > 0.97) type = 'splitter';
            enemies.push(spawnEnemy(type));
          }
          timerSpawnCd = Math.max(0.9, 2.2 - elapsedPct*1.3); // acelera com o tempo
        }
      }
      updateTimerHud();
    }
    if(timerModeEnded && enemies.length === 0 && running){
      running = false; // evita chamar startPhaseQTE mais de uma vez
      document.getElementById('timer-hud').classList.add('hidden');
      startPhaseQTE();
    }
  }

  // ---------- Fase 'Extermínio' (killTarget) ----------
  // Sem núcleo, sem ondas contadas — só rajadas contínuas e frequentes de
  // inimigos até bater a meta de abates. De propósito mais caótico/
  // desbalanceado que as fases de defesa: rajadas maiores, cooldown curto.
  function updateKillTargetPhase(dt){
    const level = LEVELS[currentLevelIndex];
    if(killCount >= level.killTarget){
      // espera a tela limpar de verdade antes do QTE final — sem isso, o
      // fim chegava com gente ainda viva na tela (rajadas anteriores que
      // ainda não tinham sido abatidas)
      if(running && enemies.length === 0){
        running = false; // evita chamar startPhaseQTE mais de uma vez
        startPhaseQTE();
      }
      return;
    }
    killSpawnCd -= dt;
    if(killSpawnCd <= 0){
      // usa o total já gerado (não só os já mortos), senão uma rajada
      // nova soma em cima de gente que ainda está viva da rajada anterior
      // e populava muito mais tela do que a meta pedia
      const remaining = level.killTarget - killSpawned;
      if(remaining > 0){
        const batch = Math.min(remaining, 2 + Math.floor(Math.random()*3*level.difficulty));
        for(let i=0;i<batch;i++){
          const roll = Math.random();
          let type = 'chaser';
          if(roll > 0.45) type = 'zigzag';
          if(roll > 0.58) type = 'orbiter';
          if(roll > 0.75) type = 'sentinel';
          if(roll > 0.88) type = 'brute';
          if(roll > 0.95) type = 'splitter';
          enemies.push(spawnEnemy(type));
        }
        killSpawned += batch;
      }
      killSpawnCd = 0.6; // rajadas curtas e frequentes — é o caos pedido
    }
  }

  // ---------- Fase 'Caçada' (hunt) ----------
  // Um único alvo resistente, que foge em vez de perseguir, atira fraco
  // de longe e chama reforço se o jogador chegar perto demais. Tempo
  // limite: se não abater a tempo, o alvo escapa e a fase falha.
  function updateHuntTimerHud(){
    const s = Math.max(0, Math.ceil(huntTimer));
    const mm = Math.floor(s/60), ss = String(s%60).padStart(2, '0');
    document.getElementById('hunt-timer-value').textContent = `${mm}:${ss}`;
    document.getElementById('hunt-timer-hud').classList.toggle('ending', huntTimer < 15);
  }

  function updateHuntPhase(dt){
    if(!huntTargetEnemy){
      // alvo já morreu (a morte dele zera huntTargetEnemy) — mas só
      // dispara o QTE quando os reforços que ele chamou também já
      // tiverem sido limpos, senão o fim chegava com gente ainda viva
      if(running && enemies.length === 0){ running = false; startPhaseQTE(); }
      return;
    }
    huntTimer -= dt;
    updateHuntTimerHud();
    if(huntTimer <= 0){
      huntTimer = 0;
      running = false;
      endGameHunt();
    }
  }

  function endGameHunt(){
    gameOverFlag = true; fadeOutLevelMusic(500);
    SFX.stopDrone(); SFX.stopEngine();
    bankScrap();
    showGameOverScreen('O ALVO ESCAPOU', 'ele sumiu entre os destroços antes que você chegasse perto o bastante.', `PONTUAÇÃO ${score}`);
  }

  // ---------- Fase 'Fuga' (escape) ----------
  // Sem inimigos perseguindo — a ameaça é uma parede de perigo avançando
  // do ponto de partida até o ponto de extração, no ritmo certo pra
  // chegar lá exatamente quando o tempo acabar. Recursos opcionais no
  // caminho: coletar ou ignorar, não afeta se a fase é concluída.
  function escapeWallX(level){
    const startX = level.returnPoint.x - (level.escapeStartMargin ?? 500);
    const t = Math.min(1, escapeElapsed / level.escapeDuration);
    return startX + t * (level.escapeExit.x - startX);
  }

  function updateEscapeTimerHud(level){
    const s = Math.max(0, Math.ceil(level.escapeDuration - escapeElapsed));
    const mm = Math.floor(s/60), ss = String(s%60).padStart(2, '0');
    document.getElementById('escape-timer-value').textContent = `${mm}:${ss}`;
    document.getElementById('escape-timer-hud').classList.toggle('ending', s < 10);
  }

  function updateEscapePhase(dt){
    const level = LEVELS[currentLevelIndex];
    escapeElapsed += dt;
    updateEscapeTimerHud(level);

    for(const r of escapeResources){
      if(r.collected) continue;
      if(Math.hypot(player.x-r.x, player.y-r.y) < 30){
        r.collected = true;
        score += 15; scrapEarned += 2*scrapMult();
        spawnParticles(r.x, r.y, '#4fd1c5', 10);
        SFX.qteHit();
        document.getElementById('wave-num').textContent = escapeResources.filter(x=>x.collected).length;
      }
    }

    for(const o of escapeObstacles){
      if(Math.hypot(player.x-o.x, player.y-o.y) < o.r + player.r){
        damagePlayer(999); // hitkill de verdade — colisão destrói a nave na hora
        return;
      }
    }

    const wallX = escapeWallX(level);

    // faíscas saindo da parede, perto de onde o jogador está — só
    // decoração (sem colisão), pra vender a sensação de colapso
    escapeSparkCd -= dt;
    if(escapeSparkCd <= 0){
      escapeSparkCd = 0.12;
      spawnParticles(wallX, player.y + (Math.random()*300-150), '#ff8a4f', 2);
    }

    if(player.x < wallX + 20){
      running = false;
      endGameEscape();
      return;
    }
    // a saída é uma linha (só X), não um ponto exato — senão o jogador
    // pode passar da altura do ponto de extração sem "tocar" nele
    if(player.x >= level.escapeExit.x - 40){
      running = false;
      startPhaseQTE();
      return;
    }
    // rede de segurança: tempo esgotado (parede já parou no fim do
    // percurso) e o jogador não chegou na saída — falha garantida, em
    // vez de travar tudo esperando um encontro exato que não vai vir
    if(escapeElapsed >= level.escapeDuration){
      running = false;
      endGameEscape();
    }
  }

  function endGameEscape(){
    gameOverFlag = true; fadeOutLevelMusic(500);
    SFX.stopDrone(); SFX.stopEngine();
    bankScrap();
    showGameOverScreen('A ZONA COLAPSOU', 'não deu tempo. o setor inteiro atrás de você já não existe mais.', `PONTUAÇÃO ${score}`);
  }

  // ---------- Tiro (mira do mouse, dispara sozinho) ----------
  function resolveWeaponColor(color){
    if(color && color.startsWith('--')) return getComputedStyle(document.documentElement).getPropertyValue(color).trim();
    return color || '#e6edf3';
  }

  function shoot(weapon){
    const skinSet = WEAPON_SKIN_SETS[weapon.key];
    const skinKey = progress.equippedWeaponSkins[weapon.key] || 'padrao';
    const skin = skinSet ? (skinSet.find(s => s.key === skinKey) || skinSet[0]) : null;

    if(skin){
      SFX.shootSkin(skin.sound.freq, skin.sound.type);
    } else {
      SFX.shoot();
    }
    const worldMouseX = mouse.x + camera.x;
    const worldMouseY = mouse.y + camera.y;
    const aimMouse = Math.atan2(worldMouseY-player.y, worldMouseX-player.x);
    let ang = shipAimVis ?? aimMouse; // o tiro sai pelo nariz
    let dd = aimMouse - ang; dd = Math.atan2(Math.sin(dd), Math.cos(dd));
    if(Math.abs(dd) < NOSE_SNAP) ang = aimMouse;
    const speed = weapon.bulletSpeed || 420;
    const col = skin ? skin.color : resolveWeaponColor(weapon.color);
    const shape = skin ? skin.shape : 'circle';
    const sprite = skin ? skin.sprite : null;
    if(weapon.mount === 'sides'){
      // canhões gêmeos: dois tiros levemente deslocados, um de cada lado
      const perp = ang + Math.PI/2;
      const off = player.r*0.7;
      for(const side of [-1, 1]){
        bullets.push({
          x: player.x + Math.cos(perp)*off*side, y: player.y + Math.sin(perp)*off*side,
          vx: Math.cos(ang)*speed, vy: Math.sin(ang)*speed,
          life: 1.2, damage: weapon.damage, color: col, shape, sprite,
        });
      }
    } else {
      bullets.push({
        x: player.x, y: player.y,
        vx: Math.cos(ang)*speed, vy: Math.sin(ang)*speed,
        life: 1.2, damage: weapon.damage, color: col, shape, sprite,
      });
    }
  }

  // ---------- Colisão / dano ----------
  function damagePlayer(amount){
    if(player.invuln > 0) return;
    if(player.shieldReady){ // Escudo do Vazio: absorve este golpe e recarrega
      player.shieldReady = false; player.shieldT = 0; player.invuln = 0.6;
      spawnParticles(player.x, player.y, '#8fd0ff', 14); triggerShake(3); return;
    }
    SFX.playerHit();
    player.hp -= amount;
    player.invuln = 1.0*DK.invuln;
    spawnParticles(player.x, player.y, '#ff5d5d', 10);
    triggerShake(9);
    if(settings.vibration && navigator.vibrate) navigator.vibrate(60);
    if(player.hp <= 0){
      player.hp = 0;
      endGame();
    }
  }

  function spawnParticles(x,y,color,n){
    const scaled = Math.max(1, Math.round(n * particleMultiplier()));
    for(let i=0;i<scaled;i++){
      const a = Math.random()*Math.PI*2;
      const s = 60 + Math.random()*120;
      particles.push({x,y, vx:Math.cos(a)*s, vy:Math.sin(a)*s, life: 0.4+Math.random()*0.3, color});
    }
  }

  // ---------- Update ----------
  let lastTime = performance.now();
  let shipAimVis = null, shipBank = 0; // direção real do nariz (os tiros saem por ela) e inclinação lateral da nave
  const NOSE_TURN = 9;     // velocidade máxima de giro do nariz, em rad/s (menor = nave mais "pesada")
  const NOSE_SNAP = 0.08;  // se o nariz está a menos disso (rad) do mouse, o tiro sai exato no mouse
  function update(dt){
    if(!running) return;

    // movimento jogador: inércia leve — a nave acelera até a velocidade
    // alvo e desacelera aos poucos ao soltar o direcional, em vez de
    // parar/virar na hora. Os fatores são altos de propósito (resposta
    // quase imediata), só o suficiente pra dar peso sem atrapalhar desvio.
    const {dx, dy} = inputVector();
    const targetVx = dx * player.speed;
    const targetVy = dy * player.speed;
    const accel = (dx||dy) ? 9 : 5; // acelera mais rápido que desacelera (valores menores = mais deslize)
    player.vx += (targetVx - player.vx) * Math.min(1, accel*dt);
    player.vy += (targetVy - player.vy) * Math.min(1, accel*dt);
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    player.x = Math.max(player.r, Math.min(WORLD.w-player.r, player.x));
    player.y = Math.max(player.r, Math.min(WORLD.h-player.r, player.y));
    if(player.x <= player.r || player.x >= WORLD.w-player.r) player.vx = 0;
    if(player.y <= player.r || player.y >= WORLD.h-player.r) player.vy = 0;
    // visual: a nave gira até a mira em vez de estalar nela (os tiros seguem a mira exata),
    // e inclina de leve quando se move de lado em relação à mira
    const aimNow = Math.atan2(mouse.y + camera.y - player.y, mouse.x + camera.x - player.x);
    if(shipAimVis === null) shipAimVis = aimNow;
    // nariz: atirando (manual: botão segurado; automático: há inimigo) ele tem prioridade e vira para o mouse;
    // sem atirar, segue a direção do movimento (WASD) e, parado, mantém o último rumo
    const wantsFire = settings.manualFire ? mouse.held : enemies.length > 0;
    let noseTarget = null;
    if(wantsFire) noseTarget = aimNow;
    else if(Math.hypot(player.vx, player.vy) > 40) noseTarget = Math.atan2(player.vy, player.vx);
    if(noseTarget !== null){
      let dAim = noseTarget - shipAimVis; dAim = Math.atan2(Math.sin(dAim), Math.cos(dAim));
      const maxStep = NOSE_TURN * dt;
      shipAimVis += Math.max(-maxStep, Math.min(maxStep, dAim * Math.min(1, dt*16*(TOUCH.visible ? (settings.sensitivity || 100)/100 : 1))));
    }
    const lat = -player.vx*Math.sin(shipAimVis) + player.vy*Math.cos(shipAimVis); // velocidade lateral relativa ao nariz // velocidade lateral relativa à mira
    shipBank += (Math.max(-0.14, Math.min(0.14, lat/player.speed*0.18)) - shipBank) * Math.min(1, dt*8);
    if(player.invuln > 0) player.invuln -= dt;
    if(player.shieldInterval && !player.shieldReady){ player.shieldT += dt; if(player.shieldT >= player.shieldInterval) player.shieldReady = true; }
    if(player.regenInterval && core && core.maxHp && core.hp > 0 && core.hp < core.maxHp){ // Reparo do Nó
      player.regenT += dt; if(player.regenT >= player.regenInterval){ player.regenT = 0; core.hp = Math.min(core.maxHp, core.hp + 1); spawnParticles(core.x, core.y, '#6fffd3', 8); }
    }

    // rastro do propulsor: sai da traseira da nave (lado oposto à mira),
    // só aparece quando ela está de fato se movendo — reforça a inércia
    const speedNow = Math.hypot(player.vx, player.vy);
    const propulsor = PROPULSOR_SKINS.find(p => p.key === progress.equippedPropulsor) || PROPULSOR_SKINS[0];
    SFX.setEngineIntensity(Math.min(1, speedNow/240), propulsor.engineFreq);
    player.thrusterCd = (player.thrusterCd || 0) - dt;
    if(speedNow > 30 && player.thrusterCd <= 0){
      player.thrusterCd = 0.025;
      const aimAngle2 = shipAimVis;
      const backAngle = aimAngle2 + Math.PI;
      const spread = (Math.random()-0.5) * 0.5;
      const speed = 40 + Math.random()*40;
      const px = player.x + Math.cos(backAngle) * player.r * 0.9;
      const py = player.y + Math.sin(backAngle) * player.r * 0.9;
      particles.push({
        x: px, y: py,
        vx: Math.cos(backAngle+spread)*speed, vy: Math.sin(backAngle+spread)*speed,
        life: 0.18 + Math.random()*0.1, color: propulsor.color,
      });
    }

    const currentLevel = LEVELS[currentLevelIndex];
    updateLoreFragments(dt);
    if(currentLevel.exploration) updateExploration(dt);
    else updateAsteroids(dt);
    updateDebrisRain(dt);

    // fase 'wormhole': depois que o Nó já sumiu, só falta o jogador chegar
    // no mesmo ponto — sem inimigo, sem pressa, só a anomalia esperando
    if(wormholeChasing && wormholePoint){
      if(Math.hypot(player.x-wormholePoint.x, player.y-wormholePoint.y) < 50){
        wormholeChasing = false;
        running = false;
        const whNote = WORMHOLE_TAG + WORMHOLE_NOTE;
        if(!progress.loreRead.includes(whNote)){ progress.loreRead.push(whNote); saveProgress(progress); }
        fadeToBlack(900, () => {
          playStoryIntro([
            { text: 'por um instante, não existe direção. não existe cima, nem baixo — só a luz se dobrando ao redor do casco, como se o espaço tivesse desistido de fingir que era reto.' },
            { text: 'o tempo também parece esperar. os instrumentos travam num número que não muda, como se aquele segundo tivesse decidido que bastava pra sempre.' },
            { text: 'e então, do nada, as estrelas voltam — diferentes. mais frias, mais distantes umas das outras. seja lá onde isso for, não é mais o lugar de onde você saiu.' },
          ], completeLevel);
        });
      }
    }

    // núcleo em movimento (fases de escolta): avança ponto a ponto pelo
    // caminho definido na fase. Fases de exploração não têm núcleo, então
    // pulam esse bloco inteiro (core fica parado, fora do mapa, sem ser alvo).
    if(!currentLevel.exploration){
      if(core._path && core._pathIndex < core._path.length){
        const target = core._path[core._pathIndex];
        const dx2 = target.x - core.x, dy2 = target.y - core.y;
        const dist2 = Math.hypot(dx2, dy2);
        const step = core._escortSpeed * dt;
        if(dist2 <= step){
          core.x = target.x; core.y = target.y;
          core._pathIndex++;
        } else {
          core.x += dx2/dist2*step;
          core.y += dy2/dist2*step;
        }

        // desvio visual: o Nó evita passar por cima de buracos negros/pulsares.
        // O empurrão é perpendicular à direção de viagem (não direto pra trás),
        // senão ele pode ficar preso empurrando contra o próprio avanço e
        // travar bem em cima do hazard — foi o que acontecia com o Pulsar.
        const travelAngle = Math.atan2(dy2, dx2);
        for(const hz of activeHazards){
          if(hz.type !== 'blackhole' && hz.type !== 'pulsar') continue;
          const ddx = core.x - hz.x, ddy = core.y - hz.y;
          const d = Math.hypot(ddx, ddy);
          const avoidR = hz.r + core.r + 30; // margem extra: garante que o Nó não sobreponha o hazard visualmente
          if(d < avoidR && d > 0.001){
            const pushStrength = (1 - d/avoidR) * 70; // px/s, correção suave
            const awayAngle = Math.atan2(ddy, ddx);
            let diff = awayAngle - travelAngle;
            while(diff > Math.PI) diff -= Math.PI*2;
            while(diff < -Math.PI) diff += Math.PI*2;
            const side = diff >= 0 ? 1 : -1; // desvia sempre pro mesmo lado que já está mais afastado
            const perpAngle = travelAngle + side * Math.PI/2;
            core.x += Math.cos(perpAngle) * pushStrength * dt;
            core.y += Math.sin(perpAngle) * pushStrength * dt;
          }
        }
      } else if(core._path && core.star){
        // chegou no fim do caminho: em vez de ficar parado, passa a orbitar
        // a estrela de destino — é esse estado que marca a fase como "chegou"
        if(!core._orbiting){
          core._orbiting = true;
          core._orbitAngle = Math.atan2(core.y - core.star.y, core.x - core.star.x);
        }
        core._orbitAngle += dt * 0.5;
        core.x = core.star.x + Math.cos(core._orbitAngle) * core.star.orbitR;
        core.y = core.star.y + Math.sin(core._orbitAngle) * core.star.orbitR;
      }
    } // fim do bloco exclusivo de fases com núcleo

    // zonas de perigo (calor, futuramente outras)
    updateHazards(dt);

    // nave-companheira: voa em órbita livre perto do jogador e atira fraco
    // no inimigo mais próximo (só ajuda um pouco, não substitui as armas)
    if(companion){
      companion.wobbleT = (companion.wobbleT ?? 0) + dt;
      const angSpeed = 0.9 + Math.sin(companion.wobbleT*0.5)*0.5 + Math.sin(companion.wobbleT*1.3)*0.25;
      companion.angleOffset += dt*angSpeed;
      const orbitDist = 65;
      const targetX = player.x + Math.cos(companion.angleOffset)*orbitDist;
      const targetY = player.y + Math.sin(companion.angleOffset)*orbitDist*0.7;
      companion.x += (targetX-companion.x)*Math.min(1, dt*2.2);
      companion.y += (targetY-companion.y)*Math.min(1, dt*2.2);

      if(enemies.length > 0){
        companion.shootCd = (companion.shootCd ?? 0) - dt;
        if(companion.shootCd <= 0){
          let nearest = null, nearestD = Infinity;
          for(const e of enemies){
            const d = Math.hypot(e.x-companion.x, e.y-companion.y);
            if(d < nearestD){ nearestD = d; nearest = e; }
          }
          if(nearest && nearestD < 480){
            const a = Math.atan2(nearest.y-companion.y, nearest.x-companion.x);
            bullets.push({
              x: companion.x, y: companion.y,
              vx: Math.cos(a)*360, vy: Math.sin(a)*360,
              life: 1.2, damage: 1, color: '#7de8d8', companion: true,
            });
          }
          companion.shootCd = 1.6;
        }
      }
    }

    // tiro automático (padrão) ou manual (segurando o clique) — cada arma
    // sempre respeita seu próprio intervalo, só muda o que dispara o tiro:
    // o timer sozinho, ou o jogador segurando o botão do mouse
    player.weaponCd = player.weaponCd || {};
    for(const wKey of progress.weapons){
      const weapon = WEAPONS.find(w => w.key === wKey);
      if(!weapon || weapon.cosmetic) continue;
      if(progress.disabledWeapons.includes(wKey)) continue;
      player.weaponCd[wKey] = (player.weaponCd[wKey] ?? 0) - dt;
      const canAutoFire = !settings.manualFire && enemies.length > 0;
      const canManualFire = settings.manualFire && mouse.held;
      if((canAutoFire || canManualFire) && player.weaponCd[wKey] <= 0){
        shoot(weapon);
        player.weaponCd[wKey] = weapon.interval * (1 - 0.08*(progress.upgrades.firerate||0));
      }
    }

    // balas
    for(const b of bullets){
      const bk = b.enemyBullet ? DK.bullet : 1; b.x += b.vx*dt*bk; b.y += b.vy*dt*bk; b.life -= dt;
    }
    bullets = bullets.filter(b=>b.life>0);

    // inimigos
    for(const e of enemies){
      if(e.hitFlash>0) e.hitFlash -= dt;
      if(core.reactPulse>0) core.reactPulse -= dt*1.8;
      if(core.hitFlash>0) core.hitFlash -= dt;


      // chaser e brute miram em quem estiver mais perto: jogador ou núcleo
      const distToPlayer = Math.hypot(player.x-e.x, player.y-e.y);
      const distToCore = Math.hypot(core.x-e.x, core.y-e.y);
      const targetIsCore = distToCore < distToPlayer;
      const targetX = targetIsCore ? core.x : player.x;
      const targetY = targetIsCore ? core.y : player.y;
      const angToTarget = Math.atan2(targetY-e.y, targetX-e.x);

      if(e.type === 'chaser' || e.type === 'brute' || e.type === 'splitter'){
        e.x += Math.cos(angToTarget)*e.speed*dt;
        e.y += Math.sin(angToTarget)*e.speed*dt;
      } else if(e.type === 'zigzag'){
        // mesma perseguição do chaser, mas somando um vaivém lateral
        // (perpendicular à direção do alvo) que muda de sentido com o
        // tempo — dá a sensação de ziguezague sem nunca parar de avançar
        e.wobbleT += dt;
        const perpAngle = angToTarget + Math.PI/2;
        const wobble = Math.sin(e.wobbleT * 4.5) * 95;
        e.x += (Math.cos(angToTarget)*e.speed + Math.cos(perpAngle)*wobble) * dt;
        e.y += (Math.sin(angToTarget)*e.speed + Math.sin(perpAngle)*wobble) * dt;
      } else if(e.type === 'sentinel'){
        // mantém uma faixa de distância preferida do alvo: se está perto
        // demais recua, se está longe demais avança, dentro da faixa fica
        // só se reposicionando devagar — e atira o tempo todo
        const preferredDist = 320;
        if(distToPlayer < preferredDist - 40){
          e.x -= Math.cos(angToTarget)*e.speed*dt;
          e.y -= Math.sin(angToTarget)*e.speed*dt;
        } else if(distToPlayer > preferredDist + 40){
          e.x += Math.cos(angToTarget)*e.speed*dt;
          e.y += Math.sin(angToTarget)*e.speed*dt;
        }
        e.shootCd -= dt;
        if(e.shootCd <= 0){
          e.shootCd = 1.6;
          const a = Math.atan2(targetY-e.y, targetX-e.x);
          bullets.push({x:e.x, y:e.y, vx:Math.cos(a)*260, vy:Math.sin(a)*260, life:2.2, enemyBullet:true});
        }
      } else if(e.type === 'orbiter'){
        e.angleOffset += dt*0.6;
        const orbitDist = 160;
        const orbTargetX = player.x + Math.cos(e.angleOffset)*orbitDist;
        const orbTargetY = player.y + Math.sin(e.angleOffset)*orbitDist;
        e.x += (orbTargetX-e.x)*Math.min(1, dt*2);
        e.y += (orbTargetY-e.y)*Math.min(1, dt*2);
        e.shootCd -= dt;
        if(e.shootCd <= 0){
          e.shootCd = 1.8;
          // orbiter mira em quem estiver mais perto também
          const a = Math.atan2(targetY-e.y, targetX-e.x);
          bullets.push({x:e.x, y:e.y, vx:Math.cos(a)*220, vy:Math.sin(a)*220, life:2.2, enemyBullet:true});
        }
      } else if(e.type === 'hunt'){
        // foge na direção oposta ao jogador, com uma leve ondulação pra
        // não fugir sempre em linha reta perfeita
        e.wobbleT += dt;
        const fleeAngle = Math.atan2(e.y-player.y, e.x-player.x) + Math.sin(e.wobbleT*0.8)*0.5;
        let dx = Math.cos(fleeAngle), dy = Math.sin(fleeAngle);

        // perto da borda, força a direção pra dentro do mapa — sem isso,
        // um ângulo de fuga que aponta pro canto trava os dois eixos no
        // clamp ao mesmo tempo e ele fica parado tentando atravessar a
        // parede
        const wallMargin = 160;
        if(e.x < wallMargin) dx = Math.abs(dx);
        if(e.x > WORLD.w-wallMargin) dx = -Math.abs(dx);
        if(e.y < wallMargin) dy = Math.abs(dy);
        if(e.y > WORLD.h-wallMargin) dy = -Math.abs(dy);

        e.x = Math.max(30, Math.min(WORLD.w-30, e.x + dx*e.speed*dt));
        e.y = Math.max(30, Math.min(WORLD.h-30, e.y + dy*e.speed*dt));

        e.shootCd -= dt;
        if(e.shootCd <= 0){
          e.shootCd = 2.4;
          const a = Math.atan2(player.y-e.y, player.x-e.x);
          bullets.push({x:e.x, y:e.y, vx:Math.cos(a)*180, vy:Math.sin(a)*180, life:2.2, enemyBullet:true});
        }

        // encurralado de perto demais: chama 1 reforço, com um intervalo
        // mínimo entre chamadas pra não virar enxame constante
        e.reinforceCd -= dt;
        if(distToPlayer < 220 && e.reinforceCd <= 0){
          e.reinforceCd = 8;
          enemies.push(spawnEnemy('chaser', 260));
        }
      }

      // colisão com jogador
      const dPlayer = Math.hypot(e.x-player.x, e.y-player.y);
      if(dPlayer < e.r + player.r){
        damagePlayer(e.type==='brute' ? 2 : 1);
      }

      // colisão com o núcleo: inimigo se sacrifica pra causar dano nele
      const dCore = Math.hypot(e.x-core.x, e.y-core.y);
      if(dCore < e.r + core.r && (e.type === 'chaser' || e.type === 'brute' || e.type === 'splitter')){
        core.hp -= (e.type==='brute' ? 2 : 1);
        core.hitFlash = 0.3;
        SFX.coreHit();
        spawnParticles(core.x, core.y, '#ff5d5d', 14);
        e.hp = 0;
        e.hitCore = true; // não conta pontuação por isso — foi o núcleo que "matou" ele, não o jogador
        if(core.hp <= 0){ core.hp = 0; endGameCore(); }
      }
    }

    // asteroides e detritos bloqueiam tiros (do jogador e dos inimigos): servem de cobertura
    // (para uma fase específica deixar passar, use level.asteroidsBlockShots = false)
    if((asteroids.length || debris.length) && LEVELS[currentLevelIndex].asteroidsBlockShots !== false){
      for(const b of bullets){
        if(b.life <= 0) continue;
        const hitRock = asteroids.some(a => Math.hypot(b.x-a.x, b.y-a.y) < a.r) || debris.some(d => Math.hypot(b.x-d.x, b.y-d.y) < d.r);
        if(hitRock){ b.life = 0; spawnParticles(b.x, b.y, '#8a8f9b', 3); }
      }
      bullets = bullets.filter(b => b.life > 0);
    }

    // colisão bala x inimigo
    for(const b of bullets){
      if(b.enemyBullet){
        const d = Math.hypot(b.x-player.x, b.y-player.y);
        if(d < player.r + 4*ENEMY_SCALE){
          damagePlayer(1);
          b.life = 0;
        }
        continue;
      }
      for(const e of enemies){
        if(b.hitIds && b.hitIds.has(e)) continue;
        const d = Math.hypot(b.x-e.x, b.y-e.y);
        if(d < e.r + 4){
          e.hp -= (b.damage || 1);
          e.hitFlash = 0.15;
          spawnParticles(b.x,b.y, e.color, 4);
          const pr = b.companion ? 0 : (upgradeUnlocked(UPGRADES.find(x => x.key === 'pierce')) ? (progress.upgrades.pierce || 0) : 0); // Tiro Perfurante
          b.pierced = (b.pierced || 0) + 1;
          if(b.pierced > pr){ b.life = 0; break; }
          (b.hitIds = b.hitIds || new Set()).add(e);
        }
      }
    }
    bullets = bullets.filter(b=>b.life>0);
    core.rotation += dt * 0.4;

    // mortes
    const before = enemies.length;
    const splitSpawns = []; // fragmentados mortos entram aqui, spawnados depois do filtro
    enemies = enemies.filter(e=>{
      if(e.hp <= 0){
        if(!e.hitCore){
          SFX.enemyDeath();
          score += e.type==='brute'?30: e.type==='orbiter'?20: e.type==='hunt'?80: e.type==='splitter'?25: e.type==='sentinel'?20: e.type==='zigzag'?15:10;
          scrapEarned += scrapMult()*(e.type==='brute'?3: e.type==='orbiter'?2: e.type==='hunt'?8: e.type==='splitter'?2: e.type==='sentinel'?2: e.type==='zigzag'?1:1);
          spawnParticles(e.x,e.y, e.color, 14);
          if(Math.hypot(e.x-core.x, e.y-core.y) < 220) core.reactPulse = 1;
          if(LEVELS[currentLevelIndex].killTarget){
            killCount++;
            document.getElementById('wave-num').textContent = killCount;
          }
          if(e.type === 'hunt') huntTargetEnemy = null;
          // fragmentado: ao morrer (não ao colidir com o núcleo), racha em
          // 2 minis pequenos e rápidos na hora — um pequeno susto extra
          if(e.type === 'splitter'){
            for(let i=0;i<2;i++){
              const a = Math.random()*Math.PI*2;
              splitSpawns.push({
                x: e.x + Math.cos(a)*18, y: e.y + Math.sin(a)*18,
                type: 'chaser', hitFlash: 0, r: 7*ENEMY_SCALE, hp: 1,
                speed: (160 + wave*4) * LEVELS[currentLevelIndex].difficulty,
                color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-splitter').trim(),
              });
            }
          }
        }
        return false;
      }
      return true;
    });
    if(splitSpawns.length) enemies.push(...splitSpawns);

    // partículas
    for(const p of particles){
      p.x += p.vx*dt; p.y += p.vy*dt;
      p.vx *= 0.9; p.vy *= 0.9;
      p.life -= dt;
    }
    particles = particles.filter(p=>p.life>0);

    // camera segue jogador
    camera.x = player.x - canvas.width/2;
    camera.y = player.y - canvas.height/2;
    camera.x = Math.max(0, Math.min(WORLD.w-canvas.width, camera.x));
    camera.y = Math.max(0, Math.min(WORLD.h-canvas.height, camera.y));

    // HUD
    document.getElementById('score').textContent = score;
    document.getElementById('scrap').textContent = progress.scrap + Math.floor(scrapEarned);
    const heartsEl = document.getElementById('hearts');
    heartsEl.innerHTML = '';
    for(let i=0;i<player.maxHp;i++){
      const h = document.createElement('div');
      h.className = 'heart' + (i < player.hp ? '' : ' off');
      heartsEl.appendChild(h);
    }
    const corePct = Math.max(0, core.hp/core.maxHp*100);
    const coreFill = document.getElementById('core-bar-fill');
    coreFill.style.width = corePct + '%';
    coreFill.style.background = corePct < 30 ? '#ff5d5d' : (corePct < 60 ? '#ffb84f' : 'var(--player)');
  }

  // Quando os inimigos da onda atual acabam: ou começa a próxima onda,
  // ou, se era a última onda da fase, dispara o QTE de fim de fase.
  let waveClearHandled = true;
  function checkWaveClear(){
    if(!running) return;
    if(LEVELS[currentLevelIndex].exploration) return; // essa fase não usa ondas
    if(LEVELS[currentLevelIndex].planetLevel) return; // essa fase termina ao descer no planeta
    if(LEVELS[currentLevelIndex].duration) return; // essa fase usa timer, não ondas fixas
    if(LEVELS[currentLevelIndex].killTarget) return; // essa fase usa meta de abates, controlada em updateKillTargetPhase
    if(LEVELS[currentLevelIndex].hunt) return; // essa fase usa o alvo/tempo da Caçada, controlada em updateHuntPhase
    if(LEVELS[currentLevelIndex].escape) return; // essa fase usa a parede/tempo da Fuga, controlada em updateEscapePhase
    if(enemies.length === 0 && waveClearHandled){
      waveClearHandled = false;
      setTimeout(()=>{
        if(!running) return;
        const totalWaves = LEVELS[currentLevelIndex].waves;
        if(wave >= totalWaves){
          startPhaseQTE();
        } else {
          wave++;
          startWave();
          waveClearHandled = true;
        }
      }, 900);
    }
  }

  // ---------- QTE de fim de fase ----------
  const qteOverlay = document.getElementById('qte-overlay');
  const qtePromptsEl = document.getElementById('qte-prompts');
  const qteTimerFill = document.getElementById('qte-timer-fill');
  const fadeOverlay = document.getElementById('fade-overlay');

  // Escurece a tela devagar e só então chama o callback (usado antes de
  // mostrar "fase concluída"). duration em milissegundos.
  function fadeToBlack(duration, callback){
    fadeOverlay.style.transition = `opacity ${duration}ms ease`;
    // força o navegador a registrar o opacity:0 antes de mudar pra 1,
    // senão a transição às vezes não dispara
    requestAnimationFrame(()=>{ fadeOverlay.style.opacity = '1'; });
    setTimeout(callback, duration);
  }

  // Volta o fade a transparente na hora (sem transição), usado ao iniciar
  // uma fase nova pra não começar com a tela preta.
  function resetFade(){
    fadeOverlay.style.transition = 'none';
    fadeOverlay.style.opacity = '0';
  }

  // Desfaz o fadeToBlack com transição suave (em vez do reset instantâneo)
  // — usado na fase 'wormhole', pra revelar a cena continuando depois que
  // o Nó já sumiu, em vez de simplesmente cortar pra fase seguinte.
  function fadeFromBlack(duration){
    // duplo rAF: o primeiro frame garante que o navegador "confirme" o
    // estado atual (ex: opacity:1 sem transição, setado um instante atrás)
    // antes da transição entrar em ação no segundo frame. Com um só rAF,
    // as duas mudanças podem ser agrupadas e a transição nunca chega a
    // aparecer visualmente.
    requestAnimationFrame(()=>{
      fadeOverlay.style.transition = `opacity ${duration}ms ease`;
      requestAnimationFrame(()=>{ fadeOverlay.style.opacity = '0'; });
    });
  }

  function startPhaseQTE(){
    // qualquer fase pode marcar skipQTE: true pra pular o QTE + rajada
    // final de combate e ir direto pro fade de fim de fase — faz sentido
    // em fases onde o clímax já é outra coisa (ex: a Fuga, que já termina
    // pela fuga em si, não por mais uma onda de inimigo). Se a fase também
    // definir 'outro' (páginas de texto), elas tocam durante o fade, antes
    // de completar — mesmo mecanismo já usado no final do Salto.
    if(LEVELS[currentLevelIndex].skipQTE){
      running = false;
      const level = LEVELS[currentLevelIndex];
      fadeToBlack(900, () => {
        if(level.outro){
          playStoryIntro(level.outro, completeLevel);
        } else {
          completeLevel();
        }
      });
      return;
    }

    phaseState = 'qte';
    qteFailedAny = false;
    qteStepIndex = 0;
    qteStepTimer = QTE_STEP_DURATION;
    bullets = [];
    corePulses = [];

    const count = 2 + Math.floor(Math.random()*2); // 2 ou 3 prompts
    qteSequence = [];
    for(let i=0;i<count;i++){
      qteSequence.push(QTE_PROMPTS[Math.floor(Math.random()*QTE_PROMPTS.length)]);
    }

    // enxame final: nasce longe do Nó e marcha em direção a ele durante o
    // QTE. Cada acerto no prompt dispara um pulso que destrói os inimigos
    // mais próximos do núcleo naquele instante.
    const swarmTotal = 8 + count*2;
    qteSwarm = [];
    for(let i=0;i<swarmTotal;i++){
      const type = Math.random() > 0.5 ? 'chaser' : 'orbiter';
      const angle = Math.random()*Math.PI*2;
      const dist = 500 + Math.random()*250;
      qteSwarm.push({
        x: core.x + Math.cos(angle)*dist,
        y: core.y + Math.sin(angle)*dist,
        r: type==='chaser' ? 12 : 11,
        hp: type==='chaser' ? 2 : 3,
        speed: (type==='chaser' ? 130 : 100) + Math.random()*30,
        type, hitFlash: 0,
        color: getComputedStyle(document.documentElement).getPropertyValue(type==='chaser' ? '--enemy-chaser' : '--enemy-orbiter').trim(),
      });
    }
    enemies = enemies.concat(qteSwarm);
    qteKillsPerHit = Math.ceil(swarmTotal / count);

    renderQTEPrompts();
    qteOverlay.classList.remove('hidden');
  }

  function renderQTEPrompts(){
    qtePromptsEl.innerHTML = '';
    qteSequence.forEach((p, i)=>{
      const el = document.createElement('div');
      el.className = 'qte-prompt' + (i === qteStepIndex ? ' active' : '');
      el.textContent = p.label;
      el.addEventListener('pointerdown', ()=> handleQTEInput(i));
      qtePromptsEl.appendChild(el);
    });
  }

  // Chamado tanto pelo teclado quanto pelo toque/clique no prompt (mesmo
  // elemento escuta 'pointerdown', que cobre mouse e touch — já deixa
  // pronto pra virar botão mobile depois).
  function handleQTEInput(index){
    if(phaseState !== 'qte') return;
    if(index !== qteStepIndex) return;
    advanceQTE(true);
  }

  function updateQTETimer(dt){
    qteStepTimer -= dt;
    const pct = Math.max(0, qteStepTimer/QTE_STEP_DURATION) * 100;
    qteTimerFill.style.width = pct + '%';
    if(qteStepTimer <= 0){
      advanceQTE(false); // tempo esgotou nesse prompt = errou
    }
    updateSwarmAndPulses(dt);
  }

  // Move o enxame em direção ao núcleo, resolve colisão com o núcleo
  // (quem chega vivo tira uma lasca de vida dele) e anima os anéis de pulso.
  function updateSwarmAndPulses(dt){
    for(const e of qteSwarm){
      if(e.hp <= 0) continue;
      const dx = core.x - e.x, dy = core.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      if(d < core.r + e.r){
        e.hp = 0;
        core.hp -= 1;
        core.hitFlash = 0.3;
        spawnParticles(e.x, e.y, e.color, 10);
        continue;
      }
      e.x += (dx/d) * e.speed * dt;
      e.y += (dy/d) * e.speed * dt;
      if(e.hitFlash > 0) e.hitFlash -= dt;
    }
    enemies = enemies.filter(e => !(qteSwarm.includes(e) && e.hp <= 0));

    for(const pl of corePulses){
      pl.r += (pl.big ? 260 : 220) * dt;
      pl.alpha -= dt * (pl.big ? 0.7 : 1.1);
    }
    corePulses = corePulses.filter(pl => pl.alpha > 0);

    if(core.reactPulse > 0) core.reactPulse -= dt*1.8;
    if(core.hitFlash > 0) core.hitFlash -= dt;
    core.rotation += dt*0.4;
  }

  function advanceQTE(hit){
    const el = qtePromptsEl.children[qteStepIndex];
    if(el) el.classList.remove('active');
    if(el) el.classList.add(hit ? 'hit' : 'miss');
    if(!hit) { qteFailedAny = true; SFX.qteMiss(); }
    if(hit) { triggerCorePulse(); SFX.qteHit(); }
    qteStepIndex++;
    if(qteStepIndex >= qteSequence.length){
      setTimeout(endQTE, 260);
    } else {
      qteStepTimer = QTE_STEP_DURATION;
      const nextEl = qtePromptsEl.children[qteStepIndex];
      if(nextEl) nextEl.classList.add('active');
    }
  }

  // Acertou o prompt: o Nó solta um pulso de defesa que destrói os
  // inimigos do enxame mais próximos dele naquele instante.
  function triggerCorePulse(){
    corePulses.push({ r: core.r + 10, alpha: 0.7, big: false });
    core.reactPulse = 1;
    SFX.corePulse();
    const alive = qteSwarm.filter(e => e.hp > 0);
    alive.sort((a,b) => Math.hypot(a.x-core.x,a.y-core.y) - Math.hypot(b.x-core.x,b.y-core.y));
    alive.slice(0, qteKillsPerHit).forEach(e=>{
      e.hp = 0;
      score += 10;
      spawnParticles(e.x, e.y, e.color, 14);
    });
    enemies = enemies.filter(e => !(qteSwarm.includes(e) && e.hp <= 0));
  }

  // Fase 'wormhole': em vez do Nó orbitar uma estrela de destino (como na
  // Travessia), ele some ao chegar no fim do caminho — a anomalia "engole"
  // ele. O jogador recupera o controle normal e precisa voar até o mesmo
  // ponto; a tela já está preta nesse momento (fadeToBlack do fim do QTE
  // ainda não desfez), então o sumiço em si não precisa de mais nada.
  function startWormholeChase(){
    wormholePoint = { x: core.x, y: core.y };
    core.hidden = true;
    running = true;
    wormholeChasing = true;
    fadeFromBlack(900);
  }

  function endQTE(){
    qteOverlay.classList.add('hidden');
    // pulso final: limpa quem sobrou do enxame (por causa de erros no QTE)
    const survivors = qteSwarm.filter(e => e.hp > 0);
    survivors.forEach(e=>{
      e.hp = 0;
      score += 10;
      spawnParticles(e.x, e.y, e.color, 14);
    });
    enemies = enemies.filter(e => !(qteSwarm.includes(e) && e.hp <= 0));
    if(survivors.length){
      corePulses.push({ r: core.r + 10, alpha: 0.8, big: true });
      core.reactPulse = 1;
    }
    phaseState = 'cutscene'; // janela curta só pra deixar o pulso/partículas finais tocarem
    setTimeout(()=>{
      fadeToBlack(1100, ()=>{
        phaseState = null;
        qteSwarm = [];
        if(qteFailedAny) applyQTEPenalty();
        if(LEVELS[currentLevelIndex].wormhole){
          startWormholeChase();
        } else {
          completeLevel();
        }
      });
    }, 500);
  }

  // Cutscene final da fase 'graveyard': sem QTE, sem combate — a nave
  // encontrada continua na direção em que o jogador se aproximou dela,
  // se afastando (e acelerando aos poucos) até sumir de tela. A câmera
  // fica parada (o player não se move durante essa janela, já que o
  // update() normal não roda enquanto phaseState !== null). Depois do
  // tempo definido, funde pra preto e completa a fase normalmente.
  function startGraveyardCutscene(){
    phaseState = 'graveyard';
    graveyardCutsceneT = 0;
    signalShip.driftAngle = Math.atan2(signalShip.y-player.y, signalShip.x-player.x);
    signalShip.driftSpeed = 90;
  }

  function updateGraveyardCutscene(dt){
    graveyardCutsceneT += dt;
    signalShip.x += Math.cos(signalShip.driftAngle) * signalShip.driftSpeed * dt;
    signalShip.y += Math.sin(signalShip.driftAngle) * signalShip.driftSpeed * dt;
    signalShip.driftSpeed += 40*dt;
    if(graveyardCutsceneT >= GRAVEYARD_CUTSCENE_DURATION){
      phaseState = null;
      fadeToBlack(1100, completeLevel);
    }
  }

  function updateCutscene(dt){
    updateSwarmAndPulses(dt);
    for(const p of particles){
      p.x += p.vx*dt; p.y += p.vy*dt;
      p.vx *= 0.9; p.vy *= 0.9;
      p.life -= dt;
    }
    particles = particles.filter(p => p.life > 0);
  }

  function applyQTEPenalty(){
    const key = UPGRADES[Math.floor(Math.random()*UPGRADES.length)].key;
    tempUpgradePenalty = { key, forLevelIndex: currentLevelIndex + 1 };
  }

  // ---------- Desenho ----------
  let starClock = 0;
  function drawStars(dt){
    starClock += dt;
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const s of stars){
      const brilho = 0.4 + 0.4 * Math.sin(starClock*1.5 + s.tw);
      ctx.globalAlpha = brilho;
      ctx.fillStyle = '#e6edf3';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI*2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawGrid(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    ctx.strokeStyle = '#16112a';
    ctx.lineWidth = 1;
    const step = 64;
    const startX = Math.floor(camera.x/step)*step;
    const startY = Math.floor(camera.y/step)*step;
    for(let x=startX; x<camera.x+canvas.width+step; x+=step){
      ctx.beginPath(); ctx.moveTo(x,camera.y); ctx.lineTo(x,camera.y+canvas.height); ctx.stroke();
    }
    for(let y=startY; y<camera.y+canvas.height+step; y+=step){
      ctx.beginPath(); ctx.moveTo(camera.x,y); ctx.lineTo(camera.x+canvas.width,y); ctx.stroke();
    }
    // borda do mundo
    ctx.strokeStyle = '#2a3140';
    ctx.lineWidth = 3;
    ctx.strokeRect(0,0,WORLD.w,WORLD.h);
    ctx.restore();
  }

  function drawCore(){
    if(core.hidden) return;
    ctx.save();
    ctx.translate(core.x-camera.x, core.y-camera.y);
    ctx.rotate(core.rotation);

    if(ASSETS.core){
      const size = core.r*2.4;
      ctx.drawImage(ASSETS.core, -size/2, -size/2, size, size);
    } else {
      // placeholder: estação hexagonal (troque por sprite quando tiver a arte)
      const pulse = 0.7 + 0.3*Math.sin(starClock*1.2);
      const flash = core.hitFlash > 0;

      // anel de "escudo" pulsante
      ctx.beginPath();
      ctx.arc(0, 0, core.r + 10, 0, Math.PI*2);
      ctx.strokeStyle = flash ? '#ffffff' : `rgba(79,209,197,${0.25*pulse})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      if(core.reactPulse > 0){
        ctx.beginPath();
        ctx.arc(0, 0, core.r + 10 + (1-core.reactPulse)*30, 0, Math.PI*2);
        ctx.strokeStyle = `rgba(79,209,197,${core.reactPulse*0.6})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // pulsos de defesa do QTE: um anel que se expande e some, disparado
      // a cada acerto no QTE de fim de fase
      for(const pl of corePulses){
        ctx.beginPath();
        ctx.arc(0, 0, pl.r, 0, Math.PI*2);
        ctx.strokeStyle = `rgba(79,209,197,${pl.alpha})`;
        ctx.lineWidth = pl.big ? 4 : 2.5;
        ctx.stroke();
      }

      // corpo hexagonal
      ctx.beginPath();
      for(let i=0;i<6;i++){
        const a = (Math.PI/3)*i - Math.PI/2;
        const px = Math.cos(a)*core.r, py = Math.sin(a)*core.r;
        if(i===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
      }
      ctx.closePath();
      ctx.fillStyle = flash ? '#ffffff' : '#151a2e';
      ctx.fill();
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--player').trim();
      ctx.lineWidth = 3;
      ctx.stroke();

      // núcleo interno pulsante
      ctx.beginPath();
      ctx.arc(0, 0, core.r*0.35, 0, Math.PI*2);
      ctx.fillStyle = `rgba(79,209,197,${0.6+0.3*pulse})`;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCompanion(){
    if(!companion) return;
    const angle = companion.angleOffset + Math.PI/2;
    ctx.save();
    ctx.translate(companion.x-camera.x, companion.y-camera.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#3a5a56';
    ctx.strokeStyle = '#7de8d8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0,-8); ctx.lineTo(6,6); ctx.lineTo(0,3); ctx.lineTo(-6,6);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawPlayer(){
    const worldMouseX = mouse.x + camera.x;
    const worldMouseY = mouse.y + camera.y;
    const aimAngle = Math.atan2(worldMouseY-player.y, worldMouseX-player.x);

    const hullForGlow = HULL_SKINS.find(h => h.key === progress.equippedHull) || HULL_SKINS[0];
    drawGlow(player.x-camera.x, player.y-camera.y, player.r*4.5, hullForGlow.color, 0.4);

    ctx.save();
    ctx.translate(player.x-camera.x, player.y-camera.y);
    ctx.rotate((shipAimVis ?? aimAngle) + Math.PI/2 + shipBank); // nave aponta "pra cima" por padrão, então corrige o offset
    if(player.invuln > 0 && Math.floor(player.invuln*20)%2===0){
      ctx.globalAlpha = 0.3;
    }
    if(player.shieldReady){ // anel do Escudo do Vazio
      ctx.save(); ctx.strokeStyle = `rgba(143,208,255,${0.45 + 0.2*Math.sin(performance.now()/180)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, player.r*2.2, 0, Math.PI*2); ctx.stroke(); ctx.restore();
    }

    const hull = HULL_SKINS.find(h => h.key === progress.equippedHull) || HULL_SKINS[0];

    if(hull.sprite || ASSETS.player){
      const size = player.r*2.6;
      ctx.drawImage(hull.sprite || ASSETS.player, -size/2, -size/2, size, size);
    } else {
      // placeholder: nave em formato de triângulo (troque por sprite quando tiver a arte)
      const r = player.r;
      ctx.beginPath();
      ctx.moveTo(0, -r*1.3);
      ctx.lineTo(r*0.9, r*0.9);
      ctx.lineTo(0, r*0.4);
      ctx.lineTo(-r*0.9, r*0.9);
      ctx.closePath();
      ctx.fillStyle = hull.color;
      ctx.fill();
      ctx.strokeStyle = '#090714';
      ctx.lineWidth = 2;
      ctx.stroke();

      // mounts das armas equipadas — inclusive as puramente cosméticas
      for(const wKey of progress.weapons){
        const weapon = WEAPONS.find(w => w.key === wKey);
        if(!weapon) continue;
        if(progress.disabledWeapons.includes(wKey)) continue;
        const skinSet = WEAPON_SKIN_SETS[wKey];
        const equippedSkinKey = progress.equippedWeaponSkins[wKey] || 'padrao';
        const skin = skinSet ? (skinSet.find(s => s.key === equippedSkinKey) || skinSet[0]) : null;
        const wcol = skin ? skin.color : resolveWeaponColor(weapon.color);
        ctx.fillStyle = wcol;
        if(weapon.mount === 'sides'){
          for(const side of [-1, 1]){
            ctx.beginPath();
            ctx.arc(r*0.75*side, r*0.5, 3, 0, Math.PI*2);
            ctx.fill();
          }
        } else if(weapon.mount === 'front-big'){
          ctx.beginPath();
          ctx.arc(0, -r*1.15, 4.5, 0, Math.PI*2);
          ctx.fill();
        } else if(weapon.mount === 'top'){
          ctx.beginPath();
          ctx.arc(0, -r*0.3, 3, 0, Math.PI*2);
          ctx.fill();
        } else if(weapon.mount === 'top-small'){
          ctx.beginPath();
          ctx.moveTo(0, -r*1.3); ctx.lineTo(0, -r*1.8);
          ctx.strokeStyle = wcol; ctx.lineWidth = 1.5; ctx.stroke();
        } else if(weapon.mount === 'back'){
          ctx.beginPath();
          ctx.arc(0, r*0.7, 3.5, 0, Math.PI*2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function drawTriangle(x,y,r,color){
    ctx.save();
    ctx.translate(x,y);
    ctx.beginPath();
    ctx.moveTo(0,-r);
    ctx.lineTo(r*0.87, r*0.6);
    ctx.lineTo(-r*0.87, r*0.6);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  function drawDiamond(x,y,r,color){
    ctx.save();
    ctx.translate(x,y);
    ctx.beginPath();
    ctx.moveTo(0,-r); ctx.lineTo(r,0); ctx.lineTo(0,r); ctx.lineTo(-r,0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  function drawSquare(x,y,r,color){
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(Math.PI/8);
    ctx.fillStyle = color;
    ctx.fillRect(-r,-r,r*2,r*2);
    ctx.restore();
  }
  // "espinho" de 4 pontas — usado pelo zigzag, pra reforçar a sensação de
  // algo afiado/imprevisível (combina com o movimento em ziguezague)
  function drawSpike(x,y,r,color){
    ctx.save();
    ctx.translate(x,y);
    ctx.beginPath();
    for(let i=0;i<8;i++){
      const ang = (i/8)*Math.PI*2;
      const rr = i%2===0 ? r : r*0.4;
      const px = Math.cos(ang)*rr, py = Math.sin(ang)*rr;
      i===0 ? ctx.moveTo(px,py) : ctx.lineTo(px,py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  // hexágono vazado — usado pelo sentinela, lembra uma mira/torreta parada
  function drawHex(x,y,r,color){
    ctx.save();
    ctx.translate(x,y);
    ctx.beginPath();
    for(let i=0;i<6;i++){
      const ang = (i/6)*Math.PI*2 - Math.PI/2;
      const px = Math.cos(ang)*r, py = Math.sin(ang)*r;
      i===0 ? ctx.moveTo(px,py) : ctx.lineTo(px,py);
    }
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0,0,r*0.3,0,Math.PI*2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawEnemies(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const e of enemies){
      drawGlow(e.x, e.y, e.r*2.2, e.color, 0.35);
      const sprite = ASSETS[e.type];
      if(sprite){
        const size = e.r*2.4;
        ctx.save();
        ctx.translate(e.x, e.y);
        if(e.hitFlash > 0){ ctx.globalAlpha = 0.6; } // dá um leve "flash" mesmo com sprite
        ctx.drawImage(sprite, -size/2, -size/2, size, size);
        ctx.restore();
        continue;
      }
      // placeholder geométrico (troque por sprite quando tiver a arte)
      const color = e.hitFlash > 0 ? '#ffffff' : e.color;
      if(e.type === 'chaser') drawTriangle(e.x, e.y, e.r, color);
      else if(e.type === 'orbiter') drawDiamond(e.x, e.y, e.r, color);
      else if(e.type === 'hunt'){
        drawSquare(e.x, e.y, e.r, color);
        const pulse = 0.5 + 0.5*Math.sin(performance.now()/220);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 6 + pulse*3, 0, Math.PI*2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.5 + pulse*0.3;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      else if(e.type === 'zigzag') drawSpike(e.x, e.y, e.r, color);
      else if(e.type === 'sentinel') drawHex(e.x, e.y, e.r, color);
      else if(e.type === 'splitter'){
        drawTriangle(e.x, e.y, e.r, color);
        // anel fino pulsante avisando que ele racha ao morrer
        const pulse = 0.5 + 0.5*Math.sin(performance.now()/160);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 4, 0, Math.PI*2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.35 + pulse*0.25;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      else drawSquare(e.x, e.y, e.r, color);
    }
    ctx.restore();
  }

  // Halo de brilho aditivo, reutilizado em balas/inimigos/jogador — soma
  // luz em vez de só pintar por cima, dá aquele efeito de "acender" no
  // fundo escuro sem precisar de sprite nenhum.
  function drawGlow(x, y, radius, color, intensity){
    if(!settings.visualEffects) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = intensity ?? 0.5;
    const grad = ctx.createRadialGradient(x,y,0,x,y,radius);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x,y,radius,0,Math.PI*2);
    ctx.fill();
    ctx.restore();
  }

  function drawBullets(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const b of bullets){
      const col = b.enemyBullet ? '#ffb84f' : (b.color || '#e6edf3');
      drawGlow(b.x, b.y, b.enemyBullet ? 14*ENEMY_SCALE : 14, col, 0.55);
      if(!b.enemyBullet && b.sprite){
        const a = Math.atan2(b.vy, b.vx);
        const size = 16;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(a);
        ctx.drawImage(b.sprite, -size/2, -size/2, size, size);
        ctx.restore();
        continue;
      }
      if(!b.enemyBullet && b.shape === 'beam'){
        const a = Math.atan2(b.vy, b.vx);
        const len = 16;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(b.x - Math.cos(a)*len, b.y - Math.sin(a)*len);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(b.x,b.y,b.enemyBullet ? 4*ENEMY_SCALE : 4,0,Math.PI*2);
      ctx.fill();
      if(settings.highContrast && b.enemyBullet){ ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawParticles(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    ctx.globalCompositeOperation = 'lighter';
    for(const p of particles){
      ctx.globalAlpha = Math.max(0, p.life/0.6);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x-2, p.y-2, 4, 4);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawMinimap(){
    mctx.clearRect(0,0,110,110);
    mctx.fillStyle = 'rgba(255,255,255,0.02)';
    mctx.fillRect(0,0,110,110);
    const scale = 100/WORLD.w;
    // borda do mundo
    mctx.strokeStyle = '#2a3140';
    mctx.strokeRect(5,5,WORLD.w*scale, WORLD.h*scale);
    // núcleo (o que estamos defendendo)
    mctx.strokeStyle = '#4fd1c5';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(5+core.x*scale-4, 5+core.y*scale-4, 8, 8);
    const lvPlanet = LEVELS[currentLevelIndex].planet; // o planeta aparece no radar, como o sinal do Nó
    if(lvPlanet){ mctx.fillStyle = lvPlanet.look ? '#8a9ad6' : '#6fffd3'; mctx.beginPath(); mctx.arc(5+lvPlanet.x*scale, 5+lvPlanet.y*scale, 4, 0, Math.PI*2); mctx.fill(); }
    // inimigos
    for(const e of enemies){
      mctx.fillStyle = e.color;
      mctx.fillRect(5+e.x*scale-1.5, 5+e.y*scale-1.5, 3, 3);
    }
    // jogador
    mctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--player').trim();
    mctx.beginPath();
    mctx.arc(5+player.x*scale, 5+player.y*scale, 3, 0, Math.PI*2);
    mctx.fill();
    // viewport
    mctx.strokeStyle = 'rgba(255,255,255,0.3)';
    mctx.strokeRect(5+camera.x*scale, 5+camera.y*scale, canvas.width*scale, canvas.height*scale);
  }

  // Bússola da Caçada: sempre aponta pra direção do alvo a partir do
  // centro da tela, já que ele foge e some da vista com frequência.
  function drawHuntCompass(){
    if(!huntTargetEnemy) return;
    const angle = Math.atan2(huntTargetEnemy.y-player.y, huntTargetEnemy.x-player.x);
    const cx = canvas.width/2, cy = canvas.height/2;
    const radius = Math.min(canvas.width, canvas.height)*0.42;
    ctx.save();
    ctx.translate(cx + Math.cos(angle)*radius, cy + Math.sin(angle)*radius);
    ctx.rotate(angle);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--enemy-hunt').trim();
    ctx.beginPath();
    ctx.moveTo(11,0); ctx.lineTo(-8,-7); ctx.lineTo(-8,7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Desenha a parede de perigo da Fuga (linha vertical avançando pelo
  // mundo) e os recursos opcionais espalhados no caminho.
  function drawEscape(){
    const level = LEVELS[currentLevelIndex];
    drawDecorativeWrecks();

    for(const o of escapeObstacles){
      const pulse = 0.6 + 0.4*Math.sin(performance.now()/260 + o.x);
      ctx.save();
      ctx.translate(o.x-camera.x, o.y-camera.y);
      ctx.rotate(o.rot);
      ctx.fillStyle = '#3a1414';
      ctx.strokeStyle = `rgba(255,93,93,${0.7+0.3*pulse})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      const spikes = 7;
      for(let i=0;i<spikes;i++){
        const a = (i/spikes)*Math.PI*2;
        const rr = o.r * (i%2===0 ? 1 : 0.65);
        const px = Math.cos(a)*rr, py = Math.sin(a)*rr;
        i===0 ? ctx.moveTo(px,py) : ctx.lineTo(px,py);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    const wallX = escapeWallX(level) - camera.x;
    const pulse = 0.6 + 0.4*Math.sin(performance.now()/200);
    const grad = ctx.createLinearGradient(wallX-90,0,wallX,0);
    grad.addColorStop(0, 'rgba(255,93,93,0)');
    grad.addColorStop(1, `rgba(255,93,93,${0.5*pulse})`);
    ctx.fillStyle = grad;
    ctx.fillRect(wallX-90, 0, 90, canvas.height);
    ctx.strokeStyle = `rgba(255,93,93,${0.7+0.3*pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(wallX,0); ctx.lineTo(wallX,canvas.height); ctx.stroke();

    for(const r of escapeResources){
      if(r.collected) continue;
      const bob = Math.sin(performance.now()/300 + r.x)*3;
      ctx.beginPath();
      ctx.arc(r.x-camera.x, r.y-camera.y+bob, 7, 0, Math.PI*2);
      ctx.fillStyle = '#4fd1c5';
      ctx.fill();
    }
  }

  // Anomalia da fase 'wormhole': puramente visual, não é um hazard de
  // verdade (por isso o Nó não desvia dela como desvia de buraco negro/
  // pulsar) — fica no último ponto do caminho da escolta, sempre visível.
  function drawWormholeAnomaly(){
    const level = LEVELS[currentLevelIndex];
    const p = level.path[level.path.length-1];
    const x = p.x-camera.x, y = p.y-camera.y;
    const t = performance.now()/1000;
    ctx.save();
    ctx.translate(x, y);
    for(let i=0;i<3;i++){
      const r = 40 + i*22 + Math.sin(t*1.4+i)*6;
      ctx.rotate(t*0.3*(i%2===0?1:-1));
      ctx.beginPath();
      ctx.arc(0,0,r,0,Math.PI*1.5);
      ctx.strokeStyle = `rgba(178,107,255,${0.55-i*0.12})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  function render(dt){
    const baseCamX = camera.x, baseCamY = camera.y;
    camera.x += shakeOffsetX; camera.y += shakeOffsetY;

    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawStars(dt);
    if(settings.showGrid) drawGrid();
    drawHazards();
    drawParticles();
    drawCore();
    if(LEVELS[currentLevelIndex].wormhole) drawWormholeAnomaly();
    drawLevelPlanet();
    drawLoreFragments();
    drawExploration();
    if(!LEVELS[currentLevelIndex].exploration) drawAsteroids();
    drawDebris();
    drawEnemies();
    drawCompanion();
    drawPlayer();
    drawBullets();
    if(LEVELS[currentLevelIndex].hunt) drawHuntCompass();
    if(LEVELS[currentLevelIndex].escape) drawEscape();
    drawMinimap();

    camera.x = baseCamX; camera.y = baseCamY;
  }

  function drawDecorativeWrecks(){
    for(const w of decorativeWrecks){
      ctx.save();
      ctx.translate(w.x-camera.x, w.y-camera.y);
      ctx.rotate(w.rot);
      ctx.scale(w.scale, w.scale);
      ctx.fillStyle = '#2b2e38';
      ctx.strokeStyle = '#454a58';
      ctx.lineWidth = 1.2;
      const drawHalf = (offset) => {
        ctx.beginPath();
        ctx.moveTo(20+offset,0); ctx.lineTo(-4+offset,-9); ctx.lineTo(-20+offset,-6);
        ctx.lineTo(-20+offset,6); ctx.lineTo(-4+offset,9);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      };
      if(w.broken){
        drawHalf(-w.gap/2);
        ctx.save(); ctx.translate(w.gap, 4); drawHalf(w.gap/2); ctx.restore();
      } else {
        drawHalf(0);
      }
      ctx.restore();
    }
  }

  // Desenha os fragmentos de lore em QUALQUER fase (ao contrário de
  // drawExploration, que só desenha o resto do cenário de exploração se a
  // fase tiver exploration:true).
  function drawLoreFragments(){
    for(const f of loreFragments){
      if(f.collected) continue;
      const pulse = 0.6 + 0.4*Math.sin(performance.now()/220 + f.x);
      ctx.save();
      ctx.translate(f.x-camera.x, f.y-camera.y);
      ctx.rotate(performance.now()/900);
      ctx.fillStyle = `rgba(255,184,79,${pulse})`;
      ctx.strokeStyle = `rgba(255,230,180,${pulse})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -f.r); ctx.lineTo(f.r, 0); ctx.lineTo(0, f.r); ctx.lineTo(-f.r, 0);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawAsteroids(){
    for(const a of asteroids){
      ctx.save();
      ctx.translate(a.x-camera.x, a.y-camera.y);
      ctx.rotate(a.rot);
      ctx.fillStyle = '#5a5f6b';
      ctx.strokeStyle = '#8a8f9b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const spikes = 7;
      for(let i=0;i<spikes;i++){
        const ang = (i/spikes)*Math.PI*2;
        const rr = a.r * (0.75 + 0.25*Math.sin(i*2.1));
        const px = Math.cos(ang)*rr, py = Math.sin(ang)*rr;
        i===0 ? ctx.moveTo(px,py) : ctx.lineTo(px,py);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawDebris(){
    const w = debrisWarn, vw = canvas.width, vh = canvas.height;
    if(w){ // aviso: faixa pulsando na pista + "!" no ponto de entrada
      const horizontal = w.dir < 2;
      ctx.save();
      ctx.fillStyle = `rgba(255,120,60,${0.12 + 0.10*Math.sin(performance.now()/70)})`;
      ctx.strokeStyle = 'rgba(255,150,80,0.7)'; ctx.lineWidth = 2;
      if(horizontal){
        const y = w.lane - camera.y;
        ctx.fillRect(0, y-60, vw, 120);
        ctx.beginPath(); ctx.moveTo(0, y-60); ctx.lineTo(vw, y-60); ctx.moveTo(0, y+60); ctx.lineTo(vw, y+60); ctx.stroke();
      } else {
        const x = w.lane - camera.x;
        ctx.fillRect(x-60, 0, 120, vh);
        ctx.beginPath(); ctx.moveTo(x-60, 0); ctx.lineTo(x-60, vh); ctx.moveTo(x+60, 0); ctx.lineTo(x+60, vh); ctx.stroke();
      }
      if(Math.floor(performance.now()/110) % 2 === 0){
        const cl = (v, max) => Math.max(30, Math.min(max-30, v));
        const ex = w.dir === 0 ? 40 : (w.dir === 1 ? vw-40 : cl(w.lane - camera.x, vw));
        const ey = w.dir === 2 ? 40 : (w.dir === 3 ? vh-40 : cl(w.lane - camera.y, vh));
        ctx.fillStyle = '#ff9a5a'; ctx.font = 'bold 36px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('!', ex, ey);
      }
      ctx.restore();
    }
    for(const d of debris){
      const sx = d.x - camera.x, sy = d.y - camera.y;
      if(sx < -100 || sx > vw+100 || sy < -100 || sy > vh+100) continue;
      ctx.save();
      ctx.translate(sx, sy);
      const ang = Math.atan2(d.vy, d.vx);
      ctx.strokeStyle = 'rgba(255,170,110,0.25)'; ctx.lineWidth = d.r*0.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-Math.cos(ang)*d.r*3, -Math.sin(ang)*d.r*3); ctx.stroke(); // rastro
      ctx.rotate(d.rot);
      ctx.fillStyle = '#6b5148'; ctx.strokeStyle = '#d49a6a'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for(let i=0;i<7;i++){
        const a2 = (i/7)*Math.PI*2, rr = d.r * (0.75 + 0.25*Math.sin(i*2.1));
        i === 0 ? ctx.moveTo(Math.cos(a2)*rr, Math.sin(a2)*rr) : ctx.lineTo(Math.cos(a2)*rr, Math.sin(a2)*rr);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawExploration(){
    if(!LEVELS[currentLevelIndex].exploration) return;

    drawDecorativeWrecks();

    drawAsteroids();

    for(const r of explorationResources){
      if(r.collected) continue;
      const pulse = 0.7 + 0.3*Math.sin(performance.now()/300 + r.x);
      ctx.save();
      ctx.translate(r.x-camera.x, r.y-camera.y);
      ctx.fillStyle = `rgba(79,209,197,${pulse})`;
      ctx.beginPath();
      ctx.arc(0,0, r.r, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    }

    if(weaponPickup && !weaponPickup.collected){
      const pulse = 0.65 + 0.35*Math.sin(performance.now()/180);
      ctx.save();
      ctx.translate(weaponPickup.x-camera.x, weaponPickup.y-camera.y);
      ctx.rotate(performance.now()/700);
      ctx.strokeStyle = `rgba(255,230,180,${pulse})`;
      ctx.fillStyle = `rgba(255,230,180,${pulse*0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for(let i=0;i<6;i++){
        const ang = (i/6)*Math.PI*2;
        const px = Math.cos(ang)*weaponPickup.r, py = Math.sin(ang)*weaponPickup.r;
        i===0 ? ctx.moveTo(px,py) : ctx.lineTo(px,py);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    if(signalShip){
      const dShip = Math.hypot(player.x-signalShip.x, player.y-signalShip.y);
      const inHint = dShip < signalShip.hintRadius;
      const pulse = 0.5 + 0.5*Math.sin(performance.now()/260);
      const glow = signalShip.activated ? 1 : (inHint ? 0.6+0.4*pulse : 0.35);
      ctx.save();
      ctx.translate(signalShip.x-camera.x, signalShip.y-camera.y);
      ctx.rotate(signalShip.driftAngle || 0);
      ctx.fillStyle = `rgba(90,110,140,${0.5+0.3*glow})`;
      ctx.strokeStyle = `rgba(180,220,255,${glow})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(18,0); ctx.lineTo(-14,-11); ctx.lineTo(-8,0); ctx.lineTo(-14,11);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      if(glow > 0.5){
        ctx.beginPath();
        ctx.arc(0,0, signalShip.activated ? 26 : 22, 0, Math.PI*2);
        ctx.strokeStyle = `rgba(180,220,255,${(glow-0.5)*0.8})`;
        ctx.stroke();
      }
      ctx.restore();
    }

    if(exitActive && exitPoint){
      const pulse = 0.5 + 0.5*Math.sin(performance.now()/250);
      ctx.save();
      ctx.translate(exitPoint.x-camera.x, exitPoint.y-camera.y);
      ctx.strokeStyle = `rgba(79,209,197,${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0,0, 60, 0, Math.PI*2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(79,209,197,0.15)';
      ctx.beginPath();
      ctx.arc(0,0, 60, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
  }

  function loop(now){
    const dt = Math.min(0.05, (now-lastTime)/1000);
    lastTime = now;
    touchUpdate();

    if(gameMode === 'planet'){
      if(!planetPaused) updatePlanetTest(dt);
      renderPlanetTest();
      requestAnimationFrame(loop);
      return;
    }
    if(gameMode === 'credits'){
      planetCam.x += 60*dt;
      renderCreditsBg();
      requestAnimationFrame(loop);
      return;
    }
    if(gameMode === 'approach'){
      updateApproachTest(dt);
      renderApproachTest();
      requestAnimationFrame(loop);
      return;
    }

    updateAutoQuality(dt);
    updateShake(dt);
    updateFpsDisplay(dt);
    // Enquanto phaseState não é null (QTE ou cutscene de fim de fase), o
    // update() normal não roda — é assim que o input do jogador fica
    // travado durante a cutscene automática, sem precisar de mais flags
    // espalhadas pelo update().
    if(planetLvl.phase === 'prompt'){
      // jogo parado enquanto a escolha de descer está aberta
    } else if(planetLvl.phase === 'descend'){
      updateLevelDescent(dt);
    } else if(phaseState === 'qte'){
      updateQTETimer(dt);
    } else if(phaseState === 'graveyard'){
      updateGraveyardCutscene(dt);
    } else if(phaseState === 'cutscene'){
      updateCutscene(dt);
    } else {
      update(dt);
      checkWaveClear();
      if(running && LEVELS[currentLevelIndex].duration) updateTimerPhase(dt);
      if(running && LEVELS[currentLevelIndex].killTarget) updateKillTargetPhase(dt);
      if(running && LEVELS[currentLevelIndex].hunt) updateHuntPhase(dt);
      if(running && LEVELS[currentLevelIndex].escape) updateEscapePhase(dt);
      if(running && LEVELS[currentLevelIndex].planetLevel) updatePlanetLevel(dt);
    }
    renderWithDescent(dt);
    requestAnimationFrame(loop);
  }

  // ---------- Início / fim de jogo / fases ----------
  function applyUpgrades(){
    const u = { ...progress.upgrades };
    // penalidade temporária do QTE: vale só pra próxima fase, some sozinha depois
    if(tempUpgradePenalty && tempUpgradePenalty.forLevelIndex === currentLevelIndex){
      u[tempUpgradePenalty.key] = Math.max(0, (u[tempUpgradePenalty.key] || 0) - 1);
    }
    player.maxHp = 5 + (u.hp || 0);
    player.speed = 260 * (1 + 0.08*(u.speed || 0));
    recalcDiff(); player.shootInterval = 0.32 * (1 - 0.08*(u.firerate || 0)) * DK.fire;
    // novas melhorias (só valem se a melhoria estiver liberada pelo planeta)
    const on = k => { const d = UPGRADES.find(x => x.key === k); return d && upgradeUnlocked(d) ? (u[k] || 0) : 0; };
    const sl = on('shield'); player.shieldInterval = sl ? 20 - 2*sl : 0; player.shieldReady = sl > 0; player.shieldT = 0;
    const rl = on('regen'); player.regenInterval = rl ? 37 - 7*rl : 0; player.regenT = 0;
  }

  // Faixa de armas equipadas no HUD de combate — um ícone por arma que o
  // jogador tem equipada nessa run, usando a cor/inicial de cada uma
  // (não há sprite própria por arma ainda, só a cor definida em WEAPONS).
  // Armas cosméticas (cosmetic:true) não entram aqui, só as que atiram.
  function renderWeaponLoadoutHud(){
    const strip = document.getElementById('weapon-loadout-hud');
    strip.innerHTML = '';
    for(const key of progress.weapons){
      const w = WEAPONS.find(w => w.key === key);
      if(!w || w.cosmetic) continue;
      const active = !progress.disabledWeapons.includes(key);
      const chip = document.createElement('div');
      chip.className = 'weapon-chip' + (active ? '' : ' off');
      chip.title = w.name + (active ? '' : ' (desativada)');
      const color = w.color && w.color.startsWith('--') ? `var(${w.color})` : (w.color || 'var(--player)');
      chip.style.setProperty('--chip-color', color);
      chip.textContent = w.key.slice(0, 2).toUpperCase();
      strip.appendChild(chip);
    }
  }

  // ---------- Introdução narrativa (texto digitado, com som e espaço pra imagem) ----------
  // Qualquer fase pode definir level.intro = [{ text, image? }, ...] pra
  // rodar essas telas antes de começar. Chame requestStartLevel() em vez
  // de startLevel() direto nos pontos que iniciam uma fase.
  const storyIntroEl = document.getElementById('story-intro');
  const storyIntroTextEl = document.getElementById('story-intro-text');
  const storyIntroImageEl = document.getElementById('story-intro-image');
  const storyIntroImgEl = document.getElementById('story-intro-img');
  let introPages = [];
  let introPageIndex = 0;
  let introCharIndex = 0;
  let introTypingTimer = null;
  let introOnDone = null;

  const TUTORIAL_STEPS = [
    'W A S D para mover a nave.',
    'mire com o mouse. segure o botão esquerdo pra atirar.',
  ];
  function showTutorial(onDone){
    const screen = document.getElementById('tutorial-screen');
    const textEl = document.getElementById('tutorial-text');
    const hintEl = document.getElementById('tutorial-hint');
    const choiceEl = document.getElementById('tutorial-choice');
    let step = 0;
    screen.classList.remove('hidden');
    choiceEl.classList.add('hidden');
    hintEl.classList.remove('hidden');
    textEl.textContent = TUTORIAL_STEPS[0];

    function onKey(e){ if(e.key !== 'Escape') advance(); }
    function advance(){
      step++;
      if(step < TUTORIAL_STEPS.length){
        textEl.textContent = TUTORIAL_STEPS[step];
      } else {
        textEl.textContent = 'como você prefere disparar?';
        hintEl.classList.add('hidden');
        choiceEl.classList.remove('hidden');
        screen.removeEventListener('click', advance);
        window.removeEventListener('keydown', onKey);
      }
    }
    screen.addEventListener('click', advance);
    window.addEventListener('keydown', onKey);

    function finish(manual){
      settings.manualFire = manual;
      document.getElementById('settings-manualfire-toggle').checked = manual;
      saveSettings();
      screen.classList.add('hidden');
      onDone();
    }
    document.getElementById('tutorial-manual').onclick = () => finish(true);
    document.getElementById('tutorial-auto').onclick = () => finish(false);
  }

  function requestStartLevel(levelIndex){
    applyAto3Path();
    stopMenuMusic();
    const level = LEVELS[levelIndex];
    const proceed = () => {
      const afterIntro = () => {
        if(levelIndex === 0) showTutorial(() => startLevel(levelIndex));
        else startLevel(levelIndex);
      };
      if(level.intro && level.intro.length){
        playStoryIntro(level.intro, afterIntro);
      } else {
        afterIntro();
      }
    };
    if(level.actTitle){
      showActTitle(level.actTitle, proceed);
    } else {
      proceed();
    }
  }

  // Tela curta que marca a virada entre partes da campanha (ex: "ATO II").
  // Some sozinha depois de um tempo, ou antes se o jogador tocar/apertar algo.
  function showActTitle(actTitle, onDone){
    const screen = document.getElementById('act-title-screen');
    document.getElementById('act-title-roman').textContent = actTitle.roman;
    document.getElementById('act-title-sub').textContent = actTitle.sub;
    screen.classList.remove('hidden');
    requestAnimationFrame(()=> screen.classList.add('visible'));
    let done = false;
    const finish = () => {
      if(done) return;
      done = true;
      screen.removeEventListener('click', finish);
      window.removeEventListener('keydown', finish);
      screen.classList.remove('visible');
      setTimeout(()=>{ screen.classList.add('hidden'); onDone(); }, 500);
    };
    screen.addEventListener('click', finish);
    window.addEventListener('keydown', finish);
    setTimeout(finish, 2600);
  }

  function playStoryIntro(pages, onDone){
    if(!pages || !pages.length){ if(onDone) onDone(); return; } // sem páginas: segue direto (antes a tela abria vazia e travava)
    SFX.unlock();
    introPages = pages;
    introPageIndex = 0;
    introOnDone = onDone;
    storyIntroEl.classList.remove('hidden');
    showIntroPage();
  }

  function showIntroPage(){
    const page = introPages[introPageIndex];
    introCharIndex = 0;
    storyIntroTextEl.textContent = '';
    if(page.image){
      storyIntroImgEl.src = page.image;
      storyIntroImageEl.classList.remove('hidden');
    } else {
      storyIntroImageEl.classList.add('hidden');
    }
    clearInterval(introTypingTimer);
    // apresentação: fala (começa com "—") e narração têm estilos diferentes; o ritmo faz pausas na pontuação;
    // a dica de continuar só aparece quando a página termina de ser escrita
    storyIntroTextEl.className = /^\s*[—–-]\s/.test(page.text) ? 'voice' : 'narr';
    storyIntroEl.classList.remove('page-done');
    const spd = [1.6, 1, 0.5, 0][settings.textSpeed ?? 1];
    if(spd === 0){ introCharIndex = page.text.length; storyIntroTextEl.textContent = page.text; storyIntroEl.classList.add('page-done'); return; }
    const tick = () => {
      introCharIndex++;
      const ch = page.text[introCharIndex-1];
      storyIntroTextEl.textContent = page.text.slice(0, introCharIndex);
      if(ch && ch !== ' ' && introCharIndex % 2 === 0) SFX.typeTick();
      if(introCharIndex >= page.text.length){ storyIntroEl.classList.add('page-done'); return; }
      introTypingTimer = setTimeout(tick, spd*(28 + (/[.!?…]/.test(ch) ? 260 : /[,;:—]/.test(ch) ? 120 : 0)));
    };
    introTypingTimer = setTimeout(tick, 28*spd);
  }

  // Toque/tecla: se ainda está digitando, completa a página na hora;
  // senão avança pra próxima página ou encerra a introdução.
  function advanceIntro(){
    const page = introPages[introPageIndex];
    if(introCharIndex < page.text.length){
      clearInterval(introTypingTimer);
      introCharIndex = page.text.length;
      storyIntroTextEl.textContent = page.text;
      storyIntroEl.classList.add('page-done');
      return;
    }
    introPageIndex++;
    if(introPageIndex >= introPages.length){
      storyIntroEl.classList.add('hidden');
      const cb = introOnDone;
      introOnDone = null;
      if(cb) cb();
    } else {
      showIntroPage();
    }
  }
  storyIntroEl.addEventListener('pointerdown', advanceIntro);
  window.addEventListener('keydown', (e)=>{
    if(!storyIntroEl.classList.contains('hidden')) advanceIntro();
  });

  // ---------- Modo Planeta: protótipo "Descida" (Etapa 1) ----------
  // Só prova duas coisas por enquanto: a câmera lateral funciona, e a nave
  // voa com aceleração/inércia/limite de velocidade. Sem inimigo, sem
  // parallax, sem transição — isso vem nas próximas etapas, sobre essa
  // mesma base.
  // ---------- Aproximação do planeta (espaço, antes da transição) ----------
  let approachPlanet = null;
  let planetTransitioning = false, planetTransitionT = 0, planetTransitionDone = false;
  let transitionParticles = [];

  // Contexto de abertura — toca assim que a cena começa, nave parada,
  // reaproveitando o mesmo sistema de texto digitado já usado nas fases
  // reais. Estabelece que acabamos de atravessar o buraco de minhoca com
  // o Nó ao lado, e que o planeta é a primeira coisa sólida que se vê.
  const WORMHOLE_ARRIVAL_INTRO = [
    { text: 'o buraco de minhoca se fechou atrás de nós. nenhum sinal de perseguição — por enquanto.' },
    { text: 'o Nó continua inteiro, intacto ao seu lado. nenhuma dessas estrelas bate com nenhuma carta que tínhamos.' },
    { text: 'à frente, a primeira coisa sólida desde a travessia: um planeta.' },
  ];
  let approachFrozen = false;  // true enquanto o texto de abertura roda
  let planetPromptOpen = false; // true enquanto a escolha "descer?" está na tela

  // ---------- Fase com planeta (Ato II): busca pelo Nó + descida opcional ----------
  // Fase normal (mapa grande, inimigos esparsos). O planeta é um marco no mapa:
  // ao avistar, dispara uma mensagem; ao chegar perto, oferece descer. Descer
  // roda a cena do planeta (já pronta) e, ao derrotar o chefe, a fase termina.
  let planetFromLevel = false; // true quando a cena do planeta foi aberta por uma fase (e não pelo botão de teste)
  let planetLvl = { active: false, phase: 'play', t: 0, done: false, spotted: false, asked: false, explored: false, spawnCd: 4 };
  // phase: 'play' (jogando) | 'prompt' (escolha aberta, jogo parado) | 'descend' (animação de descida)

  function startPlanetLevel(level){
    planetLvl = { active: true, phase: 'play', t: 0, done: false, spotted: false, asked: false, explored: false, spawnCd: 4 };
    wave = 2; // só pra velocidade dos inimigos (spawnEnemy escala por onda)
    player.x = level.start.x; player.y = level.start.y; player.vx = 0; player.vy = 0;
    camera.x = player.x - canvas.width/2; camera.y = player.y - canvas.height/2;
  }

  function updatePlanetLevel(dt){
    const pl = LEVELS[currentLevelIndex].planet;
    // inimigos esparsos enquanto procura (limite de simultâneos pra não sufocar o mapa)
    planetLvl.spawnCd -= dt;
    if(planetLvl.spawnCd <= 0 && enemies.length < 7){
      const roll = Math.random();
      let type = 'chaser';
      if(roll > 0.55) type = 'zigzag';
      if(roll > 0.75) type = 'orbiter';
      if(roll > 0.90) type = 'sentinel';
      enemies.push(spawnEnemy(type));
      planetLvl.spawnCd = 2.6 + Math.random()*1.6;
    }
    // avistou o planeta? (entrou na tela) — mensagem "da gente falando"
    if(!planetLvl.spotted){
      const sx = pl.x - camera.x, sy = pl.y - camera.y;
      if(sx > -pl.r && sx < canvas.width + pl.r && sy > -pl.r && sy < canvas.height + pl.r){
        planetLvl.spotted = true;
        queueHint(pl.spotHint || 'o Nó deve estar neste planeta.');
      }
    }
    // perto o bastante: pergunta se quer descer ('asked' evita perguntar toda hora)
    const d = Math.hypot(player.x - pl.x, player.y - pl.y);
    if(d < pl.r + 260 && !planetLvl.asked && !planetLvl.explored){
      planetLvl.asked = true;
      planetLvl.phase = 'prompt';
      document.getElementById('planet-choice-text').textContent = pl.prompt || 'a assinatura do Nó vem da superfície. descer?';
      openPlanetChoice();
    }
    if(d > pl.r + 420) planetLvl.asked = false;
  }

  function drawLevelPlanet(){
    const pl = LEVELS[currentLevelIndex].planet;
    if(!pl) return;
    const px = pl.x - camera.x, py = pl.y - camera.y;
    if(px < -pl.r*2 || px > canvas.width + pl.r*2 || py < -pl.r*2 || py > canvas.height + pl.r*2) return;
    drawApproachPlanet(px, py, pl.r, pl.look);
    if(planetLvl.explored){
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '12px monospace'; ctx.textAlign = 'center';
      ctx.fillText('planeta explorado', px, py + pl.r + 30);
      ctx.textAlign = 'left';
    }
  }

  // Descida: o mundo da fase dá zoom no planeta, com tremor, riscos de
  // atmosfera e flash — depois fade pra preto e cai na cena do planeta.
  function beginLevelDescent(){
    planetLvl.phase = 'descend'; planetLvl.t = 0; planetLvl.done = false; transitionParticles = [];
  }
  function updateLevelDescent(dt){
    planetLvl.t += dt;
    const t = Math.min(1, planetLvl.t / 1.8);
    const pl = LEVELS[currentLevelIndex].planet;
    const sx = pl.x - camera.x, sy = pl.y - camera.y;
    triggerShake(2 + t*20);
    if(Math.random() < 0.5 + t*0.3){
      const ang = Math.random()*Math.PI*2;
      transitionParticles.push({ x: sx + Math.cos(ang)*40, y: sy + Math.sin(ang)*40,
        vx: Math.cos(ang)*(400+t*900), vy: Math.sin(ang)*(400+t*900), life: 0.5 });
    }
    transitionParticles = transitionParticles.filter(p=>{ p.x += p.vx*dt; p.y += p.vy*dt; p.life -= dt; return p.life > 0; });
    if(t >= 1 && !planetLvl.done){
      planetLvl.done = true;
      fadeToBlack(550, () => { transitionParticles = []; planetFromLevel = true;
        const pid = LEVELS[currentLevelIndex].planetId || 'eco', intro = PLANETS[pid] && PLANETS[pid].intro;
        if(intro){ // a nave "interroga" o planeta antes da descida
          playStoryIntro(intro, () => fadeToBlack(450, () => startPlanetTest(pid)));
          fadeFromBlack(500);
        } else startPlanetTest(pid);
      });
    }
  }
  function renderWithDescent(dt){
    if(!(planetLvl.active && planetLvl.phase === 'descend')){ render(dt); return; }
    const pl = LEVELS[currentLevelIndex].planet;
    const t = Math.min(1, planetLvl.t / 1.8);
    const s = 1 + t*t*3.5;
    const px = pl.x - camera.x, py = pl.y - camera.y; // o zoom cresce a partir do planeta
    ctx.save();
    ctx.translate(px, py); ctx.scale(s, s); ctx.translate(-px, -py);
    render(dt);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
    for(const p of transitionParticles){ ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx*0.03, p.y - p.vy*0.03); ctx.stroke(); }
    if(t > 0.7){ ctx.fillStyle = `rgba(255,255,255,${(t-0.7)/0.3*0.85})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  }

  // Volta da cena do planeta pra fase. Vitória (chefe caiu): texto de fechamento
  // e a fase termina. Derrota/ESC: volta pro mapa ao lado do planeta pra tentar de novo.
  function returnToLevelFromPlanet(victory){
    stopPlanetAudio(true);
    const level = LEVELS[currentLevelIndex], pl = level.planet;
    shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0;
    planetFlash = 0; planetBoss = null; planetPhase = 'run';
    planetFromLevel = false;
    gameMode = 'space';
    document.getElementById('space-hud').classList.remove('hidden');
    planetLvl.phase = 'play'; planetLvl.asked = true;
    player.vx = 0; player.vy = 0; player.hp = player.maxHp; player.invuln = 1.5;
    player.x = pl.x - pl.r - 340; player.y = pl.y;
    enemies = []; bullets = [];
    if(victory && level.planetId === 'no'){ // o fim do jogo: sem tela de fase concluída, direto para os créditos
      planetLvl.explored = true; bankScrap(); fadeFromBlack(500); rollEndingCredits();
    } else if(victory){
      planetLvl.explored = true;
      playStoryIntro(planetOutroPages(level.outro || planetCfg.outro), () => completeLevel());
      fadeFromBlack(700);
    } else {
      fadeOverlay.style.transition = 'none'; fadeOverlay.style.opacity = '1';
      fadeFromBlack(500);
    }
  }

  function startApproachTest(){
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('level-select').classList.add('hidden');
    document.getElementById('space-hud').classList.add('hidden');
    SFX.unlock();
    player.x = 500; player.y = 500; player.vx = 0; player.vy = 0;
    camera.x = player.x - canvas.width/2; camera.y = player.y - canvas.height/2;
    approachPlanet = { x: 2600, y: 1500, r: 230, asked: false };
    planetTransitioning = false; planetTransitionT = 0; planetTransitionDone = false;
    transitionParticles = [];
    planetPromptOpen = false;
    planetFromLevel = false; planetLvl.active = false;
    document.getElementById('planet-choice-text').textContent = 'sinal de atmosfera estável. a superfície parece intacta.';
    gameMode = 'approach';
    approachFrozen = true;
    playStoryIntro(WORMHOLE_ARRIVAL_INTRO, () => { approachFrozen = false; });
  }

  function openPlanetChoice(){
    planetPromptOpen = true;
    document.getElementById('planet-choice').classList.remove('hidden');
  }
  function closePlanetChoice(){
    planetPromptOpen = false;
    document.getElementById('planet-choice').classList.add('hidden');
  }

  function updateApproachTest(dt){
    if(planetTransitioning){ updatePlanetTransition(dt); return; }
    if(approachFrozen || planetPromptOpen) return; // parado durante o texto de abertura ou a escolha

    const {dx, dy} = inputVector();
    player.vx += dx*900*dt; player.vy += dy*900*dt;
    if(dx===0) player.vx *= 0.9;
    if(dy===0) player.vy *= 0.9;
    const sp = Math.hypot(player.vx, player.vy), maxV = 320;
    if(sp > maxV){ player.vx = player.vx/sp*maxV; player.vy = player.vy/sp*maxV; }
    player.x += player.vx*dt; player.y += player.vy*dt;
    camera.x += (player.x - canvas.width/2 - camera.x) * Math.min(1, dt*4);
    camera.y += (player.y - canvas.height/2 - camera.y) * Math.min(1, dt*4);

    // perto o suficiente do planeta? pergunta se quer descer, em vez de
    // disparar a transição direto. 'asked' evita perguntar de novo toda
    // hora enquanto o jogador continua dentro do raio.
    const d = Math.hypot(player.x-approachPlanet.x, player.y-approachPlanet.y);
    if(d < approachPlanet.r + 260 && !approachPlanet.asked && !approachPlanet.explored){
      approachPlanet.asked = true;
      openPlanetChoice();
    }
    if(d > approachPlanet.r + 420) approachPlanet.asked = false;
  }

  // Transição cinematográfica: tremor crescente + partículas "entrando na
  // atmosfera" + zoom no centro da tela + flash branco, terminando num
  // fade-to-black que já cai direto no modo planeta (reaproveita tudo que
  // a Etapa 1/2 construíram).
  function updatePlanetTransition(dt){
    planetTransitionT += dt;
    const t = Math.min(1, planetTransitionT / 1.8);
    triggerShake(2 + t*22);
    updateShake(dt);

    if(Math.random() < 0.5 + t*0.3){
      const ang = Math.random()*Math.PI*2;
      transitionParticles.push({
        x: canvas.width/2 + Math.cos(ang)*40, y: canvas.height/2 + Math.sin(ang)*40,
        vx: Math.cos(ang)*(400+t*900), vy: Math.sin(ang)*(400+t*900), life: 0.5,
      });
    }
    transitionParticles = transitionParticles.filter(p=>{
      p.x += p.vx*dt; p.y += p.vy*dt; p.life -= dt;
      return p.life > 0;
    });

    if(t >= 1 && !planetTransitionDone){
      planetTransitionDone = true;
      fadeToBlack(550, () => { transitionParticles = []; startPlanetTest('eco'); });
    }
  }

  function drawApproachPlanet(px, py, r, look){
    const dark = look === 'dark' || look === 'eclipse';
    // halo: verde luminoso no Eco; nos escuros é um halo ESCURO que apaga as estrelas em volta
    const glow = ctx.createRadialGradient(px,py,r*0.2, px,py, r*1.6);
    const tint = look === 'lens' ? '140,120,255' : look === 'frost' ? '170,230,255' : look === 'cubic' ? '170,190,230' : look === 'mind' ? '160,130,255' : look === 'time' ? '255,190,90' : '111,255,211';
    glow.addColorStop(0, dark ? 'rgba(0,0,0,0.6)' : `rgba(${tint},0.35)`);
    glow.addColorStop(1, dark ? 'rgba(0,0,0,0)' : `rgba(${tint},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(px,py,r*1.6,0,Math.PI*2); ctx.fill();

    if(look === 'frost'){
      // GELO: esfera branco-azulada, rachaduras curvas de gelo, aurora em arco e estilhaços à deriva (sem anel).
      const t = performance.now()/1000;
      const bd = ctx.createRadialGradient(px-r*0.3, py-r*0.3, r*0.1, px, py, r);
      bd.addColorStop(0, '#eafcff'); bd.addColorStop(0.5, '#7fc4e8'); bd.addColorStop(1, '#1b3b66');
      ctx.fillStyle = bd; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI*2); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI*2); ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
      for(let i = 0; i < 8; i++){
        const a = i*0.8;
        ctx.beginPath(); ctx.moveTo(px + Math.cos(a)*r*0.15, py + Math.sin(a)*r*0.15);
        ctx.quadraticCurveTo(px + Math.cos(a + 0.35)*r*0.55, py + Math.sin(a + 0.35)*r*0.55, px + Math.cos(a - 0.1)*r*1.05, py + Math.sin(a - 0.1)*r*1.05); ctx.stroke();
      }
      ctx.restore();
      const au = 0.55 + 0.35*Math.sin(t*0.8);
      ctx.lineWidth = 6; ctx.strokeStyle = `rgba(127,255,230,${0.35*au})`; ctx.beginPath(); ctx.arc(px, py, r*1.12, -2.7, -0.9); ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = `rgba(190,170,255,${0.45*au})`; ctx.beginPath(); ctx.arc(px, py, r*1.2, -2.5, -1.1); ctx.stroke();
      for(let i = 0; i < 6; i++){
        const ang = i*1.05 + t*0.07*(i % 2 ? 1 : -1), d = r*(1.3 + 0.08*((i*5) % 4)), sz = r*(0.04 + 0.015*((i*3) % 3));
        ctx.save(); ctx.translate(px + Math.cos(ang)*d, py + Math.sin(ang)*d*0.85); ctx.rotate(ang*2 + t*0.25);
        ctx.fillStyle = 'rgba(200,240,255,0.85)'; ctx.beginPath(); ctx.ellipse(0, 0, sz*0.8, sz*1.5, 0, 0, Math.PI*2); ctx.fill();
        ctx.restore();
      }
      return;
    }
    if(look === 'no'){ drawPlanetNo(px, py, r*0.8, 1); return; }
    if(look === 'time'){
      // TEMPO: esfera âmbar feita de anéis irregulares, como o corte de um tronco antigo, com uma espiral no centro.
      const t = performance.now()/1000;
      ctx.save(); ctx.translate(px, py); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2); ctx.clip();
      const bd = ctx.createRadialGradient(-r*0.3, -r*0.3, r*0.1, 0, 0, r); bd.addColorStop(0, '#6b4a1e'); bd.addColorStop(0.6, '#2c1e0c'); bd.addColorStop(1, '#0e0905');
      ctx.fillStyle = bd; ctx.fillRect(-r, -r, r*2, r*2);
      for(let i = 1; i <= 7; i++){
        const ri = r*i/7.6, pts = [];
        for(let k = 0; k < 14; k++){ const a = k/14*Math.PI*2 + t*0.05*(i % 2 ? 1 : -1), w = 1 + 0.05*Math.sin(a*3 + i*1.3) + 0.025*Math.sin(a*5 + i*2.1); pts.push([Math.cos(a)*ri*w, Math.sin(a)*ri*w]); }
        ctx.beginPath(); organicPath(pts); ctx.strokeStyle = `rgba(255,190,90,${0.5 - i*0.04})`; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.restore();
      ctx.save(); ctx.translate(px, py); ctx.strokeStyle = 'rgba(255,210,140,0.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2); ctx.stroke(); ctx.restore();
      return;
    }
    if(look === 'mind'){
      // MENTE: esfera violeta escura cercada de fragmentos que formam, de longe, um rosto (olhos e boca).
      const t = performance.now()/1000;
      const bd = ctx.createRadialGradient(px-r*0.3, py-r*0.3, r*0.1, px, py, r);
      bd.addColorStop(0, '#3a2a7a'); bd.addColorStop(0.6, '#160c38'); bd.addColorStop(1, '#05030c');
      ctx.fillStyle = bd; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = `rgba(190,165,255,${0.55 + 0.25*Math.sin(t*1.3)})`;
      for(const sg of [-1, 1]){ ctx.beginPath(); ctx.ellipse(px + sg*r*0.34, py - r*0.1, r*0.14, r*0.08, 0, 0, Math.PI*2); ctx.fill(); }
      ctx.strokeStyle = 'rgba(190,165,255,0.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py + r*0.05, r*0.4, 0.35, Math.PI - 0.35); ctx.stroke();
      for(let i = 0; i < 14; i++){
        const ang = i/14*Math.PI*2 + t*0.05*(i % 2 ? 1 : -1), d = r*(1.12 + 0.1*((i*5) % 4)), sz = r*(0.05 + 0.02*((i*3) % 3));
        ctx.save(); ctx.translate(px + Math.cos(ang)*d, py + Math.sin(ang)*d); ctx.rotate(ang*2 + t*0.2);
        ctx.fillStyle = 'rgba(150,120,235,0.8)'; ctx.beginPath(); ctx.ellipse(0, 0, sz*1.1, sz*0.75, 0.4*i, 0, Math.PI*2); ctx.fill();
        ctx.restore();
      }
      return;
    }
    if(look === 'lens'){
      // LENTE: esfera índigo com estrelas dentro, anel fino de lente gravitacional e
      // luas em órbitas elípticas inclinadas (sem cinturão).
      const t = performance.now()/1000;
      const bd = ctx.createRadialGradient(px-r*0.3, py-r*0.3, r*0.1, px, py, r);
      bd.addColorStop(0, '#2a2670'); bd.addColorStop(0.6, '#120f3a'); bd.addColorStop(1, '#05041a');
      ctx.fillStyle = bd; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI*2); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI*2); ctx.clip();
      for(let i = 0; i < 40; i++){
        const a = i*2.399, d = r*Math.sqrt((i + 0.5)/40), tw = 0.4 + 0.6*Math.abs(Math.sin(t*1.2 + i));
        ctx.fillStyle = `rgba(220,225,255,${0.7*tw})`; ctx.fillRect(px + Math.cos(a)*d, py + Math.sin(a)*d, 1.6, 1.6);
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(200,190,255,0.75)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, r*1.14, 0, Math.PI*2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,196,107,0.35)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, r*1.22, 0, Math.PI*2); ctx.stroke();
      for(let i = 0; i < 3; i++){
        const a = t*(0.3 + 0.12*i) + i*2.1, rx = r*(1.55 + 0.2*i), ry = rx*0.32;
        ctx.save(); ctx.translate(px, py); ctx.rotate(-0.5 + i*0.45);
        ctx.strokeStyle = 'rgba(160,150,255,0.15)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI*2); ctx.stroke();
        ctx.fillStyle = '#d8d2ff'; ctx.beginPath(); ctx.arc(Math.cos(a)*rx, Math.sin(a)*ry, r*0.045, 0, Math.PI*2); ctx.fill();
        ctx.restore();
      }
      return;
    }
    if(look === 'eclipse'){
      // ECLIPSE: disco preto, coroa fina de luz pulsando, um fio de luz num lado e
      // fragmentos à deriva. Sem anel.
      const t = performance.now()/1000, pulse = 0.75 + 0.25*Math.sin(t*0.9);
      const cor = ctx.createRadialGradient(px,py,r*0.98, px,py,r*1.45);
      cor.addColorStop(0,    `rgba(170,180,255,${0.55*pulse})`);
      cor.addColorStop(0.25, `rgba(120,110,255,${0.18*pulse})`);
      cor.addColorStop(1,    'rgba(90,80,220,0)');
      ctx.fillStyle = cor; ctx.beginPath(); ctx.arc(px,py,r*1.45,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#010204'; ctx.beginPath(); ctx.arc(px,py,r*0.985,0,Math.PI*2); ctx.fill();
      ctx.strokeStyle = `rgba(210,220,255,${0.55*pulse})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px,py,r,-2.4,-0.6); ctx.stroke();
      for(let i=0;i<8;i++){
        const dir = i%2 ? 1 : -1, ang = i*0.78 + t*0.08*dir, d = r*(1.3 + 0.07*((i*5)%4)), sz = r*(0.035 + 0.02*((i*3)%3));
        ctx.save(); ctx.translate(px + Math.cos(ang)*d, py + Math.sin(ang)*d*0.8); ctx.rotate(ang*2 + t*0.3);
        ctx.fillStyle = '#05060c'; ctx.strokeStyle = 'rgba(150,160,255,0.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(-sz,-sz*0.6); ctx.lineTo(sz*1.2,-sz*0.2); ctx.lineTo(sz*0.4,sz); ctx.lineTo(-sz*0.9,sz*0.5); ctx.closePath();
        ctx.fill(); ctx.stroke(); ctx.restore();
      }
      return;
    }

    if(look === 'cubic'){
      // MATÉRIA: rocha densa de pedra azulada com facetas retas sutis (a identidade geométrica do planeta) e uma borda de luz fina.
      ctx.save(); ctx.translate(px, py);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2); ctx.clip();
      const bd = ctx.createRadialGradient(-r*0.35, -r*0.35, r*0.1, 0, 0, r);
      bd.addColorStop(0, '#3a465e'); bd.addColorStop(0.6, '#1d2433'); bd.addColorStop(1, '#0b0e15');
      ctx.fillStyle = bd; ctx.fillRect(-r, -r, r*2, r*2);
      ctx.strokeStyle = 'rgba(190,205,240,0.18)'; ctx.lineWidth = 1.5;
      for(const f of [[-0.9,-0.2,0.1,-0.8],[-0.5,0.8,0.3,-0.1],[0.3,-0.1,0.95,0.3],[-0.2,0.35,0.6,0.85],[-0.8,0.15,-0.2,0.35],[0.1,-0.8,0.55,-0.45]]){
        ctx.beginPath(); ctx.moveTo(f[0]*r, f[1]*r); ctx.lineTo(f[2]*r, f[3]*r); ctx.stroke();
      }
      ctx.restore();
      ctx.save(); ctx.translate(px, py); ctx.strokeStyle = 'rgba(190,205,240,0.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2); ctx.stroke(); ctx.restore();
      return;
    }

    if(look === 'grid'){
      // INFORMAÇÃO: esfera de luz verde-azulada com correntes de dados que serpenteiam e vaga-lumes em órbita.
      const t = performance.now()/1000;
      drawGlowSprite(ctx, '111,255,211', px, py, r*1.4, r*1.4, 0.3);
      const gr = ctx.createRadialGradient(px - r*0.3, py - r*0.3, r*0.1, px, py, r); gr.addColorStop(0, '#2c6b63'); gr.addColorStop(0.6, '#0e2e2c'); gr.addColorStop(1, '#061413');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, r - 1, 0, 6.283); ctx.clip(); ctx.lineWidth = 2;
      for(let i = 0; i < 5; i++){
        ctx.strokeStyle = `rgba(111,255,211,${0.18 + 0.06*i})`; ctx.beginPath();
        for(let x = -r; x <= r; x += 12){ const y = (i - 2)*r*0.38 + Math.sin(x/r*3 + t*0.8 + i)*r*0.12; if(x === -r) ctx.moveTo(px + x, py + y); else ctx.lineTo(px + x, py + y); }
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(111,255,211,0.6)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.stroke();
      for(let i = 0; i < 6; i++){ const an = t*0.25 + i*1.05, d = r*(1.25 + 0.05*Math.sin(t + i)); drawGlowSprite(ctx, '170,255,230', px + Math.cos(an)*d, py + Math.sin(an)*d*0.7, 7, 7, 0.9); }
      return;
    }

    if(look === 'bloom'){
      // VIDA: esfera viva, verde e azul, com manchas luminosas e vaga-lumes em órbita.
      const t = performance.now()/1000;
      drawGlowSprite(ctx, '120,255,170', px, py, r*1.45, r*1.45, 0.32);
      const gr = ctx.createRadialGradient(px - r*0.3, py - r*0.3, r*0.1, px, py, r); gr.addColorStop(0, '#3fae7c'); gr.addColorStop(0.55, '#14573f'); gr.addColorStop(1, '#06231a');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, r - 1, 0, 6.283); ctx.clip();
      ctx.fillStyle = 'rgba(160,255,190,0.12)';
      for(let i = 0; i < 8; i++){ const a = i*0.9 + t*0.05; ctx.beginPath(); ctx.ellipse(px + Math.cos(a)*r*0.5, py + Math.sin(a*1.3)*r*0.5, r*0.28, r*0.16, a, 0, 6.283); ctx.fill(); }
      for(let i = 0; i < 9; i++){ const a = i*2.4; drawGlowSprite(ctx, '255,150,230', px + Math.cos(a)*r*0.65*((i % 3 + 1)/3), py + Math.sin(a)*r*0.65*((i % 3 + 1)/3), 8, 8, 0.5 + 0.4*Math.sin(t*1.5 + i)); }
      ctx.restore();
      ctx.strokeStyle = 'rgba(160,255,190,0.55)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.stroke();
      for(let i = 0; i < 6; i++){ const an = t*0.3 + i*1.05, d = r*(1.25 + 0.05*Math.sin(t + i)); drawGlowSprite(ctx, '210,255,150', px + Math.cos(an)*d, py + Math.sin(an)*d*0.7, 7, 7, 0.9); }
      return;
    }

    const body = ctx.createRadialGradient(px-r*0.3,py-r*0.3,r*0.1, px,py,r);
    if(dark){ body.addColorStop(0, '#1b2233'); body.addColorStop(0.55, '#080b12'); body.addColorStop(1, '#010204'); }
    else    { body.addColorStop(0, '#9ff2e0'); body.addColorStop(0.55, '#2f8f7a'); body.addColorStop(1, '#0f2e2a'); }
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(px,py,r,0,Math.PI*2); ctx.fill();
    if(dark){
      ctx.strokeStyle = 'rgba(130,150,230,0.28)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px,py,r,0,Math.PI*2); ctx.stroke();
    }
    ctx.save();
    ctx.translate(px,py); ctx.rotate(-0.25); ctx.scale(1, 0.32);
    ctx.beginPath(); ctx.arc(0,0,r*1.45,0,Math.PI*2);
    ctx.strokeStyle = dark ? 'rgba(150,170,255,0.16)' : 'rgba(190,255,235,0.5)'; ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();
  }

  function renderApproachTest(){
    ctx.save();
    ctx.translate(shakeOffsetX, shakeOffsetY);
    ctx.clearRect(-30,-30,canvas.width+60,canvas.height+60);
    ctx.fillStyle = '#05030a';
    ctx.fillRect(-30,-30,canvas.width+60,canvas.height+60);

    // estrelas simples (padrão determinístico, sem guardar nada em memória)
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for(let i=0;i<90;i++){
      const wx = (i*977) % 4000, wy = (i*613) % 3000;
      const sx = wx - camera.x*0.9, sy = wy - camera.y*0.9;
      if(sx>=-10 && sx<=canvas.width+10 && sy>=-10 && sy<=canvas.height+10) ctx.fillRect(sx,sy,2,2);
    }

    const t = planetTransitioning ? Math.min(1, planetTransitionT/1.8) : 0;
    const viewScale = 1 + t*t*3.5;
    ctx.translate(canvas.width/2, canvas.height/2);
    ctx.scale(viewScale, viewScale);
    ctx.translate(-canvas.width/2, -canvas.height/2);

    drawApproachPlanet(approachPlanet.x-camera.x, approachPlanet.y-camera.y, approachPlanet.r);
    if(approachPlanet.explored){
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '12px monospace'; ctx.textAlign = 'center';
      ctx.fillText('planeta explorado', approachPlanet.x-camera.x, approachPlanet.y-camera.y + approachPlanet.r + 30);
      ctx.textAlign = 'left';
    }

    if(!planetTransitioning){
      const px = player.x-camera.x, py = player.y-camera.y;
      const hullForGlow = HULL_SKINS.find(h => h.key === progress.equippedHull) || HULL_SKINS[0];
      drawGlow(px, py, player.r*4, hullForGlow.color, 0.35);
      ctx.save(); ctx.translate(px,py);
      ctx.rotate(Math.atan2(player.vy, player.vx || 0.001));
      ctx.fillStyle = hullForGlow.color;
      ctx.beginPath();
      ctx.moveTo(player.r*1.3,0); ctx.lineTo(-player.r,-player.r*0.8);
      ctx.lineTo(-player.r*0.5,0); ctx.lineTo(-player.r,player.r*0.8);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    if(planetTransitioning){
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
      for(const p of transitionParticles){
        ctx.beginPath();
        ctx.moveTo(p.x,p.y); ctx.lineTo(p.x-p.vx*0.03, p.y-p.vy*0.03);
        ctx.stroke();
      }
    }
    ctx.restore();

    if(planetTransitioning && t > 0.7){
      ctx.fillStyle = `rgba(255,255,255,${(t-0.7)/0.3*0.85})`;
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }

    if(!planetTransitioning){
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '12px monospace';
      ctx.fillText('[PROTÓTIPO] voe até o planeta para entrar nele.   ESC: sair', 16, 24);
    }
  }

  // ---------- Obstáculos, inimigos e projéteis do modo planeta ----------
  // Arrays próprios, nunca compartilhados com enemies/bullets do espaço —
  // zero risco de uma coisa interferir na outra.
  let planetObstacles = [];
  let planetEnemies = [];
  let planetBullets = [];      // tiros do jogador
  let planetEnemyBullets = []; // tiros dos drones
  let planetLastEnemyShot = 0;
  function planetEnemyFire(b){ if(b.r) b.r *= ENEMY_SCALE; if(b.vx !== undefined){ b.vx *= DK.bullet; b.vy = (b.vy || 0)*DK.bullet; } planetEnemyBullets.push(b); const n = performance.now(); if(n - planetLastEnemyShot > 90){ planetLastEnemyShot = n; SFX.enemyShoot(); } } // empurra o tiro e toca o som (com folga entre sons)
  let planetSpawnTimer = 0;
  let planetScore = 0;
  let planetShipTilt = 0;  // inclinação suavizada da nave (só visual)
  let planetSpikes = [];   // espinhos de chão/teto (não destrutíveis)
  let planetTowers = [];   // torres de chão que atiram (destrutíveis)
  let planetGameOver = false, planetGameOverBusy = false;

  // ---------- Fase do planeta: zonas, chefe e saída ----------
  const PLANETS = window.PLANETS; // definido em planets.js (carregado antes deste script)
  let planetCfg = PLANETS.eco;

  function planetImg(id, key){ return PLANET_ASSETS[id+':'+key] || null; }
  function ensurePlanetParallax(cfg){
    const P = cfg.parallax; if(!P || !P.art) return;
    for(const L of P.layers){ const k = cfg.id+':'+L.key; if(!PLANET_STATUS[k]) loadPlanetSprite(k, L.path); }
  }
  ensurePlanetParallax(PLANETS.eco);

  // ===== Mecânicas próprias de planeta =====
  // planetCfg.mechanic = { type: 'nome', ...parâmetros }. O tipo aponta para um
  // item de PLANET_MECHANICS, que pode ter estes ganchos (todos opcionais):
  //   init(M)            ao iniciar/recomeçar o planeta
  //   update(M, dt)      todo frame, antes do combate
  //   drawFront(M)       por cima de tudo do mundo (em pixels de tela), antes do HUD
  // Planeta sem `mechanic` roda exatamente como antes.
  let planetMechState = {};
  function planetMech(hook, a){
    const M = planetCfg.mechanic, impl = M && PLANET_MECHANICS[M.type];
    if(impl && impl[hook]) impl[hook](M, a);
  }
  // Percorre tudo que é fixo no cenário: fn(objeto, centroX, centroY, raioDeRevelação)
  function planetForEachFixed(fn){
    const gy = planetGroundY();
    for(const o of planetObstacles) fn(o, o.x, o.y, o.r*2.2);
    for(const s of planetSpikes) fn(s, s.x, s.up ? planetGroundY(s.x) - s.h/2 : planetTopY(s.x) + s.h/2, Math.max(s.w, s.h)*0.9);
    for(const t of planetTowers) fn(t, t.x, planetGroundY(t.x) - t.h/2, t.h*0.85);
  }
  // Mancha de breu: nasce crescendo, fica `life` s e some encolhendo (0..1)
  function planetBlotScale(b){ return Math.min(1, b.t/0.8) * Math.max(0, Math.min(1, (b.life - b.t)/0.6)); }
  let matterCp = 0; // Matéria: zona do checkpoint (0 = começo); zera ao entrar no planeta pelo mapa
  let planetMusicCp = 0; // ponto (segundos) da trilha de arquivo no checkpoint; 0 ao entrar no planeta pelo mapa
  let matterBloomCp = 0; // Vida: progresso (floresta acordada) guardado no checkpoint
  let planetLight = 1;   // 0..1: quanto o planeta está "aceso"; a Vida sobe conforme a floresta acorda e clareia o fundo
  let planetPaused = false; // pausa dentro do planeta (ESC)
  let pulseHintShown = false, planetEnd = null; // Consciência: dica do pulso já mostrada; estado da pergunta final
  const PLANET_MECHANICS = {
    // MATÉRIA: corrida longa de hazards, sem inimigos. Cada zona é uma "etapa de simplicidade" da
    // matéria (pontos, linhas, planos, sólidos, rede, monólito) e sorteia padrões pelo `mix` dela.
    // Dano: light/mid/heavy (ver planets.js). Fragmentos dourados curam 1; cada zona nova também,
    // e vira checkpoint (o game over recomeça dali). Tudo vive no mundo virtual (x = avanço, y = altura).
    matter: {
      init(M){
        const z = planetCfg.zones[matterCp], x0 = z ? z.x : 0;
        planetMechState = { next: x0 + (x0 ? 1800 : M.first), debris: [], solids: [], spinners: [], atoms: [], beams: [], shards: [], t: 0, zi: matterCp > 0 ? matterCp : -1, cap: null, boss: null, done: {}, cells: [], tubes: [], hunters: [], ghosts: [], gs: [], gbuf: [], gacc: 0, zt0: 0 };
        for(const sp of planetCfg.sets || []) if(sp.x < x0) planetMechState.done[sp.id] = true; // chefe de desvio já superado
        if(x0){ planetCam.x = x0; player.x = x0 + 800; }
      },
      hurt(M, dmg, color){
        if(player.invuln > 0) return;
        player.hp -= dmg; player.invuln = M.invuln;
        spawnParticles(player.x, player.y, color, 6 + dmg*4);
        SFX.playerHit(); triggerShake(2 + dmg*3);
      },
      // padrões: cada um empurra seus objetos e devolve o espaço (px) até o próximo
      pat: {
        swarm(M, st, x, z, t, top, bot){ // enxame de estilhaços
          const y0 = top + 200 + Math.random()*(bot - top - 400);
          for(let i = 0; i < 14; i++){ const y = y0 + (Math.random() - 0.5)*440; st.debris.push({ x: x + i*42, y, y0: y, r: 13 + Math.random()*5, vx: -(60 + Math.random()*90), ph: Math.random()*6.28, amp: 14, spd: 2, dmg: 'light', shape: 'sq' }); }
          return 950;
        },
        gate(M, st, x, z, t, top, bot){ // portão de pedra; com `osc` na zona, a passagem oscila
          const o = z.osc || 0, g = o ? M.gap.move : M.gap.gate, sp = 1.3 + Math.random()*0.6, ph = Math.random()*6.28;
          const c = top + g/2 + o + 40 + Math.random()*(bot - top - g - 2*o - 80);
          st.solids.push({ x, y: -100 - o, w: 130, h: c - g/2 + 100 + o, dmg: 'mid', kind: 'stone', oy: o, spd: sp, ph });
          st.solids.push({ x, y: c + g/2, w: 130, h: PLANET_VH + 100 + o - (c + g/2), dmg: 'mid', kind: 'stone', oy: o, spd: sp, ph });
          return 1150;
        },
        jaws(M, st, x, z, t, top, bot){ // mandíbulas: avisam e fecham quando a nave chega perto
          const g = M.gap.jaws, c = top + g/2 + 40 + Math.random()*(bot - top - g - 80);
          st.solids.push({ x, y: -100, w: 170, h: c - g/2 + 100, dmg: 'heavy', kind: 'heavy', from: -1, ext: 0, trig: 360 });
          st.solids.push({ x, y: c + g/2, w: 170, h: PLANET_VH + 100 - (c + g/2), dmg: 'heavy', kind: 'heavy', from: 1, ext: 0, trig: 360 });
          return 1500;
        },
        crush(M, st, x, z, t, top, bot){ // estacas que caem do teto / sobem do chão, alternando o lado
          let s = Math.random() < 0.5 ? -1 : 1;
          for(let i = 0; i < 3; i++, s = -s){
            const L = 640 + Math.random()*160;
            st.solids.push({ x: x + i*520, y: s < 0 ? -100 : PLANET_VH - L, w: 150, h: L + 100, dmg: 'heavy', kind: 'heavy', from: s, ext: 0, trig: 420 });
          }
          return 1800;
        },
        bars(M, st, x, z, t, top, bot){ // barras finas que deslizam para cima e para baixo
          for(let i = 0; i < 4; i++) st.solids.push({ x: x + i*250, y: top + 80 + Math.random()*(bot - top - 160), w: 520 + Math.random()*300, h: 22, dmg: 'light', kind: 'line', oy: 90 + Math.random()*90, spd: 1.2 + Math.random(), ph: Math.random()*6.28 });
          return 1200;
        },
        spinner(M, st, x, z, t, top, bot){ // hastes giratórias
          for(let i = 0; i < 2; i++) st.spinners.push({ x: x + i*600, y: top + 300 + Math.random()*(bot - top - 600), L: 520, a: Math.random()*3.14, w: (Math.random() < 0.5 ? -1 : 1)*(1.6 + Math.random()*0.8) });
          return 1300;
        },
        cubes(M, st, x, z, t, top, bot){ // cubos e pirâmides quicando em onda
          const mid = (top + bot)/2, amp = Math.min(420, (bot - top)/2 - 60), sp = 2 + Math.random()*0.6, ph0 = Math.random()*6.28;
          for(let i = 0; i < 4; i++) st.debris.push({ x: x + i*230, y: mid, y0: mid, r: 30, vx: 0, ph: ph0 + i*1.1, amp, spd: sp, dmg: 'mid', shape: i % 2 ? 'tri' : 'sq' });
          return 1300;
        },
        field(M, st, x, z, t, top, bot){ // campo de nós fixos: um slalom
          for(let c = 0; c < 4; c++) for(let y = top + 110 + (c % 2)*115; y < bot - 60; y += 230) if(Math.random() > 0.2) st.debris.push({ x: x + c*200, y, y0: y, r: 22, vx: 0, ph: 0, amp: 0, spd: 1, dmg: 'light', shape: 'node' });
          return 1100;
        },
        atom(M, st, x, z, t, top, bot){ // núcleo com elétrons orbitando
          for(let i = 0; i < 2; i++) st.atoms.push({ x: x + i*600, y: top + 260 + Math.random()*(bot - top - 520), R: 170, n: 2 + (Math.random() < 0.5 ? 1 : 0), a: Math.random()*6.28, w: (Math.random() < 0.5 ? -1 : 1)*(1.8 + Math.random()*0.8) });
          return 1300;
        },
        lanes(M, st, x, z, t, top, bot){ // feixes em faixas: avisam, depois disparam; sobra 1 ou 2 faixas seguras
          const N = M.beam.lanes, safe = Math.floor(Math.random()*N), safe2 = Math.random() < 0.4 ? (safe + 1 < N ? safe + 1 : safe - 1) : -1, fire = [];
          for(let i = 0; i < N; i++) if(i !== safe && i !== safe2) fire.push(i);
          st.beams.push({ x, fire, t: 0, on: false });
          return 1900;
        },
        bridge(M, st, x, z, t, top, bot){ // ponte: túnel em degraus; os blocos se montam à frente e se desmontam depois que a nave passa
          const g = M.gap.bridge, n = 4, w = 480;
          let c = top + g/2 + 60 + Math.random()*(bot - top - g - 120);
          for(let i = 0; i < n; i++){
            st.solids.push({ x: x + i*w, y: -100, w, h: c - g/2 + 100, dmg: 'mid', kind: 'mono', from: -1, ext: 0, trig: 1500, asm: 2.5, leave: true, cool: true });
            st.solids.push({ x: x + i*w, y: c + g/2, w, h: PLANET_VH + 100 - (c + g/2), dmg: 'mid', kind: 'mono', from: 1, ext: 0, trig: 1500, asm: 2.5, leave: true, cool: true });
            c = Math.max(top + g/2 + 60, Math.min(bot - g/2 - 60, c + (Math.random() - 0.5)*400)); // degrau de até ±200: sempre sobra passagem na emenda
          }
          return n*w + 700;
        },
        pixels(M, st, x, z, t, top, bot){ // túnel de pixels: as células acendem quando a nave chega perto; só o corredor de 2 linhas fica apagado
          const s = 100, rows = Math.floor((bot - top)/s), cols = 7;
          let p = Math.floor(Math.random()*(rows - 1));
          for(let c = 0; c < cols; c++){
            for(let r = 0; r < rows; r++) if(r !== p && r !== p + 1) st.cells.push({ x: x + c*s, y: top + r*s, s, lit: false });
            p = Math.max(0, Math.min(rows - 2, p + Math.floor(Math.random()*3) - 1)); // o corredor muda no máx. 1 linha por coluna: sempre há emenda
          }
          return cols*s + 900;
        },
        sinetube(M, st, x, z, t, top, bot){ // túnel senoidal: a passagem acompanha uma onda (colisão em colunas finas; o desenho é uma curva suave)
          const w = 24, n = 90, g = M.gap.move + 60, mid = (top + bot)/2, A = Math.min(330, (bot - top)/2 - g/2 - 60), ph = Math.random()*6.28, f = (0.12 + Math.random()*0.04)*(w/60), cs = [];
          for(let i = 0; i < n; i++){
            const c = mid + A*Math.sin(ph + i*f); cs.push(c);
            st.solids.push({ x: x + i*w, y: -100, w, h: c - g/2 + 100, dmg: 'mid', kind: 'line', hid: true });
            st.solids.push({ x: x + i*w, y: c + g/2, w, h: PLANET_VH + 100 - (c + g/2), dmg: 'mid', kind: 'line', hid: true });
          }
          st.tubes.push({ x, w, g, cs });
          return n*w + 800;
        },
        code(M, st, x, z, t, top, bot){ // blocos de código: linhas de texto de tamanhos variados, com um corredor de 3 linhas que migra
          const h = 56, rows = Math.floor((bot - top)/h);
          let p = Math.floor(Math.random()*(rows - 2));
          for(let c = 0; c < 3; c++){
            for(let r = 0; r < rows; r++){
              if(r >= p && r < p + 3) continue;
              st.solids.push({ x: x + c*620, y: top + r*h + 6, w: 220 + Math.random()*300, h: h - 12, dmg: 'mid', kind: 'code' });
            }
            p = Math.max(0, Math.min(rows - 3, p + Math.floor(Math.random()*3) - 1));
          }
          return 3*620 + 600;
        },
        spores(M, st, x, z, t, top, bot){ // esporos que se dividem em dois (até 2 vezes) a cada poucos segundos
          const n = 4 + Math.floor(Math.random()*3);
          for(let i = 0; i < n; i++){
            const y = top + 150 + Math.random()*(bot - top - 300);
            st.debris.push({ x: x + i*170, y, y0: y, vy: 0, bounce: true, r: 22, vx: -(40 + Math.random()*40), ph: Math.random()*6.28, amp: 20, spd: 1.5, dmg: 'light', shape: 'spore', gen: 0, splitAt: st.t + 2 + Math.random()*1.5 });
          }
          return 1300;
        },
        roots(M, st, x, z, t, top, bot){ // raízes que crescem do chão e do teto quando a nave chega perto (aviso verde)
          let sd = Math.random() < 0.5 ? -1 : 1;
          for(let i = 0; i < 3; i++, sd = -sd){
            const L = 520 + Math.random()*260;
            st.solids.push({ x: x + i*560, y: sd < 0 ? -100 : PLANET_VH - L, w: 110, h: L + 100, dmg: 'mid', kind: 'root', from: sd, ext: 0, trig: 650, asm: 3, grn: true, ox: 30, spd: 1.4, ph: Math.random()*6.28 });
          }
          return 1700;
        },
        vines(M, st, x, z, t, top, bot){ // cortina de cipós que balançam, pendurados do teto e subindo do chão
          for(let i = 0; i < 4; i++){
            const L = 300 + Math.random()*320, up = i % 2 === 0;
            st.solids.push({ x: x + i*260, y: up ? -100 : PLANET_VH - L, w: 28, h: L + 100, dmg: 'light', kind: 'vine', ox: 90 + Math.random()*60, spd: 1 + Math.random()*0.8, ph: Math.random()*6.28 });
          }
          return 1300;
        },
        leaves(M, st, x, z, t, top, bot){ // folhas caindo em diagonal
          for(let i = 0; i < 10; i++){
            const y = -60 - Math.random()*200;
            st.debris.push({ x: x + i*110 + Math.random()*60, y, y0: y, vy: 130 + Math.random()*60, r: 15 + Math.random()*5, vx: -(60 + Math.random()*50), ph: Math.random()*6.28, amp: 40, spd: 2, dmg: 'light', shape: 'leaf' });
          }
          return 1000;
        },
        glow(M, st, x, z, t, top, bot){ // trilha de vaga-lumes que curam
          const y0 = top + 200 + Math.random()*(bot - top - 400);
          for(let i = 0; i < 2; i++) st.shards.push({ x: x + i*150, y: y0 + Math.sin(i*1.2)*80 });
          return 900;
        },
        hunters(M, st, x, z, t, top, bot){ // caçadores: seguem a altura da nave; dá para abatê-los a tiros
          const n = 2 + (Math.random() < 0.4 ? 1 : 0);
          for(let i = 0; i < n; i++) st.hunters.push({ x: x + i*520, y: top + 200 + Math.random()*(bot - top - 400), vy: 0, hp: 2, r: 26, ph: Math.random()*6.28, flash: 0 });
          return 1500;
        },
        mono(M, st, x, z, t, top, bot){ // o monólito se desmontando: colunas de blocos com 1–2 blocos faltando
          const n = 6, bh = (bot - top)/n, gb = t < 0.5 ? 2 : 1;
          let k = Math.floor(Math.random()*(n - gb + 1));
          for(let c = 0; c < 3; c++){
            for(let i = 0; i < n; i++){
              if(i >= k && i < k + gb) continue;
              const y0 = i === 0 ? -100 : top + i*bh, y1 = i === n - 1 ? PLANET_VH + 100 : top + (i + 1)*bh;
              st.solids.push({ x: x + c*520, y: y0, w: 160, h: y1 - y0, dmg: 'mid', kind: 'mono', oy: 22, spd: 1.5, ph: Math.random()*6.28 });
            }
            k = Math.max(0, Math.min(n - gb, k + Math.floor(Math.random()*5) - 2));
          }
          return 1900;
        },
      },
      bossDo(M, B, a){ // um passo do roteiro do chefe de desvio
        const st = planetMechState, top = PLANET.skyTopY, bot = planetGroundY(), H = PLANET_MECHANICS.matter, cx = planetCam.x;
        if(a.do === 'arms') B.arms.push({ t: 0, dur: a.dur || 6, n: a.n || 2, a: Math.random()*6.28, w: (Math.random() < 0.5 ? -1 : 1)*(a.w || 1.1) });
        else if(a.do === 'ring') SFX.corePulse(), B.rings.push({ t: -0.6, v: M.ring.speed*(B.t > B.dur*0.5 ? M.ring.enrage : 1), ang: Math.atan2(player.y - B.cy, player.x - (cx + B.ax)) + (Math.random() - 0.5)*1.8 }); // a brecha cai perto da nave
        else if(a.do === 'echo') B.echo = { t0: B.t, until: B.t + a.dur, delays: a.delays }; // ecos extras por um tempo
        else if(a.do === 'spores') H.pat.spores(M, st, cx + 2300, null, 0, top, bot);
        else if(a.do === 'hunters') H.pat.hunters(M, st, cx + 2300, null, 0, top, bot);
        else if(a.do === 'roots') H.pat.roots(M, st, cx + 2300, null, 0, top, bot);
        else if(a.do === 'lanes') H.pat.lanes(M, st, player.x, null, 0, top, bot);
        else if(a.do === 'jaws') H.pat.jaws(M, st, cx + 2300, null, 0, top, bot);
        else if(a.do === 'swarm') H.pat.swarm(M, st, cx + 2600, null, 0, top, bot);
      },
      spawn(M){
        const st = planetMechState, x = st.next, Z = planetCfg.zones, top = PLANET.skyTopY, bot = planetGroundY();
        let zi = 0; for(let i = 1; i < Z.length; i++) if(x >= Z[i].x) zi = i;
        const z = Z[zi], end = Z[zi + 1] ? Z[zi + 1].x : planetCfg.bossAt, t = Math.max(0, Math.min(1, (x - z.x)/(end - z.x)));
        let roll = Math.random()*Object.values(z.mix).reduce((a, b) => a + b, 0), key;
        for(const k in z.mix){ key = k; if((roll -= z.mix[k]) < 0) break; }
        st.next += PLANET_MECHANICS.matter.pat[key](M, st, x, z, t, top, bot) * (1.15 - 0.3*t) * (M.space || 1); // dentro da zona, os padrões vão apertando
        if(Math.random() < M.shardChance) st.shards.push({ x: x + 520, y: top + 120 + Math.random()*(bot - top - 240) });
      },
      update(M, dt){
        const st = planetMechState, H = PLANET_MECHANICS.matter;
        if(planetPhase !== 'run') return;
        st.t += dt;
        if(planetZoneIdx > st.zi){ // zona nova: cura 1, vira checkpoint e mostra as legendas
          if(st.zi >= 0) player.hp = Math.min(player.maxHp, player.hp + 1);
          if(st.zi >= 0) SFX.zone();
          st.zi = matterCp = planetZoneIdx; planetMusicCp = musicNow(); st.zt0 = st.t; st.gs = []; // ecos novos na zona nova
          const say = planetCfg.zones[st.zi].say; st.cap = say ? { lines: say, t: 0 } : null;
        }
        if(st.cap) st.cap.t += dt;
        const ahead = planetCam.x + planetVW() + 400, limit = planetCfg.bossAt - 800, pr = player.r*0.8, dead = planetCam.x - 300;
        if(!st.boss){ // chefe de desvio: aparece no `x` do set e segura os hazards comuns até acabar o tempo
          const sp = (planetCfg.sets || []).find(q => !st.done[q.id] && planetCam.x >= q.x);
          if(sp){ st.done[sp.id] = true; st.boss = { set: sp, name: sp.name, look: sp.look, dur: sp.dur, ax: sp.ax || 2000, t: 0, step: 0, cy: 0, rings: [], arms: [] }; st.cap = { lines: [sp.say], t: 0 }; triggerShake(6); SFX.pulsarWarn(); }
        }
        while(!st.boss && st.next < ahead && st.next < limit) H.spawn(M);
        const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((px - ax)*dx + (py - ay)*dy)/(dx*dx + dy*dy))); return Math.hypot(px - ax - k*dx, py - ay - k*dy); };
        for(const d of st.debris){
          d.x += d.vx*dt;
          if(d.vy){ d.y0 += d.vy*dt; if(d.bounce && (d.y0 < PLANET.skyTopY + 20 || d.y0 > planetGroundY() - 20)) d.vy = -d.vy; }
          d.y = d.y0 + Math.sin(st.t*d.spd + d.ph)*d.amp;
          if(d.splitAt !== undefined && st.t >= d.splitAt){ // esporo se divide em dois
            d.dead = true;
            if(d.gen < 2) for(const sg of [-1, 1]) st.debris.push({ x: d.x, y: d.y, y0: d.y, vy: sg*110, bounce: true, r: d.r*0.8, vx: d.vx, ph: Math.random()*6.28, amp: 14, spd: 1.8, dmg: 'light', shape: 'spore', gen: d.gen + 1, splitAt: d.gen + 1 < 2 ? st.t + 2.5 : undefined });
          }
          if(Math.hypot(player.x - d.x, player.y - d.y) < pr + d.r){ H.hurt(M, M.dmg[d.dmg], d.dmg === 'mid' ? '#c9b3ff' : '#9aa6c2'); if(d.dmg === 'light') d.dead = true; }
        }
        st.debris = st.debris.filter(d => !d.dead && d.x > dead && d.y0 < PLANET_VH + 80);
        for(const o of st.solids){
          if(o.from !== undefined){ // laje que fecha quando a nave chega perto (ponte: entra aos poucos e sai depois que a nave passa)
            if(!o.slam && o.x - player.x < o.trig){ o.slam = true; if(!o.leave){ triggerShake(4); SFX.slam(); } }
            if(o.leave && o.x + o.w < player.x - 80) o.ext = Math.max(0, o.ext - dt*3);
            else if(o.slam) o.ext = Math.min(1, o.ext + dt*(o.asm || 6));
          }
          o.dx = o.ox ? Math.sin(st.t*o.spd + o.ph)*o.ox : 0;
          o.dy = o.y + (o.oy ? Math.sin(st.t*o.spd + o.ph)*o.oy : 0) + (o.from === undefined ? 0 : (1 - o.ext)*(o.h + 140)*o.from); // recolhida: fora da tela
          if(player.x + pr > o.x + o.dx && player.x - pr < o.x + o.dx + o.w && player.y + pr > o.dy && player.y - pr < o.dy + o.h) H.hurt(M, M.dmg[o.dmg], o.dmg === 'heavy' ? '#ff7a55' : '#8e9cbd');
        }
        st.solids = st.solids.filter(o => o.x + o.w > dead);
        for(const s of st.spinners){
          s.a += s.w*dt;
          const ex = Math.cos(s.a)*s.L/2, ey = Math.sin(s.a)*s.L/2;
          if(segD(player.x, player.y, s.x - ex, s.y - ey, s.x + ex, s.y + ey) < pr + 11 || Math.hypot(player.x - s.x, player.y - s.y) < pr + 30) H.hurt(M, M.dmg.mid, '#9fd0ff');
        }
        st.spinners = st.spinners.filter(s => s.x + s.L/2 > dead);
        for(const a of st.atoms){
          a.a += a.w*dt;
          let hit = Math.hypot(player.x - a.x, player.y - a.y) < pr + 28;
          for(let k = 0; k < a.n && !hit; k++){ const ang = a.a + k*6.2832/a.n; hit = Math.hypot(player.x - (a.x + Math.cos(ang)*a.R), player.y - (a.y + Math.sin(ang)*a.R)) < pr + 16; }
          if(hit) H.hurt(M, M.dmg.mid, '#c9a8ff');
        }
        st.atoms = st.atoms.filter(a => a.x + a.R > dead);
        for(const h of st.hunters){ // caçadores: acompanham a altura da nave devagar; 2 tiros abatem
          h.flash = Math.max(0, h.flash - dt);
          if(h.x - player.x < 1600){ h.vy += Math.max(-1, Math.min(1, (player.y - h.y)/120))*M.hunter.accel*dt; h.vy = Math.max(-M.hunter.speed, Math.min(M.hunter.speed, h.vy)); }
          h.vy *= 0.98; h.y += h.vy*dt; h.x -= M.hunter.vx*dt;
          for(const b of planetBullets){
            if(!b.hit && Math.hypot(b.x - h.x, b.y - h.y) < b.r + h.r + 6){
              b.hit = true; h.hp--; h.flash = 0.12; spawnParticles(h.x, h.y, '#9dffb0', 5);
              if(h.hp <= 0){ h.dead = true; spawnParticles(h.x, h.y, '#9dffb0', 18); SFX.enemyDeath(); break; }
            }
          }
          if(!h.dead && Math.hypot(player.x - h.x, player.y - h.y) < pr + h.r && H.hurt(M, M.dmg.mid, '#9dffb0')) h.dead = true;
        }
        st.hunters = st.hunters.filter(h => !h.dead && h.x > dead);
        for(const b of st.beams){
          if(!b.on && b.x - player.x <= M.beam.warn*planetSpeedNow){ b.on = true; SFX.signalAlarm(); } // o aviso começa de modo que o disparo caia quando a faixa chega na nave
          if(!b.on) continue;
          b.t += dt;
          if(!b.fired && b.t > M.beam.warn){ b.fired = true; SFX.beam(); }
          if(b.t > M.beam.warn && b.t < M.beam.warn + M.beam.fire){
            const top = PLANET.skyTopY, lh = (planetGroundY() - top)/M.beam.lanes;
            if(b.fire.includes(Math.floor((player.y - top)/lh))) H.hurt(M, M.dmg.heavy, '#ff7a55');
          }
        }
        st.beams = st.beams.filter(b => b.t < M.beam.warn + M.beam.fire + 0.2);
        const B = st.boss;
        if(B){
          B.t += dt; B.cy = (PLANET.skyTopY + planetGroundY())/2 + Math.sin(B.t*M.boss.sway)*M.boss.amp;
          const sc = B.set.script, Cx = planetCam.x + B.ax;
          while(B.step < sc.length && B.t >= sc[B.step].at){ H.bossDo(M, B, sc[B.step]); B.step++; }
          for(const r of B.rings){ // anel que se expande; só a brecha é segura
            r.t += dt; if(r.t <= 0) continue;
            const d = Math.hypot(player.x - Cx, player.y - B.cy), rad = 80 + r.t*r.v;
            if(Math.abs(d - rad) < M.ring.w/2 + pr){
              let da = Math.atan2(player.y - B.cy, player.x - Cx) - r.ang; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
              if(da > M.ring.gap/2) H.hurt(M, M.dmg[M.ring.dmg || 'mid'], '#ff9f7a');
            }
          }
          B.rings = B.rings.filter(r => 80 + r.t*r.v < 2600);
          for(const a of B.arms){ // hastes giratórias: 1 s de aviso (translúcidas) antes de machucar
            a.t += dt; a.a += a.w*dt;
            if(a.t < 1) continue;
            for(let k = 0; k < a.n; k++){
              const ang = a.a + k*6.2832/a.n;
              if(segD(player.x, player.y, Cx, B.cy, Cx + Math.cos(ang)*M.arms.len, B.cy + Math.sin(ang)*M.arms.len) < pr + M.arms.w/2) H.hurt(M, M.dmg[M.arms.dmg || 'mid'], '#7fd0ff');
            }
          }
          B.arms = B.arms.filter(a => a.t < a.dur);
          if(B.t >= B.dur){ // sobreviveu: o chefe se desfaz, cura 1 e os hazards voltam
            st.boss = null; SFX.zone(); st.next = Math.max(st.next, planetCam.x + 1800);
            player.hp = Math.min(player.maxHp, player.hp + 1); triggerShake(8); spawnParticles(Cx, B.cy, '#cbd5ee', 30);
          }
        }
        for(const c of st.cells){ // pixels: acendem quando a nave chega perto
          if(!c.lit && c.x - player.x < 520) c.lit = true;
          if(c.lit && player.x + pr > c.x + 8 && player.x - pr < c.x + c.s - 8 && player.y + pr > c.y + 8 && player.y - pr < c.y + c.s - 8) H.hurt(M, M.dmg.mid, '#6fffd3');
        }
        st.cells = st.cells.filter(c => c.x + c.s > dead);
        st.tubes = st.tubes.filter(tb => tb.x + tb.cs.length*tb.w > dead);
        if(M.shock){ // onda de choque (ESPAÇO): destrói ecos numa área pequena ao redor da nave, com recarga
          const SW = M.shock, down = !!keys[' '];
          st.swCd = Math.max(0, (st.swCd || 0) - dt);
          if(st.shock){ st.shock.t += dt; if(st.shock.t > SW.dur) st.shock = null; }
          if(down && !st.swDown && st.swCd <= 0){
            st.swCd = SW.cd; st.shock = { t: 0 }; triggerShake(5); SFX.shock(); spawnParticles(player.x, player.y, '#6fffd3', 16);
            for(const g of st.ghosts || []) if(Math.hypot(g.x - player.x, g.y - player.y) < SW.r){
              const sl = st.gs[g.k]; if(sl){ sl.hp = 0; sl.dead = M.ghost.respawn; }
              spawnParticles(g.x, g.y, '#6fffd3', 22); SFX.echoBreak();
            }
          }
          st.swDown = down;
        }
        if(M.ghost){ // eco: cópia fantasma do seu caminho (posição relativa à câmera) com atraso; parado, você encontra o seu eco
          st.gacc += dt;
          while(st.gacc >= 1/30){ st.gacc -= 1/30; st.gbuf.push({ rx: player.x - planetCam.x, y: player.y }); if(st.gbuf.length > 420) st.gbuf.shift(); }
          const zg = planetCfg.zones[Math.max(0, st.zi)].ghost || [], e = B && B.echo && B.t < B.echo.until ? B.echo : null;
          const list = zg.map(d => ({ d, warm: st.t - st.zt0 < 0.8 })).concat(e ? e.delays.map(d => ({ d, warm: B.t - e.t0 < 0.8 })) : []); // warm = 0,8 s piscando, sem dano
          st.ghosts = [];
          list.forEach((g, k) => {
            const sl = st.gs[k] || (st.gs[k] = { hp: M.ghost.hp, dead: 0, off: M.ghost.from, warm: 0.8, flash: 0 });
            if(sl.dead > 0){ sl.dead -= dt; if(sl.dead <= 0){ sl.hp = M.ghost.hp; sl.off = M.ghost.from; sl.warm = 0.8; } return; } // destruído: volta depois de um tempo
            sl.warm = Math.max(0, sl.warm - dt); sl.flash = Math.max(0, sl.flash - dt);
            sl.off = Math.max(0, sl.off - M.ghost.approach*dt); // o eco chega pela direita; se não for destruído, fica na sua coluna
            const i = st.gbuf.length - 1 - Math.round(g.d*30); if(i < 0) return;
            const smp = st.gbuf[i], gx = planetCam.x + smp.rx + sl.off, warm = sl.warm > 0 || g.warm;
            for(const b of planetBullets){ // o tiro do jogador destrói o eco (M.ghost.hp acertos)
              if(!b.hit && Math.hypot(b.x - gx, b.y - smp.y) < b.r + M.ghost.r + 8){
                b.hit = true; sl.hp--; sl.flash = 0.12; spawnParticles(gx, smp.y, '#6fffd3', 6);
                if(sl.hp <= 0){ sl.dead = M.ghost.respawn; spawnParticles(gx, smp.y, '#6fffd3', 22); triggerShake(3); SFX.echoBreak(); return; }
              }
            }
            st.ghosts.push({ i, k, x: gx, y: smp.y, off: sl.off, warm, hp: sl.hp, flash: sl.flash });
            if(!warm && Math.hypot(player.x - gx, player.y - smp.y) < pr + M.ghost.r) H.hurt(M, M.ghost.dmg, '#6fffd3');
          });
        }
        for(const s of st.shards){
          if(Math.hypot(player.x - s.x, player.y - s.y) < pr + 26){
            s.got = true; player.hp = Math.min(player.maxHp, player.hp + 1); SFX.pickup();
            spawnParticles(s.x, s.y, '#ffd666', 12);
          }
        }
        st.shards = st.shards.filter(s => !s.got && s.x > dead);
      },
      drawWorld(M){
        const st = planetMechState, cx = planetCam.x, t = performance.now()/1000, vw = planetVW();
        if(!st.solids) return;
        const K = { stone: ['#2c3445', '#8e9cbd'], heavy: ['#3a2430', '#ff7a55'], line: ['#1d3b52', '#7fd0ff'], mono: ['#262c3a', '#cbd5ee'], code: ['#0f2a20', '#6fffd3'], root: ['#2a2415', '#8be39c'], vine: ['#0f3322', '#9dffb0'] };
        ctx.save(); ctx.lineWidth = 3;
        const R = M.round || 0; // planetas orgânicos: cantos arredondados e círculos no lugar de quinas
        const rr = (x, y, w, h, r) => { r = Math.min(r, w/2, h/2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
        const top = PLANET.skyTopY, lh = (planetGroundY() - top)/M.beam.lanes;
        for(const b of st.beams){ // feixes: faixa avisada, depois o disparo
          if(!b.on) continue;
          for(const l of b.fire){
            if(b.t > M.beam.warn){
              ctx.fillStyle = 'rgba(255,122,85,0.9)'; ctx.fillRect(0, top + l*lh, vw, lh);
              ctx.fillStyle = 'rgba(255,240,220,0.95)'; ctx.fillRect(0, top + l*lh + lh*0.4, vw, lh*0.2);
            } else {
              ctx.fillStyle = `rgba(255,90,60,${0.1 + 0.1*Math.sin(t*12)})`; ctx.fillRect(0, top + l*lh, vw, lh);
              ctx.strokeStyle = 'rgba(255,150,110,0.7)'; ctx.setLineDash([14, 10]); ctx.strokeRect(0, top + l*lh, vw, lh); ctx.setLineDash([]);
            }
          }
        }
        for(const d of st.debris){
          const x = d.x - cx; if(x < -80 || x > vw + 80) continue;
          ctx.save(); ctx.translate(x, d.y);
          if(d.shape === 'spore'){ // esporo: pulsa mais forte perto de se dividir
            const near = d.splitAt !== undefined ? Math.max(0, 1 - (d.splitAt - st.t)/1.2) : 0, pr2 = d.r*(1 + 0.25*near*Math.sin(t*22));
            drawGlowSprite(ctx, '190,255,150', 0, 0, pr2*1.8, pr2*1.8, 0.35 + 0.3*near);
            ctx.fillStyle = 'rgba(190,255,150,0.9)'; ctx.strokeStyle = 'rgba(240,255,200,0.9)'; ctx.beginPath(); ctx.arc(0, 0, pr2, 0, 6.283); ctx.fill(); ctx.stroke();
          } else if(d.shape === 'leaf'){
            ctx.rotate(Math.sin(st.t*1.5 + d.ph)*0.8); ctx.fillStyle = 'rgba(60,170,100,0.9)'; ctx.strokeStyle = 'rgba(180,255,190,0.9)';
            ctx.beginPath(); ctx.ellipse(0, 0, d.r*1.6, d.r*0.7, 0, 0, 6.283); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(-d.r*1.4, 0); ctx.lineTo(d.r*1.4, 0); ctx.stroke();
          } else if(d.shape === 'node'){
            ctx.fillStyle = '#26324a'; ctx.strokeStyle = '#7fd0ff';
            ctx.beginPath(); ctx.arc(0, 0, d.r, 0, 6.283); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.arc(0, 0, d.r*0.4, 0, 6.283); ctx.stroke();
          } else {
            ctx.rotate(d.ph + st.t*1.5);
            ctx.fillStyle = d.dmg === 'mid' ? '#5a4a78' : '#566179'; ctx.strokeStyle = d.dmg === 'mid' ? '#c9b3ff' : '#b4c0dc';
            if(d.shape === 'tri'){ ctx.beginPath(); ctx.moveTo(0, -d.r*1.2); ctx.lineTo(d.r*1.1, d.r*0.8); ctx.lineTo(-d.r*1.1, d.r*0.8); ctx.closePath(); ctx.fill(); ctx.stroke(); }
            else if(R){ ctx.beginPath(); ctx.arc(0, 0, d.r, 0, 6.283); ctx.fill(); ctx.stroke(); }
            else { ctx.fillRect(-d.r, -d.r, d.r*2, d.r*2); ctx.strokeRect(-d.r, -d.r, d.r*2, d.r*2); }
          }
          ctx.restore();
        }
        for(const o of st.solids){
          const x = o.x - cx + (o.dx || 0), k = K[o.kind]; if(o.hid || x > vw + 50 || x + o.w < -50) continue;
          if(o.from !== undefined && !o.slam){ // aviso: onde a laje vai fechar
            ctx.fillStyle = o.grn ? `rgba(120,255,160,${0.12 + 0.08*Math.sin(t*6)})` : o.cool ? `rgba(110,160,255,${0.12 + 0.08*Math.sin(t*6)})` : `rgba(255,90,60,${0.16 + 0.1*Math.sin(t*10)})`; ctx.fillRect(x, o.y, o.w, o.h);
            ctx.strokeStyle = o.grn ? 'rgba(170,255,190,0.85)' : o.cool ? 'rgba(150,190,255,0.8)' : 'rgba(255,150,110,0.9)'; ctx.setLineDash([14, 10]); ctx.strokeRect(x, o.y, o.w, o.h); ctx.setLineDash([]);
          }
          const y = o.dy ?? o.y;
          ctx.fillStyle = k[0]; ctx.strokeStyle = k[1];
          if(R){ rr(x, y, o.w, o.h, R); ctx.fill(); ctx.stroke(); } else { ctx.fillRect(x, y, o.w, o.h); ctx.strokeRect(x, y, o.w, o.h); }
          if(o.kind === 'mono'){ ctx.globalAlpha = 0.35; ctx.strokeRect(x + 10, y + 10, o.w - 20, o.h - 20); ctx.globalAlpha = 1; }
        }
        for(const tb of st.tubes){ // túnel senoidal: curvas suaves com borda luminosa
          const x0 = tb.x - cx; if(x0 > vw + 50 || x0 + tb.cs.length*tb.w < -50) continue;
          for(let side = 0; side < 2; side++){
            const e = side ? PLANET_VH + 100 : -100, pts = tb.cs.map((c, i) => [x0 + (i + 0.5)*tb.w, c + (side ? tb.g/2 : -tb.g/2)]);
            const edge = () => { ctx.moveTo(pts[0][0], pts[0][1]); for(let i = 0; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0])/2, (pts[i][1] + pts[i + 1][1])/2); ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); };
            ctx.beginPath(); ctx.moveTo(x0, e); ctx.lineTo(pts[0][0], pts[0][1]); edge(); ctx.lineTo(x0 + tb.cs.length*tb.w, e); ctx.closePath();
            ctx.fillStyle = 'rgba(10,46,54,0.92)'; ctx.fill();
            ctx.beginPath(); edge(); ctx.strokeStyle = 'rgba(127,208,255,0.95)'; ctx.lineWidth = 3; ctx.stroke();
          }
        }
        for(const c of st.cells){ // pixels: orbes; ponto fraco = vai acender, aceso = perigo
          const x = c.x - cx; if(x > vw + 50 || x + c.s < -50) continue;
          if(c.lit){ drawGlowSprite(ctx, '111,255,211', x + c.s/2, c.y + c.s/2, c.s*0.9, c.s*0.9, 0.55); ctx.fillStyle = 'rgba(111,255,211,0.88)'; rr(x + 8, c.y + 8, c.s - 16, c.s - 16, 22); ctx.fill(); }
          else { ctx.fillStyle = `rgba(111,255,211,${0.18 + 0.1*Math.sin(t*6 + c.y)})`; ctx.beginPath(); ctx.arc(x + c.s/2, c.y + c.s/2, c.s*0.1, 0, 6.283); ctx.fill(); }
        }
        if(st.shock && M.shock){ // onda de choque: anéis que se expandem a partir da nave
          const u = st.shock.t/M.shock.dur, rad = M.shock.r*Math.min(1, u*1.4);
          ctx.strokeStyle = `rgba(111,255,211,${0.9*(1 - u)})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(player.x - cx, player.y, rad, 0, 6.283); ctx.stroke();
          ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(player.x - cx, player.y, rad*0.7, 0, 6.283); ctx.stroke(); ctx.lineWidth = 3;
        }
        for(const g of st.ghosts || []){ // eco: o caminho dos próximos 1,5 s (pontos) e a nave fantasma
          const a = g.flash > 0 ? 1 : g.warm ? 0.25 + 0.25*Math.sin(t*20) : 0.8, smp = st.gbuf[g.i], nx = st.gbuf[g.i + 2];
          ctx.fillStyle = `rgba(111,255,211,${a*0.4})`;
          for(let k = 3; k <= 45; k += 3){
            const q = st.gbuf[g.i + k]; if(!q) break;
            ctx.beginPath(); ctx.arc(q.rx + g.off + planetSpeedNow*k/30, q.y, 4, 0, 6.283); ctx.fill();
          }
          ctx.save(); ctx.translate(g.x - cx, g.y); ctx.rotate(nx ? Math.atan2(nx.y - smp.y, 40) : 0);
          ctx.strokeStyle = `rgba(111,255,211,${a})`; ctx.fillStyle = `rgba(111,255,211,${a*0.25})`;
          ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-18, -14); ctx.lineTo(-10, 0); ctx.lineTo(-18, 14); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
          ctx.fillStyle = 'rgba(111,255,211,0.9)';
          for(let h = 0; h < g.hp; h++) ctx.fillRect(g.x - cx - 14 + h*12, g.y - 36, 8, 5); // pontos de vida do eco
        }
        for(const h of st.hunters){ // caçadores: corpo luminoso com cauda ondulante e olho
          const x = h.x - cx; if(x > vw + 100 || x < -150) continue;
          const a = h.flash > 0 ? 1 : 0.85;
          drawGlowSprite(ctx, '157,255,176', x, h.y, h.r*2.2, h.r*2.2, 0.35);
          ctx.fillStyle = `rgba(30,90,70,${a})`; ctx.strokeStyle = `rgba(157,255,176,${a})`; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(x, h.y, h.r*1.5, h.r, 0, 0, 6.283); ctx.fill(); ctx.stroke();
          for(let k = 0; k < 3; k++){ ctx.beginPath(); ctx.moveTo(x + h.r*1.3, h.y + (k - 1)*8); ctx.quadraticCurveTo(x + h.r*2.4, h.y + (k - 1)*18 + Math.sin(t*6 + h.ph + k)*10, x + h.r*3.2, h.y + (k - 1)*26 + Math.sin(t*5 + k)*14); ctx.stroke(); }
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - h.r*0.7, h.y - 4, 5, 0, 6.283); ctx.fill();
          ctx.fillStyle = 'rgba(157,255,176,0.9)'; for(let k = 0; k < h.hp; k++) ctx.fillRect(x - 10 + k*12, h.y - h.r - 16, 8, 5);
        }
        for(const s of st.spinners){
          const x = s.x - cx; if(x > vw + 300 || x < -300) continue;
          ctx.save(); ctx.translate(x, s.y); ctx.rotate(s.a);
          ctx.fillStyle = '#1d3b52'; ctx.strokeStyle = '#7fd0ff'; ctx.fillRect(-s.L/2, -11, s.L, 22); ctx.strokeRect(-s.L/2, -11, s.L, 22);
          ctx.restore();
          ctx.fillStyle = '#2c3445'; ctx.strokeStyle = '#8e9cbd'; ctx.beginPath(); ctx.arc(x, s.y, 30, 0, 6.283); ctx.fill(); ctx.stroke();
        }
        for(const a of st.atoms){
          const x = a.x - cx; if(x > vw + 300 || x < -300) continue;
          ctx.strokeStyle = 'rgba(200,170,255,0.25)'; ctx.beginPath(); ctx.arc(x, a.y, a.R, 0, 6.283); ctx.stroke();
          ctx.fillStyle = '#3b2f58'; ctx.strokeStyle = '#c9a8ff'; ctx.beginPath(); ctx.arc(x, a.y, 28, 0, 6.283); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#c9a8ff';
          for(let k = 0; k < a.n; k++){ const ang = a.a + k*6.2832/a.n; ctx.beginPath(); ctx.arc(x + Math.cos(ang)*a.R, a.y + Math.sin(ang)*a.R, 16, 0, 6.283); ctx.fill(); }
        }
        const B = st.boss;
        if(B){
          const bx = B.ax, by = B.cy, tt = B.t;
          for(const a of B.arms){
            ctx.save(); ctx.translate(bx, by); ctx.globalAlpha = a.t < 1 ? 0.25 + 0.2*Math.sin(t*14) : 1;
            for(let k = 0; k < a.n; k++){
              ctx.save(); ctx.rotate(a.a + k*6.2832/a.n); ctx.fillStyle = B.look === 'bloom' ? '#1c4a33' : '#1d3b52'; ctx.strokeStyle = B.look === 'bloom' ? '#9dffb0' : '#7fd0ff';
              if(B.look === 'bloom'){ rr(0, -M.arms.w/2, M.arms.len, M.arms.w, 14); ctx.fill(); ctx.stroke(); } else { ctx.fillRect(0, -M.arms.w/2, M.arms.len, M.arms.w); ctx.strokeRect(0, -M.arms.w/2, M.arms.len, M.arms.w); }
              ctx.restore();
            }
            ctx.restore();
          }
          for(const r of B.rings){
            if(r.t <= 0){ // aviso: direção da brecha
              ctx.strokeStyle = 'rgba(255,200,120,0.6)'; ctx.setLineDash([12, 10]); ctx.beginPath(); ctx.moveTo(bx, by);
              ctx.lineTo(bx + Math.cos(r.ang)*700, by + Math.sin(r.ang)*700); ctx.stroke(); ctx.setLineDash([]); continue;
            }
            ctx.strokeStyle = '#ff9f7a'; ctx.lineWidth = M.ring.w; ctx.beginPath();
            ctx.arc(bx, by, 80 + r.t*r.v, r.ang + M.ring.gap/2, r.ang + 6.2832 - M.ring.gap/2); ctx.stroke(); ctx.lineWidth = 3;
          }
          if(B.look === 'bloom'){ // A MÃE: flor gigante com pétalas que giram devagar
            for(let i = 0; i < 8; i++){
              ctx.save(); ctx.translate(bx, by); ctx.rotate(tt*0.2 + i*0.785); ctx.fillStyle = 'rgba(40,120,90,0.85)'; ctx.strokeStyle = 'rgba(157,255,176,0.85)'; ctx.lineWidth = 3;
              ctx.beginPath(); ctx.ellipse(130, 0, 120, 44, 0, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.restore();
            }
            drawGlowSprite(ctx, '255,150,230', bx, by, 150, 150, 0.5);
            ctx.fillStyle = 'rgba(255,170,230,0.95)'; ctx.beginPath(); ctx.arc(bx, by, 70, 0, 6.283); ctx.fill();
          } else if(B.look === 'archive'){ // O ARQUIVO: esfera de dados com ondas e satélites de luz
            const gr = ctx.createRadialGradient(bx, by, 20, bx, by, 190); gr.addColorStop(0, 'rgba(111,255,211,0.9)'); gr.addColorStop(0.45, 'rgba(20,90,80,0.9)'); gr.addColorStop(1, 'rgba(5,20,20,0.95)');
            ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(bx, by, 190, 0, 6.283); ctx.fill();
            ctx.strokeStyle = 'rgba(111,255,211,0.7)'; ctx.lineWidth = 3; ctx.stroke();
            for(let i = 0; i < 3; i++){ const ph = (t*0.5 + i/3) % 1; ctx.strokeStyle = `rgba(127,208,255,${0.5*(1 - ph)})`; ctx.beginPath(); ctx.arc(bx, by, 190 + ph*160, 0, 6.283); ctx.stroke(); }
            ctx.fillStyle = '#6fffd3';
            for(let i = 0; i < 6; i++){ const an = t*0.7 + i*1.047, rd = 250 + 20*Math.sin(t + i); ctx.beginPath(); ctx.arc(bx + Math.cos(an)*rd, by + Math.sin(an)*rd*0.7, 9, 0, 6.283); ctx.fill(); }
            ctx.lineWidth = 3;
          } else if(B.look === 'core'){ // O NÚCLEO: esfera pesada com órbitas
            ctx.fillStyle = '#2a2142'; ctx.strokeStyle = '#c9a8ff'; ctx.beginPath(); ctx.arc(bx, by, 140, 0, 6.283); ctx.fill(); ctx.stroke();
            for(let i = 0; i < 3; i++){ ctx.beginPath(); ctx.ellipse(bx, by, 250, 90, tt*0.5*(i % 2 ? -1 : 1) + i*1.05, 0, 6.283); ctx.stroke(); }
          } else { // O CUBO: quadrados aninhados girando em sentidos opostos
            for(let i = 0; i < 3; i++){
              ctx.save(); ctx.translate(bx, by); ctx.rotate(tt*(i % 2 ? -0.5 : 0.5)*(1 + i*0.4)); const q = 170 - i*45;
              ctx.fillStyle = i ? 'rgba(26,33,48,0.9)' : '#10131b'; ctx.strokeStyle = '#cbd5ee';
              ctx.fillRect(-q, -q, q*2, q*2); ctx.strokeRect(-q, -q, q*2, q*2); ctx.restore();
            }
          }
          ctx.fillStyle = '#ffd666'; ctx.beginPath(); ctx.arc(bx, by, 22 + 4*Math.sin(t*5), 0, 6.283); ctx.fill();
        }
        for(const s of st.shards){
          const sx = s.x - cx, sy = s.y + Math.sin(t*3 + s.x)*6;
          drawGlowSprite(ctx, '255,214,102', sx, sy, 34, 34, 0.5);
          ctx.fillStyle = '#ffd666'; ctx.beginPath(); ctx.moveTo(sx, sy - 14); ctx.lineTo(sx + 9, sy); ctx.lineTo(sx, sy + 14); ctx.lineTo(sx - 9, sy); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      },
      drawFront(M){ // HUD da onda de choque e do chefe de desvio (tempo que falta) e legendas da dúvida do player, no rodapé
        if(M.shock && planetPhase === 'run'){ // recarga da onda de choque (ESPAÇO)
          const cd = planetMechState.swCd || 0, k = 1 - cd/M.shock.cd, hx = TOUCH.visible ? 250 : 64, hy = canvas.height - 64;
          ctx.save(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.arc(hx, hy, 22, 0, 6.283); ctx.stroke();
          ctx.strokeStyle = cd > 0 ? 'rgba(111,255,211,0.45)' : 'rgba(111,255,211,0.95)'; ctx.beginPath(); ctx.arc(hx, hy, 22, -Math.PI/2, -Math.PI/2 + 6.283*k); ctx.stroke();
          ctx.fillStyle = 'rgba(215,226,255,0.85)'; ctx.font = '11px monospace'; ctx.textAlign = 'center'; ctx.fillText(cd > 0 ? cd.toFixed(1) + 's' : 'onda', hx, hy + 4); ctx.fillText(TOUCH.visible ? '' : 'ESPAÇO', hx, hy + 40); ctx.restore();
        }
        const B = planetMechState.boss;
        if(B && planetPhase === 'run'){
          const w = 360, x0 = canvas.width/2 - w/2;
          ctx.save(); ctx.textAlign = 'center'; ctx.font = '13px monospace'; ctx.fillStyle = 'rgba(215,226,255,0.85)'; ctx.fillText(B.name, canvas.width/2, 96);
          ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x0, 104, w, 4);
          ctx.fillStyle = '#cbd5ee'; ctx.fillRect(x0, 104, w*Math.max(0, 1 - B.t/B.dur), 4); ctx.restore();
        }
        const c = planetMechState.cap; if(!c || planetPhase !== 'run') return;
        const i = Math.floor(c.t/4.5); if(i >= c.lines.length) return;
        const p = c.t - i*4.5, a = Math.min(1, p*2.5, (4.5 - p)*2.5);
        hudSay(c.lines[i], '#d7e2ff', 1, a);
      },
    },
    // VIDA (acordar a floresta): sem inimigos. A barra "floresta acordada" sobe ao acordar botões (toque ou pulso/tiro), seguir
    // a seiva, encadear nuvens de pólen, acender lanternas e mandar o CARDUME (ESPAÇO) até o mouse. Eventos: o CANTO (ritmo:
    // clicar quando a flor chega ao anel) e o GUARDIÃO (3 lanternas em ordem; ele acorda e leva a nave nas costas).
    // Névoa seca tira 1 de luz (vida) e murcha flores. A Árvore-Mãe, no fim, só floresce com a barra cheia; senão a corrida se estende.
    bloom: {
      init(M){
        const z = planetCfg.zones[matterCp], x0 = z ? z.x : 0;
        if(planetCfg.bossAt0 === undefined) planetCfg.bossAt0 = planetCfg.bossAt;
        planetCfg.bossAt = planetCfg.bossAt0; // recomeçar volta ao comprimento original
        const done = {}; for(const e of M.events || []){ e.tries = 0; if(e.x < x0) done[e.id] = true; } // eventos já superados
        planetMechState = { next: x0 + (x0 ? 1800 : M.first), t: 0, zi: matterCp > 0 ? matterCp : -1, cap: null, bloom: matterCp > 0 ? matterBloomCp : 0,
          buds: [], saps: [], clouds: [], winds: [], mists: [], lamps: [], jellies: [], fauna: [], shards: [], orbs: [], fx: [], chains: {}, chainId: 0,
          gbuf: [], gacc: 0, ext: 0, endChecked: false, done: false, tree: 0, ev: null, evDone: done, retry: null, guard: null, song: null, send: null, swCd: 0, swDown: false, prevHeld: false };
        planetSpeedMul = 1; planetLight = Math.min(1, planetMechState.bloom/M.goal);
        if(x0){ planetCam.x = x0; player.x = x0 + 800; }
      },
      // padrões: cada um empurra seus objetos e devolve o espaço (px) até o próximo
      pat: {
        buds(M, st, x, z, t, top, bot){ // botões murchos espalhados: tocar ou atirar um pulso faz florescer
          const n = 3 + Math.floor(Math.random()*3);
          for(let i = 0; i < n; i++) st.buds.push({ x: x + i*260, y: top + 150 + Math.random()*(bot - top - 300), r: 26, a: 0, got: false, ph: Math.random()*6.28 });
          return 1100;
        },
        sap(M, st, x, z, t, top, bot){ // seiva: trilha luminosa sinuosa; ficar nela acorda a floresta aos poucos
          const n = 44, w = 60, mid = top + 250 + Math.random()*(bot - top - 500), A = Math.min(260, mid - top, bot - mid) - 60, ph = Math.random()*6.28, f = 0.1 + Math.random()*0.04, ys = [];
          for(let i = 0; i < n; i++) ys.push(mid + A*Math.sin(ph + i*f));
          st.saps.push({ x, w, ys, on: false });
          return n*w + 900;
        },
        clouds(M, st, x, z, t, top, bot){ // nuvens de pólen em onda: pegar em sequência faz uma flor gigante
          const n = 5, id = ++st.chainId, mid = top + 300 + Math.random()*(bot - top - 600), A = Math.min(220, mid - top - 60, bot - mid - 60), ph = Math.random()*6.28;
          for(let i = 0; i < n; i++) st.clouds.push({ x: x + i*380, y: mid + A*Math.sin(ph + i*0.9), r: 60, chain: id, idx: i, n, got: false });
          return n*380 + 700;
        },
        wind(M, st, x, z, t, top, bot){ // corrente de vento: empurra a nave para cima ou para baixo
          st.winds.push({ x, w: 1500, v: (Math.random() < 0.5 ? -1 : 1)*M.windV, ph: Math.random()*6.28 });
          return 1700;
        },
        mist(M, st, x, z, t, top, bot){ // névoa seca: tira luz e murcha flores (o cardume a dispersa)
          for(let i = 0; i < 2; i++) st.mists.push({ x: x + i*700, y0: top + 200 + Math.random()*(bot - top - 400), r: 110, ph: Math.random()*6.28 });
          return 1500;
        },
        lamps(M, st, x, z, t, top, bot){ // lanternas apagadas: chegar perto acende
          for(let i = 0; i < 2; i++) st.lamps.push({ x: x + i*700, y: top + 200 + Math.random()*(bot - top - 400), on: false, a: 0 });
          return 1500;
        },
        jellies(M, st, x, z, t, top, bot){ // águas-vivas gigantes: só empurram, de leve
          const mid = (top + bot)/2;
          for(let i = 0; i < 2; i++) st.jellies.push({ x: x + i*900, y0: mid + (Math.random() - 0.5)*200, r: 170, amp: 250, spd: 0.7, ph: Math.random()*6.28 });
          return 1800;
        },
        fauna(M, st, x, z, t, top, bot){ // criaturas curiosas: acompanham sua altura; um pulso (ou toque) as faz brilhar
          for(let i = 0; i < 2; i++) st.fauna.push({ x: x + i*400, y: top + 200 + Math.random()*(bot - top - 400), vy: 0, r: 24, got: false, glow: 0, ph: Math.random()*6.28 });
          return 1500;
        },
        glow(M, st, x, z, t, top, bot){ // vaga-lumes que curam 1 de luz
          const y0 = top + 200 + Math.random()*(bot - top - 400);
          for(let i = 0; i < 2; i++) st.shards.push({ x: x + i*150, y: y0 + Math.sin(i*1.2)*80 });
          return 900;
        },
        clearing(M, st, x, z, t, top, bot){ // clareira de botões (usada ao estender a corrida)
          for(let c = 0; c < 5; c++) for(let r = 0; r < 4; r++) st.buds.push({ x: x + c*300, y: top + 200 + r*(bot - top - 400)/3, r: 26, a: 0, got: false, ph: Math.random()*6.28 });
          return 1700;
        },
      },
      spawn(M){
        const st = planetMechState, x = st.next, Z = planetCfg.zones, top = PLANET.skyTopY, bot = planetGroundY();
        let zi = 0; for(let i = 1; i < Z.length; i++) if(x >= Z[i].x) zi = i;
        const z = Z[zi], end = Z[zi + 1] ? Z[zi + 1].x : planetCfg.bossAt0, t = Math.max(0, Math.min(1, (x - z.x)/(end - z.x)));
        let roll = Math.random()*Object.values(z.mix).reduce((a, b) => a + b, 0), key;
        for(const k in z.mix){ key = k; if((roll -= z.mix[k]) < 0) break; }
        st.next += PLANET_MECHANICS.bloom.pat[key](M, st, x, z, t, top, bot) * (1.15 - 0.3*t) * (M.space || 1);
      },
      startEvent(M, e){ // começa um evento: canto (ritmo) ou guardião
        const st = planetMechState, top = PLANET.skyTopY, bot = planetGroundY(), mid = (top + bot)/2;
        st.ev = { id: e.id, kind: e.kind };
        if(e.say) st.cap = { lines: e.say, t: 0 };
        if(e.kind === 'song'){
          const sp = planetSpeedNow || 700, beat = (SFX.musicBeat && SFX.musicBeat()) || { t0: 0, ms: 326 }, bms = beat.ms*2, nowMs = performance.now();
          const first = Math.ceil((nowMs + 3000 - beat.t0)/bms)*bms - (nowMs - beat.t0); // ms até o 1º cruzamento, alinhado ao compasso da trilha
          const lanes = [mid - 320, mid, mid + 320]; let lane = 1;
          st.song = { notes: [], combo: 0, hits: 0, n: e.n, lanes, end: 0 };
          for(let k = 0; k < e.n; k++){
            lane = Math.max(0, Math.min(2, lane + Math.floor(Math.random()*3) - 1));
            st.song.notes.push({ x: planetCam.x + M.markerRel + sp*(first + k*bms)/1000, y: lanes[lane], lane, k, state: 'wait' });
          }
          st.song.end = st.song.notes[e.n - 1].x + 1200;
        } else if(e.kind === 'guardian'){
          const gx = planetCam.x + 4200, ys = [top + 280, bot - 280, mid];
          st.guard = { x: gx, y: mid, state: 'sleep', seq: 0, t: 0, e };
          for(let i = 0; i < 3; i++) st.lamps.push({ x: gx - 1700 + i*560, y: ys[i], on: false, a: 0, g: true, order: i });
        }
      },
      update(M, dt){
        const st = planetMechState, H = PLANET_MECHANICS.matter, B = PLANET_MECHANICS.bloom, pr = player.r*0.8, dead = planetCam.x - 300, top = PLANET.skyTopY, bot = planetGroundY();
        if(planetPhase !== 'run') return;
        st.t += dt;
        const clampY = y => Math.max(top + 20, Math.min(bot - 20, y)), pop = (x, y, c) => st.fx.push({ k: 'pop', x, y, t: 0, c: c || (Math.random() < 0.5 ? '255,160,230' : '160,255,190') });
        // ---- ações de acordar (usadas por toque, pulso e cardume) ----
        const wakeBud = b => { if(b.got) return; b.got = true; st.bloom += M.bud; SFX.pickup(); pop(b.x, b.y); };
        const wakeFauna = f => { if(f.got) return; f.got = true; f.glow = 1; st.bloom += M.fauna; SFX.pickup(); pop(f.x, f.y, '255,200,240'); };
        const wakeCloud = c => {
          if(c.got) return; c.got = true;
          const ch = st.chains[c.chain] || (st.chains[c.chain] = { streak: 0, last: -1 });
          ch.streak = c.idx === ch.last + 1 ? ch.streak + 1 : 1; ch.last = c.idx;
          st.bloom += M.cloud*ch.streak; SFX.pickup(); st.fx.push({ k: 'txt', x: c.x, y: c.y - 40, t: 0, s: '×' + ch.streak });
          if(ch.streak >= c.n){ st.bloom += M.big; SFX.zone(); st.fx.push({ k: 'big', x: c.x, y: c.y, t: 0 }); }
        };
        const wakeLamp = l => { // lanterna do Guardião só acende na ordem (1, 2, 3)
          if(l.g){
            const G = st.guard; if(!G || l.order !== G.seq) return false;
            l.on = true; G.seq++; st.bloom += M.lamp; SFX.chime(G.seq*2); st.fx.push({ k: 'big', x: l.x, y: l.y, t: 0 });
            if(G.seq >= 3){ G.state = 'rise'; G.t = 0; st.cap = { lines: ['o Guardião está acordando...', 'suba nas costas dele.'], t: 0 }; SFX.zone(); triggerShake(6); }
            return true;
          }
          l.on = true; st.bloom += M.lamp; SFX.zone(); st.fx.push({ k: 'big', x: l.x, y: l.y, t: 0 }); return true;
        };
        if(planetZoneIdx > st.zi){ // zona nova: cura 1, vira checkpoint (guarda o progresso) e mostra as legendas
          if(st.zi >= 0){ player.hp = Math.min(player.maxHp, player.hp + 1); SFX.zone(); }
          st.zi = matterCp = planetZoneIdx; matterBloomCp = st.bloom; planetMusicCp = musicNow();
          const say = planetCfg.zones[st.zi].say; st.cap = say ? { lines: say, t: 0 } : null;
        }
        if(st.cap) st.cap.t += dt;
        st.gacc += dt; while(st.gacc >= 1/30){ st.gacc -= 1/30; st.gbuf.push({ rx: player.x - planetCam.x, y: player.y }); if(st.gbuf.length > 60) st.gbuf.shift(); } // trilha: o cardume segue por ela
        // ---- eventos programados ----
        if(!st.ev){
          let e = (M.events || []).find(q => !st.evDone[q.id] && planetCam.x >= q.x);
          if(!e && st.retry && planetCam.x >= st.retry.x){ e = st.retry.e; st.retry = null; }
          if(e){ st.evDone[e.id] = true; B.startEvent(M, e); }
        }
        // ---- CANTO: clicar quando a flor chega ao anel (a faixa mais próxima da altura da nave) ----
        const press = !!mouse.held && !st.prevHeld; st.prevHeld = !!mouse.held;
        if(st.song){
          const S = st.song, mx = planetCam.x + M.markerRel;
          if(press){
            let li = 0; for(let i = 1; i < 3; i++) if(Math.abs(S.lanes[i] - player.y) < Math.abs(S.lanes[li] - player.y)) li = i;
            let best = null; for(const n of S.notes) if(n.state === 'wait' && n.lane === li && Math.abs(n.x - mx) < 150 && (!best || Math.abs(n.x - mx) < Math.abs(best.x - mx))) best = n;
            if(best && Math.abs(player.y - S.lanes[li]) < 220){
              const perfect = Math.abs(best.x - mx) < 60; best.state = 'hit'; S.combo++; S.hits++;
              st.bloom += M.song*(1 + 0.25*Math.min(S.combo, 8))*(perfect ? 1.5 : 1); SFX.chime(S.combo + best.lane);
              st.fx.push({ k: 'big', x: best.x, y: best.y, t: 0 }); if(perfect) st.fx.push({ k: 'txt', x: best.x, y: best.y - 50, t: 0, s: 'perfeito' });
              for(let i = 0; i < 8; i++) pop(planetCam.x + 200 + Math.random()*(planetVW() - 400), top + Math.random()*(bot - top)); // cascata de flores pela tela
            }
          }
          for(const n of S.notes) if(n.state === 'wait' && n.x < mx - 160){ n.state = 'miss'; S.combo = 0; }
          if(planetCam.x > S.end){
            if(S.hits >= S.n*0.7){ st.bloom += M.songBonus; player.hp = Math.min(player.maxHp, player.hp + 1); SFX.zone(); st.cap = { lines: ['a floresta cantou com você.'], t: 0 }; }
            st.song = null; st.ev = null; st.next = Math.max(st.next, planetCam.x + 2000);
          }
        }
        // ---- GUARDIÃO: acorda com 3 lanternas em ordem, leva a nave nas costas e deixa flores ----
        const G = st.guard;
        let mulT = 1;
        if(G){
          G.t += dt;
          if(G.state === 'sleep' && planetCam.x > G.x + 800){ // lanternas passaram sem acender todas
            st.guard = null; st.ev = null; st.next = Math.max(st.next, planetCam.x + 1500);
            if(++G.e.tries < 2){ st.retry = { e: G.e, x: planetCam.x + 9000 }; st.cap = { lines: ['o Guardião continua dormindo. ele ainda vai esperar.'], t: 0 }; }
          } else if(G.state === 'rise'){ if(G.t > 1.6){ G.state = 'swoop'; G.t = 0; }
          } else if(G.state === 'swoop'){ mulT = M.guard.mul; if(G.t > 1.0){
            G.state = 'ride'; G.t = 0; st.cap = { lines: ['segure firme: ele conhece o caminho.'], t: 0 };
            const n = Math.ceil((M.guard.dur*(planetSpeedNow || 700)*M.guard.mul + 2500)/60), mid = (top + bot)/2, ys = []; for(let i = 0; i < n; i++) ys.push(mid + 300*Math.sin(i*0.05));
            const sap = { x: planetCam.x + 800, w: 60, ys, on: false, ride: true }; st.saps.push(sap);
            for(let i = 4; i < n; i += 4) st.orbs.push({ x: sap.x + i*60, y: ys[i], got: false });
          } }
          else if(G.state === 'ride'){ mulT = M.guard.mul; player.invuln = Math.max(player.invuln, 0.2); if(G.t > M.guard.dur){ G.state = 'leave'; G.t = 0; } }
          else if(G.state === 'leave'){
            if(G.t > 1.6){ st.bloom += M.guard.reward; player.hp = Math.min(player.maxHp, player.hp + 1); SFX.zone(); st.fx.push({ k: 'big', x: player.x, y: player.y, t: 0 }); st.guard = null; st.ev = null; st.next = Math.max(st.next, planetCam.x + 2200); st.cap = { lines: ['o Guardião deixou flores por todo o caminho.'], t: 0 }; }
          }
        }
        planetSpeedMul += (mulT - planetSpeedMul)*Math.min(1, dt*3);
        // ---- CARDUME (ESPAÇO): voa até o mouse e acorda tudo num raio; dispersa a névoa seca ----
        st.swCd = Math.max(0, st.swCd - dt);
        const down = !!keys[' '];
        if(down && !st.swDown && st.swCd <= 0 && !st.send){
          const sc = planetScale();
          st.send = { t: 0, rx: Math.max(300, Math.min(planetVW() - 150, mouse.x/sc)), ty: Math.max(top + 40, Math.min(bot - 40, mouse.y/sc)), sx: player.x - planetCam.x, sy: player.y, done: false };
          st.swCd = M.swarm.cd; SFX.send();
        }
        st.swDown = down;
        if(st.send){
          const s = st.send; s.t += dt;
          if(!s.done && s.t >= M.swarm.travel){
            s.done = true; const wx = planetCam.x + s.rx, wy = s.ty, R = M.swarm.r, near = (o, extra) => Math.hypot(o.x - wx, o.y - wy) < R + (extra || 0);
            for(const b of st.buds) if(!b.got && near(b)) wakeBud(b);
            for(const f of st.fauna) if(!f.got && near(f)) wakeFauna(f);
            for(const l of st.lamps) if(!l.on && near(l)) wakeLamp(l);
            for(const c of st.clouds.filter(c => !c.got && near(c)).sort((a, b) => a.idx - b.idx)) wakeCloud(c);
            for(const m of st.mists) if(near(m, m.r)){ m.dead = true; pop(m.x, m.y, '200,255,220'); }
            st.mists = st.mists.filter(m => !m.dead);
            st.fx.push({ k: 'big', x: wx, y: wy, t: 0 }); SFX.zone();
          }
          if(s.t >= M.swarm.travel + 0.5) st.send = null;
        }
        // ---- fim: a Árvore-Mãe só floresce com a floresta acordada; senão a corrida se estende com uma clareira de botões ----
        if(!st.endChecked && !st.ev && planetCam.x >= planetCfg.bossAt - 2200){
          if(st.bloom >= M.goal){ st.endChecked = true; st.done = true; SFX.zone(); st.cap = { lines: ['a floresta acordou. ela nunca foi hostil: só estava dormindo.'], t: 0 }; }
          else if(st.ext >= M.maxExt) st.endChecked = true;
          else {
            st.ext++; planetCfg.bossAt += 7000; st.next = Math.max(st.next, planetCam.x + 4200);
            B.pat.clearing(M, st, planetCam.x + 2400, null, 0, top, bot);
            st.cap = { lines: ['a Árvore-Mãe ainda dorme. há botões por aqui: ainda dá tempo.'], t: 0 };
          }
        }
        if(st.done) st.tree = Math.min(1, st.tree + dt*0.5);
        const ahead = planetCam.x + planetVW() + 400, limit = planetCfg.bossAt - 800;
        while(!st.ev && st.next < ahead && st.next < limit) B.spawn(M);
        // ---- botões: tocar ou atirar um pulso faz florescer ----
        for(const b of st.buds){
          if(!b.got){
            let hit = Math.hypot(player.x - b.x, player.y - b.y) < pr + b.r;
            for(const bl of planetBullets) if(!bl.hit && Math.hypot(bl.x - b.x, bl.y - b.y) < bl.r + b.r + 8){ bl.hit = true; hit = true; }
            if(hit) wakeBud(b);
          } else if(b.a < 1) b.a = Math.min(1, b.a + dt*1.8);
        }
        // ---- seiva: ficar na trilha acorda a floresta; flores brotam por onde a nave passa ----
        for(const sp of st.saps){
          const i = (player.x - sp.x)/sp.w; sp.on = false;
          if(i >= 0 && i < sp.ys.length - 1){
            const k = Math.floor(i), f = i - k, y = sp.ys[k]*(1 - f) + sp.ys[k + 1]*f;
            if(Math.abs(player.y - y) < M.sapW*(sp.ride ? 1.5 : 1)){ sp.on = true; st.bloom += M.sapRate*(sp.ride ? M.guard.sapMul : 1)*dt; if(Math.random() < dt*6) pop(player.x - 40, y + (Math.random() - 0.5)*40); }
          }
        }
        for(const o of st.orbs) if(!o.got && Math.hypot(player.x - o.x, player.y - o.y) < pr + 34){ o.got = true; st.bloom += M.guard.orb; SFX.pickup(); pop(o.x, o.y, '255,230,140'); }
        for(const c of st.clouds) if(!c.got && Math.hypot(player.x - c.x, player.y - c.y) < pr + c.r) wakeCloud(c);
        st.clouds = st.clouds.filter(c => c.x > dead);
        for(const l of st.lamps){
          if(l.on){ l.a = Math.min(1, l.a + dt*1.5); continue; }
          if(Math.hypot(player.x - l.x, player.y - l.y) < M.lampR*(l.g ? 1.1 : 1)) wakeLamp(l);
        }
        for(const w of st.winds) if(player.x > w.x && player.x < w.x + w.w) player.y = clampY(player.y + w.v*(0.7 + 0.3*Math.sin(st.t*1.3 + w.ph))*dt); // vento
        for(const j of st.jellies){ // águas-vivas: empurram com suavidade, sem dano
          j.y = j.y0 + Math.sin(st.t*j.spd + j.ph)*j.amp;
          const dy = player.y - j.y;
          if(Math.hypot(player.x - j.x, dy) < j.r + pr) player.y = clampY(player.y + (dy >= 0 ? 1 : -1)*M.pushV*dt);
        }
        for(const m of st.mists){ // névoa seca: tira 1 de luz e murcha flores
          m.y = m.y0 + Math.sin(st.t*0.8 + m.ph)*60;
          if(Math.hypot(player.x - m.x, player.y - m.y) < m.r + pr && H.hurt(M, M.dmg.light, '#8a8f7a')){ st.bloom = Math.max(0, st.bloom - M.wither); st.fx.push({ k: 'wither', x: player.x, y: player.y, t: 0 }); }
        }
        for(const f of st.fauna){ // criaturas curiosas seguem sua altura; um pulso (ou toque) as faz brilhar
          f.glow = Math.max(0, f.glow - dt);
          if(f.x - player.x < 1600){ f.vy += Math.max(-1, Math.min(1, (player.y - f.y)/140))*400*dt; f.vy = Math.max(-200, Math.min(200, f.vy)); }
          f.vy *= 0.98; f.y += f.vy*dt; f.x -= 40*dt;
          if(!f.got){
            let hit = Math.hypot(player.x - f.x, player.y - f.y) < pr + f.r;
            for(const bl of planetBullets) if(!bl.hit && Math.hypot(bl.x - f.x, bl.y - f.y) < bl.r + f.r + 6){ bl.hit = true; hit = true; }
            if(hit) wakeFauna(f);
          }
        }
        for(const s of st.shards) if(Math.hypot(player.x - s.x, player.y - s.y) < pr + 26){ s.got = true; player.hp = Math.min(player.maxHp, player.hp + 1); SFX.pickup(); pop(s.x, s.y, '255,214,102'); }
        for(const q of st.fx) q.t += dt;
        st.buds = st.buds.filter(b => b.x > dead); st.saps = st.saps.filter(s => s.x + s.ys.length*s.w > dead); st.winds = st.winds.filter(w => w.x + w.w > dead);
        st.mists = st.mists.filter(m => m.x > dead); st.lamps = st.lamps.filter(l => l.x > dead); st.jellies = st.jellies.filter(j => j.x > dead - 200);
        st.fauna = st.fauna.filter(f => f.x > dead); st.shards = st.shards.filter(s => !s.got && s.x > dead); st.orbs = st.orbs.filter(o => !o.got && o.x > dead); st.fx = st.fx.filter(q => q.t < 1.4);
        planetLight = Math.min(1, st.bloom/M.goal);
      },
      drawWorld(M){
        const st = planetMechState, cx = planetCam.x, t = performance.now()/1000, vw = planetVW(), top = PLANET.skyTopY, bot = planetGroundY();
        if(!st.buds) return;
        ctx.save(); ctx.lineWidth = 3;
        const flower = (x, y, r, open, col) => { // flor aberta (open 0..1) com pétalas e brilho
          drawGlowSprite(ctx, col, x, y, r*(1.2 + 1.8*open), r*(1.2 + 1.8*open), 0.15 + 0.45*open);
          ctx.fillStyle = `rgba(${col},${0.5 + 0.4*open})`; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2;
          for(let i = 0; i < 6; i++){ const a = i*1.047 + t*0.2; ctx.beginPath(); ctx.ellipse(x + Math.cos(a)*r*0.6*open, y + Math.sin(a)*r*0.6*open, r*0.6, r*0.28, a, 0, 6.283); ctx.fill(); ctx.stroke(); }
          ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(x, y, r*0.3, 0, 6.283); ctx.fill();
        };
        const stag = (x, y, sc, glow, gallop, lying) => { // Guardião: cervo ancestral (deitado, de pé ou galopando); chifres brilham com `glow`
          ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
          drawGlowSprite(ctx, '170,255,200', 0, -30, 300*(0.5 + glow), 200*(0.5 + glow), 0.12 + 0.3*glow);
          ctx.fillStyle = 'rgba(20,60,50,0.95)'; ctx.strokeStyle = `rgba(180,255,200,${0.35 + 0.5*glow})`; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.ellipse(0, lying ? 20 : 0, 190, lying ? 70 : 85, 0, 0, 6.283); ctx.fill(); ctx.stroke();
          if(!lying) for(let i = 0; i < 4; i++){ const lx = -130 + i*86, sw = Math.sin(t*(gallop ? 9 : 1.5) + i*1.6)*(gallop ? 26 : 4); ctx.beginPath(); ctx.moveTo(lx, 60); ctx.lineTo(lx + sw, 160); ctx.stroke(); }
          const hx = 230, hy = lying ? 30 : -110;
          ctx.beginPath(); ctx.moveTo(150, lying ? 0 : -30); ctx.quadraticCurveTo(210, lying ? 10 : -90, hx, hy); ctx.lineWidth = 36; ctx.stroke(); ctx.lineWidth = 4;
          ctx.beginPath(); ctx.ellipse(hx + 20, hy, 52, 32, 0.15, 0, 6.283); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = `rgba(255,230,160,${0.25 + 0.7*glow})`; ctx.lineWidth = 5;
          const ant = (ax, ay, ang, len, d) => { const ex = ax + Math.cos(ang)*len, ey = ay + Math.sin(ang)*len; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + ex)/2 + 8, (ay + ey)/2 - 8, ex, ey); ctx.stroke(); if(d > 0){ ant(ex, ey, ang - 0.6, len*0.65, d - 1); ant(ex, ey, ang + 0.5, len*0.7, d - 1); } };
          ant(hx + 10, hy - 22, -1.9, 90, 3); ant(hx + 30, hy - 24, -1.2, 90, 3);
          ctx.fillStyle = `rgba(255,255,220,${0.3 + 0.7*glow})`; ctx.beginPath(); ctx.arc(hx + 40, hy - 4, 5, 0, 6.283); ctx.fill();
          ctx.restore();
        };
        for(const w of st.winds){ // vento: partículas fluindo
          const x0 = w.x - cx; if(x0 > vw + 50 || x0 + w.w < -50) continue;
          ctx.strokeStyle = 'rgba(200,255,230,0.22)'; ctx.lineWidth = 2;
          for(let i = 0; i < 18; i++){ const px = x0 + ((i*83 + t*120) % w.w), py = top + ((i*137 + t*(w.v > 0 ? 60 : -60)*3) % (bot - top) + (bot - top)) % (bot - top); ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + 30, py + Math.sign(w.v)*18, px + 60, py + Math.sign(w.v)*44); ctx.stroke(); }
        }
        for(const sp of st.saps){ // seiva: fita luminosa; mais forte quando a nave está nela
          const x0 = sp.x - cx; if(x0 > vw + 50 || x0 + sp.ys.length*sp.w < -50) continue;
          const path = () => { ctx.beginPath(); ctx.moveTo(x0, sp.ys[0]); for(let i = 1; i < sp.ys.length - 1; i++) ctx.quadraticCurveTo(x0 + i*sp.w, sp.ys[i], x0 + (i + 0.5)*sp.w, (sp.ys[i] + sp.ys[i + 1])/2); ctx.lineTo(x0 + (sp.ys.length - 1)*sp.w, sp.ys[sp.ys.length - 1]); };
          path(); ctx.strokeStyle = `rgba(${sp.ride ? '255,220,120' : '120,255,170'},${sp.on ? 0.3 : 0.14})`; ctx.lineWidth = M.sapW*2*(sp.ride ? 1.5 : 1); ctx.stroke();
          path(); ctx.strokeStyle = `rgba(${sp.ride ? '255,240,190' : '210,255,200'},${sp.on ? 0.95 : 0.5})`; ctx.lineWidth = 6; ctx.stroke();
        }
        for(const c of st.clouds){ // nuvens de pólen; a próxima da sequência pulsa
          const x = c.x - cx; if(x > vw + 100 || x < -100) continue;
          const ch = st.chains[c.chain], next = c.idx === (ch ? ch.last + 1 : 0);
          if(c.got) continue;
          drawGlowSprite(ctx, '255,230,140', x, c.y, c.r*1.6, c.r*1.6, 0.45);
          ctx.fillStyle = 'rgba(255,240,170,0.4)'; ctx.beginPath(); ctx.arc(x, c.y, c.r*(0.8 + 0.06*Math.sin(t*3 + c.idx)), 0, 6.283); ctx.fill();
          if(next){ ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.3*Math.sin(t*6)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, c.y, c.r + 10, 0, 6.283); ctx.stroke(); }
        }
        for(const j of st.jellies){ // águas-vivas gigantes
          const x = j.x - cx; if(x > vw + 300 || x < -300) continue;
          drawGlowSprite(ctx, '255,150,230', x, j.y, j.r*1.5, j.r*1.5, 0.22);
          ctx.fillStyle = 'rgba(255,150,230,0.12)'; ctx.strokeStyle = 'rgba(255,190,240,0.6)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(x, j.y, j.r, j.r*0.75, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          for(let k = 0; k < 6; k++){ const bx = x - j.r + k*j.r/2.5; ctx.beginPath(); ctx.moveTo(bx, j.y); ctx.quadraticCurveTo(bx + Math.sin(t*1.2 + k)*24, j.y + j.r*0.9, bx + Math.sin(t*1.1 + k*2)*34, j.y + j.r*1.8); ctx.stroke(); }
        }
        for(const m of st.mists){ // névoa seca: cinza, com folhas secas
          const x = m.x - cx; if(x > vw + 200 || x < -200) continue;
          for(let k = 0; k < 4; k++){ ctx.fillStyle = 'rgba(120,115,95,0.22)'; ctx.beginPath(); ctx.arc(x + Math.cos(t*0.7 + k*1.6)*m.r*0.4, m.y + Math.sin(t*0.6 + k*2.1)*m.r*0.35, m.r*(0.6 + 0.1*k), 0, 6.283); ctx.fill(); }
          ctx.fillStyle = 'rgba(170,150,90,0.7)'; for(let k = 0; k < 6; k++){ ctx.beginPath(); ctx.ellipse(x + Math.cos(t*0.9 + k)*m.r*0.7, m.y + Math.sin(t*0.8 + k*1.3)*m.r*0.6, 7, 3, t + k, 0, 6.283); ctx.fill(); }
        }
        for(const l of st.lamps){ // lanternas
          const x = l.x - cx; if(x > vw + 200 || x < -200) continue;
          if(l.a > 0){ drawGlowSprite(ctx, '255,214,120', x, l.y, 90 + 70*l.a, 90 + 70*l.a, 0.6*l.a); }
          ctx.strokeStyle = l.on ? '#ffe39a' : '#5d5a48'; ctx.lineWidth = 3; ctx.fillStyle = l.on ? 'rgba(255,230,150,0.9)' : 'rgba(40,40,32,0.85)';
          ctx.beginPath(); ctx.ellipse(x, l.y, 20, 28, 0, 0, 6.283); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x, l.y + 28); ctx.lineTo(x, l.y + 80); ctx.stroke();
          if(l.g){ // lanterna do Guardião: número da ordem; a próxima pulsa
            ctx.fillStyle = '#ffe9a8'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center'; ctx.fillText(String(l.order + 1), x, l.y + 8);
            if(!l.on && st.guard && l.order === st.guard.seq){ ctx.strokeStyle = `rgba(255,230,150,${0.5 + 0.4*Math.sin(t*6)})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, l.y, 46 + 6*Math.sin(t*6), 0, 6.283); ctx.stroke(); }
          }
        }
        for(const b of st.buds){ // botões: murchos até serem acordados
          const x = b.x - cx; if(x > vw + 100 || x < -100) continue;
          if(!b.got){
            ctx.strokeStyle = 'rgba(130,120,90,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, b.y + 40); ctx.quadraticCurveTo(x - 8, b.y + 14, x, b.y + 8); ctx.stroke();
            ctx.fillStyle = 'rgba(110,100,75,0.95)'; ctx.beginPath(); ctx.ellipse(x, b.y, b.r*0.7, b.r*0.9, 0.3, 0, 6.283); ctx.fill();
            drawGlowSprite(ctx, '255,230,160', x, b.y, b.r*1.6, b.r*1.6, 0.12 + 0.1*Math.sin(t*3 + b.ph)); // um brilho fraco chama o pulso
          } else flower(x, b.y, b.r, b.a, b.ph > 3.1 ? '255,160,230' : '160,255,200');
        }
        for(const f of st.fauna){ // criaturas curiosas
          const x = f.x - cx; if(x > vw + 100 || x < -150) continue;
          drawGlowSprite(ctx, '255,200,240', x, f.y, f.r*(2 + f.glow*2), f.r*(2 + f.glow*2), 0.25 + 0.5*f.glow);
          ctx.fillStyle = `rgba(150,90,130,${0.6 + 0.35*f.glow})`; ctx.strokeStyle = 'rgba(255,215,245,0.9)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(x, f.y, f.r*1.4, f.r, 0, 0, 6.283); ctx.fill(); ctx.stroke();
          for(let k = 0; k < 3; k++){ ctx.beginPath(); ctx.moveTo(x + f.r*1.2, f.y + (k - 1)*7); ctx.quadraticCurveTo(x + f.r*2.2, f.y + (k - 1)*16 + Math.sin(t*5 + f.ph + k)*9, x + f.r*3, f.y + (k - 1)*22 + Math.sin(t*4 + k)*12); ctx.stroke(); }
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - f.r*0.6, f.y - 3, 4.5, 0, 6.283); ctx.fill();
        }
        for(const s of st.shards){ const sx = s.x - cx, sy = s.y + Math.sin(t*3 + s.x)*6; drawGlowSprite(ctx, '255,214,102', sx, sy, 34, 34, 0.5); ctx.fillStyle = '#ffd666'; ctx.beginPath(); ctx.arc(sx, sy, 8, 0, 6.283); ctx.fill(); }
        const GD = st.guard; // Guardião: dorme, acorda, mergulha até a nave, carrega e se despede
        if(GD){
          const rideX = player.x - cx - 20, rideY = player.y + 90;
          let gx = GD.x - cx, gy = GD.y + 90, sc = 1.3, glow = 0.1, lying = true, gallop = false, alpha = 1;
          if(GD.state === 'rise'){ glow = Math.min(1, GD.t/1.6); lying = GD.t < 0.8; gy = GD.y + (lying ? 90 : 40); }
          else if(GD.state === 'swoop'){ const u = Math.min(1, GD.t/1.0), e = u*u*(3 - 2*u); gx = GD.x - cx + (rideX - (GD.x - cx))*e; gy = GD.y + 40 + (rideY - (GD.y + 40))*e; sc = 1.3 - 0.5*e; glow = 1; lying = false; gallop = u > 0.5; }
          else if(GD.state === 'ride'){ gx = rideX; gy = rideY; sc = 0.8; glow = 1; lying = false; gallop = true; }
          else if(GD.state === 'leave'){ const u = Math.min(1, GD.t/1.6); gx = rideX + u*900; gy = rideY - u*40; sc = 0.8; glow = 1; lying = false; gallop = true; alpha = 1 - u; }
          ctx.save(); ctx.globalAlpha = alpha; stag(gx, gy, sc, glow, gallop, lying); ctx.restore();
        }
        for(const o of st.orbs){ const x = o.x - cx; if(x > vw + 80 || x < -80) continue; drawGlowSprite(ctx, '255,230,140', x, o.y, 22, 22, 0.8); ctx.fillStyle = 'rgba(255,245,200,0.95)'; ctx.beginPath(); ctx.arc(x, o.y, 8, 0, 6.283); ctx.fill(); }
        const S = st.song;
        if(S){ // canto: três faixas e o anel onde se acerta; clique quando a flor chega ao anel da faixa mais próxima da nave
          const mkx = M.markerRel;
          for(let i = 0; i < 3; i++){
            ctx.strokeStyle = 'rgba(255,230,170,0.14)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, S.lanes[i]); ctx.lineTo(vw, S.lanes[i]); ctx.stroke();
            ctx.strokeStyle = 'rgba(255,240,190,0.85)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(mkx, S.lanes[i], 38, 0, 6.283); ctx.stroke();
          }
          for(const n of S.notes){
            const x = n.x - cx; if(x > vw + 80 || x < -80) continue;
            if(n.state === 'hit') flower(x, n.y, 30, 1, '255,200,120');
            else if(n.state === 'miss'){ ctx.fillStyle = 'rgba(120,115,95,0.7)'; ctx.beginPath(); ctx.arc(x, n.y, 18, 0, 6.283); ctx.fill(); }
            else { const near = 1 - Math.min(1, Math.abs(x - mkx)/400); drawGlowSprite(ctx, '255,220,140', x, n.y, 40 + 30*near, 40 + 30*near, 0.4 + 0.4*near); ctx.fillStyle = `rgba(255,235,170,${0.6 + 0.4*near})`; ctx.beginPath(); ctx.arc(x, n.y, 20 + 6*near, 0, 6.283); ctx.fill(); }
          }
        }
        for(let i = 0; i < 8; i++){ // cardume de vaga-lumes: acompanha a nave; ao comando (ESPAÇO) voa até o mouse, dispersa o que houver lá e volta
          const q = st.gbuf[Math.max(0, st.gbuf.length - 1 - Math.round((0.15 + 0.1*i)*30))]; if(!q) break;
          let fx = q.rx - 30 - 14*i + Math.sin(t*2 + i)*10, fy = q.y + Math.cos(t*1.7 + i*1.9)*26;
          const sd = st.send;
          if(sd){
            const tx = sd.rx + Math.cos(i*0.8 + t*6)*50, ty = sd.ty + Math.sin(i*0.8 + t*6)*50, tr = M.swarm.travel;
            const u = sd.t < tr ? 1 - Math.pow(1 - sd.t/tr, 3) : 1 - Math.min(1, (sd.t - tr)/0.5);
            fx += (tx - fx)*u; fy += (ty - fy)*u;
          }
          drawGlowSprite(ctx, '210,255,150', fx, fy, 9, 9, 0.55 + 0.3*Math.sin(t*3 + i));
        }
        for(const q of st.fx){ // brotos, flores gigantes, murchar e textos
          const x = q.x - cx, u = q.t/1.2;
          if(q.k === 'pop'){ for(let i = 0; i < 6; i++){ const a = i*1.047; drawGlowSprite(ctx, q.c, x + Math.cos(a)*u*40, q.y + Math.sin(a)*u*40, 9, 9, 0.8*(1 - u)); } }
          else if(q.k === 'big'){ drawGlowSprite(ctx, '255,200,240', x, q.y, 60 + 160*u, 60 + 160*u, 0.7*(1 - u)); }
          else if(q.k === 'wither'){ drawGlowSprite(ctx, '150,140,100', x, q.y, 40 + 50*u, 40 + 50*u, 0.6*(1 - u)); }
          else if(q.k === 'txt'){ ctx.fillStyle = `rgba(255,240,170,${1 - u})`; ctx.font = 'bold 28px monospace'; ctx.textAlign = 'center'; ctx.fillText(q.s, x, q.y - u*40); }
        }
        const tx = planetCfg.bossAt - 200 - cx; // Árvore-Mãe: silhueta ao fundo que floresce com a barra
        if(tx < vw + 900 && tx > -900){
          const pct = Math.min(1, st.bloom/M.goal), bl = Math.max(pct, st.tree);
          ctx.fillStyle = 'rgba(6,24,16,0.92)'; ctx.beginPath(); ctx.moveTo(tx - 160, bot + 40); ctx.quadraticCurveTo(tx - 50, bot - 400, tx - 70, 300); ctx.lineTo(tx + 70, 300); ctx.quadraticCurveTo(tx + 50, bot - 400, tx + 160, bot + 40); ctx.closePath(); ctx.fill();
          drawGlowSprite(ctx, '160,255,190', tx, 260, 520, 360, 0.1 + 0.45*bl);
          for(let i = 0; i < 40; i++){ const a = i*2.4; if(i/40 > bl) break; drawGlowSprite(ctx, i % 2 ? '255,160,230' : '200,255,170', tx + Math.cos(a)*(120 + (i*37 % 300)), 260 + Math.sin(a)*(80 + (i*53 % 160)), 14, 14, 0.7 + 0.2*Math.sin(t*2 + i)); }
        }
        ctx.restore();
      },
      drawFront(M){ // barra "floresta acordada", combo e legendas
        const st = planetMechState; if(!st.cap && st.bloom === undefined || planetPhase !== 'run') return;
        const pct = Math.min(1, st.bloom/M.goal), w = 360, x0 = canvas.width/2 - w/2;
        ctx.save(); ctx.textAlign = 'center'; ctx.font = '13px monospace'; ctx.fillStyle = 'rgba(215,226,255,0.9)'; ctx.fillText(`FLORESTA ACORDADA ${Math.round(pct*100)}%`, canvas.width/2, 96);
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x0, 104, w, 5); ctx.fillStyle = pct >= 1 ? '#ffd666' : '#9dffb0'; ctx.fillRect(x0, 104, w*pct, 5); ctx.restore();
        { // cardume (ESPAÇO): recarga
          const cd = st.swCd || 0, k = 1 - cd/M.swarm.cd, hx = 64, hy = canvas.height - 64;
          ctx.save(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.arc(hx, hy, 22, 0, 6.283); ctx.stroke();
          ctx.strokeStyle = cd > 0 ? 'rgba(210,255,150,0.45)' : 'rgba(210,255,150,0.95)'; ctx.beginPath(); ctx.arc(hx, hy, 22, -Math.PI/2, -Math.PI/2 + 6.283*k); ctx.stroke();
          ctx.fillStyle = 'rgba(215,226,255,0.85)'; ctx.font = '11px monospace'; ctx.textAlign = 'center'; ctx.fillText(cd > 0 ? cd.toFixed(1) + 's' : 'pronto', hx, hy + 4); ctx.fillText('ESPAÇO: cardume', hx + 30, hy + 40); ctx.restore();
        }
        if(st.song && st.song.combo > 1){ ctx.save(); ctx.textAlign = 'center'; ctx.font = 'bold 22px monospace'; ctx.fillStyle = '#ffe9a8'; ctx.fillText('COMBO ×' + st.song.combo, canvas.width/2, 140); ctx.restore(); }
        const c = st.cap; if(!c) return;
        const i = Math.floor(c.t/4.5); if(i >= c.lines.length) return;
        const p = c.t - i*4.5, a = Math.min(1, p*2.5, (4.5 - p)*2.5);
        hudSay(c.lines[i], '#d7e2ff', 1, a);
      },
    },
    // ENERGIA: quem não gasta energia não é visto. O medidor de SINAL sobe quando você atira e
    // se move rápido, e cai quando fica quieto. Com o sinal alto (acima de `wake`) as
    // sentinelas de gelo acordam e atiram em você, as faíscas (drones) passam a te buscar e o
    // chefe recarrega mais rápido. Com o sinal baixo, tudo dorme. Dilema: atirar acende o sinal.
    signal: {
      init(M){
        planetMechState = { signal: 15, sentinels: [], nextSent: 900, t: 0, blocks: [], nextBlock: 1300, geysers: [], nextGeyser: 1000, drops: [], dropT: 4, freeze: 0, gustT: 5, alarm: false, showHint: !signalHintShown };
        signalHintShown = true;
      },
      modifyPlayer(M, dt){ // congelamento do chefe: a nave fica pesada, mais ainda com o sinal alto
        const st = planetMechState;
        if(st.freeze > 0){ const d = Math.min(1, M.freeze.drag*(0.5 + st.signal/200)*dt); player.vx -= player.vx*d; player.vy -= player.vy*d; }
      },
      update(M, dt){
        const st = planetMechState, vw = planetVW(), sg = M.sentinel;
        st.t += dt;
        const shooting = mouse.held, sp = Math.min(1, Math.hypot(player.vx, player.vy)/300);
        st.signal = Math.max(0, Math.min(100, st.signal + ((shooting ? M.shootRate : 0) + M.moveRate*sp - M.cool*(shooting ? 0.3 : 1))*dt));
        const hot = Math.max(0, (st.signal - M.wake)/(100 - M.wake)); // 0 (dorme) .. 1 (sinal no máximo)
        if(planetBoss) planetBoss.shootCd -= dt * M.bossHaste * (st.signal/100);   // o chefe te enxerga pelo calor
        if(st.freeze > 0) st.freeze -= dt;
        if(st.signal > M.wake && !st.alarm){ st.alarm = true; SFX.signalAlarm(); } else if(st.signal < M.wake - 8) st.alarm = false;
        if((st.gustT -= dt) <= 0){ st.gustT = 6 + Math.random()*4; SFX.gust(); } // rajada de vento de gelo
        const rnd = (a, b) => a + Math.random()*(b - a), ahead = planetCam.x + vw + 200, limit = planetCfg.bossAt - 400, run = planetPhase === 'run';
        if(run && ahead > st.nextBlock && st.nextBlock < limit){ // gelo quebrável: laje de uma parede ou ponte com vão
          const x = st.nextBlock, top = planetTopY(x), gy = planetGroundY(x), span = gy - top;
          if(Math.random() < 0.35){
            const gap = rnd(190, 240), c = rnd(top + span*0.3, gy - span*0.3);
            st.blocks.push({ x, w: 54, y0: top - 40, y1: c - gap/2, free: 1, hp: 3, flash: 0 }, { x, w: 54, y0: c + gap/2, y1: gy + 40, free: 0, hp: 3, flash: 0 });
          } else if(Math.random() < 0.5) st.blocks.push({ x, w: 54, y0: top - 40, y1: top + span*rnd(0.5, 0.62), free: 1, hp: 3, flash: 0 });
          else st.blocks.push({ x, w: 54, y0: gy - span*rnd(0.5, 0.62), y1: gy + 40, free: 0, hp: 3, flash: 0 });
          st.nextBlock += rnd(1000, 1600);
        }
        if(run && ahead > st.nextGeyser && st.nextGeyser < limit){ // gêiseres de vapor fria nas paredes
          const x = st.nextGeyser; st.geysers.push({ x, side: Math.random() < 0.5 ? 0 : 1, t: rnd(0, 3), phase: 0, len: (planetGroundY(x) - planetTopY(x))*0.5 });
          st.nextGeyser += rnd(900, 1400);
        }
        if(run && (st.dropT -= dt) <= 0){ // estalactites caindo, com aviso
          st.dropT = rnd(3.5, 5.5); const side = Math.random() < 0.5 ? 0 : 1, x = planetCam.x + 40;
          st.drops.push({ x, y: side ? caveEdge(x, 1) - 26 : caveEdge(x, 0) + 26, side, t: 0, vx: 0 });
        }
        for(const g of st.geysers){
          g.t += dt; const m = g.t % 4.2, ph = m < 2.4 ? 0 : m < 3.2 ? 1 : 2;
          if(ph === 2 && g.phase !== 2) SFX.geyser();
          g.phase = ph;
          if(ph === 2 && player.invuln <= 0 && Math.abs(player.x - g.x) < 22 + player.r*0.5){
            const top = planetTopY(g.x), gy = planetGroundY(g.x), inBeam = g.side ? player.y > gy - g.len : player.y < top + g.len;
            if(inBeam) hurtPlanetPlayer('#cfeaff');
          }
        }
        for(const d of st.drops){
          d.t += dt;
          if(d.t > 1.0){ d.vx = Math.min(560, d.vx + 900*dt); d.x += d.vx*dt; }
          else if(Math.floor(d.t*10) !== Math.floor((d.t - dt)*10) && d.t < 1) { if(Math.random() < 0.15) SFX.iceDrip(); }
          if(d.t > 1.0 && player.invuln <= 0 && Math.hypot(player.x - (d.x + 30), player.y - d.y) < 22 + player.r*0.6) hurtPlanetPlayer('#bdf2ff');
        }
        st.drops = st.drops.filter(d => d.x < planetCam.x + vw + 120);
        const gone = planetCam.x - 150; st.geysers = st.geysers.filter(g => g.x > gone);
        st.blocks = st.blocks.filter(b => {
          if(b.hp <= 0){ planetScore += 15; spawnParticles(b.x + b.w/2, (b.y0 + b.y1)/2, '#cfeaff', 18); SFX.iceBreak(); return false; }
          if(b.x + b.w < gone) return false;
          if(b.flash > 0) b.flash -= dt;
          for(const bl of planetBullets){ if(!bl.hit && bl.x > b.x - bl.r && bl.x < b.x + b.w + bl.r && bl.y > b.y0 && bl.y < b.y1){ bl.hit = true; b.hp--; b.flash = 0.12; spawnParticles(bl.x, bl.y, '#cfeaff', 5); } }
          const nx = Math.max(b.x, Math.min(player.x, b.x + b.w)), ny = Math.max(b.y0, Math.min(player.y, b.y1));
          if(player.invuln <= 0 && Math.hypot(player.x - nx, player.y - ny) < player.r*0.7) hurtPlanetPlayer('#cfeaff');
          return true;
        });
        if(hot > 0) for(const e of planetEnemies) e.y += Math.max(-1, Math.min(1, (player.y - e.y)/40)) * M.seek * hot * dt; // faíscas buscam o calor
        if(planetPhase === 'run' && planetCam.x + vw + 200 > st.nextSent && st.nextSent < planetCfg.bossAt - 400){
          const x = st.nextSent, lo = planetTopY(x) + 60, hi = planetGroundY(x) - 60;
          st.sentinels.push({ x, y: lo + Math.random()*(hi - lo), r: sg.r, hp: sg.hp, shootCd: 1 + Math.random(), flash: 0, awake: 0, ph: Math.random()*6.28 });
          st.nextSent += (sg.gap[0] + Math.random()*(sg.gap[1] - sg.gap[0])) * (1 - 0.15*Math.max(0, planetZoneIdx));
        }
        if(planetPhase !== 'run') st.sentinels = st.sentinels.filter(s => s.x > planetCam.x - 150); // na luta, só as que já existem
        st.sentinels = st.sentinels.filter(s => {
          if(s.hp <= 0){ planetScore += 40; spawnParticles(s.x, s.y, '#bdf2ff', 16); SFX.enemyDeath(); return false; }
          if(s.x < planetCam.x - 150) return false;
          s.y += Math.sin(st.t*0.7 + s.ph)*18*dt; if(s.flash > 0) s.flash -= dt;
          s.awake += ((st.signal > M.wake ? 1 : 0) - s.awake)*Math.min(1, dt*4);
          for(const b of planetBullets){ // tiros do jogador
            if(!b.hit && Math.hypot(b.x - s.x, b.y - s.y) < b.r + s.r){ b.hit = true; s.hp--; s.flash = 0.12; spawnParticles(b.x, b.y, '#9fd8ff', 5); }
          }
          s.shootCd -= dt;
          if(s.awake > 0.6 && s.shootCd <= 0 && s.x < planetCam.x + vw - 30){
            s.shootCd = sg.cdMax - (sg.cdMax - sg.cdMin)*hot;
            const ang = Math.atan2(player.y - s.y, player.x - s.x);
            planetEnemyFire({ x: s.x, y: s.y, vx: Math.cos(ang)*sg.speed, vy: Math.sin(ang)*sg.speed, r: 5 });
          }
          if(player.invuln <= 0 && Math.hypot(player.x - s.x, player.y - s.y) < s.r + player.r*0.7) hurtPlanetPlayer('#9be8ff');
          return true;
        });
      },
      drawWorld(M){ // lajes de gelo, gêiseres, estalactites e sentinelas (coordenadas do mundo, relativas à câmera)
        const st = planetMechState, vwD = planetVW();
        for(const b of st.blocks){
          const bx = b.x - planetCam.x, by0 = b.y0 - planetCam.y, by1 = b.y1 - planetCam.y;
          if(bx > vwD + 80 || bx + b.w < -80) continue;
          const fe = b.free ? by1 : by0, d = b.free ? -1 : 1; // d aponta do fim livre para dentro da laje
          ctx.beginPath(); ctx.moveTo(bx, b.free ? by0 : by1); ctx.lineTo(bx + b.w, b.free ? by0 : by1);
          ctx.lineTo(bx + b.w, fe + d*14); ctx.lineTo(bx + b.w*0.75, fe); ctx.lineTo(bx + b.w*0.5, fe + d*10); ctx.lineTo(bx + b.w*0.25, fe); ctx.lineTo(bx, fe + d*14); ctx.closePath();
          ctx.fillStyle = b.flash > 0 ? 'rgba(255,255,255,0.9)' : 'rgba(150,210,245,0.6)'; ctx.fill();
          ctx.strokeStyle = 'rgba(220,245,255,0.9)'; ctx.lineWidth = 2; ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; // faceta e rachaduras (mais com menos vida)
          ctx.beginPath(); ctx.moveTo(bx + b.w*0.3, by0); ctx.lineTo(bx + b.w*0.3, by1); ctx.stroke();
          for(let i = 0; i < 3 - b.hp; i++){ const cy = fe + d*(24 + i*26); ctx.beginPath(); ctx.moveTo(bx, cy); ctx.lineTo(bx + b.w*0.5, cy + 8); ctx.lineTo(bx + b.w, cy - 4); ctx.stroke(); }
        }
        for(const g of st.geysers){
          const gx = g.x - planetCam.x, top = planetTopY(g.x), gy = planetGroundY(g.x), wy = (g.side ? gy : top) - planetCam.y, dir = g.side ? -1 : 1;
          if(gx > vwD + 80 || gx < -80) continue;
          ctx.fillStyle = '#0a1c30'; ctx.beginPath(); ctx.arc(gx, wy, 16, 0, Math.PI*2); ctx.fill(); // boca no gelo
          ctx.strokeStyle = 'rgba(190,235,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
          const m = g.t % 4.2;
          if(g.phase === 2){ // jorro: coluna de vapor
            const k = 1 - (m - 3.2); ctx.fillStyle = `rgba(210,240,255,${0.28*k + 0.1})`; ctx.fillRect(gx - 18, g.side ? wy - g.len : wy, 36, g.len);
            ctx.fillStyle = `rgba(255,255,255,${0.3*k})`; ctx.fillRect(gx - 8, g.side ? wy - g.len : wy, 16, g.len);
          }
          const puffs = g.phase === 0 ? 2 : g.phase === 1 ? 5 : 3;
          for(let i = 0; i < puffs; i++){ const u = ((st.t*(g.phase === 1 ? 1.6 : 0.7) + i/puffs) % 1); drawGlowSprite(ctx, '200,230,255', gx + Math.sin(i*2.3 + st.t)*6 + (g.phase === 1 ? (Math.random() - 0.5)*4 : 0), wy + dir*u*(g.phase === 1 ? 60 : 36), 14 + u*10, 14 + u*10, 0.32*(1 - u)); }
        }
        for(const d of st.drops){
          const dx = d.x - planetCam.x, dy = d.y - planetCam.y, shake = d.t < 1 ? Math.sin(d.t*60)*1.5 : 0;
          if(d.t < 1){ ctx.strokeStyle = `rgba(190,235,255,${0.12 + 0.12*Math.sin(d.t*14)})`; ctx.lineWidth = 2; ctx.setLineDash([8, 10]); ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(vwD + 40, dy); ctx.stroke(); ctx.setLineDash([]); }
          ctx.fillStyle = 'rgba(210,242,255,0.95)'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(dx, dy - 8 + shake); ctx.lineTo(dx + 62, dy); ctx.lineTo(dx, dy + 8 + shake); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        for(const s of planetMechState.sentinels){
          const sx = s.x - planetCam.x, sy = s.y - planetCam.y, aw = s.awake, r = s.r;
          if(sx < -r*2 || sx > planetVW() + r*2) continue;
          ctx.save(); ctx.translate(sx, sy); ctx.rotate(planetMechState.t*0.4 + s.ph);
          ctx.beginPath(); for(let i = 0; i < 6; i++){ const a = i*Math.PI/3; ctx.lineTo(Math.cos(a)*r, Math.sin(a)*r); } ctx.closePath();
          const g = ctx.createLinearGradient(-r, -r, r, r); g.addColorStop(0, '#5aa4d8'); g.addColorStop(1, '#14304f');
          ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = s.flash > 0 ? '#ffffff' : 'rgba(190,235,255,0.85)'; ctx.lineWidth = 2; ctx.stroke();
          const cr = Math.round(43 + 212*aw), cg = Math.round(95 + 27*aw), cb = Math.round(138 - 69*aw); // núcleo: azul dormente -> laranja acordado
          const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, r*0.9);
          hg.addColorStop(0, `rgba(${cr},${cg},${cb},${0.35 + 0.5*aw})`); hg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
          ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 0, r*0.9, 0, Math.PI*2); ctx.fill();
          ctx.fillStyle = s.flash > 0 ? '#ffffff' : `rgb(${cr},${cg},${cb})`; ctx.beginPath(); ctx.arc(0, 0, r*0.38, 0, Math.PI*2); ctx.fill();
          if(aw > 0.05){ ctx.strokeStyle = `rgba(255,130,80,${0.55*aw})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r*(1.35 + 0.1*Math.sin(planetMechState.t*6)), 0, Math.PI*2); ctx.stroke(); }
          ctx.restore();
        }
      },
      drawFront(M){ // medidor de sinal e clarão nas bordas quando o sinal está alto
        const st = planetMechState, W = canvas.width, H = canvas.height, hot = Math.max(0, (st.signal - M.wake)/(100 - M.wake));
        if(hot > 0.02){
          const vg = ctx.createRadialGradient(W/2, H/2, H*0.35, W/2, H/2, H*0.9);
          vg.addColorStop(0, 'rgba(255,120,70,0)'); vg.addColorStop(1, `rgba(255,120,70,${0.22*hot*(0.8 + 0.2*Math.sin(st.t*8))})`);
          ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
        }
        if(st.freeze > 0){ // congelamento: bordas de gelo e aviso
          const fk = Math.min(1, st.freeze/0.6); ctx.fillStyle = `rgba(190,235,255,${0.22*fk})`;
          ctx.fillRect(0, 0, W, 46); ctx.fillRect(0, H - 46, W, 46); ctx.fillRect(0, 0, 46, H); ctx.fillRect(W - 46, 0, 46, H);
          ctx.fillStyle = `rgba(220,245,255,${0.4 + 0.5*fk})`; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center'; ctx.fillText('CONGELADO — O SINAL TE DENUNCIOU', W/2, H*0.16); ctx.textAlign = 'left';
        }
        if(st.showHint && st.t < 9){ // dica na primeira descida
          const a = Math.min(1, st.t/0.8, (9 - st.t)/1);
          hudSay(['ATIRAR E CORRER ACENDEM O SINAL. FIQUE QUIETO PARA ESFRIAR.', 'ACIMA DO LIMITE (|), AS SENTINELAS E O CHEFE TE ENXERGAM.'], '#bdf2ff', 3, a, true);
        }
        const bw = 220, bh = 12, bx = hudLeft(), by = H - 34, f = st.signal/100;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
        const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        bg.addColorStop(0, '#6fe6ff'); bg.addColorStop(M.wake/100, '#ffd27a'); bg.addColorStop(1, '#ff5d5d');
        ctx.fillStyle = bg; ctx.fillRect(bx, by, bw*f, bh);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
        ctx.beginPath(); ctx.moveTo(bx + bw*M.wake/100, by - 4); ctx.lineTo(bx + bw*M.wake/100, by + bh + 4); ctx.stroke(); // limite: acima dele tudo acorda
        ctx.fillStyle = st.signal > M.wake ? '#ff9f7a' : '#bdf2ff'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left';
        ctx.fillText(st.signal > M.wake ? 'SINAL ALTO — ELES TE ENXERGAM' : 'SINAL', bx, by - 8);
        ctx.restore();
      },
    },
    // CONSCIÊNCIA: o PULSO é o sinal do Nó. Sobe ao atirar e ao matar; desce quando a nave fica quieta.
    // O humor do rosto (calm / uneasy / furious) vem do pulso: muda falas, expressão e a velocidade dos ataques.
    // O chefe também usa aqui o apagão e o poço gravitacional (planetMechState.blackout / wells).
    pulse: {
      init(M){
        planetMechState = { pulse: 10, mood: 'calm', cdMult: M.calmCdMult, t: 0, speechT: M.speechEvery, wells: [], blackout: 0, phase: -1, say: null, hint: !pulseHintShown };
        pulseHintShown = true; planetEnd = null;
      },
      onKill(M){ planetMechState.pulse = Math.min(100, planetMechState.pulse + M.killGain); },
      modifyPlayer(M, dt){ // poço gravitacional do chefe
        for(const w of planetMechState.wells){
          const dxw = w.x - player.x, dyw = w.y - player.y, d = Math.hypot(dxw, dyw);
          if(d < w.range && d > 4){ const f = M.well.force * (1 - d / w.range); player.vx += dxw / d * f * dt; player.vy += dyw / d * f * dt; }
        }
      },
      update(M, dt){
        const st = planetMechState; st.t += dt;
        const shooting = mouse.held;
        st.pulse = Math.max(0, Math.min(100, st.pulse + (shooting ? M.shootRate : 0)*dt - M.cool*(shooting ? 0.3 : 1)*dt));
        const mood = st.pulse >= M.mood.furious ? 'furious' : st.pulse >= M.mood.uneasy ? 'uneasy' : 'calm';
        if(mood !== st.mood){ if(mood === 'furious') SFX.signalAlarm(); st.mood = mood; }
        st.cdMult = mood === 'furious' ? M.furiousCdMult : mood === 'calm' ? M.calmCdMult : 1;
        if(st.blackout > 0) st.blackout -= dt;
        for(const w of st.wells){ w.t += dt; w.x = planetCam.x + w.ox; }
        st.wells = st.wells.filter(w => w.t < w.life);
        if(st.say){ st.say.t += dt; if(st.say.t > st.say.dur) st.say = null; }
        const B = planetCfg.boss;
        if(planetBoss && planetPhase === 'boss'){
          let idx = 0; for(let i = 0; i < B.phases.length; i++) if(planetBoss.hp <= planetBoss.maxHp*B.phases[i].at) idx = i;
          if(idx > st.phase){ st.phase = idx; st.say = { text: B.phases[idx].say, t: 0, dur: 5, big: true }; st.speechT = M.speechEvery; }
          else if((st.speechT -= dt) <= 0){ const L = M.speech[st.mood]; st.say = { text: L[Math.floor(Math.random()*L.length)], t: 0, dur: 4 }; st.speechT = M.speechEvery; }
        }
      },
      drawFront(M){
        const st = planetMechState, sc = planetScale(), W = canvas.width, H = canvas.height, tt = performance.now()/1000;
        if(st.mood !== 'calm'){ // bordas: violeta inquieto, laranja furioso
          const hot = Math.max(0, Math.min(1, (st.pulse - M.mood.uneasy)/(100 - M.mood.uneasy))), rgb = st.mood === 'furious' ? '255,110,70' : '150,110,255';
          const vg = ctx.createRadialGradient(W/2, H/2, H*0.35, W/2, H/2, H*0.9);
          vg.addColorStop(0, `rgba(${rgb},0)`); vg.addColorStop(1, `rgba(${rgb},${(0.1 + 0.16*hot)*(0.85 + 0.15*Math.sin(tt*8))})`);
          ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
        }
        for(const w of st.wells){ // poços gravitacionais: anéis que se fecham no centro
          const wx = (w.x - planetCam.x)*sc, wy = (w.y - planetCam.y)*sc, fade = Math.min(1, w.t/0.5) * Math.min(1, (w.life - w.t)/0.6);
          for(let i = 0; i < 3; i++){ const ph = (tt*0.6 + i/3) % 1; ctx.strokeStyle = `rgba(190,170,255,${0.4*ph*fade})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(wx, wy, w.range*(1 - ph)*sc, 0, Math.PI*2); ctx.stroke(); }
          ctx.fillStyle = `rgba(10,6,30,${0.9*fade})`; ctx.beginPath(); ctx.arc(wx, wy, 14*sc, 0, Math.PI*2); ctx.fill();
        }
        if(st.blackout > 0){ // apagão: só um círculo de luz em volta da nave
          const px = (player.x - planetCam.x)*sc, py = (player.y - planetCam.y)*sc, R = 190*sc, k = Math.min(1, st.blackout/0.5);
          const g = ctx.createRadialGradient(px, py, R*0.25, px, py, R);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.94*k})`);
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        if(st.say){ // fala do rosto
          const s = st.say, a = Math.min(1, s.t/0.4, (s.dur - s.t)/0.6);
          hudSay(s.text, s.big ? '#ffd27a' : (st.mood === 'furious' ? '#ff9f7a' : '#d6c4ff'), s.big ? 4 : 2, Math.max(0, a), s.big);
        }
        if(st.hint && st.t < 9){ // dica na primeira vez
          const a = Math.min(1, st.t/0.8, (9 - st.t)/1);
          hudSay(['ATIRAR ACENDE O PULSO. FIQUE QUIETO PARA ACALMAR O ROSTO.', 'CALADO ELE FALA. GRITANDO, ELE ATACA MAIS RÁPIDO.'], '#d6c4ff', 3, a, true);
        }
        const bw = 220, bh = 12, bx = hudLeft(), by = H - 34, f = st.pulse/100, lab = { calm: 'CALMO', uneasy: 'INQUIETO', furious: 'FURIOSO' }[st.mood];
        ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
        const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0); bg.addColorStop(0, '#9a7bff'); bg.addColorStop(M.mood.uneasy/100, '#d6a8ff'); bg.addColorStop(M.mood.furious/100, '#ffd27a'); bg.addColorStop(1, '#ff5d5d');
        ctx.fillStyle = bg; ctx.fillRect(bx, by, bw*f, bh);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
        ctx.beginPath(); for(const m of [M.mood.uneasy, M.mood.furious]){ ctx.moveTo(bx + bw*m/100, by - 3); ctx.lineTo(bx + bw*m/100, by + bh + 3); } ctx.stroke();
        ctx.fillStyle = st.mood === 'furious' ? '#ff9f7a' : '#d6c4ff'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left'; ctx.fillText('PULSO — ' + lab, bx, by - 8); ctx.restore();
      },
    },
    // TEMPO: a nave pode PARAR O TEMPO (barra TEMPO cheia + ESPAÇO): tiros, drones, torres e o chefe congelam por
    // `stopTime` segundos, enquanto você se move e atira. O chefe (O Ancião dos Anéis) usa zonas de tempo, rebobinar
    // que cura (as âncoras cancelam a cura), eco do passado (cópia da nave de 4 s atrás) e cortinas de areia.
    chrono: {
      init(M){
        planetMechState = { charge: M.startCharge, stop: 0, t: 0, histT: 0, bossT: 0, hist: [], bossHp: [], zones: [], anchors: [], ghosts: [], rewind: null, phase: -1, say: null, hint: true, q: [], spiral: null, chase: null };
        planetSpeedMul = 1;
      },
      onKill(M){ const st = planetMechState; st.charge = Math.min(100, st.charge + M.killCharge); },
      onKey(M, e){
        const st = planetMechState;
        if(e.key !== ' ' || st.charge < 100 || st.stop > 0 || (planetPhase !== 'run' && planetPhase !== 'boss')) return;
        e.preventDefault(); st.stop = M.stopTime; st.charge = 0; st.stopFlash = 0.35; SFX.signalAlarm();
      },
      modifyPlayer(M, dt){ // zonas de tempo também afetam a nave: lenta dentro da bolha azul, rápida dentro da âmbar
        const st = planetMechState; if(st.stop > 0) return;
        for(const z of st.zones){
          if(Math.hypot(player.x - z.x, player.y - z.y) > z.r) continue;
          const k = Math.pow(z.kind === 'slow' ? 0.9 : 1.02, dt*60); player.vx *= k; player.vy *= k;
        }
      },
      attack(M, atk, b, enr){ // ataques do chefe (devolve true se tratou o ataque)
        const st = planetMechState, BC = planetCfg.boss, sc = planetScale(), W = canvas.width/sc;
        if(atk === 'zone'){
          for(let i = 0; i < BC.zone.count; i++) st.zones.push({ kind: (i + Math.floor(Math.random()*2)) % 2 ? 'slow' : 'fast', ox: W*(0.3 + 0.55*Math.random()), y: planetTopY(planetCam.x) + 80 + Math.random()*(planetGroundY(planetCam.x) - planetTopY(planetCam.x) - 160), x: 0, r: BC.zone.r, life: BC.zone.life, t: 0 });
          b.shootCd = BC.zone.cd*enr; return true;
        }
        if(atk === 'rewind' || atk === 'finale'){
          if(st.rewind) return false;
          const R = BC[atk]; st.rewind = { t: R.dur, dur: R.dur, healFrac: R.healFrac, cancelled: false, n: R.anchors };
          for(let i = 0; i < R.anchors; i++) st.anchors.push({ ox: W*(0.3 + 0.6*Math.random()), y: planetTopY(planetCam.x) + 60 + Math.random()*(planetGroundY(planetCam.x) - planetTopY(planetCam.x) - 120), x: 0, hp: 3, r: 18 });
          for(const e of planetEnemyBullets){ e.vx = -e.vx; e.vy = -e.vy; } // os tiros voltam pelo caminho de onde vieram
          st.say = { text: atk === 'finale' ? 'O ÚLTIMO INSTANTE. DESTRUA TODAS AS ÂNCORAS!' : 'O TEMPO VOLTA. DESTRUA AS ÂNCORAS!', t: 0, dur: R.dur + 0.6, big: true };
          SFX.signalAlarm(); b.shootCd = R.dur + R.cd*enr; return true;
        }
        const aim = () => Math.atan2(player.y - b.y, player.x - b.x), fire = (a, sp, r) => planetEnemyFire({ x: b.x - b.r*0.6, y: b.y, vx: Math.cos(a)*sp, vy: Math.sin(a)*sp, r: r || 5 });
        if(atk === 'aimed'){ // rajada mirada: 3 tiros rápidos em leque curto, três vezes seguidas
          const A = BC.aimed;
          for(let k = 0; k < 3; k++) st.q.push({ t: k*0.28, fn: () => { if(!planetBoss) return; const a = aim(); for(let i = 0; i < A.count; i++) fire(a + (i - (A.count - 1)/2)*A.spread, A.speed, 5); } });
          b.shootCd = A.cd*enr + 0.6; return true;
        }
        if(atk === 'spiral'){ if(st.spiral) return false; st.spiral = { t: BC.spiral.dur, a: Math.random()*6.28, fireT: 0 }; b.shootCd = BC.spiral.dur + BC.spiral.cd*enr; return true; }
        if(atk === 'ring'){ // dois anéis seguidos, o segundo deslocado, cada um com uma abertura
          const R = BC.ring;
          for(let k = 0; k < 2; k++) st.q.push({ t: k*0.7, fn: () => { if(!planetBoss) return; const gap = Math.random()*6.28; for(let i = 0; i < R.count; i++){ const a = i/R.count*6.28 + k*Math.PI/R.count; let d = Math.abs(((a - gap + 3.14) % 6.28 + 6.28) % 6.28 - 3.14); if(d > 0.42) fire(a, R.speed, 6); } } });
          b.shootCd = R.cd*enr + 1.0; return true;
        }
        if(atk === 'chase'){ // perseguição em alta velocidade: o cenário dispara, obstáculos vêm, o chefe atira para trás
          if(st.chase || st.rewind) return false;
          st.chase = { t: BC.chase.dur, spawnT: 0.6, fireT: 1.2, hp0: player.hp };
          st.say = { text: 'ELE FOGE! PERSIGA O ANCIÃO — DESVIE E ATIRE!', t: 0, dur: 3, big: true };
          b.shootCd = BC.chase.dur + 1.2; return true;
        }
        if(atk === 'echo'){ st.ghosts.push({ life: BC.echo.life, t: 0, fireT: 0.6, x: 0, y: 0, ok: false }); b.shootCd = BC.echo.cd*enr; return true; }
        if(atk === 'sand'){
          const top = planetTopY(planetCam.x) + 20, bot = planetGroundY(planetCam.x) - 20, gapY = top + BC.sand.gap/2 + Math.random()*(bot - top - BC.sand.gap);
          for(let y = top; y <= bot; y += 34) if(Math.abs(y - gapY) > BC.sand.gap/2) planetEnemyFire({ x: planetCam.x + W + 20, y, vx: -BC.sand.speed, vy: 0, r: 8 });
          b.shootCd = BC.sand.cd*enr; return true;
        }
        return false;
      },
      update(M, dt){
        const st = planetMechState, B = planetCfg.boss, b = planetBoss; st.t += dt;
        if(st.stopFlash > 0) st.stopFlash -= dt;
        const frozen = st.stop > 0, edt = frozen ? 0 : dt;
        if(frozen) st.stop -= dt; else st.charge = Math.min(100, st.charge + M.chargeRate*dt);
        // histórico da nave (posição relativa à câmera) e da vida do chefe
        st.histT += dt; if(st.histT >= 0.05){ st.histT = 0; st.hist.push({ t: st.t, x: player.x - planetCam.x, y: player.y }); }
        while(st.hist.length && st.t - st.hist[0].t > 8) st.hist.shift();
        if(b){ st.bossT += dt; if(st.bossT >= 0.25){ st.bossT = 0; st.bossHp.push({ t: st.t, hp: b.hp }); } while(st.bossHp.length && st.t - st.bossHp[0].t > 8) st.bossHp.shift(); }
        // zonas de tempo: posição presa à tela; mudam a velocidade dos tiros inimigos que passam por dentro
        for(const z of st.zones){ z.t += edt; z.x = planetCam.x + z.ox; }
        st.zones = st.zones.filter(z => z.t < z.life);
        if(!frozen) for(const e of planetEnemyBullets){
          const z = st.zones.find(q => Math.hypot(e.x - q.x, e.y - q.y) < q.r), f = z ? (z.kind === 'slow' ? M.zone.slow : M.zone.fast) : 1;
          if((e._zf || 1) !== f){ const k = f/(e._zf || 1); e.vx *= k; e.vy *= k; e._zf = f; }
        }
        // âncoras: tiros do jogador as destroem
        for(const a of st.anchors){ a.x = planetCam.x + a.ox; }
        for(const pb of planetBullets){
          const a = st.anchors.find(q => q.hp > 0 && Math.hypot(pb.x - q.x, pb.y - q.y) < q.r + (pb.r || 4));
          if(a){ a.hp--; pb.x = -1e7; spawnParticles(a.x, a.y, '#7fe8ff', 6); if(a.hp <= 0){ st.charge = Math.min(100, st.charge + M.anchorCharge); spawnParticles(a.x, a.y, '#ffffff', 14); } }
        }
        st.anchors = st.anchors.filter(a => a.hp > 0);
        // rebobinar: se todas as âncoras caírem, a cura é cancelada; senão o Ancião recupera vida ao terminar
        const R = st.rewind;
        if(R){
          if(!R.cancelled && !st.anchors.length){ R.cancelled = true; st.say = { text: 'PASSADO QUEBRADO', t: 0, dur: 2, big: true }; }
          R.t -= edt;
          if(R.t <= 0){
            if(b){
              if(R.cancelled){ b.shootCd += 1.2; spawnParticles(b.x, b.y, '#7fe8ff', 24); }
              else {
                const maxPast = st.bossHp.reduce((m, h) => Math.max(m, h.hp), b.hp), lost = Math.max(0, maxPast - b.hp);
                b.hp = Math.min(b.maxHp, b.hp + Math.max(b.maxHp*0.03, Math.min(lost, b.maxHp*R.healFrac)));
                spawnParticles(b.x, b.y, '#ffd27a', 30); st.say = { text: 'O ANCIÃO SE REFEZ', t: 0, dur: 2, big: false };
              }
            }
            for(const e of planetEnemyBullets){ e.vx = -e.vx; e.vy = -e.vy; } // os tiros que sobraram voltam a seguir adiante
            st.anchors = []; st.rewind = null;
          }
        }
        // eco do passado: cópia da nave de 4 s atrás; encosta e atira
        for(const gh of st.ghosts){
          gh.t += edt; gh.fireT -= edt;
          const want = st.t - B.echo.delay, s = st.hist.find(h => h.t >= want) || st.hist[0];
          if(s){ gh.ok = true; gh.x = planetCam.x + s.x; gh.y = s.y; }
          if(gh.ok && gh.fireT <= 0){ gh.fireT = B.echo.fireEvery; const a = Math.atan2(player.y - gh.y, player.x - gh.x); planetEnemyFire({ x: gh.x, y: gh.y, vx: Math.cos(a)*B.echo.speed, vy: Math.sin(a)*B.echo.speed, r: 5 }); }
          if(gh.ok && player.invuln <= 0 && Math.hypot(player.x - gh.x, player.y - gh.y) < player.r + 10){ player.hp--; player.invuln = 1.1*DK.invuln; SFX.playerHit(); spawnParticles(player.x, player.y, '#7fe8ff', 10); }
        }
        st.ghosts = st.ghosts.filter(gh => gh.t < gh.life);
        // fila de disparos agendados (rajadas e anéis)
        st.q = st.q.filter(e => { e.t -= edt; if(e.t > 0) return true; e.fn(); return false; });
        // espiral giratória
        if(st.spiral && b){
          const S = st.spiral; S.t -= edt; S.fireT -= edt; S.a += edt*2.1;
          if(S.fireT <= 0){ S.fireT = 0.085; for(let k = 0; k < 2; k++){ const a = S.a + k*Math.PI; planetEnemyFire({ x: b.x, y: b.y, vx: Math.cos(a)*B.spiral.speed, vy: Math.sin(a)*B.spiral.speed, r: 5 }); } }
          if(S.t <= 0) st.spiral = null;
        }
        // PERSEGUIÇÃO: cenário em alta velocidade, obstáculos densos, o chefe atira para trás
        const C = st.chase;
        if(C && b){
          planetSpeedMul = B.chase.mul; C.t -= dt; C.spawnT -= dt; C.fireT -= edt;
          if(C.spawnT <= 0){
            C.spawnT = B.chase.spawn*(0.7 + Math.random()*0.6);
            const sx = planetCam.x + planetVW() + 80, top = planetTopY(sx) + 40, bot = planetGroundY(sx) - 50, ry = () => top + Math.random()*(bot - top), roll = Math.random();
            if(roll < 0.5) planetObstacles.push({ x: sx, y: ry(), r: 22 + Math.random()*14, z: 0 });
            else if(roll < 0.78){ const up = Math.random() < 0.5; planetSpikes.push({ x: sx, w: 34, h: 50 + Math.random()*20, up, z: 0 }); }
            else { const gy = top + 70 + Math.random()*(bot - top - 140); planetObstacles.push({ x: sx, y: gy - 105, r: 26, z: 0 }, { x: sx, y: gy + 105, r: 26, z: 0 }); } // portão com abertura no meio
          }
          if(C.fireT <= 0){ C.fireT = B.chase.fire; const a = Math.atan2(player.y - b.y, player.x - b.x); for(const o of [-0.22, 0, 0.22]) planetEnemyFire({ x: b.x - b.r*0.6, y: b.y, vx: Math.cos(a + o)*400, vy: Math.sin(a + o)*400, r: 5 }); }
          if(C.t <= 0){
            planetSpeedMul = 1; st.chase = null; b.shootCd = 1.0;
            if(player.hp >= C.hp0){ b.hp = Math.max(1, b.hp - b.maxHp*0.08); spawnParticles(b.x, b.y, '#ffffff', 26); st.say = { text: 'O ANCIÃO TROPEÇOU', t: 0, dur: 2.4, big: true }; }
          }
        } else if(C && !b){ planetSpeedMul = 1; st.chase = null; }
        // fases do chefe: fala ao entrar em cada uma
        if(b && planetPhase === 'boss'){
          let idx = 0; for(let i = 0; i < B.phases.length; i++) if(b.hp <= b.maxHp*B.phases[i].at) idx = i;
          if(idx > st.phase){ st.phase = idx; st.say = { text: B.phases[idx].say, t: 0, dur: 5, big: true }; }
        }
        if(st.say){ st.say.t += dt; if(st.say.t > st.say.dur) st.say = null; }
        if(st.hint && st.t > 9) st.hint = false;
      },
      drawFront(M){
        const st = planetMechState, sc = planetScale(), W = canvas.width, H = canvas.height, tt = performance.now()/1000;
        const S = (x, y) => [(x - planetCam.x)*sc, (y - planetCam.y)*sc];
        for(const z of st.zones){ // bolhas de tempo: azul = lento, âmbar = rápido
          const [x, y] = S(z.x, z.y), col = z.kind === 'slow' ? '120,200,255' : '255,190,90', fade = Math.min(1, z.t/0.6)*Math.min(1, (z.life - z.t)/0.8);
          ctx.fillStyle = `rgba(${col},${0.07*fade})`; ctx.beginPath(); ctx.arc(x, y, z.r*sc, 0, Math.PI*2); ctx.fill();
          for(let i = 0; i < 2; i++){ const ph = (tt*(z.kind === 'slow' ? 0.3 : 0.9) + i/2) % 1; ctx.strokeStyle = `rgba(${col},${0.35*fade*(1 - ph)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, z.r*sc*(z.kind === 'slow' ? 1 - ph*0.6 : 0.4 + ph*0.6), 0, Math.PI*2); ctx.stroke(); }
        }
        for(const a of st.anchors){ // âncoras do passado: gotas de cristal com 3 pontos de vida
          const [x, y] = S(a.x, a.y), r = a.r*sc, p = 0.6 + 0.4*Math.sin(tt*6 + a.ox);
          ctx.fillStyle = `rgba(127,232,255,${0.18*p})`; ctx.beginPath(); ctx.arc(x, y, r*2, 0, Math.PI*2); ctx.fill();
          ctx.fillStyle = '#d8f6ff'; ctx.strokeStyle = '#7fe8ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y, r*0.7, r, 0, 0, Math.PI*2); ctx.fill(); ctx.stroke();
          for(let i = 0; i < a.hp; i++){ ctx.fillStyle = '#7fe8ff'; ctx.beginPath(); ctx.arc(x - 8*sc + i*8*sc, y + r*1.5, 2.5*sc, 0, Math.PI*2); ctx.fill(); }
        }
        for(const gh of st.ghosts){ if(!gh.ok) continue; // eco do passado: a nave de antes, em azul translúcido
          const [x, y] = S(gh.x, gh.y); ctx.save(); ctx.translate(x, y); ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#7fe8ff'; ctx.beginPath(); ctx.moveTo(14*sc, 0); ctx.lineTo(-10*sc, -8*sc); ctx.lineTo(-6*sc, 0); ctx.lineTo(-10*sc, 8*sc); ctx.closePath(); ctx.fill(); ctx.restore();
        }
        if(st.rewind && !st.rewind.cancelled){ // rebobinando: bordas ciano
          const vg = ctx.createRadialGradient(W/2, H/2, H*0.35, W/2, H/2, H*0.9); vg.addColorStop(0, 'rgba(120,220,255,0)'); vg.addColorStop(1, `rgba(120,220,255,${0.16 + 0.06*Math.sin(tt*10)})`);
          ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
        }
        if(st.chase){ // perseguição: linhas de velocidade e bordas âmbar
          ctx.strokeStyle = 'rgba(255,214,150,0.35)'; ctx.lineWidth = 2;
          for(let i = 0; i < 26; i++){ const sx = ((i*173 - tt*1500*(0.6 + (i % 5)*0.2)) % (W + 200) + (W + 200)) % (W + 200) - 100, sy = (i*97 % H), ln = 60 + (i % 4)*40; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + ln, sy); ctx.stroke(); }
          const vg = ctx.createRadialGradient(W/2, H/2, H*0.4, W/2, H/2, H*0.95); vg.addColorStop(0, 'rgba(255,170,60,0)'); vg.addColorStop(1, 'rgba(255,170,60,0.18)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
        }
        if(st.stop > 0){ // tempo parado: véu claro, tiros inimigos contornados
          ctx.fillStyle = `rgba(210,230,255,${0.10 + 0.04*Math.sin(tt*14)})`; ctx.fillRect(0, 0, W, H);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
          for(const e of planetEnemyBullets){ const [x, y] = S(e.x, e.y); ctx.beginPath(); ctx.arc(x, y, (e.r + 2)*sc, 0, Math.PI*2); ctx.stroke(); }
        }
        if(st.stopFlash > 0){ ctx.fillStyle = `rgba(255,255,255,${st.stopFlash*1.2})`; ctx.fillRect(0, 0, W, H); }
        if(st.say) hudSay(st.say.text, st.say.big ? '#ffd27a' : '#d6e8ff', st.say.big ? 4 : 2, Math.max(0, Math.min(1, st.say.t/0.4, (st.say.dur - st.say.t)/0.6)), st.say.big);
        if(st.hint && st.t < 9) hudSay(['A BARRA TEMPO ENCHE COM O PASSAR DO TEMPO E AO DESTRUIR ÂNCORAS.', 'COM A BARRA CHEIA, ESPAÇO PARA O TEMPO POR UM INSTANTE.'], '#ffd27a', 3, Math.min(1, st.t/0.8, (9 - st.t)/1), true);
        // medidor TEMPO (canto inferior esquerdo, como os outros planetas)
        const bw = 220, bh = 12, bx = hudLeft(), by = H - 34, ready = st.charge >= 100;
        ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#c98a3a'); g.addColorStop(1, '#ffd27a');
        ctx.fillStyle = ready ? `rgba(255,226,140,${0.75 + 0.25*Math.sin(tt*10)})` : g; ctx.fillRect(bx, by, bw*st.charge/100, bh);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
        ctx.fillStyle = ready ? '#ffe28c' : '#d6c7a6'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left';
        ctx.fillText(st.stop > 0 ? 'TEMPO PARADO' : ready ? 'TEMPO — [ESPAÇO]' : 'TEMPO', bx, by - 8); ctx.restore();
      },
    },
    // O NÓ (cena final): corredor até o encontro, diálogo e uma cena de cinema por caminho (silence / pulse).
    // Etapas: run (voa até o Nó) -> talk (diálogo) -> cine (cena) -> card (FIM DO ATO III) -> créditos.
    finale: {
      init(M){
        const path = ato3Path(), z = planetCfg.zones[0];
        planetMechState = { path, stage: 'run', t: 0, runT: 0, done: false,
          stars: Array.from({ length: 70 }, (_, i) => ({ x: (i*97 % 101)/101, y: (i*53 % 103)/103, die: 0.6 + (i*31 % 100)/100*7 })),
          hunters: Array.from({ length: 16 }, (_, i) => ({ a: i/16*Math.PI*2 + 0.3, d: 0.6 + (i*7 % 5)/10 })),
          beatT: 1.2, thump: 0, wT: 2.5, wi: 0, w: null,
          // as respostas que o jogador colecionou (uma por planeta) voltam como sussurros durante o corredor
          answers: (() => { const a = Object.values(PLANETS).map(p => p.answer).filter(t => t && progress.loreRead.includes(t)); return a.length ? a : ['tudo o que se esconde deixa um eco.', 'o sinal nunca esteve sozinho.']; })() };
        planetSpeedMul = path === 'pulse' ? M.pulseSpeed : 1; z.spawnMult = path === 'pulse' ? M.pulseSpawn : 0;
      },
      update(M, dt){
        const st = planetMechState, sc = planetScale(), W = canvas.width, H = canvas.height;
        // batimento do Nó: acelera conforme a nave se aproxima; no encontro, silêncio (as falas pesam mais)
        st.thump = Math.max(0, st.thump - dt*3.2);
        const prog = Math.min(1, st.runT/M.runTime[st.path]);
        let period = 0;
        if(st.stage === 'run') period = st.path === 'pulse' ? 0.7 - 0.3*prog : 1.25 - 0.7*prog;
        else if(st.stage === 'cine' && st.path === 'pulse' && st.t < 10) period = 0.38 - 0.18*(st.t/10);
        else if(st.stage === 'cine' && st.path === 'silence' && st.t < 14) period = 1.3 + st.t*0.25; // desacelera até parar
        if(period){ st.beatT -= dt; if(st.beatT <= 0){ st.beatT = period; st.thump = 1; SFX.heartbeat(0.6 + 0.4*prog); } }
        if(st.stage === 'run'){ // sussurros: as respostas dos planetas aparecem nas bordas da tela
          st.wT -= dt;
          if(st.wT <= 0 && !st.w){ st.wT = st.path === 'pulse' ? 4.2 : 6; st.w = { text: st.answers[st.wi % st.answers.length], t: 0, side: st.wi % 2, row: st.wi % 3 }; st.wi++; }
        }
        if(st.w){ st.w.t += dt; if(st.w.t > 5) st.w = null; }
        if(st.stage === 'run'){
          if(planetPhase === 'run') st.runT += dt;
          if(st.runT >= M.runTime[st.path]){
            st.stage = 'talk'; planetPhase = 'finale'; planetSpeedMul = 1; player.invuln = 999;
            planetEnemies = []; planetEnemyBullets = []; planetObstacles = []; planetSpikes = [];
            playStoryIntro(M.encounter[st.path].map(t => ({ text: t })), () => { st.stage = 'cine'; st.t = 0; });
          }
        } else if(st.stage === 'cine'){
          st.t += dt;
          if(st.path === 'pulse'){ if(!st.c1 && st.t >= 3){ st.c1 = 1; SFX.swell(); } if(!st.c2 && st.t >= 10){ st.c2 = 1; SFX.whiteChord(); } }
          else if(!st.c3 && st.t >= 18){ st.c3 = 1; SFX.lowPulse(); }
          if(st.path === 'silence'){ // a nave vai até o Nó
            const tx = planetCam.x + (W*0.7)/sc, ty = planetCam.y + (H*0.45)/sc, k = Math.min(1, dt*0.45); player.x += (tx - player.x)*k; player.y += (ty - player.y)*k; player.vx = player.vy = 0;
          }
          if(st.t >= M.cineDur[st.path]){ st.stage = 'card'; st.t = 0; }
        } else if(st.stage === 'card'){
          st.t += dt;
          if(st.t >= 5 && !st.done){ st.done = true; planetFinishFinale(); }
        }
      },
      drawFront(M){
        const st = planetMechState, W = canvas.width, H = canvas.height, tt = performance.now()/1000, T = st.t, ease = x => { x = Math.max(0, Math.min(1, x)); return x*x*(3 - 2*x); };
        const wrap = (txt, maxW) => { const out = []; let cur = ''; for(const w of txt.split(' ')){ const t2 = cur ? cur + ' ' + w : w; if(ctx.measureText(t2).width > maxW && cur){ out.push(cur); cur = w; } else cur = t2; } if(cur) out.push(cur); return out; };
        const say = (txt, color, alpha, y) => { ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, alpha)); ctx.fillStyle = color; ctx.font = '17px monospace'; ctx.textAlign = 'center'; wrap(txt, Math.min(W*0.8, 720)).forEach((l, i) => ctx.fillText(l, W/2, y + i*28)); ctx.restore(); };
        const nx = W*0.7, ny = H*0.45;
        if(st.stage === 'run'){
          const prog = Math.min(1, st.runT/M.runTime[st.path]), r = 24 + H*0.26*Math.pow(prog, 1.7);
          drawPlanetNo(W*(0.9 - 0.08*prog), H*0.42, r, 0.4 + prog*0.6 + 0.5*st.thump); // o Nó cresce adiante e brilha a cada batida
          if(st.thump > 0){ const vg = ctx.createRadialGradient(W/2, H/2, H*0.4, W/2, H/2, H*0.95); vg.addColorStop(0, 'rgba(111,255,211,0)'); vg.addColorStop(1, `rgba(${st.path === 'pulse' ? '255,120,90' : '111,255,211'},${0.24*st.thump})`); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H); }
          if(st.w){ // sussurro: uma resposta que o jogador reuniu pelo caminho
            const a = Math.max(0, Math.min(1, st.w.t/1, (5 - st.w.t)/1.2))*0.8; ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#dce6ff'; ctx.font = 'italic 15px monospace';
            ctx.textAlign = st.w.side ? 'right' : 'left'; const wx = st.w.side ? W - 30 : 30, wy = H*(0.22 + 0.13*st.w.row);
            wrap(st.w.text, W*0.36).forEach((l, i) => ctx.fillText(l, wx, wy + i*22)); ctx.restore();
          }
          if(st.path === 'pulse'){ // caçadores atrás: borda vermelha e luzes que avançam
            const rg = ctx.createLinearGradient(0, 0, W*0.3, 0); rg.addColorStop(0, 'rgba(255,70,50,0.35)'); rg.addColorStop(1, 'rgba(255,70,50,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, W*0.3, H);
            for(let i = 0; i < 6; i++){ const y = H*(0.12 + i*0.15) + Math.sin(tt*3 + i)*14; drawGlow(18 + Math.sin(tt*5 + i)*10, y, 40, '#ff4a32', 0.6); }
          }
          if(st.runT < 6) hudSay(st.path === 'pulse' ? 'os caçadores estão logo atrás. não pare.' : 'o Nó está logo ali. mantenha o silêncio.', st.path === 'pulse' ? '#ff9f7a' : '#d6e8ff', 3, Math.min(1, st.runT/0.6, (6 - st.runT)/0.8), true);
        } else if(st.stage === 'talk'){
          drawPlanetNo(nx, ny, H*0.28, 1);
        } else if(st.stage === 'cine' && st.path === 'silence'){
          ctx.fillStyle = 'rgba(0,0,0,' + Math.min(0.92, T/8) + ')'; ctx.fillRect(0, 0, W, H);
          for(const s of st.stars){ const a = T < s.die ? 0.9 : Math.max(0, 0.9 - (T - s.die)*1.6); if(a > 0){ ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(s.x*W, s.y*H, 2, 2); } } // as estrelas se apagam uma a uma
          drawPlanetNo(nx, ny, H*0.28, Math.max(0.3, 1 - T/30));
          if(T > 9){ // íris: o escuro se fecha em volta do Nó
            const R = (Math.max(W, H)*1.2)*(1 - ease((T - 9)/9));
            ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(nx, ny, R, 0, Math.PI*2, true); ctx.fillStyle = '#000'; ctx.fill('evenodd'); ctx.restore();
          }
          if(T > 18){ const k = ease((T - 18)/3); ctx.strokeStyle = `rgba(111,255,211,${0.85*(1 - k*0.5)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W/2, H/2, 10 + 80*k, 0, Math.PI*2); ctx.stroke(); } // um único pulso que não sai
          say(M.closing.silence, '#e8f0ff', ease((T - 19.5)/2), H*0.82);
        } else if(st.stage === 'cine' && st.path === 'pulse'){
          const cx = W*0.5, cy = H*0.45, r = H*0.22, open = ease((T - 3)/7);
          ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
          if(open < 1) drawPlanetNo(cx, cy, r*(1 - open*0.4), 1 + Math.sin(T*9)*0.2);
          drawGlow(cx, cy, r*(1.5 + 5*open), '#fff2c0', 0.5*open);
          for(let i = 0; i < 8; i++){ // pétalas: o Nó se abre como uma flor
            ctx.save(); ctx.translate(cx, cy); ctx.rotate(i*Math.PI/4 + T*0.08*open); ctx.translate(r*0.55*open, 0);
            const pg = ctx.createLinearGradient(0, 0, r*open, 0); pg.addColorStop(0, '#fffbe6'); pg.addColorStop(1, 'rgba(111,255,211,0.7)');
            ctx.fillStyle = pg; ctx.globalAlpha = 0.9*open; ctx.beginPath(); ctx.ellipse(r*0.45*open, 0, r*0.9*open, r*0.3*open, 0, 0, Math.PI*2); ctx.fill(); ctx.restore();
          }
          const conv = ease((T - 2)/12); // luzes dos caçadores convergindo das bordas
          for(const h of st.hunters){ const sx = W/2 + Math.cos(h.a)*W*0.6, sy = H/2 + Math.sin(h.a)*H*0.6, x = sx + (cx - sx)*conv*h.d, y = sy + (cy - sy)*conv*h.d; drawGlow(x, y, 26, '#ff4a32', 0.7); ctx.fillStyle = '#ffb09a'; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI*2); ctx.fill(); }
          if(T > 10){ ctx.fillStyle = `rgba(255,255,255,${ease((T - 10)/5)})`; ctx.fillRect(0, 0, W, H); } // clarão
          say(M.closing.pulse, '#1a1a1a', ease((T - 16)/2.5), H*0.5);
        } else if(st.stage === 'card'){
          ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
          const a = Math.min(1, T/1.2, (5 - T)/1.0);
          ctx.save(); ctx.globalAlpha = Math.max(0, a); ctx.textAlign = 'center'; ctx.fillStyle = '#f1e6ea'; ctx.font = 'bold 30px monospace'; ctx.fillText('F I M   D O   A T O   I I I', W/2, H*0.46);
          ctx.fillStyle = '#b9899a'; ctx.font = '14px monospace'; ctx.fillText('SINAL // ÚLTIMO NÓ', W/2, H*0.46 + 38); ctx.restore();
        }
      },
    },
    // ESPAÇO: o espaço não é confiável. Três coisas acontecem ao longo da fase:
    //  - correntes de gravidade: faixas que empurram a nave ou invertem o controle vertical
    //  - dobras: pares de portais (entra num, sai no outro, em outra altura)
    //  - escala distorcida: zonas que aceleram/freiam o avanço e encolhem/crescem as rochas
    // O chefe também cria poços gravitacionais (planetMechState.wells).
    space: {
      init(M){
        planetSpeedMul = 1;
        planetMechState = { bands: [], portals: [], warps: [], wells: [], nextBand: 1400, nextPortal: 2300, nextWarp: 3400, portalCd: 0, flipped: false, flipT: 0 };
      },
      update(M, dt){
        const st = planetMechState, vw = planetVW(), gy = planetGroundY(), top = PLANET.skyTopY + 40;
        const rnd = (a, b) => a + Math.random()*(b - a);
        if(planetPhase !== 'run'){ st.bands = []; st.portals = []; st.warps = []; } // arena do chefe limpa
        else {
          const ahead = planetCam.x + vw + 300, limit = planetCfg.bossAt - 400;
          if(ahead > st.nextBand && st.nextBand < limit){
            const h = rnd(280, 420), y0 = rnd(top, gy - 40 - h);
            st.bands.push({ x: st.nextBand, w: rnd(360, 520), y0, y1: y0 + h, dir: Math.random() < 0.5 ? -1 : 1, kind: Math.random() < M.bands.invertChance ? 'invert' : 'push' });
            st.nextBand += rnd(M.bands.gap[0], M.bands.gap[1]);
          }
          if(ahead > st.nextPortal && st.nextPortal < limit){
            const ay = rnd(top + 40, gy - 60), mid = (top + gy)/2;
            const by = ay < mid ? rnd(Math.min(ay + 240, gy - 80), gy - 60) : rnd(top + 40, Math.max(ay - 240, top + 60));
            st.portals.push({ a: { x: st.nextPortal, y: ay }, b: { x: st.nextPortal + rnd(500, 800), y: by } });
            st.nextPortal += rnd(M.portal.gap[0], M.portal.gap[1]);
          }
          if(ahead > st.nextWarp && st.nextWarp < limit){
            st.warps.push({ x: st.nextWarp, w: rnd(700, 900), kind: Math.random() < 0.5 ? 'fast' : 'slow' });
            st.nextWarp += rnd(M.warp.gap[0], M.warp.gap[1]);
          }
        }
        if(planetBoss && M.axisFlip && !st.flipped && planetPhase === 'boss' && planetBoss.hp <= planetBoss.maxHp * M.axisFlip.at){
          st.flipped = true; st.flipT = 0;
          planetBoss.shootCd = Math.max(planetBoss.shootCd, M.axisFlip.grace); // respiro pra se adaptar
          spawnParticles(player.x, player.y, '#ffc46b', 24);
        }
        if(st.flipped) st.flipT += dt;
        const gone = planetCam.x - 120;
        st.bands = st.bands.filter(b => b.x + b.w > gone);
        st.portals = st.portals.filter(p => p.b.x > gone);
        st.warps = st.warps.filter(z => z.x + z.w > gone);

        // escala distorcida: avanço mais rápido/lento e rochas menores/maiores dentro da zona
        let mul = 1;
        for(const z of st.warps) if(player.x > z.x && player.x < z.x + z.w) mul = z.kind === 'fast' ? M.warp.fast : M.warp.slow;
        planetSpeedMul += (mul - planetSpeedMul) * Math.min(1, dt*3);
        for(const o of planetObstacles){
          if(o.baseR === undefined) o.baseR = o.r;
          let k = 1;
          for(const z of st.warps) if(o.x > z.x && o.x < z.x + z.w) k = z.kind === 'fast' ? M.warp.smallScale : M.warp.bigScale;
          o.r += (o.baseR * k - o.r) * Math.min(1, dt*6);
        }

        // dobras: tocar na entrada leva a nave para a saída (com um instante de proteção)
        st.portalCd = Math.max(0, st.portalCd - dt);
        if(st.portalCd <= 0){
          for(const p of st.portals){
            if(Math.hypot(player.x - p.a.x, player.y - p.a.y) < 38 + player.r*0.5){
              spawnParticles(player.x, player.y, '#7fe8ff', 14);
              player.x = Math.min(p.b.x, planetCam.x + 480); player.y = p.b.y; player.vy = 0;
              player.invuln = Math.max(player.invuln || 0, M.portal.invuln);
              spawnParticles(player.x, player.y, '#ffc46b', 14);
              st.portalCd = 1;
              break;
            }
          }
        }
        for(const w of st.wells){ w.t += dt; w.x = planetCam.x + w.ox; }
        st.wells = st.wells.filter(w => w.t < w.life);
      },
      modifyPlayer(M, dt){
        const st = planetMechState;
        if(st.flipped && planetBoss){ // fase 2: frente vira trás, cima vira baixo
          const { dx, dy } = planetInput();
          player.vx -= 2 * dx * PLANET.accel * dt * 0.7;
          player.vy -= 2 * dy * PLANET.accel * dt;
        }
        for(const b of st.bands){
          if(player.x > b.x && player.x < b.x + b.w && player.y > b.y0 && player.y < b.y1){
            if(b.kind === 'push') player.vy += b.dir * M.bands.force * dt;
            else { const { dy } = planetInput(); player.vy -= 2 * dy * PLANET.accel * dt; } // controle vertical invertido
          }
        }
        for(const w of st.wells){ // poço gravitacional do chefe
          const dxw = w.x - player.x, dyw = w.y - player.y, d = Math.hypot(dxw, dyw);
          if(d < w.range && d > 4){
            const f = M.well.force * (1 - d / w.range);
            player.vx += dxw / d * f * dt; player.vy += dyw / d * f * dt;
          }
        }
      },
      drawFront(M){
        const st = planetMechState, sc = planetScale(), W = canvas.width, tt = performance.now()/1000;
        const chev = (x, y, sz, up) => { const d = up ? -1 : 1; ctx.beginPath(); ctx.moveTo(x - sz, y - d*sz*0.5); ctx.lineTo(x, y + d*sz*0.5); ctx.lineTo(x + sz, y - d*sz*0.5); ctx.stroke(); };
        ctx.save();
        for(const z of st.warps){ // zonas de escala distorcida (bordas esmaecidas, sem corte seco)
          const x0 = (z.x - planetCam.x)*sc, ww = z.w*sc;
          if(x0 > W || x0 + ww < 0) continue;
          const col = z.kind === 'fast' ? '120,200,255' : '255,170,80';
          const hg = ctx.createLinearGradient(x0, 0, x0 + ww, 0);
          hg.addColorStop(0, `rgba(${col},0)`); hg.addColorStop(0.2, `rgba(${col},0.07)`);
          hg.addColorStop(0.8, `rgba(${col},0.07)`); hg.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = hg; ctx.fillRect(x0, 0, ww, canvas.height);
          ctx.lineWidth = 2;
          for(let i = 0; i < 7; i++){ // fast: riscos que correm pra trás; slow: ondas lentas
            const k = ((tt*(z.kind === 'fast' ? 0.9 : 0.25) + i/7) % 1);
            const lx = z.kind === 'fast' ? x0 + ww*(1 - k) : x0 + ww*k, ly = canvas.height*0.15 + i*40;
            ctx.strokeStyle = `rgba(${col},${0.35*Math.sin(Math.PI*k)})`;
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + (z.kind === 'fast' ? 50 : 8), ly); ctx.stroke();
          }
        }
        for(const b of st.bands){ // correntes de gravidade: névoa oval + fios de luz que fluem, sem contorno de caixa
          const x0 = (b.x - planetCam.x)*sc, y0 = (b.y0 - planetCam.y)*sc, ww = b.w*sc, hh = (b.y1 - b.y0)*sc;
          if(x0 > W || x0 + ww < 0) continue;
          const col = b.kind === 'invert' ? '255,196,107' : (b.dir < 0 ? '127,232,255' : '255,127,200');
          ctx.save(); ctx.translate(x0 + ww/2, y0 + hh/2); ctx.scale(ww/2, hh/2);
          const fog = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          fog.addColorStop(0, `rgba(${col},0.10)`); fog.addColorStop(0.6, `rgba(${col},0.05)`); fog.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = fog; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
          ctx.lineWidth = 1.6; ctx.lineCap = 'round';
          const n = Math.max(6, Math.floor(ww/26));
          for(let i = 0; i < n; i++){
            const u = (i*0.618) % 1, xx = x0 + ww*(0.1 + 0.8*u), edge = Math.max(0, 1 - Math.pow(u*2 - 1, 2)); // some perto das bordas
            const dir = b.kind === 'invert' ? (i % 2 ? 1 : -1) : b.dir;
            const k = (tt*0.5 + i*0.37) % 1, yy = dir < 0 ? y0 + hh*(1 - k) : y0 + hh*k, len = 28*sc;
            ctx.strokeStyle = `rgba(${col},${0.55*Math.sin(Math.PI*k)*edge})`;
            ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy - dir*len); ctx.stroke();
          }
          ctx.lineCap = 'butt';
        }
        const portal = (px, py, col) => {
          const sx = (px - planetCam.x)*sc, sy = (py - planetCam.y)*sc, R = 34*sc;
          if(sx < -R*2 || sx > W + R*2) return;
          const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
          gr.addColorStop(0, `rgba(${col},0.35)`); gr.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(sx, sy, R, 0, Math.PI*2); ctx.fill();
          ctx.save(); ctx.translate(sx, sy); ctx.rotate(tt*1.6);
          for(let i = 0; i < 3; i++){
            ctx.beginPath(); ctx.arc(0, 0, R*(1 - i*0.22), i*2.1, i*2.1 + 4.2);
            ctx.strokeStyle = `rgba(${col},${0.9 - i*0.22})`; ctx.lineWidth = 3; ctx.stroke();
          }
          ctx.restore();
        };
        for(const p of st.portals){ portal(p.a.x, p.a.y, '127,232,255'); portal(p.b.x, p.b.y, '255,196,107'); } // azul entra, dourado sai
        for(const w of st.wells){ // poços gravitacionais: anéis que se fecham no centro
          const wx = (w.x - planetCam.x)*sc, wy = (w.y - planetCam.y)*sc, fade = Math.min(1, w.t/0.5) * Math.min(1, (w.life - w.t)/0.6);
          for(let i = 0; i < 3; i++){
            const ph = (tt*0.6 + i/3) % 1;
            ctx.strokeStyle = `rgba(190,170,255,${0.4*ph*fade})`; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(wx, wy, w.range*(1 - ph)*sc, 0, Math.PI*2); ctx.stroke();
          }
          ctx.fillStyle = `rgba(10,6,30,${0.9*fade})`; ctx.beginPath(); ctx.arc(wx, wy, 14*sc, 0, Math.PI*2); ctx.fill();
        }
        if(st.flipped && planetBoss){
          const fl = Math.max(0, 1 - st.flipT/2.5);
          if(fl > 0){ // clarão âmbar nas bordas e aviso no topo
            const vg = ctx.createRadialGradient(W/2, canvas.height/2, canvas.height*0.3, W/2, canvas.height/2, canvas.height*0.85);
            vg.addColorStop(0, 'rgba(255,196,107,0)'); vg.addColorStop(1, `rgba(255,196,107,${0.3*fl})`);
            ctx.fillStyle = vg; ctx.fillRect(0, 0, W, canvas.height);
            ctx.fillStyle = `rgba(255,214,140,${fl})`; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center';
            ctx.fillText('EIXOS INVERTIDOS', W/2, canvas.height*0.2);
          }
          ctx.fillStyle = 'rgba(255,214,140,0.85)'; ctx.font = 'bold 18px monospace'; ctx.textAlign = 'center';
          ctx.fillText('⇄ ⇅', (player.x - planetCam.x)*sc, (player.y - planetCam.y)*sc - 36*sc); // lembrete em cima da nave
          ctx.textAlign = 'left';
        }
        ctx.restore();
      },
    },
    // NADA: escuridão. Só um círculo de luz em volta da nave (e do chefe) mostra
    // o mundo; o raio encolhe a cada zona.
    darkness: {
      init(M){ planetMechState = { r: M.radius[0], pings: [], pingT: 0.6, blots: [], blackout: 0 }; },
      update(M, dt){
        planetMechState.blackout = Math.max(0, (planetMechState.blackout || 0) - dt); // apagão do chefe
        let k = planetMechState.blackout > 0 ? M.blackoutScale : 1;
        if(planetBoss && M.drain){ // sugador de luz: quanto mais perto do chefe, menor a luz
          const d = Math.hypot(player.x - planetBoss.x, player.y - planetBoss.y);
          k *= M.drain.min + (1 - M.drain.min) * Math.min(1, Math.max(0, (d - 120) / (M.drain.range - 120)));
        }
        for(const bl of planetMechState.blots){ // manchas de breu: dentro delas a luz quase some
          bl.t += dt; bl.ox -= 12*dt;
          if(Math.hypot(player.x - (planetCam.x + bl.ox), player.y - bl.y) < bl.r * planetBlotScale(bl)) k *= M.pitchScale;
        }
        planetMechState.blots = planetMechState.blots.filter(bl => bl.t < bl.life);
        const target = M.radius[Math.min(M.radius.length-1, Math.max(0, planetZoneIdx))] * k;
        planetMechState.r += (target - planetMechState.r) * Math.min(1, dt*(k < 0.99 ? 4 : 1.5));
        const E = M.echo; if(!E) return;
        const st = planetMechState;
        // ecolocalização: a cada `interval` s sai um anel; o que é fixo e o anel
        // alcança fica visível por `glow` s (`lit` = tempo de brilho restante)
        if((st.pingT -= dt) <= 0){ st.pings.push({ x: player.x, y: player.y, r: 0, hit: new Set() }); st.pingT = E.interval; }
        for(const p of st.pings){
          p.r += E.speed * dt;
          if(planetBoss && !p.hitBoss && Math.hypot(planetBoss.x - p.x, planetBoss.y - p.y) <= p.r){ p.hitBoss = true; planetBoss.lit = E.glow; }
          planetForEachFixed((o, x, y) => {
            if(!p.hit.has(o) && Math.hypot(x - p.x, y - p.y) <= p.r){ p.hit.add(o); o.lit = E.glow; }
          });
        }
        st.pings = st.pings.filter(p => p.r < E.range);
        planetForEachFixed(o => { if(o.lit > 0) o.lit -= dt; });
        if(planetBoss && planetBoss.lit > 0) planetBoss.lit -= dt;
      },
      drawFront(M){
        const sc = planetScale(), W = canvas.width, H = canvas.height;
        let cv = planetMechState.cv;
        if(!cv || cv.width !== W || cv.height !== H){
          cv = planetMechState.cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        }
        const g = cv.getContext('2d');
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, W, H);
        g.fillStyle = `rgba(0,0,0,${M.dark})`; g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'destination-out'; // fura a escuridão com luz
        const hole = (x, y, r, a = 1) => { // x, y, r em unidades do mundo virtual; a = força do furo
          if(!isFinite(x + y + r)) return; // createRadialGradient lança erro com NaN
          const sx = (x - planetCam.x)*sc, sy = (y - planetCam.y)*sc, R = r*sc;
          const grd = g.createRadialGradient(sx, sy, R*(1-M.softness), sx, sy, R);
          grd.addColorStop(0, `rgba(0,0,0,${a})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grd; g.beginPath(); g.arc(sx, sy, R, 0, Math.PI*2); g.fill();
        };
        hole(player.x, player.y, planetMechState.r);
        if(planetBoss) hole(planetBoss.x, planetBoss.y, planetBoss.r * M.bossLight);
        if(planetBoss && planetBoss.decoys) for(const d of planetBoss.decoys) hole(d.x, d.y, planetBoss.r * M.bossLight);
        const E = M.echo;
        if(E){
          // objetos fixos revelados pelo eco (apagam devagar nos últimos `fade` s)
          planetForEachFixed((o, x, y, R) => { if(o.lit > 0) hole(x, y, R, Math.min(1, o.lit / E.fade)); });
        }
        ctx.drawImage(cv, 0, 0);
        for(const bl of planetMechState.blots){ // manchas de breu
          const gs = planetBlotScale(bl), bx = bl.ox*sc, by = (bl.y - planetCam.y)*sc, R = bl.r*gs*sc;
          if(R < 2) continue;
          const gr = ctx.createRadialGradient(bx, by, R*0.2, bx, by, R);
          gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.75, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI*2); ctx.fill();
          ctx.strokeStyle = `rgba(130,110,255,${0.3*gs})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(bx, by, R*0.85, 0, Math.PI*2); ctx.stroke();
        }
        if(planetBoss && M.drain){ // anéis que se fecham em direção ao chefe (ele puxa a luz)
          const tt = performance.now()/1000;
          ctx.save(); ctx.lineWidth = 2;
          for(let i=0;i<2;i++){
            const ph = (tt*0.7 + i*0.5) % 1;
            ctx.strokeStyle = `rgba(140,120,255,${0.22*ph})`;
            ctx.beginPath(); ctx.arc((planetBoss.x - planetCam.x)*sc, (planetBoss.y - planetCam.y)*sc, M.drain.range*(1-ph)*sc, 0, Math.PI*2); ctx.stroke();
          }
          ctx.restore();
        }
        if(E){ // o anel do eco, por cima da escuridão
          ctx.save(); ctx.lineWidth = 3;
          for(const p of planetMechState.pings){
            ctx.strokeStyle = `rgba(140,190,255,${0.4 * (1 - p.r / E.range)})`;
            ctx.beginPath(); ctx.arc((p.x - planetCam.x)*sc, (p.y - planetCam.y)*sc, p.r*sc, 0, Math.PI*2); ctx.stroke();
          }
          ctx.restore();
        }
      },
    },
  };
  function planetZone(){ return planetCfg.zones[Math.min(planetCfg.zones.length-1, Math.max(0, planetZoneIdx))]; }
  let planetPhase = 'run';   // 'run' | 'bossIntro' | 'boss' | 'bossDying' | 'exit'
  let planetPhaseT = 0;
  let planetBoss = null;
  let signalHintShown = false; // a dica do medidor aparece só na primeira descida
  let planetLite = false, planetLastF = 0, planetFpsMs = 16.7; // modo leve (tecla L) e média do tempo por quadro
  let planetSpeedMul = 1; // mecânicas podem acelerar/frear o avanço do cenário
  let planetFlash = 0;       // flash branco da saída (0..1)
  let planetExitDone = false;
  let planetSpeedNow = 150;
  let planetZoneIdx = -1, planetZoneT = 0;

  function planetTintAt(x){
    const T = planetCfg.tints;
    if(x <= T[0].x) return T[0].c;
    for(let i=1;i<T.length;i++){
      if(x <= T[i].x){
        const a = T[i-1], b = T[i], k = (x-a.x)/(b.x-a.x);
        return a.c.map((v,j)=> v + (b.c[j]-v)*k);
      }
    }
    return T[T.length-1].c;
  }
  function drawPlanetTint(){
    const c = planetTintAt(planetCam.x);
    if(c[3] < 0.005) return;
    ctx.fillStyle = `rgba(${c[0]|0},${c[1]|0},${c[2]|0},${c[3]})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // partículas já existem (spawnParticles), mas só eram atualizadas no modo espaço
  function updatePlanetParticles(dt){
    for(const p of particles){ p.x += p.vx*dt; p.y += p.vy*dt; p.vx *= 0.9; p.vy *= 0.9; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
  }

  function startPlanetBossIntro(){
    planetPhase = 'bossIntro'; planetPhaseT = 0;
    planetObstacles = []; planetSpikes = []; planetTowers = []; // limpa o cenário pra arena do chefe
    planetBoss = { x: 0, y: PLANET_VH*0.4, r: planetCfg.boss.r, hp: planetCfg.boss.hp, maxHp: planetCfg.boss.hp,
      offX: planetVW() + 220, t: 0, shootCd: 1.5, pattern: 0, burst: 0, burstCd: 0, hitFlash: 0, charge: null, yOff: 0, warpT: 0, warpDX: 0, warpDY: 0, warpFlash: 0, petal: 0, petalT: 0 };
  }

  // Investida do chefe: alerta (faixa vermelha na altura do jogador) -> avanço
  // pela faixa -> anel de tiros no ponto final -> volta devagar. Com menos de
  // 50% de vida o alerta é mais curto, o anel maior e às vezes vem em dobro.
  function updateBossCharge(b, dt, targetOff, sinY){
    const c = b.charge, enraged = b.hp <= b.maxHp*0.5;
    c.t += dt;
    if(c.state === 'warn'){
      const warnT = enraged ? 0.8 : 1.0;
      if(c.t < warnT*0.6) c.laneY = player.y; // a faixa acompanha o jogador e trava no fim: dá tempo de reagir
      c.y += (c.laneY - c.y) * Math.min(1, dt*7);
      b.offX += (targetOff - b.offX) * Math.min(1, dt*4);
      if(c.t >= warnT){ c.state = 'dash'; c.t = 0; }
    } else if(c.state === 'dash'){
      b.offX -= 1150*dt;
      if(b.offX <= 170){
        b.offX = 170;
        const N = enraged ? 20 : 14, off = Math.random()*Math.PI*2;
        for(let i=0;i<N;i++){
          const a = off + i/N*Math.PI*2;
          planetEnemyFire({ x: planetCam.x + b.offX, y: c.y, vx: Math.cos(a)*250, vy: Math.sin(a)*250, r: 5 });
        }
        triggerShake(9); SFX.coreHit();
        c.state = 'return'; c.t = 0;
      }
    } else if(c.state === 'return'){
      b.offX += 420*dt;
      c.y += (sinY - c.y) * Math.min(1, dt*2);
      if(b.offX >= targetOff){
        b.offX = targetOff;
        if(enraged && !c.second){ c.state = 'warn'; c.t = 0; c.second = true; c.laneY = player.y; }
        else { b.charge = null; b.shootCd = enraged ? 0.9 : 1.3; b.yOff = c.y - sinY; return; }
      }
    }
    b.yOff = c.y - sinY;
  }

  // Pergunta final da Consciência: texto, depois duas escolhas (1/2, setas+Enter ou clique). O final escolhido
  // vai para o Diário (loreRead); o planeta pode ser rejogado pelo mapa para ver o outro.
  function planetStartEnding(){
    planetPhase = 'ending'; planetPhaseT = 0;
    planetEnd = { stage: 'question', sel: 0, btns: [] };
    playStoryIntro(planetCfg.ending.question, () => { if(planetEnd) planetEnd.stage = 'choose'; });
  }
  function planetChooseEnding(i){
    const E = planetCfg.ending, c = E.choices[i];
    if(!c || !planetEnd || planetEnd.stage !== 'choose') return;
    planetEnd.stage = 'done';
    const F = E[c.id], rec = `final “${F.title}”: ${F.text.join(' ')}`;
    if(!progress.loreRead.includes(rec)){ progress.loreRead.push(rec); saveProgress(progress); }
    playStoryIntro([{ text: F.title }].concat(F.text.map(t => ({ text: t }))), () => { planetEnd = null; planetPhase = 'exit'; planetPhaseT = 0; planetExitDone = false; });
  }
  function planetEndingKey(e){
    if(!planetEnd || planetEnd.stage !== 'choose') return;
    const k = e.key.toLowerCase();
    if(k === '1') planetChooseEnding(0); else if(k === '2') planetChooseEnding(1);
    else if(k === 'arrowleft' || k === 'a') planetEnd.sel = 0;
    else if(k === 'arrowright' || k === 'd') planetEnd.sel = 1;
    else if(k === 'enter' || k === ' ') planetChooseEnding(planetEnd.sel);
  }
  canvas.addEventListener('mousedown', e => {
    if(gameMode !== 'planet' || planetPhase !== 'ending' || !planetEnd || planetEnd.stage !== 'choose') return;
    const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left)*canvas.width/r.width, y = (e.clientY - r.top)*canvas.height/r.height;
    planetEnd.btns.forEach((b, i) => { if(x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) planetChooseEnding(i); });
  });

  // Chefe com `phases` (Consciência): a cada fase alcançada (vida <= at), os ataques de `add` entram na rotação.
  function planetBossAttacks(BC, b){
    if(!BC.phases) return BC.attacks;
    let l = BC.attacks.slice();
    for(const p of BC.phases) if(b.hp <= b.maxHp*p.at) l = l.concat(p.add);
    return l;
  }

  function updatePlanetBoss(dt){
    const b = planetBoss;
    if(!b) return;
    b.t += dt;
    if(b.hitFlash > 0) b.hitFlash -= dt;
    const targetOff = planetVW() - 170;
    if(planetPhase === 'bossIntro'){
      b.offX += (targetOff - b.offX) * Math.min(1, dt*1.6); // desliza pra dentro da tela
      if(planetPhaseT > planetCfg.boss.introTime) planetPhase = 'boss';
    } else if(!b.charge){
      b.offX = targetOff;
    }
    b.x = planetCam.x + b.offX;
    const bxNow = planetCam.x + b.offX, top = planetTopY(bxNow) + b.r, bottom = planetGroundY(bxNow) - b.r*0.8;
    const sinY = (top + bottom)/2 + Math.sin(b.t*0.9) * (bottom-top) * 0.42;
    if(b.charge) updateBossCharge(b, dt, targetOff, sinY);
    else if(b.yOff) b.yOff *= Math.max(0, 1 - dt*3); // volta suave pro vai-e-vem normal
    if(b.warpFlash > 0) b.warpFlash -= dt;
    if(b.icicles){
      const BI = planetCfg.boss.icicles; b.icicles.t += dt;
      if(b.icicles.t >= BI.warn){
        for(const ly of b.icicles.lanes) planetEnemyFire({ x: planetCam.x - 60, y: ly, vx: BI.speed, vy: 0, r: BI.r });
        b.icicles = null;
      }
    }
    const PT = planetCfg.boss.petals;
    if(PT){ // pétalas: fechado (casca imune) <-> aberto (vulnerável, solta estilhaços ao abrir)
      b.petalT += dt;
      const was = b.petal > 0.6, want = (b.petalT % (PT.closed + PT.open)) >= PT.closed ? 1 : 0;
      b.petal += (want - b.petal) * Math.min(1, dt*6);
      if(!was && b.petal > 0.6){
        for(let i = 0; i < 8; i++){
          const a = i/8*Math.PI*2 + b.t;
          planetEnemyFire({ x: b.x, y: b.y, vx: Math.cos(a)*PT.shardSpeed, vy: Math.sin(a)*PT.shardSpeed, r: 5 });
        }
      }
    }
    if(b.warpT > 0) b.warpT -= dt; else { b.warpDX *= Math.max(0, 1 - dt*2.5); b.warpDY *= Math.max(0, 1 - dt*2.5); } // volta ao posto
    b.y = Math.max(top, Math.min(bottom, sinY + (b.yOff || 0) + b.warpDY));
    b.x = planetCam.x + b.offX - b.warpDX;
    if(b.decoys){ // vultos copiam o vai-e-vem com fases diferentes e somem com o tempo
      b.decoyT -= dt;
      const mid = (top + bottom)/2, amp = (bottom - top)*0.42;
      for(const d of b.decoys){ d.x = b.x; d.y = mid + Math.sin(b.t*0.9 + d.ph)*amp; }
      if(b.decoyT <= 0){ for(const d of b.decoys) spawnParticles(d.x, d.y, '#8a7bff', 10); b.decoys = null; }
    }

    if(planetPhase === 'boss'){
      // dois ataques alternados: leque de 3 tiros mirados, e rajada de 5 tiros rápidos
      b.shootCd -= dt;
      if(b.shootCd <= 0){
        const BC = planetCfg.boss, list = planetBossAttacks(BC, b), atk = list[(b.pattern = (b.pattern + 1) % list.length)];
        const enr = (b.hp <= b.maxHp*BC.enrageAt ? BC.enrageCdMult : 1) * (planetCfg.mechanic && planetCfg.mechanic.type === 'pulse' ? (planetMechState.cdMult || 1) : 1);
        if(atk === 'charge'){
          b.charge = { state: 'warn', t: 0, laneY: player.y, y: b.y, second: false };
          b.shootCd = 99; // sem outros ataques até a investida terminar
        } else if(atk === 'fan'){
          const base = Math.atan2(player.y-b.y, player.x-b.x);
          for(const off of BC.fan.offsets){
            planetEnemyFire({ x: b.x-b.r, y: b.y, vx: Math.cos(base+off)*BC.fan.speed, vy: Math.sin(base+off)*BC.fan.speed, r: BC.fan.bulletR });
          }
          b.shootCd = BC.fan.cd * enr;
        } else if(atk === 'freeze'){
          // pulso de gelo: te denuncia (sobe o sinal) e deixa a nave pesada por alguns segundos
          const BF = BC.freeze; planetMechState.freeze = BF.time; planetMechState.signal = Math.min(100, planetMechState.signal + BF.signalPulse);
          SFX.freeze(); spawnParticles(b.x, b.y, '#bdf2ff', 24);
          b.shootCd = BF.cd * enr;
        } else if(atk === 'icicles'){
          // estalactites: marcas piscam em algumas faixas e, depois, lanças de gelo cruzam a tela por elas
          const BI = BC.icicles, n = BI.count + (b.hp <= b.maxHp*BC.enrageAt ? 2 : 0), lo = planetTopY(player.x) + 30, hi = planetGroundY(player.x) - 30;
          const lanes = [Math.max(lo, Math.min(hi, player.y))];
          for(let i = 1; i < n; i++) lanes.push(lo + Math.random()*(hi - lo));
          b.icicles = { t: 0, lanes };
          b.shootCd = BI.cd * enr;
        } else if(atk === 'warp'){
          // salto na dobra: o chefe some daqui, reaparece em outro ponto e já atira um leque
          spawnParticles(b.x, b.y, '#7fe8ff', 18);
          b.warpDX = 60 + Math.random()*planetVW()*0.32; b.warpDY = (Math.random()*2 - 1)*(bottom - top)*0.3;
          b.warpT = BC.warp.hold; b.warpFlash = 0.4;
          b.x = planetCam.x + b.offX - b.warpDX; b.y = Math.max(top, Math.min(bottom, b.y + b.warpDY));
          spawnParticles(b.x, b.y, '#ffc46b', 18);
          const wbase = Math.atan2(player.y-b.y, player.x-b.x);
          for(const off of BC.fan.offsets){
            planetEnemyFire({ x: b.x-b.r, y: b.y, vx: Math.cos(wbase+off)*BC.fan.speed, vy: Math.sin(wbase+off)*BC.fan.speed, r: BC.fan.bulletR });
          }
          b.shootCd = BC.warp.cd * enr;
        } else if(atk === 'well'){
          // poço gravitacional: puxa a nave para um ponto da tela por alguns segundos
          planetMechState.wells.push({ ox: planetVW()*(0.30 + Math.random()*0.25), y: top + Math.random()*(bottom - top), x: 0, t: 0, life: BC.well.time, range: BC.well.range });
          b.shootCd = BC.well.cd * enr;
        } else if(atk === 'decoys'){
          // sombras falsas: dois vultos copiam o vai-e-vem do chefe por `time` s; só um é real
          b.decoys = [{ ph: 2.1, x: b.x, y: b.y }, { ph: 4.2, x: b.x, y: b.y }]; b.decoyT = BC.decoys.time;
          spawnParticles(b.x, b.y, '#8a7bff', 18);
          b.shootCd = BC.decoys.cd * enr;
        } else if(atk === 'pitch'){
          // manchas de breu: áreas que engolem a luz de quem entra
          for(let i=0;i<BC.pitch.count;i++){
            planetMechState.blots.push({ ox: planetVW()*(0.2 + Math.random()*0.55), y: PLANET.skyTopY + 80 + Math.random()*(planetGroundY() - PLANET.skyTopY - 160),
              r: BC.pitch.r, t: 0, life: BC.pitch.time });
          }
          b.shootCd = BC.pitch.cd * enr;
        } else if(atk === 'blackout'){
          // o chefe apaga a luz da nave por alguns segundos e dispara um leque no escuro
          planetMechState.blackout = BC.blackout.time;
          const base = Math.atan2(player.y-b.y, player.x-b.x);
          for(const off of BC.fan.offsets){
            planetEnemyFire({ x: b.x-b.r, y: b.y, vx: Math.cos(base+off)*BC.fan.speed, vy: Math.sin(base+off)*BC.fan.speed, r: BC.fan.bulletR });
          }
          b.shootCd = BC.blackout.cd * enr;
        } else if(planetCfg.mechanic && PLANET_MECHANICS[planetCfg.mechanic.type].attack && PLANET_MECHANICS[planetCfg.mechanic.type].attack(planetCfg.mechanic, atk, b, enr)){
          // tratado pela mecânica do planeta (ex.: Tempo)
        } else {
          b.burst = BC.burst.count; b.burstCd = 0; b.shootCd = BC.burst.cd * enr;
        }
      }
      if(b.burst > 0){
        b.burstCd -= dt;
        if(b.burstCd <= 0){
          b.burstCd = planetCfg.boss.burst.interval; b.burst--;
          const a = Math.atan2(player.y-b.y, player.x-b.x);
          planetEnemyFire({ x: b.x-b.r, y: b.y, vx: Math.cos(a)*planetCfg.boss.burst.speed, vy: Math.sin(a)*planetCfg.boss.burst.speed, r: planetCfg.boss.burst.bulletR });
        }
      }
      planetBullets = planetBullets.filter(pb=>{
        if(Math.hypot(pb.x-b.x, pb.y-b.y) < pb.r + b.r){
          if(planetCfg.boss.petals && b.petal <= 0.6){ spawnParticles(pb.x, pb.y, '#bdf2ff', 4); return false; } // casca fechada: imune
          b.hp--; b.hitFlash = 0.08; SFX.bossHit();
          spawnParticles(pb.x, pb.y, '#ffd27a', 5);
          return false;
        }
        if(b.decoys){ // acertar um vulto falso não causa dano: ele só se desfaz
          const d = b.decoys.find(d => Math.hypot(pb.x-d.x, pb.y-d.y) < pb.r + b.r);
          if(d){ spawnParticles(d.x, d.y, '#8a7bff', 14); b.decoys = b.decoys.filter(o => o !== d); return false; }
        }
        return true;
      });
      if(player.invuln <= 0 && Math.hypot(player.x-b.x, player.y-b.y) < player.r + b.r*0.8){
        player.hp--; player.invuln = 1.1*DK.invuln; SFX.playerHit();
        spawnParticles(player.x, player.y, '#ff5d5d', 10);
      }
      if(b.hp <= 0){
        planetPhase = 'bossDying'; planetPhaseT = 0; b.charge = null; SFX.bossDeath();
        planetEnemyBullets = []; planetEnemies = [];
      }
    }

    if(planetPhase === 'bossDying'){
      b.hitFlash = Math.floor(planetPhaseT*12)%2 ? 0.05 : 0; // pisca enquanto explode
      if(Math.random() < dt*14){
        spawnParticles(b.x + (Math.random()-0.5)*b.r*1.6, b.y + (Math.random()-0.5)*b.r*1.6, Math.random()<0.5 ? '#ffb84f' : '#ff5d5d', 12);
        triggerShake(6);
      }
      if(planetPhaseT > 1.6){
        for(let i=0;i<8;i++) spawnParticles(b.x + (Math.random()-0.5)*b.r, b.y + (Math.random()-0.5)*b.r, '#ffe6b4', 20);
        triggerShake(18); SFX.explosion();
        planetScore += planetCfg.boss.reward;
        planetSaveAnswer();
        planetBoss = null;
        if(planetCfg.ending) planetStartEnding();
        else { planetPhase = 'exit'; planetPhaseT = 0; planetExitDone = false; }
      }
    }
  }

  // O Nó nas cenas do planeta: usa a sprite (PLANET_SPRITES.no) se existir; senão, um desenho de reserva em código
  // (núcleo luminoso com filamentos e um halo que respira). x, y e r em coordenadas de tela/mundo do contexto atual.
  function drawPlanetNo(x, y, r, glow){
    const img = PLANET_SPRITES.no, t = performance.now()/1000;
    drawGlow(x, y, r*2.2, '#6fffd3', 0.25*(glow == null ? 1 : glow));
    if(img){ ctx.drawImage(img, x - r, y - r, r*2, r*2); return; }
    ctx.save(); ctx.translate(x, y);
    for(let i = 0; i < 9; i++){ // filamentos que ondulam
      const a0 = i/9*Math.PI*2 + t*0.12, len = r*(1.5 + 0.18*Math.sin(t*1.1 + i*1.9)); ctx.strokeStyle = `rgba(111,255,211,${0.5 - 0.02*i})`; ctx.lineWidth = 2.2; ctx.beginPath();
      for(let j = 0; j <= 10; j++){ const f = j/10, d = r*0.85 + (len - r*0.85)*f, a = a0 + Math.sin(t*1.4 + i + f*3.2)*0.12*f; const px = Math.cos(a)*d, py = Math.sin(a)*d; j ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(-r*0.25, -r*0.25, r*0.1, 0, 0, r); g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#a8ffe9'); g.addColorStop(1, '#16423a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r*(1 + 0.03*Math.sin(t*2.2)), 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = 'rgba(111,255,211,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r*1.1, 0, Math.PI*2); ctx.stroke();
    ctx.restore();
  }

  // Chefe do Tempo: O Ancião dos Anéis. Anéis irregulares como os de um tronco, uma espiral e um coração que pulsa.
  // Com a vida baixa, o âmbar vira cinza (envelhece); ao rebobinar, os anéis giram ao contrário e a cor vira ciano.
  function drawRingsBoss(b, sx, sy, flash){
    const t = b.t, r = b.r, st = planetMechState, rew = st.rewind && !st.rewind.cancelled, age = 1 - b.hp/b.maxHp, dir = rew ? -2.2 : 1;
    const mix = (a, c, k) => Math.round(a + (c - a)*k), col = (al) => flash ? `rgba(255,255,255,${al})` : rew ? `rgba(127,232,255,${al})` : `rgba(${mix(255,160,age)},${mix(190,150,age)},${mix(90,135,age)},${al})`;
    drawGlow(sx, sy, r*2.1, rew ? '#7fe8ff' : '#ffb94d', 0.22);
    ctx.save(); ctx.translate(sx, sy);
    for(let i = 8; i >= 0; i--){ // anéis do mais externo ao mais interno
      const ri = r*(0.2 + i*0.1), pts = [], n = 14, ph = t*dir*(0.18 + 0.05*i)*(i % 2 ? 1 : -1);
      for(let k = 0; k < n; k++){ const a = k/n*Math.PI*2 + ph, w = 1 + 0.06*Math.sin(a*3 + i*1.3 + t*0.7) + 0.03*Math.sin(a*5 + i*2.1); pts.push([Math.cos(a)*ri*w, Math.sin(a)*ri*w]); }
      ctx.beginPath(); organicPath(pts);
      ctx.fillStyle = col(i % 2 ? 0.16 : 0.08); ctx.fill(); ctx.strokeStyle = col(0.55 - i*0.03); ctx.lineWidth = 2.6 - i*0.15; ctx.stroke();
    }
    ctx.beginPath(); // espiral do centro para fora (gira ao contrário no rebobinar)
    for(let a = 0; a < Math.PI*7; a += 0.2){ const rr = r*0.1 + a*r*0.04, ang = a*(rew ? -1 : 1) + t*0.4*dir; const x = Math.cos(ang)*rr, y = Math.sin(ang)*rr; a ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = col(0.45); ctx.lineWidth = 1.6; ctx.stroke();
    const beat = 1 + 0.1*Math.sin(t*(rew ? 9 : 3)), cg = ctx.createRadialGradient(0, 0, 1, 0, 0, r*0.2*beat); // coração do tempo
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.5, flash ? '#ffd0d0' : rew ? '#7fe8ff' : '#ffe08a'); cg.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, r*0.2*beat, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }

  // Chefe da Consciência: rosto de fragmentos. Olhos, sobrancelhas, boca e agitação dos pedaços seguem o humor do pulso.
  function drawFaceBoss(b, sx, sy, flash){
    const mood = planetMechState.mood || 'calm', hot = mood === 'furious' ? 1 : mood === 'uneasy' ? 0.45 : 0, t = b.t, r = b.r;
    const col = flash ? '#ffffff' : hot > 0.7 ? '#ff9a7a' : hot > 0.3 ? '#d6a8ff' : '#b79cff';
    drawGlow(sx, sy, r*(2.2 + 0.4*hot), hot > 0.7 ? '#ff6a4a' : '#9a7bff', 0.28 + 0.1*hot);
    ctx.save(); ctx.translate(sx, sy);
    const N = 22, jit = 2 + 14*hot;
    for(let i = 0; i < N; i++){ // fragmentos em volta do rosto: mais soltos e agitados quanto mais furioso
      const a = i/N*Math.PI*2 + Math.sin(t*0.4 + i)*0.08, d = r*(0.98 + 0.18*Math.sin(t*0.9 + i*1.7)) + hot*r*0.1*Math.sin(t*5 + i);
      const jx = Math.sin(t*(3 + hot*9) + i*3.1)*jit, jy = Math.cos(t*(2.6 + hot*8) + i*2.3)*jit, s = r*(0.13 + 0.05*((i*7) % 3));
      ctx.save(); ctx.translate(Math.cos(a)*d + jx, Math.sin(a)*d + jy); ctx.rotate(a + t*0.3*(i % 2 ? 1 : -1));
      ctx.fillStyle = flash ? '#ffffff' : 'rgba(40,26,88,0.92)'; ctx.strokeStyle = col; ctx.lineWidth = 2;
      const j = k => 0.8 + 0.4*(((i*31 + k*17) % 7)/6); ctx.beginPath(); organicPath([[-s*j(1), -s*0.5*j(2)], [0, -s*0.85*j(3)], [s*j(4), -s*0.3], [s*0.7*j(5), s*0.65*j(1)], [-s*0.55*j(2), s*0.7]]); ctx.fill(); ctx.stroke(); // seixo de bordas suaves
      ctx.restore();
    }
    const eyeX = r*0.34, eyeY = -r*0.12, open = mood === 'calm' ? 0.55 : mood === 'uneasy' ? 0.8 : 1;
    for(const sg of [-1, 1]){
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(sg*eyeX, eyeY, r*0.15, r*0.15*open, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#10082a'; ctx.beginPath(); ctx.arc(sg*eyeX + Math.cos(t*0.7)*r*0.03, eyeY + Math.sin(t*0.9)*r*0.02, r*0.055, 0, Math.PI*2); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath(); // sobrancelha: reta no calmo, inclinada para dentro no furioso
      ctx.moveTo(sg*(eyeX - r*0.17), eyeY - r*(0.30 - 0.14*hot)); ctx.lineTo(sg*(eyeX + r*0.17), eyeY - r*(0.30 + 0.04*hot)); ctx.stroke();
    }
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath(); // boca: sorriso leve no calmo, linha torta no furioso
    ctx.moveTo(-r*0.25, r*0.42); ctx.quadraticCurveTo(0, r*(0.42 + 0.14 - 0.34*hot), r*0.25, r*0.42); ctx.stroke();
    ctx.restore();
  }

  // Chefe da Energia: Coração de Gelo. Um coração de cristal que pulsa, cercado por 6 pétalas de gelo curvas e
  // assimétricas (cada uma com seu tamanho, largura e curvatura) que fecham (casca imune) e abrem (vulnerável).
  function drawFrostBoss(b, sx, sy, flash){
    const t = performance.now()/1000, r = b.r, o = b.petal || 0, beat = 1 + 0.05*Math.sin(t*2.4) + 0.03*Math.sin(t*4.8);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(t*0.15);
    const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, r*0.65);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.5, flash ? '#ffd0d0' : '#7fffe6'); cg.addColorStop(1, 'rgba(60,160,220,0)');
    ctx.globalAlpha = 0.3 + 0.7*o; ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, r*0.65*beat, 0, Math.PI*2); ctx.fill(); ctx.globalAlpha = 1;
    const hp = []; // coração: cristal arredondado e irregular, pulsando
    for(let i = 0; i < 8; i++){ const a = i/8*Math.PI*2, k = (0.26 + 0.05*(((i*37) % 5)/4))*beat; hp.push([Math.cos(a)*r*k*0.9, Math.sin(a)*r*k]); }
    ctx.fillStyle = flash ? '#ffffff' : '#bdf2ff'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); organicPath(hp); ctx.fill(); ctx.stroke();
    for(let i = 0; i < 6; i++){ // pétalas: curvas, cada uma diferente
      const jl = 0.9 + 0.2*(((i*53) % 7)/6), jw = 0.85 + 0.3*(((i*29) % 5)/4), jb = (((i*17) % 5) - 2)/2*r*0.08, ja = (((i*37) % 7) - 3)*0.035;
      ctx.save(); ctx.rotate(i*Math.PI/3 + ja + (1 - o)*0.18*(i % 2 ? 1 : -1));
      ctx.translate(r*(0.05 + 0.3*o), 0); ctx.scale(0.55 + 0.45*o, 1 + 0.15*o);
      const pg = ctx.createLinearGradient(0, 0, r*1.05*jl, 0);
      pg.addColorStop(0, flash ? '#ffffff' : '#e8fbff'); pg.addColorStop(1, flash ? '#ffd0d0' : '#4a8fd0');
      ctx.fillStyle = pg; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.bezierCurveTo(r*0.25*jl, -r*0.3*jw + jb, r*0.75*jl, -r*0.2*jw + jb*1.4, r*1.05*jl, jb*1.6);
      ctx.bezierCurveTo(r*0.8*jl, r*0.2*jw + jb*0.8, r*0.3*jl, r*0.3*jw, 0, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; // nervura
      ctx.beginPath(); ctx.moveTo(r*0.1, 0); ctx.quadraticCurveTo(r*0.55*jl, jb*0.6, r*0.9*jl, jb*1.4); ctx.stroke();
      ctx.restore();
    }
    if(o > 0.6){ // aberto = pode ferir: anel de aviso
      ctx.strokeStyle = `rgba(127,255,230,${0.35 + 0.25*Math.sin(t*8)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r*1.25, 0, Math.PI*2); ctx.stroke();
    }
    ctx.restore();
  }

  // Chefe do Espaço: entidade translúcida — membrana que pulsa, filamentos luminosos que se enroscam para fora
  // (como se a gravidade os arrastasse) e esporos de luz em órbita. A onda branca do salto (warpFlash) é mantida.
  function drawWarpBoss(b, sx, sy, flash){
    const t = performance.now()/1000, r = b.r, cols = ['#7fe8ff', '#9d8bff', '#ffc46b'], W = '#ffffff';
    ctx.save(); ctx.translate(sx, sy);
    const n = 9, S = 14;
    for(let i = 0; i < n; i++){ // filamentos
      const a0 = i/n*Math.PI*2 + t*0.22, col = flash ? W : cols[i % 3], len = r*(1.25 + 0.2*Math.sin(t*1.3 + i*2.1)), tw = (i % 2 ? 1 : -1)*(0.9 + 0.3*Math.sin(t*0.7 + i));
      let px = 0, py = 0;
      for(let j = 0; j <= S; j++){
        const f = j/S, d = r*0.4 + (len - r*0.4)*f, a = a0 + tw*f*1.1 + Math.sin(t*1.8 + i + f*4)*0.07*f, x = Math.cos(a)*d, y = Math.sin(a)*d;
        if(j){ ctx.strokeStyle = col; ctx.globalAlpha = (flash ? 0.9 : 0.62)*(1 - f*0.75); ctx.lineWidth = 3.2*(1 - f) + 0.6; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke(); }
        px = x; py = y;
      }
    }
    ctx.globalAlpha = 1;
    const pts = []; // corpo: membrana que respira, com núcleo claro
    for(let i = 0; i < 9; i++){ const a = i/9*Math.PI*2 + t*0.3, k = 1 + 0.1*Math.sin(t*1.6 + i*1.9); pts.push([Math.cos(a)*r*0.52*k, Math.sin(a)*r*0.5*k]); }
    const g = ctx.createRadialGradient(0, 0, r*0.05, 0, 0, r*0.58);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, flash ? '#ffd0d0' : 'rgba(185,168,255,0.9)'); g.addColorStop(1, 'rgba(40,24,110,0.25)');
    ctx.fillStyle = g; ctx.beginPath(); organicPath(pts); ctx.fill();
    ctx.strokeStyle = flash ? W : 'rgba(200,190,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    for(let i = 0; i < 10; i++){ // esporos em órbita: cada um com seu raio, velocidade e brilho
      const a = t*(0.6 + 0.12*(i % 4))*(i % 2 ? 1 : -1) + i*1.7, d = r*(0.75 + 0.35*((i*5) % 4)/3), x = Math.cos(a)*d, y = Math.sin(a)*d*0.8;
      if(i < 4) drawGlow(x, y, 14, cols[i % 3], 0.35);
      ctx.fillStyle = flash ? W : '#e6e0ff'; ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, Math.PI*2); ctx.fill();
    }
    if(b.warpFlash > 0){ // onda branca no instante do salto
      ctx.strokeStyle = `rgba(255,255,255,${b.warpFlash/0.4})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, r*(1.2 + (0.4 - b.warpFlash)*3), 0, Math.PI*2); ctx.stroke();
    }
    ctx.restore();
  }

  // Chefe do Nada: um vazio com tentáculos de sombra ondulantes e um olho que acompanha a nave.
  function drawVoidBoss(b, sx, sy, flash){
    const t = performance.now()/1000, r = b.r;
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = flash ? '#ffffff' : '#05060c';
    const n = 12, S = 12;
    for(let i=0;i<n;i++){ // tentáculos de sombra: ondulam, afinam até a ponta e cada um tem o seu ritmo
      const a0 = i/n*Math.PI*2 + t*0.18, len = r*(1.3 + 0.28*Math.sin(t*1.7 + i*1.7)), ph = t*1.6 + i*1.3, Lp = [], Rp = [];
      for(let j = 0; j <= S; j++){
        const f = j/S, d = r*0.82 + (len - r*0.82)*f, a = a0 + Math.sin(ph + f*3.2)*(0.04 + 0.2*f);
        const x = Math.cos(a)*d, y = Math.sin(a)*d, hw = r*0.11*Math.pow(1 - f, 0.9) + 0.4, nx = -Math.sin(a), ny = Math.cos(a);
        Lp.push([x + nx*hw, y + ny*hw]); Rp.push([x - nx*hw, y - ny*hw]);
      }
      ctx.beginPath(); ctx.moveTo(Lp[0][0], Lp[0][1]);
      for(let j = 1; j <= S; j++) ctx.lineTo(Lp[j][0], Lp[j][1]);
      for(let j = S; j >= 0; j--) ctx.lineTo(Rp[j][0], Rp[j][1]);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = flash ? '#ffffff' : 'rgba(150,160,255,0.22)'; ctx.lineWidth = 1; ctx.stroke(); // borda fraca: o contorno aparece no escuro
    }
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2);
    ctx.fillStyle = flash ? '#ffffff' : '#07080f'; ctx.fill();
    ctx.strokeStyle = flash ? '#ffffff' : `rgba(150,160,255,${0.45 + 0.2*Math.sin(t*3)})`; ctx.lineWidth = 3; ctx.stroke();
    if(b.lit > 0){ // o eco acusa o chefe verdadeiro com um anel vermelho
      ctx.strokeStyle = `rgba(255,110,110,${Math.min(1, b.lit/0.6)})`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, r*1.12, 0, Math.PI*2); ctx.stroke();
    }
    const ang = Math.atan2(player.y-b.y, player.x-b.x);
    // olhos pequenos que abrem e fecham ao redor
    ctx.fillStyle = flash ? '#ffd0d0' : '#b9c4ff';
    for(let i=0;i<4;i++){
      const a = i/4*Math.PI*2 + 0.8, open = 0.5 + 0.5*Math.sin(t*1.3 + i*2);
      ctx.beginPath(); ctx.ellipse(Math.cos(a)*r*0.68, Math.sin(a)*r*0.68, r*0.07, r*0.07*open + 1, 0, 0, Math.PI*2); ctx.fill();
    }
    // olho grande: pupila em fenda; pisca de tempos em tempos
    ctx.save();
    ctx.translate(Math.cos(ang)*r*0.15, Math.sin(ang)*r*0.15);
    ctx.scale(1, (t % 4.2) > 4.0 ? 0.12 : 1);
    ctx.fillStyle = flash ? '#ffd0d0' : '#dfe6ff';
    ctx.beginPath(); ctx.ellipse(0, 0, r*0.5, r*0.32, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#05060c';
    ctx.beginPath(); ctx.ellipse(Math.cos(ang)*r*0.14, Math.sin(ang)*r*0.1, r*0.09, r*0.28, 0, 0, Math.PI*2); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawPlanetBoss(){
    const b = planetBoss;
    if(!b) return;
    const sx = b.x - planetCam.x, sy = b.y - planetCam.y;
    const flash = b.hitFlash > 0;
    const c = b.charge;
    if(c && (c.state === 'warn' || c.state === 'dash')){ // faixa de alerta da investida
      const ly = c.laneY - planetCam.y, bandH = 66;
      ctx.fillStyle = `rgba(255,60,60,${c.state === 'warn' ? 0.18 + 0.12*Math.sin(performance.now()/60) : 0.12})`;
      ctx.fillRect(0, ly - bandH, sx, bandH*2);
      ctx.strokeStyle = 'rgba(255,90,90,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, ly - bandH); ctx.lineTo(sx, ly - bandH); ctx.moveTo(0, ly + bandH); ctx.lineTo(sx, ly + bandH); ctx.stroke();
      if(c.state === 'warn' && Math.floor(performance.now()/110)%2 === 0){
        ctx.fillStyle = '#ff5d5d'; ctx.font = 'bold 44px monospace'; ctx.textAlign = 'center';
        ctx.save(); ctx.translate(60, ly + 15); if(planetCfg.vertical) ctx.transform(0, 1, 1, 0, 0, 0); // desfaz o giro: texto de pé
        ctx.fillText('!', 0, 0); ctx.restore(); ctx.textAlign = 'left';
      }
    }
    if(b.icicles){ // aviso das estalactites: linha tracejada e seta na faixa
      const pulse = 0.5 + 0.5*Math.sin(performance.now()/70);
      for(const ly of b.icicles.lanes){
        const y = ly - planetCam.y;
        ctx.strokeStyle = `rgba(190,235,255,${0.15 + 0.15*pulse})`; ctx.lineWidth = 2; ctx.setLineDash([10, 12]);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(sx, y); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = `rgba(210,245,255,${0.5 + 0.4*pulse})`;
        ctx.beginPath(); ctx.moveTo(36, y); ctx.lineTo(14, y - 12); ctx.lineTo(14, y + 12); ctx.closePath(); ctx.fill();
      }
    }
    if(planetCfg.boss.look === 'rings'){ drawRingsBoss(b, sx, sy, flash); return; }
    if(planetCfg.boss.look === 'face'){ drawFaceBoss(b, sx, sy, flash); return; }
    if(planetCfg.boss.look === 'frost'){ drawGlow(sx, sy, b.r*2.2, '#7fe8ff', 0.28); drawFrostBoss(b, sx, sy, flash); return; }
    if(planetCfg.boss.look === 'warp'){ drawGlow(sx, sy, b.r*2.2, '#8a7bff', 0.3); drawWarpBoss(b, sx, sy, flash); return; }
    if(planetCfg.boss.look === 'void'){
      for(const d of (b.decoys || [])) drawVoidBoss({ x: d.x, y: d.y, r: b.r }, d.x - planetCam.x, d.y - planetCam.y, false);
      drawGlow(sx, sy, b.r*2.0, '#6b5cff', 0.25); drawVoidBoss(b, sx, sy, flash); return;
    }
    drawGlow(sx, sy, b.r*2.4, '#ff5d5d', 0.4);
    if(drawPlanetSprite('boss', sx, sy, b.r*2.6, b.r*2.6, 0, flash)) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = flash ? '#ffffff' : '#7a1f2e';
    ctx.beginPath();
    for(let i=0;i<6;i++){
      const a = i/6*Math.PI*2 + Math.PI/6;
      const px = Math.cos(a)*b.r, py = Math.sin(a)*b.r;
      i ? ctx.lineTo(px,py) : ctx.moveTo(px,py);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = flash ? '#ffffff' : '#ff5d5d'; ctx.lineWidth = 4; ctx.stroke();
    // espinhos de cima e de baixo
    ctx.fillStyle = flash ? '#ffffff' : '#b02f45';
    for(const dy of [-1, 1]){
      ctx.beginPath();
      ctx.moveTo(-b.r*0.3, dy*b.r*0.9); ctx.lineTo(-b.r*1.15, dy*b.r*1.25); ctx.lineTo(-b.r*0.8, dy*b.r*0.5);
      ctx.closePath(); ctx.fill();
    }
    // olho que acompanha a nave
    const ang = Math.atan2(player.y-b.y, player.x-b.x);
    ctx.fillStyle = flash ? '#ff9a9a' : '#ffb84f';
    ctx.beginPath(); ctx.arc(Math.cos(ang)*b.r*0.25, Math.sin(ang)*b.r*0.25, b.r*0.32, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }

  // Saída: a nave sobe e acelera atravessando a atmosfera — tremor crescente,
  // fogo atrás, linhas de velocidade, flash branco, e fade pra órbita.
  function updatePlanetExit(dt){
    const t = Math.min(1, planetPhaseT / 3.4);
    planetCam.x += (PLANET.scrollSpeed + t*t*1600) * dt;
    player.x += ((planetCam.x + 420 + t*380) - player.x) * Math.min(1, dt*3);
    // sobe até o alto da tela e fica ali até o flash, em vez de sair do enquadramento no meio da animação
    player.y += (PLANET_VH*0.26 - player.y) * Math.min(1, dt*1.3);
    player.vy = -150 - t*190; // só pra inclinar a nave pra cima
    triggerShake(1 + t*14);
    if(Math.random() < 0.8){
      spawnParticles(player.x - 24, player.y + (Math.random()-0.5)*10, Math.random()<0.5 ? '#ffb84f' : '#ff5d5d', 2);
    }
    if(t > 0.78) planetFlash = Math.min(1, (t-0.78)/0.22);
    if(t >= 1 && !planetExitDone){
      planetExitDone = true;
      fadeToBlack(500, returnToSpaceFromPlanet);
    }
  }

  function returnToSpaceFromPlanet(){
    if(planetFromLevel){ returnToLevelFromPlanet(true); return; }
    shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0;
    planetFlash = 0; planetBoss = null; planetPhase = 'run';
    if(!approachPlanet) approachPlanet = { x: 2600, y: 1500, r: 230 };
    approachPlanet.asked = true;
    approachPlanet.explored = true; // já explorado: não oferece descer de novo (só começando a fase do zero)
    planetTransitioning = false; planetTransitionT = 0; planetTransitionDone = false; transitionParticles = [];
    player.x = approachPlanet.x + 520; player.y = approachPlanet.y - 260;
    player.vx = 0; player.vy = 0;
    camera.x = player.x - canvas.width/2; camera.y = player.y - canvas.height/2;
    planetTransitioning = false; planetPromptOpen = false;
    gameMode = 'approach';
    approachFrozen = true;
    playStoryIntro(planetOutroPages(planetCfg.outro), () => { approachFrozen = false; });
    fadeFromBlack(700);
  }

  function drawPlanetOverlay(){
    const w = canvas.width, h = canvas.height;
    ctx.textAlign = 'center';
    if(planetPhase === 'run'){
      const t = Math.min(1, planetCam.x / planetCfg.bossAt);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(w/2-120, 64, 240, 4);
      ctx.fillStyle = 'rgba(111,255,211,0.85)'; ctx.fillRect(w/2-120, 64, 240*t, 4);
    }
    if(planetBoss){
      const t = Math.max(0, planetBoss.hp / planetBoss.maxHp);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(w/2-200, 64, 400, 8);
      ctx.fillStyle = '#ff5d5d'; ctx.fillRect(w/2-200, 64, 400*t, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '11px monospace';
      ctx.fillText(planetCfg.boss.name || 'GUARDIÃO DO PLANETA', w/2, 90);
    }
    if(planetZoneT > 0 && planetPhase === 'run' && planetZoneIdx >= 0){
      const a = Math.max(0, Math.min(1, planetZoneT*1.5, (3.2-planetZoneT)*2));
      ctx.fillStyle = `rgba(255,255,255,${a*0.9})`; ctx.font = '20px monospace';
      ctx.fillText(planetZone().name, w/2, h*0.3);
    }
    if(planetPhase === 'bossIntro' && Math.floor(planetPhaseT*4)%2 === 0){
      ctx.fillStyle = '#ff5d5d'; ctx.font = '22px monospace';
      ctx.fillText('!  ALERTA  !', w/2, h*0.22);
    }
    if(planetPhase === 'exit'){
      const t = Math.min(1, planetPhaseT/3.4);
      ctx.strokeStyle = `rgba(255,255,255,${0.15+t*0.4})`; ctx.lineWidth = 2;
      for(let i=0;i<26;i++){
        const y = Math.random()*h, x = Math.random()*w, len = 80 + t*420;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x-len, y); ctx.stroke();
      }
    }
    if(planetPhase === 'ending' && planetEnd && planetEnd.stage === 'choose'){ // escolha final
      const E = planetCfg.ending, bw = 300, bh = 86, gap = 40, y0 = h*0.5 - bh/2;
      ctx.fillStyle = 'rgba(5,3,12,0.72)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d6c4ff'; ctx.font = 'bold 22px monospace'; ctx.fillText('— você ainda grita?', w/2, h*0.32);
      planetEnd.btns = E.choices.map((c, i) => {
        const x = w/2 + (i ? gap/2 : -bw - gap/2), on = planetEnd.sel === i;
        ctx.fillStyle = on ? 'rgba(150,110,255,0.35)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(x, y0, bw, bh);
        ctx.strokeStyle = on ? '#d6c4ff' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = on ? 3 : 1.5; ctx.strokeRect(x, y0, bw, bh);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 20px monospace'; ctx.fillText(`${i + 1}  ${c.label}`, x + bw/2, y0 + 34);
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '12px monospace'; ctx.fillText(c.hint, x + bw/2, y0 + 62);
        return { x, y: y0, w: bw, h: bh };
      });
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '12px monospace'; ctx.fillText('1 / 2, setas + Enter, ou clique', w/2, y0 + bh + 40);
    }
    ctx.textAlign = 'left';
  }

  // paleta por zona: espinhos e obstáculos seguem a cor do cenário

  // desenha a sprite da chave (se já carregou) centrada em (cx,cy); devolve false se não tem
  function drawPlanetSprite(key, cx, cy, w, h, rot, flash){
    const img = PLANET_SPRITES[key];
    if(!img) return false;
    ctx.save(); ctx.translate(cx, cy);
    if(rot) ctx.rotate(rot);
    ctx.drawImage(img, -w/2, -h/2, w, h);
    ctx.restore();
    if(flash) drawGlow(cx, cy, Math.max(w,h)*0.6, '#ffffff', 0.5);
    return true;
  }

  // Espinho facetado: cristal com ombros, gradiente base->ponta, faceta escura/clara,
  // cacos menores ao lado e um brilho na ponta. Só o desenho: a colisão não muda.
  // curva suave e fechada passando perto dos pontos (pontos médios + curvas quadráticas)
  function organicPath(pts){
    const n = pts.length, mid = (a, b) => [(a[0] + b[0])/2, (a[1] + b[1])/2], m0 = mid(pts[n - 1], pts[0]);
    ctx.moveTo(m0[0], m0[1]);
    for(let i = 0; i < n; i++){ const p = pts[i], m = mid(p, pts[(i + 1) % n]); ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]); }
  }

  // Espinho orgânico (dente/presa): laterais curvas, ponta inclinada e levemente torta, sombreado suave sem facetas.
  // Mesma base, altura e largura do original, então a colisão continua coerente com o desenho.
  function drawPlanetSpikeShape(s, sx, baseY, tipY, P, glow){
    if(planetCfg.id === 'materia') return drawPlanetSpikeShapeAngular(s, sx, baseY, tipY, P, glow);
    const w = s.w, seed = (Math.abs(Math.floor(s.x)) * 7919) % 11, lean = (seed - 5)/5*w*0.14, dir = tipY - baseY, wob = ((seed*13) % 7 - 3)/3*w*0.05;
    const grad = ctx.createLinearGradient(0, baseY, 0, tipY);
    grad.addColorStop(0, P.spikeFill); grad.addColorStop(0.55, P.spikeFill); grad.addColorStop(1, P.spikeEdge);
    const path = (ww, k, off) => { // dente de largura ww e altura k*dir, deslocado off
      const x0 = sx + off - ww/2, x1 = sx + off + ww/2, ty = baseY + dir*k, tx = sx + off + lean*k;
      ctx.beginPath(); ctx.moveTo(x0, baseY);
      ctx.bezierCurveTo(x0 + ww*0.05, baseY + dir*k*0.45, tx - ww*0.16 - wob, baseY + dir*k*0.82, tx, ty);
      ctx.bezierCurveTo(tx + ww*0.14 + wob, baseY + dir*k*0.82, x1 - ww*0.05, baseY + dir*k*0.45, x1, baseY);
      ctx.closePath();
    };
    ctx.save();
    for(const [ww, k, off] of [[w*0.44, 0.42, -w*0.55], [w*0.4, 0.32, w*0.58]]){ // dentes menores atrás do principal
      path(ww, k, off); ctx.globalAlpha = 0.85; ctx.fillStyle = grad; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = P.spikeEdge; ctx.lineWidth = 1.2; ctx.stroke();
    }
    if(glow){ path(w, 1, 0); ctx.strokeStyle = P.spikeEdge; ctx.globalAlpha = 0.16; ctx.lineWidth = 8; ctx.stroke(); ctx.globalAlpha = 1; }
    path(w, 1, 0); ctx.fillStyle = grad; ctx.fill();
    ctx.save(); path(w, 1, 0); ctx.clip(); // sombra num lado e luz no outro, sem arestas
    const top = Math.min(baseY, tipY) - 4, hgt = Math.abs(dir) + 8;
    ctx.fillStyle = 'rgba(0,0,0,0.26)'; ctx.fillRect(sx - w, top, w + lean*0.3, hgt);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(sx + lean*0.3, top, w, hgt);
    ctx.restore();
    path(w, 1, 0); ctx.strokeStyle = P.spikeEdge; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = P.spikeEdge; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(sx + lean, tipY + (dir < 0 ? 3 : -3), 2.2, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }

  // Espinho angular original (facetas retas): usado na Matéria.
  function drawPlanetSpikeShapeAngular(s, sx, baseY, tipY, P, glow){
    const w = s.w, seed = (Math.abs(Math.floor(s.x)) * 7919) % 11;
    const lean = (seed - 5) / 5 * w * 0.14, tx = sx + lean, dir = tipY - baseY;
    const grad = ctx.createLinearGradient(0, baseY, 0, tipY);
    grad.addColorStop(0, P.spikeFill); grad.addColorStop(0.55, P.spikeFill); grad.addColorStop(1, P.spikeEdge);
    ctx.save();
    const side = (dx, k) => { // caco pequeno atrás do principal
      ctx.beginPath(); ctx.moveTo(sx+dx-w*0.22, baseY); ctx.lineTo(sx+dx+Math.sign(dx)*w*0.03, baseY + dir*k); ctx.lineTo(sx+dx+w*0.22, baseY); ctx.closePath();
      ctx.globalAlpha = 0.85; ctx.fillStyle = grad; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = P.spikeEdge; ctx.lineWidth = 1.2; ctx.stroke();
    };
    side(-w*0.55, 0.42); side(w*0.58, 0.32);
    const shL = sx - w*0.3 + lean*0.5, shR = sx + w*0.3 + lean*0.5, shY = baseY + dir*0.62;
    const body = () => { ctx.beginPath(); ctx.moveTo(sx-w/2, baseY); ctx.lineTo(shL, shY); ctx.lineTo(tx, tipY); ctx.lineTo(shR, shY); ctx.lineTo(sx+w/2, baseY); ctx.closePath(); };
    if(glow){ body(); ctx.strokeStyle = P.spikeEdge; ctx.globalAlpha = 0.16; ctx.lineWidth = 8; ctx.stroke(); ctx.globalAlpha = 1; } // halo barato (shadowBlur pesa)
    body(); ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath(); ctx.moveTo(sx-w/2, baseY); ctx.lineTo(shL, shY); ctx.lineTo(tx, tipY); ctx.lineTo(sx + lean*0.3, baseY); ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();                       // faceta escura
    ctx.beginPath(); ctx.moveTo(sx + lean*0.3, baseY); ctx.lineTo(tx, tipY); ctx.lineTo(shR, shY); ctx.lineTo(sx+w/2, baseY); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();                 // faceta clara
    body(); ctx.strokeStyle = P.spikeEdge; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = P.spikeEdge; ctx.globalAlpha = 0.9;                   // brilho na ponta
    ctx.beginPath(); ctx.arc(tx, tipY + (dir < 0 ? 3 : -3), 2.2, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }

  function drawPlanetObstacle(o, sx, sy){
    if(drawPlanetSprite('obstacle'+(o.z||0), sx, sy, o.r*2.6, o.r*2.6)) return;
    const Z = planetCfg.zones[o.z||0], P = Z.pal, S = Z.style, r = o.r;
    ctx.save();
    ctx.translate(sx, sy);
    if(S.float) ctx.translate(0, Math.sin(performance.now()/700 + o.x*0.01)*5); // rocha flutuando
    ctx.beginPath();
    const sd = Math.abs(Math.floor(o.x*7.3 + o.y*3.1)), jr = i => ((sd*(i + 3)*37) % 100)/100; // 0..1, fixo por rocha
    const GEO = planetCfg.id === 'materia'; // a Matéria mantém a linguagem geométrica (arestas retas)
    if(S.shape === 'crystal'){
      if(GEO){ // cristal: losango alto
        ctx.moveTo(0,-r*1.25); ctx.lineTo(r*0.7,-r*0.1); ctx.lineTo(r*0.45,r*0.9);
        ctx.lineTo(-r*0.45,r*0.9); ctx.lineTo(-r*0.7,-r*0.1);
      } else { // cristal natural: assimétrico e levemente inclinado, nenhum igual ao outro
        const C = [[(jr(1) - 0.5)*r*0.5, -r*(1.2 + 0.15*jr(2))], [r*(0.62 + 0.18*jr(3)), -r*0.25*jr(4)], [r*(0.4 + 0.2*jr(5)), r*0.92],
                   [-r*(0.4 + 0.2*jr(6)), r*0.95], [-r*(0.66 + 0.18*jr(7)), -r*0.25*jr(8)]];
        C.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      }
    } else if(GEO){ // pedra irregular de pontas (Matéria)
      for(let i = 0; i < 9; i++){
        const a = i/9*Math.PI*2, k = 0.78 + 0.32*jr(i);
        const px = Math.cos(a)*r*k*1.05, py = Math.sin(a)*r*k*0.95;
        if(i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
    } else { // pedra orgânica: contorno suave por 10 pontos, cada rocha com o seu formato
      const pts = [];
      for(let i = 0; i < 10; i++){ const a = i/10*Math.PI*2, k = 0.8 + 0.28*jr(i); pts.push([Math.cos(a)*r*k*1.05, Math.sin(a)*r*k*0.95]); }
      organicPath(pts);
    }
    ctx.closePath();
    ctx.fillStyle = P.rock; ctx.fill();
    ctx.strokeStyle = P.rockEdge; ctx.lineWidth = 2; ctx.stroke();
    if(S.shape !== 'crystal'){ // volume: luz num lado, facetas e (na caverna) neve no topo
      const hl = ctx.createRadialGradient(-r*0.35, -r*0.4, 1, -r*0.2, -r*0.2, r);
      hl.addColorStop(0, 'rgba(210,240,255,0.38)'); hl.addColorStop(1, 'rgba(210,240,255,0)');
      ctx.fillStyle = hl; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-r*0.5, -r*0.5); ctx.lineTo(-r*0.05, -r*0.05); ctx.lineTo(-r*0.3, r*0.5); ctx.stroke();
      if(planetCfg.vertical){ ctx.fillStyle = 'rgba(235,248,255,0.55)'; ctx.beginPath(); ctx.ellipse(-r*0.1, -r*0.75, r*0.45, r*0.14, -0.15, 0, Math.PI*2); ctx.fill(); }
    }
    if(S.shape === 'crystal'){ // reflexo do cristal
      ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(0,-r*1.25); ctx.lineTo(-r*0.1,r*0.9); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if(S.cracks){ // rachaduras de magma
      ctx.strokeStyle = '#ff6a3d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-r*0.3,-r*0.4); ctx.lineTo(r*0.1,0); ctx.lineTo(-r*0.1,r*0.5); ctx.stroke();
    }
    ctx.restore();
  }

  function spawnPlanetThing(){
    const zi = Math.min(planetCfg.zones.length-1, Math.max(0, planetZoneIdx));
    const spawnX = planetCam.x + planetVW() + 80;
    const minY = planetTopY(spawnX) + 40, maxY = planetGroundY(spawnX) - 60;
    const randY = () => minY + Math.random()*(maxY-minY);
    // pesos por zona: [cristal, drone, espinhos, torre] — cada zona é mais pesada
    const W = planetCfg.zones[zi].weights;
    let roll = Math.random();
    if((roll -= W[0]) < 0){
      // obstáculo fixo — cristal saindo do caminho, só bloqueia e machuca
      planetObstacles.push({ x: spawnX, y: randY(), r: 24, z: zi });
    } else if((roll -= W[1]) < 0){
      // drone — entra vindo da direita, avança devagar pro jogador e atira
      const n = (Math.random() < planetCfg.zones[zi].dronePairChance) ? 2 : 1; // na Zona Vermelha às vezes vêm em dupla
      for(let i=0;i<n;i++){
        planetEnemies.push({
          x: spawnX + i*60, y: randY(),
          r: 16*ENEMY_SCALE, hp: 2, speed: (70 + Math.random()*40)*DK.enemy, shootCd: 1 + Math.random(),
        });
      }
    } else if((roll -= W[2]) < 0){
      // espinhos — grupo de 1 a 3 no chão; na Zona Vermelha também pendem do teto
      const n = 1 + Math.floor(Math.random()*3);
      const ceiling = planetCfg.zones[zi].ceilingSpikes && Math.random() < 0.45;
      for(let i=0;i<n;i++){
        planetSpikes.push({ x: spawnX + i*30, w: 34, h: 48 + Math.random()*14, up: !ceiling, z: zi });
      }
    } else {
      // torre — presa ao chão, mira no jogador, destrutível (3 de vida)
      planetTowers.push({ x: spawnX, w: 40, h: 72, hp: 3, maxHp: 3, shootCd: 1.0 + Math.random()*0.8, flash: 0, aim: Math.PI, z: zi, recoil: 0 });
    }
  }

  // dano padrão dos elementos novos (espinho/torre)
  function hurtPlanetPlayer(color){
    player.hp--; player.invuln = 1.1*DK.invuln;
    player.vx -= 180;
    spawnParticles(player.x, player.y, color, 12);
    SFX.playerHit();
    triggerShake(5);
  }

  function updatePlanetCombat(dt){
    const edt = (planetCfg.mechanic && planetCfg.mechanic.type === 'chrono' && planetMechState.stop > 0) ? 0 : dt; // tempo parado: o lado inimigo não avança
    // disparo do jogador — segurar o botão do mouse, igual no espaço
    player.shootCooldown -= dt;
    const SH = planetCfg.shot; // o planeta pode ter tiro próprio: { speed, interval, r }
    if(mouse.held && player.shootCooldown <= 0){
      player.shootCooldown = SH && SH.interval ? Math.min(player.shootInterval, SH.interval) : player.shootInterval;
      planetBullets.push({ x: player.x + player.r*PLANET.shipVisualScale, y: player.y, vx: (SH && SH.speed) || 620, r: (SH && SH.r) || 4 }); SFX.shoot();
    }

    // spawn periódico de obstáculo/inimigo, um pouco mais frequente com o
    // tempo (a fase vai ficando mais movimentada conforme avança)
    if(planetPhase === 'run' && planetCam.x >= planetCfg.bossAt){
      if(planetCfg.noBoss){ planetSaveAnswer(); planetPhase = 'exit'; planetPhaseT = 0; planetExitDone = false; } // planeta sem chefe: a corrida termina sozinha
      else startPlanetBossIntro();
    }
    if(planetPhase === 'run' && !planetCfg.noSpawn){
      planetSpawnTimer -= dt;
      if(planetSpawnTimer <= 0){
        planetSpawnTimer = Math.max(0.45, (1.6 - planetCam.x/8000) * planetZone().spawnMult);
        spawnPlanetThing();
      }
    }

    // projéteis do jogador
    planetBullets = planetBullets.filter(b=>{
      b.x += b.vx*dt;
      if(b.x > planetCam.x + planetVW() + 100) return false;
      for(const e of planetEnemies){
        if(Math.hypot(b.x-e.x, b.y-e.y) < b.r+e.r){
          e.hp--; b.hit = true;
          spawnParticles(e.x, e.y, '#6fffa0', 6);
        }
      }
      for(const t of planetTowers){
        if(!b.hit && Math.abs(b.x-t.x) < t.w/2 + b.r && b.y > planetGroundY(t.x)-t.h - b.r && b.y < planetGroundY(t.x) + 10){
          t.hp--; t.flash = 0.12; b.hit = true;
          spawnParticles(b.x, b.y, '#9fd8ff', 5);
        }
      }
      return !b.hit;
    });

    // drones: avançam devagar e atiram
    planetEnemies = planetEnemies.filter(e=>{
      if(e.hp <= 0){
        planetScore += 10;
        planetMech('onKill');
        spawnParticles(e.x, e.y, '#ff5d5d', 14);
        SFX.enemyDeath();
        return false;
      }
      e.x -= e.speed*edt;
      e.shootCd -= edt;
      if(e.shootCd <= 0 && e.x > player.x){
        e.shootCd = 1.6;
        const ang = Math.atan2(player.y-e.y, player.x-e.x);
        planetEnemyFire({ x: e.x, y: e.y, vx: Math.cos(ang)*260, vy: Math.sin(ang)*260, r: 4 });
      }
      if(e.x < planetCam.x - 100) return false;
      if(player.invuln <= 0 && Math.hypot(player.x-e.x, player.y-e.y) < player.r+e.r){
        player.hp--; player.invuln = 1.1*DK.invuln; SFX.playerHit();
        spawnParticles(player.x, player.y, '#ff5d5d', 10);
      }
      return true;
    });

    // tiros dos drones
    planetEnemyBullets = planetEnemyBullets.filter(b=>{
      b.x += b.vx*edt; b.y += b.vy*edt;
      if(b.x < planetCam.x - 100 || b.x > planetCam.x + planetVW() + 300 || b.y < -150 || b.y > PLANET_VH + 150) return false;
      if(player.invuln <= 0 && Math.hypot(b.x-player.x, b.y-player.y) < b.r+player.r){
        player.hp--; player.invuln = 1.1*DK.invuln; SFX.playerHit();
        spawnParticles(player.x, player.y, '#ff5d5d', 10);
        return false;
      }
      return true;
    });

    // obstáculos — fixos, só removidos quando ficam muito pra trás
    planetObstacles = planetObstacles.filter(o=>{
      if(o.x < planetCam.x - 100) return false;
      if(player.invuln <= 0 && Math.hypot(player.x-o.x, player.y-o.y) < player.r+o.r){
        player.hp--; player.invuln = 1.1*DK.invuln; SFX.playerHit();
        player.vx -= 180; // pequeno recuo ao bater
        spawnParticles(player.x, player.y, '#ffb84f', 12);
      }
      return true;
    });

    // espinhos — fixos, tiram 1 de vida ao encostar
    const gy = planetGroundY();
    planetSpikes = planetSpikes.filter(s=>{
      if(s.x < planetCam.x - 100) return false;
      if(player.invuln <= 0){
        const tipY = s.up ? planetGroundY(s.x) - s.h : planetTopY(s.x) + s.h;
        const closeX = Math.abs(player.x - s.x) < s.w*0.35 + player.r*0.5;
        const closeY = s.up ? (player.y + player.r*0.7 > tipY) : (player.y - player.r*0.7 < tipY);
        if(closeX && closeY) hurtPlanetPlayer('#ff5d9e');
      }
      return true;
    });

    // torres — miram no jogador e atiram; morrem com 3 tiros
    planetTowers = planetTowers.filter(t=>{
      if(t.hp <= 0){
        planetScore += 25;
        spawnParticles(t.x, planetGroundY(t.x) - t.h/2, '#ffb84f', 18);
        SFX.explosion();
        return false;
      }
      if(t.x < planetCam.x - 100) return false;
      if(t.flash > 0) t.flash -= edt;
      if(t.recoil > 0) t.recoil = Math.max(0, t.recoil - edt*5);
      const tgy = planetGroundY(t.x), my = tgy - t.h + 14; // boca do cano (centro da cúpula)
      t.aim = Math.atan2(player.y - my, player.x - t.x);
      t.shootCd -= edt;
      if(t.shootCd <= 0 && t.x < planetCam.x + planetVW() - 30 && t.x > player.x){
        t.shootCd = planetZone().towerCd;
        t.recoil = 1;
        planetEnemyFire({ x: t.x, y: my, vx: Math.cos(t.aim)*250, vy: Math.sin(t.aim)*250, r: 5 });
      }
      if(player.invuln <= 0 && Math.abs(player.x - t.x) < t.w/2 + player.r*0.6 && player.y + player.r*0.7 > tgy - t.h){
        hurtPlanetPlayer('#ffb84f');
      }
      return true;
    });

    updatePlanetBoss(edt);

    if(player.invuln > 0) player.invuln -= dt;

    if(player.hp <= 0){
      stopPlanetAudio(false);
      if(planetFromLevel) triggerPlanetGameOver(); // fase de verdade: tela de game over própria
      else exitPlanetTest();                        // botão de teste do menu: só volta
    }
  }

  // Torreta: base larga com listras, mastro com anéis luminosos, cabeça
  // hexagonal blindada e canhão duplo que recua ao atirar. A cor de destaque
  // segue a zona (gelo / roxo / magma). O olho acende em vermelho antes do tiro.
  function drawPlanetTower(t, gy){
    const A = planetCfg.zones[t.z||0].pal.spikeEdge;
    const sx = t.x - planetCam.x, top = gy - t.h - planetCam.y, base = gy + 10 - planetCam.y;
    const fl = t.flash > 0, charging = t.shootCd < 0.4;
    if(planetCfg.vertical){ // brota de um monte de rocha, em vez de ficar colada na parede
      const Pz = planetCfg.zones[t.z||0].pal;
      ctx.save(); ctx.fillStyle = Pz.rock; ctx.strokeStyle = Pz.rockEdge; ctx.lineWidth = 2; ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.moveTo(sx-62, base+8); ctx.lineTo(sx-44, base-14); ctx.lineTo(sx-20, base-26); ctx.lineTo(sx+6, base-22);
      ctx.lineTo(sx+34, base-30); ctx.lineTo(sx+56, base-12); ctx.lineTo(sx+66, base+8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if(drawPlanetSprite('tower', sx, (top+base)/2, t.w*1.7, (base-top)*1.15, 0, fl)){
      if(charging) drawGlow(sx, top + 14, 26, '#ff5d5d', 0.45);
    } else {
      ctx.save();
      ctx.fillStyle = fl ? '#ffffff' : '#1e2733';
      ctx.beginPath(); ctx.moveTo(sx-28, base); ctx.lineTo(sx+28, base); ctx.lineTo(sx+15, base-24); ctx.lineTo(sx-15, base-24); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = A; ctx.lineWidth = 2; ctx.globalAlpha = 0.8;
      for(let i=-1;i<=1;i++){ ctx.beginPath(); ctx.moveTo(sx+i*11-3, base-3); ctx.lineTo(sx+i*11+3, base-21); ctx.stroke(); }
      ctx.globalAlpha = 1;
      ctx.fillStyle = fl ? '#ffffff' : '#2e3a4a';
      ctx.fillRect(sx-9, top+26, 18, base-24-(top+26));
      ctx.fillStyle = A; ctx.globalAlpha = 0.7;
      ctx.fillRect(sx-9, top+40, 18, 2); ctx.fillRect(sx-9, top+52, 18, 2);
      ctx.globalAlpha = 1;
      ctx.translate(sx, top+14);
      ctx.fillStyle = fl ? '#ffffff' : '#3d4d62';
      ctx.beginPath();
      for(let i=0;i<6;i++){ const a = i/6*Math.PI*2, px = Math.cos(a)*18, py = Math.sin(a)*16; i ? ctx.lineTo(px,py) : ctx.moveTo(px,py); }
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = A; ctx.lineWidth = 2; ctx.stroke();
      ctx.rotate(t.aim);
      const rc = (t.recoil||0)*7;
      ctx.fillStyle = '#9fb8c2';
      ctx.fillRect(4 - rc, -7, 28, 5); ctx.fillRect(4 - rc, 2, 28, 5);
      ctx.fillStyle = A; ctx.fillRect(26 - rc, -7, 4, 5); ctx.fillRect(26 - rc, 2, 4, 5);
      if(t.recoil > 0.6){ ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(34 - rc, 0, 8*t.recoil, 0, Math.PI*2); ctx.fill(); ctx.globalAlpha = 1; }
      ctx.rotate(-t.aim);
      ctx.fillStyle = charging ? '#ff5d5d' : '#5a2f2f';
      ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI*2); ctx.fill();
      ctx.restore();
      if(charging) drawGlow(sx, top + 14, 26, '#ff5d5d', 0.45);
    }
    if(t.hp < t.maxHp){
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(sx - 16, top - 12, 32, 4);
      ctx.fillStyle = '#ff5d5d'; ctx.fillRect(sx - 16, top - 12, 32*Math.max(0, t.hp/t.maxHp), 4);
    }
  }

  function drawPlanetCombat(){
    const gy = planetGroundY();
    if(planetZone().embers){ // brasas subindo na Zona Vermelha
      const t = performance.now()/1000, vw = planetVW();
      ctx.fillStyle = '#ff8a3d';
      for(let i=0;i<16;i++){
        const ex = (((i*211 - planetCam.x*0.8) % vw) + vw) % vw;
        const k = (t*38 + i*53) % 420;
        ctx.globalAlpha = 0.65*(1 - k/420);
        ctx.beginPath(); ctx.arc(ex, gy - 20 - k - planetCam.y, 2.2, 0, Math.PI*2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    for(const s of planetSpikes){
      const sx = s.x - planetCam.x;
      const baseY = (planetCfg.vertical ? (s.up ? caveEdge(s.x, 1) + 6 : caveEdge(s.x, 0) - 6) : (s.up ? planetGroundY(s.x) + 24 : 0)) - planetCam.y;
      const tipY = (s.up ? planetGroundY(s.x) - s.h : planetTopY(s.x) + s.h) - planetCam.y;
      const sp = PLANET_SPRITES['spike'+(s.z||0)];
      if(sp){
        ctx.save(); ctx.translate(sx, (baseY + tipY)/2);
        if(!s.up) ctx.scale(1, -1); // no teto fica de ponta-cabeça
        ctx.drawImage(sp, -s.w*0.6, -Math.abs(baseY - tipY)/2, s.w*1.2, Math.abs(baseY - tipY));
        ctx.restore();
        continue;
      }
      const SZ = planetCfg.zones[s.z||0];
      drawPlanetSpikeShape(s, sx, baseY, tipY, SZ.pal, SZ.style.spikeGlow);
    }
    for(const t of planetTowers) drawPlanetTower(t, planetGroundY(t.x));
    for(const o of planetObstacles) drawPlanetObstacle(o, o.x-planetCam.x, o.y-planetCam.y);
    ctx.fillStyle = '#ff5d5d';
    for(const e of planetEnemies){
      const sx = e.x-planetCam.x, sy = e.y-planetCam.y;
      if(drawPlanetSprite('drone', sx, sy, e.r*2.8, e.r*2.8)) continue;
      ctx.beginPath();
      ctx.moveTo(sx-e.r, sy); ctx.lineTo(sx, sy-e.r*0.7);
      ctx.lineTo(sx+e.r, sy); ctx.lineTo(sx, sy+e.r*0.7);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#6fffa0';
    for(const b of planetBullets){ ctx.beginPath(); ctx.arc(b.x-planetCam.x, b.y-planetCam.y, b.r, 0, Math.PI*2); ctx.fill(); }
    ctx.fillStyle = '#ff8a8a';
    for(const b of planetEnemyBullets){ ctx.beginPath(); ctx.arc(b.x-planetCam.x, b.y-planetCam.y, b.r, 0, Math.PI*2); ctx.fill(); if(settings.highContrast){ ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke(); } }
  }

  // ---------- Game over da cena do planeta (última fase) ----------
  function triggerPlanetGameOver(){
    fadeOutLevelMusic(500);
    planetGameOver = true; planetGameOverBusy = false;
    planetBullets = []; planetEnemyBullets = [];
    spawnParticles(player.x, player.y, '#ff5d5d', 40);
    triggerShake(10); SFX.playerHit();
    const bossFight = planetPhase === 'bossIntro' || planetPhase === 'boss';
    const zone = planetZone().name, G = planetCfg.gameover || {};
    document.querySelector('#planet-gameover h1').textContent = G.title || 'O ECO SE APAGOU';
    document.getElementById('planet-gameover-text').textContent = bossFight
      ? (G.boss || 'o guardião do planeta não deixou ninguém passar. o eco do Nó continua lá embaixo, sem resposta.')
      : (G.run || 'o sinal se apagou em {zone}, antes de chegar ao coração do planeta.').replace('{zone}', zone);
    document.getElementById('planet-gameover-score').textContent = `PONTUAÇÃO ${planetScore}`;
    setTimeout(()=>{ if(planetGameOver) document.getElementById('planet-gameover').classList.remove('hidden'); }, 1000);
  }
  function planetOverlayVisible(){ return planetGameOver && !document.getElementById('planet-gameover').classList.contains('hidden'); }

  // ---------- Mesma tela de game over nas outras fases (espaço, caça, fuga, núcleo) ----------
  let genericGO = null; // { busy } enquanto a tela estiver aberta fora da cena do planeta
  function genericGameOverVisible(){ return !!genericGO && !document.getElementById('planet-gameover').classList.contains('hidden'); }
  function showGameOverScreen(title, text, scoreText){
    const el = document.getElementById('planet-gameover');
    el.querySelector('h1').textContent = title;
    document.getElementById('planet-gameover-text').textContent = text;
    document.getElementById('planet-gameover-score').textContent = scoreText;
    genericGO = { busy: false };
    setTimeout(()=>{ if(genericGO) el.classList.remove('hidden'); }, 800);
  }
  function genericGameOverRetry(){
    if(!genericGameOverVisible() || genericGO.busy) return;
    genericGO.busy = true;
    document.getElementById('planet-gameover').classList.add('hidden');
    genericGO = null; gameOverFlag = false;
    requestStartLevel(currentLevelIndex);
  }
  function genericGameOverMap(){
    if(!genericGameOverVisible() || genericGO.busy) return;
    document.getElementById('planet-gameover').classList.add('hidden');
    genericGO = null; gameOverFlag = false;
    openLevelSelect();
  }

  function planetRetry(){
    if(genericGameOverVisible()) return genericGameOverRetry();
    if(!planetOverlayVisible() || planetGameOverBusy) return;
    planetGameOverBusy = true;
    document.getElementById('planet-gameover').classList.add('hidden');
    fadeToBlack(450, () => { startPlanetTest(); }); // startPlanetTest zera tudo e libera o flag
  }
  function planetGameOverToMap(){
    if(genericGameOverVisible()) return genericGameOverMap();
    if(!planetOverlayVisible() || planetGameOverBusy) return;
    planetGameOver = false; planetGameOverBusy = false;
    document.getElementById('planet-gameover').classList.add('hidden');
    planetFromLevel = false; planetLvl.active = false; planetLvl.phase = 'play';
    planetBoss = null; planetPhase = 'run'; planetFlash = 0;
    shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0;
    running = false;
    SFX.stopDrone(); SFX.stopEngine(); stopPlanetAudio(false);
    gameMode = 'space';
    document.getElementById('space-hud').classList.remove('hidden');
    openLevelSelect();
  }
  document.getElementById('planet-gameover-retry').addEventListener('click', planetRetry);
  document.getElementById('planet-gameover-map').addEventListener('click', planetGameOverToMap);

  // Áudio dos planetas. Trilha: arquivo em `planetCfg.musicTrack` (planets.js) ou `level.planetMusicTrack` (fase);
  // sem isso, se a música de arquivo da fase já estiver tocando ela continua; senão toca a trilha sintetizada do planeta.
  function startPlanetAudio(){
    SFX.stopPlanetMusic();
    const lv = LEVELS[currentLevelIndex] || {}, track = planetCfg.musicTrack || lv.planetMusicTrack;
    if(track){ SFX.stopDrone(); SFX.stopEngine(); playLevelMusic(track, planetMusicCp); return; }
    if(levelMusicEl.getAttribute('src') && !levelMusicEl.paused) return;
    SFX.stopDrone(); SFX.stopEngine();
    SFX.startPlanetMusic(planetCfg.id);
  }
  function stopPlanetAudio(resumeLevelMusic){
    SFX.stopPlanetMusic();
    const lv = LEVELS[currentLevelIndex] || {};
    if(planetCfg.musicTrack || lv.planetMusicTrack){
      stopLevelMusic();
      if(resumeLevelMusic && lv.musicTrack) playLevelMusic(lv.musicTrack); // volta a trilha da fase, se havia
    }
  }
  function startPlanetTest(id){ planetHudT0 = performance.now(); hudMsgs.length = 0; planetPaused = false; document.getElementById('center-msg').classList.add('hidden');
    if(id && PLANETS[id]) planetCfg = PLANETS[id]; // sem id: mantém o planeta atual
    loadPlanetSprites(planetCfg);
    if(id){ matterCp = 0; matterBloomCp = 0; planetMusicCp = 0; } // entrada nova zera o checkpoint; recomeçar (sem id) volta à zona atual
    planetLight = 1;
    ensurePlanetParallax(planetCfg);
    PLANET_VH = planetCfg.vh || 800;
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('level-select').classList.add('hidden');
    document.getElementById('space-hud').classList.add('hidden');
    SFX.unlock();
    planetCam.x = 0; planetCam.y = 0;
    player.x = planetCam.x + 200;
    player.y = (PLANET.skyTopY + planetGroundY()) / 2;
    player.vx = 0; player.vy = 0;
    player.hp = player.maxHp; player.invuln = 0; player.shootCooldown = 0;
    planetObstacles = []; planetEnemies = []; planetBullets = []; planetEnemyBullets = [];
    planetShipTilt = 0; planetSpikes = []; planetTowers = []; planetGameOver = false; planetGameOverBusy = false;
    document.getElementById('planet-gameover').classList.add('hidden');
    planetSpawnTimer = 1.5; planetScore = 0;
    planetPhase = 'run'; planetPhaseT = 0; planetBoss = null; planetFlash = 0; planetExitDone = false;
    planetSpeedNow = PLANET.scrollSpeed; planetZoneIdx = -1; planetZoneT = 0;
    planetSpeedMul = 1;
    planetMech('init');
    startPlanetAudio();
    shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0; // sobra do tremor da transição de entrada
    gameMode = 'planet';
    fadeFromBlack(700);
  }

  // ESC no planeta pausa (antes expulsava do planeta). Na pausa: CONTINUAR, CONFIGURAÇÕES ou SAIR PARA O MAPA.
  // Fim da cena do Nó: marca a campanha como concluída e sobem os créditos; ao terminar, volta ao menu.
  function planetFinishFinale(){
    if(planetFromLevel){ returnToLevelFromPlanet(true); } else { exitPlanetTest(); rollEndingCredits(); }
  }
  function rollEndingCredits(){
    if(progress.unlocked < LEVELS.length){ progress.unlocked = LEVELS.length; saveProgress(progress); }
    document.getElementById('level-complete').classList.add('hidden');
    openCreditos();
    const roll = document.querySelector('#creditos-screen .cr-roll');
    if(!roll) return;
    roll.style.animation = 'none'; void roll.offsetWidth; roll.style.animation = ''; // reinicia a rolagem
    roll.addEventListener('animationend', () => { if(gameMode === 'credits') document.getElementById('creditos-back-btn').click(); }, { once: true });
  }
  function togglePlanetPause(){
    if(planetGameOver || planetPhase === 'exit' || (planetPhase === 'ending' && planetEnd && planetEnd.stage !== 'choose')) return;
    planetPaused = !planetPaused;
    pausedByPlayer = planetPaused; holdAudio(planetPaused);
    const msg = document.getElementById('center-msg');
    document.getElementById('pause-config-btn').classList.toggle('hidden', !planetPaused);
    document.getElementById('pause-exit-btn').classList.toggle('hidden', !planetPaused);
    if(planetPaused){
      msg.querySelector('h1').textContent = 'SINAL PAUSADO';
      msg.querySelector('p:nth-of-type(1)').textContent = 'pressione ESC ou clique para voltar à descida';
      msg.querySelector('p:nth-of-type(2)').textContent = `pontos: ${planetScore}`;
      document.getElementById('start-btn').textContent = 'CONTINUAR';
      msg.classList.remove('hidden');
    } else msg.classList.add('hidden');
  }
  function exitPlanetTest(){
    planetPaused = false; pausedByPlayer = false; holdAudio(false); document.getElementById('pause-exit-btn').classList.add('hidden');
    stopPlanetAudio(true);
    if(planetFromLevel){ returnToLevelFromPlanet(false); return; }
    gameMode = 'space';
    shakeMag = 0; shakeOffsetX = 0; shakeOffsetY = 0; planetFlash = 0;
    document.getElementById('space-hud').classList.remove('hidden');
    document.getElementById('main-menu').classList.remove('hidden');
  }

  window.startPlanetTest = (id) => startPlanetTest(id); // teste: no console, startPlanetTest('nada')
  function updatePlanetTest(dt){
    if(planetGameOver){ planetPhaseT += dt; updatePlanetParticles(dt); updateShake(dt); return; } // congelado atrás da tela de game over
    planetPhaseT += dt;
    updatePlanetParticles(dt);
    updateShake(dt);
    if(planetFlash > 0 && planetPhase !== 'exit') planetFlash = Math.max(0, planetFlash - dt*2);
    if(planetPhase === 'exit'){ updatePlanetExit(dt); return; }
    if(planetPhase === 'ending') return; // pergunta final: o planeta espera a escolha
    if(planetPhase === 'finale'){ planetMech('update', dt); return; } // cena final do Nó: tudo parado, só a cena corre
    const {dx, dy} = planetInput();
    const MV = planetCfg.move ? Object.assign({}, PLANET, planetCfg.move) : PLANET; // física do planeta (padrão: PLANET)
    player.vy += dy * MV.accel * dt;
    player.vx += dx * MV.accel * dt * 0.7; // eixo horizontal um pouco mais "pesado" que o vertical
    planetMech('modifyPlayer', dt); // mecânicas do planeta mexem na física da nave
    // arrasto: só desacelera no eixo sem input ativo no momento — é isso
    // que preserva a inércia (solta a tecla, não trava na hora, vai
    // freando aos poucos) em vez de ser um freio automático constante
    const drag = Math.pow(PLANET.dragFactor, dt*60); // mesmo deslize em qualquer taxa de quadros
    if(dy === 0) player.vy *= drag;
    if(dx === 0) player.vx *= drag;
    // inclinação: persegue o alvo aos poucos (em vez de colar na velocidade),
    // e já começa a virar um pouquinho assim que a tecla é apertada
    const tiltTarget = Math.max(-0.6, Math.min(0.6, player.vy / MV.maxVy * 0.5 + dy*0.08));
    planetShipTilt += (tiltTarget - planetShipTilt) * Math.min(1, dt*6);
    player.vy = Math.max(-MV.maxVy, Math.min(MV.maxVy, player.vy));
    player.vx = Math.max(-MV.maxVx, Math.min(MV.maxVx, player.vx));

    player.y += player.vy * dt;
    player.x += player.vx * dt;

    // trava vertical: não deixa sair do céu nem afundar no chão
    player.y = Math.max(planetTopY(player.x) + player.r, Math.min(planetGroundY(player.x) - player.r*0.6, player.y));

    const speedTarget = planetPhase === 'run' ? MV.scrollSpeed : 40; // desacelera pro chefe
    planetSpeedNow += (speedTarget - planetSpeedNow) * Math.min(1, dt*1.5);
    planetCam.x += planetSpeedNow * dt * planetSpeedMul;
    const zi = planetCfg.zones.reduce((acc, z, i) => planetCam.x >= z.x ? i : acc, -1);
    if(zi !== planetZoneIdx){ planetZoneIdx = zi; planetZoneT = 3.2; }
    if(planetZoneT > 0) planetZoneT -= dt;
    // folga horizontal limitada em torno da câmera — a nave pode adiantar
    // ou atrasar um pouco em relação ao avanço automático, mas não é livre
    // pelo mundo inteiro (é assim que o "voo pra frente" se mantém mesmo
    // se o jogador não tocar em A/D)
    const minX = planetCam.x + (MV.minX ?? 90), maxX = planetCam.x + (MV.maxX ?? 480);
    player.x = Math.max(minX, Math.min(maxX, player.x));

    planetMech('update', dt);
    updatePlanetCombat(dt);
  }

  // scrollFactor: 1 = rola junto com o chão (perto). Menor que 1 = rola
  // mais devagar = parece mais distante. É a conta clássica de parallax.
  function drawPlanetMountainLayer(scrollFactor, baseY, amp1, freq1, amp2, freq2, color, alpha){
    const offsetX = planetCam.x * scrollFactor;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height);
    const step = 24;
    for(let sx=0; sx<=canvas.width; sx+=step){
      const wx = sx + offsetX;
      const h = baseY + Math.sin(wx*freq1)*amp1 + Math.sin(wx*freq2+1.7)*amp2;
      ctx.lineTo(sx, h);
    }
    ctx.lineTo(canvas.width, canvas.height);
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  function drawPlanetClouds(scrollFactor){
    const spacing = 460;
    const offsetX = planetCam.x * scrollFactor;
    const first = Math.floor(offsetX/spacing)*spacing;
    ctx.fillStyle = '#ffffff';
    for(let wx = first; wx < offsetX + canvas.width + spacing; wx += spacing){
      const sx = wx - offsetX;
      const sy = 90 + 35*Math.sin(wx*0.0035);
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 75, 20, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Desenha uma camada de parallax a partir de uma imagem já carregada,
  // repetindo-a horizontalmente (sem emendas) conforme a câmera avança.
  // scrollFactor menor = rola mais devagar = parece mais longe. Retorna
  // false se a imagem ainda não carregou, pra quem chamar poder cair de
  // volta no desenho vetorial.
  // Avisos de imagem direto na tela (sem precisar abrir o console)
  function drawPlanetAssetWarnings(){
    let y = 108;
    ctx.font = '12px monospace'; ctx.textAlign = 'left';
    const PX = planetCfg.parallax;
    for(const L of (PX && PX.art ? PX.layers : [])){
      const key = planetCfg.id+':'+L.key, st = PLANET_STATUS[key];
      const msg = !st ? 'nunca começou a carregar' : (!st.ok ? st.note : st.warn);
      if(!msg) continue;
      ctx.fillStyle = 'rgba(255,130,130,0.95)';
      ctx.fillText(`⚠ camada "${L.key}": ${msg}`, 16, y); y += 16;
    }
  }

  function drawPlanetParallaxLayer(img, scrollFactor){
    if(!img) return false;
    const scale = canvas.height / img.height;
    const w = img.width * scale;
    // a câmera anda em unidades "virtuais" do planeta; multiplicar pela escala
    // da tela faz a camada rolar na mesma proporção dos inimigos e da nave
    const offsetX = (planetCam.x * scrollFactor * planetScale()) % w;
    let startX = -offsetX;
    if(startX > 0) startX -= w;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // posição inteira + 1px de sobra evitam a linha fina entre uma repetição e outra
    for(let x = startX; x < canvas.width; x += w){
      ctx.drawImage(img, Math.floor(x), 0, Math.ceil(w) + 1, canvas.height);
    }
    return true;
  }

  // Desenha as camadas do planeta, da mais distante pra mais próxima. Cada uma
  // usa a imagem se existir; senão cai no desenho por código (`fallback`).
  // Fundo por código da Matéria: figuras geométricas em parallax, uma por etapa/zona (pontos, linhas,
  // planos, sólidos, rede, monólito), com fusão suave na troca de zona. Tudo em baixo contraste.
  // Fundo por código da Informação: luz e fluxo em verde/ciano, uma etapa por zona (bits = vaga-lumes,
  // sinal = fitas de aurora, código = chuva de caracteres, eco = ondulações, arquivo = árvores de neurônios).
  // Chamado por drawMatterStyle quando a camada tem `theme: 'info'`. Só curvas e brilhos, nada de grades.
  function drawInfoStyle(style, F, A){
    const W = canvas.width, H = canvas.height, far = F.layer === 'far', off = planetCam.x*F.scroll, t = performance.now()/1000;
    const rnd = (c, k) => { const v = Math.sin(c*127.1 + k*311.7)*43758.5453; return v - Math.floor(v); };
    if(style === 0){ // BITS: vaga-lumes, luzes suaves à deriva
      const S = far ? 260 : 190, c0 = Math.floor(off/S) - 1, c1 = c0 + Math.ceil(W/S) + 2;
      for(let c = c0; c <= c1; c++) for(let k = 0; k < 4; k++){
        const x = c*S - off + rnd(c, k)*S + Math.sin(t*0.5 + rnd(c, k + 7)*6)*18, y = H*(0.08 + 0.84*rnd(c, k + 3)) + Math.cos(t*0.4 + rnd(c, k + 9)*6)*14;
        const r = (far ? 10 : 22) + rnd(c, k + 5)*(far ? 14 : 30);
        drawGlowSprite(ctx, '111,255,211', x, y, r, r, Math.max(0, (0.25 + 0.25*Math.sin(t*1.3 + rnd(c, k)*9))*A));
      }
    } else if(style === 1){ // SINAL: fitas de aurora ondulantes
      for(let j = 0; j < (far ? 3 : 2); j++){
        const base = H*(0.2 + 0.22*j), amp = (far ? 60 : 38) + 12*j;
        ctx.beginPath();
        for(let x = 0; x <= W + 20; x += 20){
          const y = base + Math.sin((x + off)/(far ? 240 : 150) + j*1.7 + t*(0.5 + 0.2*j))*amp;
          if(x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.strokeStyle = `rgba(127,208,255,${A*0.28})`; ctx.lineWidth = 2; ctx.stroke();
        ctx.lineTo(W + 20, base + 160); ctx.lineTo(0, base + 160); ctx.closePath();
        ctx.fillStyle = `rgba(80,200,255,${A*(far ? 0.05 : 0.07)})`; ctx.fill();
      }
    } else if(style === 2){ // CÓDIGO: chuva de caracteres balançando (só a camada próxima usa texto, para pesar menos)
      const S = far ? 90 : 56, c0 = Math.floor(off/S) - 1, c1 = c0 + Math.ceil(W/S) + 2;
      if(far){
        ctx.strokeStyle = `rgba(111,255,211,${A*0.1})`;
        for(let c = c0; c <= c1; c++){ const x = c*S - off; ctx.beginPath(); ctx.moveTo(x, 0); ctx.quadraticCurveTo(x + 14*Math.sin(t*0.6 + c), H*0.2, x, H*(0.3 + 0.6*rnd(c, 1))); ctx.stroke(); }
      } else {
        const G = '01{}<>/=;#'; ctx.font = '16px monospace'; ctx.textAlign = 'center';
        for(let c = c0; c <= c1; c++){
          const x = c*S - off + S/2 + Math.sin(t*0.7 + c)*10, y0 = ((t*(40 + 50*rnd(c, 2)) + rnd(c, 3)*H) % (H + 140)) - 140;
          for(let k = 0; k < 6; k++){
            ctx.fillStyle = `rgba(111,255,211,${A*0.32*(1 - k/6)})`;
            ctx.fillText(G[Math.floor(rnd(c, 10 + k + Math.floor(t*(1 + rnd(c, 4))))*G.length)], x, y0 - k*20);
          }
        }
      }
    } else if(style === 3){ // ECO: ondulações concêntricas com brilho
      const S = far ? 520 : 380, c0 = Math.floor(off/S) - 1, c1 = c0 + Math.ceil(W/S) + 2;
      ctx.lineWidth = 2.5;
      for(let c = c0; c <= c1; c++){
        const x = c*S - off + rnd(c, 0)*S*0.6, y = H*(0.15 + 0.7*rnd(c, 1));
        drawGlowSprite(ctx, '127,208,255', x, y, 40, 40, 0.25*A);
        for(let k = 0; k < 3; k++){
          const ph = (t*0.35 + rnd(c, 2) + k/3) % 1;
          ctx.strokeStyle = `rgba(127,208,255,${A*0.26*(1 - ph)})`; ctx.beginPath(); ctx.arc(x, y, 20 + ph*(far ? 180 : 120), 0, 6.283); ctx.stroke();
        }
      }
    } else { // ARQUIVO: árvores de neurônios, ramos curvos com nós que brilham
      const S = far ? 340 : 240, c0 = Math.floor(off/S) - 1, c1 = c0 + Math.ceil(W/S) + 2, grow = H*(far ? 0.5 : 0.36);
      for(let c = c0; c <= c1; c++){
        const branch = (x, y, ang, len, d, seed) => {
          const ex = x + Math.cos(ang)*len, ey = y + Math.sin(ang)*len, mx = x + Math.cos(ang + Math.sin(t*0.4 + seed)*0.25)*len*0.5, my = y + Math.sin(ang)*len*0.5;
          ctx.strokeStyle = `rgba(111,255,211,${A*(0.1 + 0.08*d)})`; ctx.lineWidth = 1 + d*0.8;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
          if(d > 0){ branch(ex, ey, ang - 0.5 - rnd(seed, 1)*0.3, len*0.7, d - 1, seed + 1); branch(ex, ey, ang + 0.5 + rnd(seed, 2)*0.3, len*0.7, d - 1, seed + 2); }
          else { ctx.fillStyle = `rgba(111,255,211,${A*(0.3 + 0.25*Math.sin(t*2 + seed))})`; ctx.beginPath(); ctx.arc(ex, ey, far ? 3 : 4.5, 0, 6.283); ctx.fill(); }
        };
        branch(c*S - off + S/2, H + 10, -Math.PI/2 + (rnd(c, 0) - 0.5)*0.3, grow*0.5, 3, c*13);
      }
    }
  }
  // Fundo por código da Vida: floresta bioluminescente que desce ao abismo (pólen, raízes, troncos e samambaias,
  // águas-vivas, casulos). Chamado por drawMatterStyle quando a camada tem `theme: 'life'`. Só curvas, brilhos e silhuetas.
  function drawLifeStyle(style, F, A){
    const W = canvas.width, H = canvas.height, far = F.layer === 'far', off = planetCam.x*F.scroll, t = performance.now()/1000;
    const rnd = (c, k) => { const v = Math.sin(c*127.1 + k*311.7)*43758.5453; return v - Math.floor(v); };
    const S = style === 0 ? (far ? 200 : 140) : style === 1 ? (far ? 380 : 260) : style === 2 ? (far ? 300 : 200) : style === 3 ? (far ? 520 : 360) : (far ? 320 : 220);
    const c0 = Math.floor(off/S) - 1, c1 = c0 + Math.ceil(W/S) + 2;
    for(let c = c0; c <= c1; c++){
      if(style === 0){ // SEMENTE: pólen e esporos subindo devagar
        for(let k = 0; k < 5; k++){
          const x = c*S - off + rnd(c, k)*S + Math.sin(t*0.6 + rnd(c, k + 7)*6)*14, y = (((H*rnd(c, k + 3) - t*(far ? 8 : 18)*(1 + rnd(c, k + 5))) % H) + H) % H;
          const r = (far ? 8 : 16) + rnd(c, k + 9)*(far ? 10 : 22);
          drawGlowSprite(ctx, '190,255,150', x, y, r, r, Math.max(0, (0.22 + 0.2*Math.sin(t + rnd(c, k)*9))*A));
        }
      } else if(style === 1){ // RAIZ: raízes pendendo do teto, com pontas que brilham
        const branch = (x, y, ang, len, d, seed) => {
          const ex = x + Math.cos(ang)*len, ey = y + Math.sin(ang)*len, mx = x + Math.cos(ang + Math.sin(t*0.3 + seed)*0.2)*len*0.5, my = y + Math.sin(ang)*len*0.5;
          ctx.strokeStyle = `rgba(150,110,70,${A*(0.22 + 0.06*d)})`; ctx.lineWidth = 1 + d*1.2;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
          if(d > 0){ branch(ex, ey, ang - 0.45 - rnd(seed, 1)*0.3, len*0.72, d - 1, seed + 1); branch(ex, ey, ang + 0.45 + rnd(seed, 2)*0.3, len*0.72, d - 1, seed + 2); }
          else { ctx.fillStyle = `rgba(160,255,170,${A*(0.3 + 0.25*Math.sin(t*2 + seed))})`; ctx.beginPath(); ctx.arc(ex, ey, far ? 3 : 4.5, 0, 6.283); ctx.fill(); }
        };
        branch(c*S - off + S/2, -10, Math.PI/2 + (rnd(c, 0) - 0.5)*0.4, H*(far ? 0.28 : 0.2), 3, c*17);
      } else if(style === 2){ // FLORESTA: troncos em silhueta com copas luminosas (longe) e samambaias com vaga-lumes (perto)
        const x = c*S - off + rnd(c, 0)*S*0.6;
        if(far){
          const w = 50 + 40*rnd(c, 1);
          ctx.fillStyle = `rgba(4,20,14,${A*0.85})`; ctx.beginPath(); ctx.moveTo(x - w, H); ctx.quadraticCurveTo(x - w*0.3, H*0.5, x - w*0.35, 0); ctx.lineTo(x + w*0.35, 0); ctx.quadraticCurveTo(x + w*0.3, H*0.5, x + w, H); ctx.closePath(); ctx.fill();
          drawGlowSprite(ctx, '90,255,170', x, H*0.08, 90, 60, 0.14*A);
        } else {
          ctx.strokeStyle = `rgba(110,255,170,${A*0.2})`; ctx.lineWidth = 3;
          for(let k = 0; k < 5; k++){ const dir = k % 2 ? 1 : -1; ctx.beginPath(); ctx.moveTo(x, H + 5); ctx.quadraticCurveTo(x + dir*(40 + 20*k), H - 120 - 40*rnd(c, k), x + dir*(90 + 25*k), H - 70 - 120*rnd(c, k + 4)); ctx.stroke(); }
          drawGlowSprite(ctx, '200,255,140', x + Math.sin(t*0.8 + c)*40, H*(0.3 + 0.4*rnd(c, 7)) + Math.cos(t*0.6 + c)*20, 10, 10, (0.4 + 0.3*Math.sin(t*2 + c))*A);
        }
      } else if(style === 3){ // ABISMO: águas-vivas bioluminescentes
        const x = c*S - off + rnd(c, 0)*S*0.7, y = H*(0.2 + 0.5*rnd(c, 1)) + Math.sin(t*0.5 + rnd(c, 2)*6)*26, r = (far ? 50 : 34) + 24*rnd(c, 3), pulse = 1 + 0.08*Math.sin(t*1.8 + c);
        drawGlowSprite(ctx, rnd(c, 4) < 0.5 ? '255,120,220' : '120,230,255', x, y, r*1.8, r*1.8, 0.2*A);
        ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,170,240,${A*0.32})`; ctx.beginPath(); ctx.ellipse(x, y, r*pulse, r*0.7*pulse, 0, Math.PI, 0); ctx.stroke();
        ctx.strokeStyle = `rgba(255,170,240,${A*0.2})`;
        for(let k = 0; k < 5; k++){ const bx = x - r + k*r/2; ctx.beginPath(); ctx.moveTo(bx, y); ctx.quadraticCurveTo(bx + Math.sin(t*1.2 + k + c)*14, y + r*1.1, bx + Math.sin(t*1.1 + k)*20, y + r*2.2); ctx.stroke(); }
      } else { // COLMEIA: casulos translúcidos com luz dentro
        for(let k = 0; k < 3; k++){
          const ex = c*S - off + rnd(c, k)*S, ey = H*(0.15 + 0.7*rnd(c, k + 3)), rx = (far ? 44 : 30) + 24*rnd(c, k + 6), ry = rx*1.4, rot = (rnd(c, k + 9) - 0.5)*0.8;
          ctx.fillStyle = `rgba(255,170,120,${A*0.05})`; ctx.strokeStyle = `rgba(255,200,150,${A*0.25})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry, rot, 0, 6.283); ctx.fill(); ctx.stroke();
          drawGlowSprite(ctx, '255,190,120', ex, ey, rx*0.6, ry*0.6, A*(0.25 + 0.15*Math.sin(t*1.5 + c + k)));
        }
      }
    }
  }
  function drawMatterStyle(style, F, A){
    if(F.theme === 'info') return drawInfoStyle(style, F, A);
    if(F.theme === 'life') return drawLifeStyle(style, F, A*(0.3 + 0.7*planetLight));
    const W = canvas.width, H = canvas.height, CW = F.cell, off = planetCam.x*F.scroll, far = F.layer === 'far';
    const rnd = (c, k) => { const v = Math.sin(c*127.1 + k*311.7)*43758.5453; return v - Math.floor(v); };
    const c0 = Math.floor(off/CW) - 1, c1 = c0 + Math.ceil(W/CW) + 3;
    const Z = planetCfg.zones, mz = Z[Z.length - 1];
    const prog = Math.max(0, Math.min(1, (planetCam.x - mz.x)/(planetCfg.bossAt - mz.x))); // progresso no monólito (0..1)
    for(let c = c0; c <= c1; c++){
      const x = c*CW - off;
      if(style === 0){ // pontos
        ctx.fillStyle = `rgba(160,175,215,${A*(far ? 0.32 : 0.2)})`;
        for(let k = 0; k < (far ? 6 : 3); k++){
          const r = far ? 1 + rnd(c, k + 20)*2 : 3 + rnd(c, k + 20)*5;
          ctx.beginPath(); ctx.arc(x + rnd(c, k)*CW, H*(0.05 + 0.8*rnd(c, k + 9)), r, 0, 6.283); ctx.fill();
        }
      } else if(style === 1){ // linhas
        ctx.strokeStyle = `rgba(127,208,255,${A*(far ? 0.14 : 0.18)})`;
        for(let k = 0; k < 2; k++){
          const px = x + rnd(c, k)*CW, py = H*(0.05 + 0.7*rnd(c, k + 9));
          ctx.beginPath(); ctx.moveTo(px, py);
          if(far) ctx.lineTo(px, py + H*(0.2 + 0.4*rnd(c, k + 4))); else ctx.lineTo(px + CW*0.9, py - CW*0.5*(rnd(c, k + 4) - 0.3));
          ctx.stroke();
        }
      } else if(style === 2){ // planos
        for(let k = 0; k < (far ? 2 : 1); k++){
          const w = CW*(0.5 + 0.7*rnd(c, k)), h = H*(0.2 + 0.4*rnd(c, k + 4)), px = x + rnd(c, k + 8)*CW*0.5, py = H*(0.05 + 0.5*rnd(c, k + 9));
          ctx.fillStyle = `rgba(60,75,110,${A*0.16})`; ctx.fillRect(px, py, w, h);
          ctx.strokeStyle = `rgba(150,170,220,${A*0.2})`; ctx.strokeRect(px, py, w, h);
        }
      } else if(style === 3){ // sólidos em wireframe: cubos e pirâmides
        ctx.strokeStyle = `rgba(201,179,255,${A*0.22})`;
        for(let k = 0; k < (far ? 2 : 1); k++){
          const s = (far ? 40 : 70) + (far ? 60 : 90)*rnd(c, k + 3), px = x + rnd(c, k)*CW*0.6, py = H*(0.1 + 0.65*rnd(c, k + 9)), d = s*0.3;
          if(rnd(c, k + 6) < 0.5){
            ctx.strokeRect(px, py, s, s); ctx.strokeRect(px + d, py - d, s, s);
            ctx.beginPath();
            ctx.moveTo(px, py); ctx.lineTo(px + d, py - d); ctx.moveTo(px + s, py); ctx.lineTo(px + s + d, py - d);
            ctx.moveTo(px, py + s); ctx.lineTo(px + d, py + s - d); ctx.moveTo(px + s, py + s); ctx.lineTo(px + s + d, py + s - d);
            ctx.stroke();
          } else {
            ctx.beginPath(); ctx.moveTo(px, py + s); ctx.lineTo(px + s, py + s); ctx.lineTo(px + s*0.5, py - s*0.2); ctx.closePath();
            ctx.moveTo(px + s*0.5, py - s*0.2); ctx.lineTo(px + s*0.75, py + s*0.7); ctx.lineTo(px + s, py + s); ctx.stroke();
          }
        }
      } else if(style === 4){ // rede: nós ligados por linhas finas
        const node = (cc, k) => [cc*CW - off + rnd(cc, k)*CW, H*(0.1 + 0.75*rnd(cc, k + 5))];
        ctx.strokeStyle = `rgba(127,208,255,${A*0.18})`; ctx.fillStyle = `rgba(127,208,255,${A*0.3})`;
        for(let k = 0; k < 3; k++){
          const p = node(c, k), q = k < 2 ? node(c, k + 1) : node(c + 1, 0);
          ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
          ctx.beginPath(); ctx.arc(p[0], p[1], far ? 3 : 5, 0, 6.283); ctx.fill();
        }
      } else if(far){ // monólito: lajes enormes ao fundo que vão se desmontando conforme a corrida avança
        if(rnd(c, 0) < 0.45) continue;
        const w = CW*0.34, top = H*0.12, bh = H*0.78/6, px = x + CW*0.2;
        ctx.fillStyle = `rgba(12,15,24,${A*0.85})`; ctx.strokeStyle = `rgba(120,135,180,${A*0.28})`;
        for(let i = 0; i < 6; i++){
          const dx = (rnd(c, i + 1) - 0.5)*CW*0.9*prog, dy = (rnd(c, i + 7) - 0.3)*H*0.25*prog;
          ctx.fillRect(px + dx, top + i*bh + dy, w, bh - 6); ctx.strokeRect(px + dx, top + i*bh + dy, w, bh - 6);
        }
      } else { // blocos soltos à frente
        const s = 14 + 30*rnd(c, 2);
        ctx.strokeStyle = `rgba(150,170,220,${A*0.22})`; ctx.strokeRect(x + rnd(c, 0)*CW, H*(0.1 + 0.7*rnd(c, 1)), s, s);
      }
    }
  }
  function drawMatterGeo(F){
    const Z = planetCfg.zones, cam = planetCam.x;
    let zi = 0; for(let i = 1; i < Z.length; i++) if(cam >= Z[i].x) zi = i;
    const ramp = Z[zi + 1] ? Math.max(0, 1 - (Z[zi + 1].x - cam)/2500) : 0; // nos últimos 2500 px da zona, mistura com a próxima
    ctx.save(); ctx.lineWidth = 1.5;
    drawMatterStyle(zi, F, 1 - ramp);
    if(ramp > 0) drawMatterStyle(zi + 1, F, ramp);
    ctx.restore();
  }

  function drawPlanetLayers(cfg, imagesOnly){
    for(const L of cfg.parallax.layers){
      if(drawPlanetParallaxLayer(planetImg(cfg.id, L.key), L.speed)) continue;
      const F = L.fallback;
      if(imagesOnly || !F) continue;
      if(F.type === 'gradient'){
        const g = ctx.createLinearGradient(0,0,0,canvas.height);
        g.addColorStop(0, F.top); g.addColorStop(1, F.bottom);
        ctx.fillStyle = g; ctx.fillRect(0,0,canvas.width,canvas.height);
      } else if(F.type === 'geo'){
        drawMatterGeo(F);
      } else if(F.type === 'mountains'){
        drawPlanetMountainLayer(F.scroll, F.baseY, F.amp1, F.freq1, F.amp2, F.freq2, F.color, F.alpha);
      } else if(F.type === 'ground'){
        // chão liso com marcas de velocidade
        const groundScreenY = planetGroundY() * planetScale() - planetCam.y;
        ctx.fillStyle = F.color;
        ctx.fillRect(0, groundScreenY, canvas.width, canvas.height-groundScreenY);
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.lineWidth = 2;
        const markSpacing = 140;
        const firstMark = Math.floor(planetCam.x / markSpacing) * markSpacing;
        for(let wx = firstMark; wx < planetCam.x + canvas.width + markSpacing; wx += markSpacing){
          const sx = wx - planetCam.x;
          ctx.beginPath(); ctx.moveTo(sx, groundScreenY); ctx.lineTo(sx, groundScreenY + 18); ctx.stroke();
        }
      }
    }
  }

  function renderPlanetTest(){
    ctx.save();
    ctx.translate(shakeOffsetX, shakeOffsetY);
    renderPlanetScene();
    drawPlanetOverlay();
    ctx.restore();
    if(planetFlash > 0){
      ctx.fillStyle = `rgba(255,255,255,${planetFlash})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  // Borda visível da rocha: recuo da parede em relação ao limite jogável (dentes pontudos + serrilhado).
  function caveBack(x, k){ return 6 + 62*Math.pow(Math.abs(Math.sin(x*0.011 + k*1.7)), 0.7)*(0.6 + 0.4*Math.sin(x*0.0031 + k)) + 14*Math.pow(Math.abs(Math.sin(x*0.037 + k*2.1)), 0.8); }
  function caveEdge(x, side){ return side ? planetGroundY(x) + caveBack(x, 1) : planetTopY(x) - caveBack(x, 0); }
  // Cristal que nasce da rocha: gira junto com a inclinação local da borda (encaixa nas curvas),
  // começa um pouco dentro da pedra e não usa sombra (shadowBlur é caro); o brilho é um halo translúcido.
  function drawEdgeCrystal(x, side, h, w, lean, P){
    const ey = caveEdge(x, side), ang = Math.atan2(caveEdge(x + 12, side) - caveEdge(x - 12, side), 24), dir = side ? -1 : 1;
    ctx.save(); ctx.translate(x, ey); ctx.rotate(ang);
    const cg = ctx.createLinearGradient(0, 0, 0, dir*h);
    cg.addColorStop(0, '#1d4b75'); cg.addColorStop(1, P.rockEdge);
    const shape = () => { ctx.beginPath(); ctx.moveTo(-w, -dir*5); ctx.lineTo(-w*0.5 + lean, dir*h*0.7); ctx.lineTo(lean*1.5, dir*h); ctx.lineTo(w*0.6 + lean, dir*h*0.7); ctx.lineTo(w, -dir*5); ctx.closePath(); };
    shape(); ctx.strokeStyle = P.rockEdge; ctx.globalAlpha = 0.18; ctx.lineWidth = 7; ctx.stroke();   // halo
    ctx.globalAlpha = 0.92; ctx.fillStyle = cg; shape(); ctx.fill();
    ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  // Brilhos suaves viram sprites desenhados uma única vez; por quadro é só um drawImage escalado.
  // (degradês radiais em tela cheia custam muito quando o canvas roda por software)
  const glowSprites = {};
  function glowSprite(rgb){
    let c = glowSprites[rgb];
    if(!c){
      c = glowSprites[rgb] = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }
    return c;
  }
  function drawGlowSprite(g, rgb, cx, cy, rx, ry, alpha){ g.save(); g.globalAlpha = alpha; g.drawImage(glowSprite(rgb), cx - rx, cy - ry, rx*2, ry*2); g.restore(); }

  const hexLerp = (a, b, t) => {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16), m = (sh) => Math.round(((pa >> sh) & 255)*(1 - t) + ((pb >> sh) & 255)*t);
    return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
  };
  const smooth01 = (v) => { v = Math.max(0, Math.min(1, v)); return v*v*(3 - 2*v); };
  // Cores da rocha na profundidade `pos`: mistura suave (1000 de transição) entre zonas vizinhas.
  function planetPalAt(pos){
    const Z = planetCfg.zones; let rock = Z[0].pal.rock, edge = Z[0].pal.rockEdge;
    for(let i = 1; i < Z.length; i++){
      const t = smooth01((pos - (Z[i].x - 500))/1000);
      if(t > 0){ rock = hexLerp(rock, Z[i].pal.rock, t); edge = hexLerp(edge, Z[i].pal.rockEdge, t); }
    }
    return { rock, rockEdge: edge };
  }
  // Intensidades de detalhe do cenário: cortinas de gelo na 2ª zona, aurora e veias fortes na 3ª.
  function planetCaveK(pos){
    const Z = planetCfg.zones, z1 = Z[1] ? Z[1].x : 1e9, z2 = Z[2] ? Z[2].x : 1e9;
    const curtain = smooth01((pos - (z1 - 300))/600) * (1 - smooth01((pos - (z2 - 300))/600));
    return { curtain, aurora: smooth01((pos - (z2 - 300))/900) };
  }

  // Fundo da caverna (em pixels de tela): escuro, com câmaras distantes, luz vinda do fundo
  // (o núcleo frio lá embaixo), feixes de luz, arcos de gelo, fumaça e neve em parallax.
  function drawVerticalCaveBackdrop(){ paintCaveBackdrop(ctx, canvas.width, canvas.height, 1); }
  function paintCaveBackdrop(ctx, W, H, q){
    const sc = planetScale()*q, ox = (W - PLANET_VH*sc)/2, tt = performance.now()/1000;
    const colL = ox + PLANET.skyTopY*sc, colR = ox + planetGroundY()*sc, cx = (colL + colR)/2, cw = colR - colL;
    ctx.fillStyle = '#03080f'; ctx.fillRect(0, 0, W, H);
    drawGlowSprite(ctx, '80,200,255', cx, H*1.05, cw*0.75, H*0.75, 0.30); // luz do núcleo frio, lá embaixo
    if(planetLite) return; // modo leve: só a luz do fundo
    for(let i = 0; i < 5; i++){ // câmaras distantes
      const y = ((((i*H*0.45) - planetCam.x*sc*0.15) % (H*1.4)) + H*1.4) % (H*1.4) - H*0.2;
      drawGlowSprite(ctx, '24,70,110', cx + Math.sin(i*2.1)*cw*0.3, y, cw*(0.35 + 0.1*(i % 3)), H*0.18, 0.5);
    }
    ctx.fillStyle = 'rgba(170,225,255,0.035)'; // feixes de luz atravessando a caverna (sólidos e translúcidos)
    for(let i = 0; i < 3; i++){
      const x0 = colL + (i + 0.5)*cw/3;
      ctx.beginPath(); ctx.moveTo(x0 - 40*sc, 0); ctx.lineTo(x0 + 10*sc, 0); ctx.lineTo(x0 + 220*sc, H); ctx.lineTo(x0 + 120*sc, H); ctx.closePath(); ctx.fill();
    }
    for(let L = 0; L < 2; L++){ // formações distantes (estalactites gigantes), só na faixa visível da passagem
      const par = L ? 0.7 : 0.45, reach = (L ? 70 : 105)*sc;
      ctx.fillStyle = L ? 'rgba(6,18,34,0.55)' : 'rgba(10,30,54,0.45)';
      for(let side = 0; side < 2; side++){
        const edgeX = side ? colR + 90*sc : colL - 90*sc;
        ctx.beginPath(); ctx.moveTo(edgeX, -20);
        for(let y = -20; y <= H + 20; y += 24){
          const wx = (y/sc) + planetCam.x*par, tooth = Math.pow(Math.abs(Math.sin(wx*0.008 + side*2 + L*1.3)), 0.75);
          ctx.lineTo(side ? colR - 30*sc - tooth*reach : colL + 30*sc + tooth*reach, y);
        }
        ctx.lineTo(edgeX, H + 20); ctx.closePath(); ctx.fill();
      }
    }
    const K = planetCaveK(planetCam.x + planetVW()*0.5);
    if(K.curtain > 0.01){ // cortinas de gelo penduradas (câmara gelada)
      ctx.fillStyle = `rgba(170,225,255,${0.06*K.curtain})`;
      for(let i = 0; i < 6; i++){
        const cxk = colL + (i + 0.5)*cw/6 + Math.sin(tt*0.3 + i*1.9)*12*sc, hh = H*(0.5 + 0.25*((i*37) % 10)/10);
        ctx.fillRect(cxk - 7*sc, 0, 14*sc, hh);
      }
    }
    if(K.aurora > 0.01){ // aurora fria no núcleo
      ctx.save(); ctx.lineWidth = 46*sc;
      for(let i = 0; i < 2; i++){
        ctx.strokeStyle = i ? `rgba(160,120,255,${0.10*K.aurora})` : `rgba(100,255,220,${0.12*K.aurora})`;
        ctx.beginPath();
        for(let x = -40; x <= W + 40; x += 40){
          const yy = H*(0.28 + i*0.12) + Math.sin(x*0.011 + tt*0.5 + i*2)*26*sc + Math.sin(x*0.027 - tt*0.8)*10*sc;
          if(x === -40) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    const span = H*1.2; // arcos de gelo (parallax lento)
    for(let i = 0; i < 4; i++){
      const y = ((((i*H/3.2) - planetCam.x*sc*0.4) % span) + span) % span - H*0.1;
      ctx.strokeStyle = 'rgba(120,190,255,0.10)'; ctx.lineWidth = 16*sc;
      ctx.beginPath(); ctx.moveTo(colL - 80*sc, y); ctx.quadraticCurveTo(cx, y - 70*sc, colR + 80*sc, y); ctx.stroke();
      ctx.strokeStyle = 'rgba(190,235,255,0.18)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(colL - 80*sc, y - 6*sc); ctx.quadraticCurveTo(cx, y - 76*sc, colR + 80*sc, y - 6*sc); ctx.stroke();
    }
    drawGlowSprite(ctx, '150,210,255', cx, H, cw*0.8, H*0.3, 0.10); // fumaça de gelo no fundo
    for(let i = 0; i < 7; i++){
      const mx = ox + ((i*211) % 800)*sc, my = H - ((tt*20 + i*140) % (H*0.55)), mr = (60 + (i % 3)*30)*sc;
      drawGlowSprite(ctx, '170,220,255', mx, my, mr, mr, 0.08);
    }
    ctx.fillStyle = 'rgba(190,230,255,1)'; // neve subindo em parallax (a nave desce)
    for(let i = 0; i < 46; i++){
      const par = 0.15 + (i % 4)*0.12, x = ox + ((i*137) % 800)*sc;
      let y = (((i*89) % 1000)/1000*H - planetCam.x*sc*par + tt*6*(i % 3)) % H; if(y < 0) y += H;
      ctx.globalAlpha = 0.2 + par*0.6; ctx.fillRect(x, y, 1.5 + par*2, 1.5 + par*2);
    }
    ctx.globalAlpha = 1;
    for(let side = 0; side < 2; side++){ // laterais escurecem: sensação de túnel (faixas estreitas, não tela cheia)
      const w = cw*0.18 + 90*sc, xs = side ? colR + 90*sc : colL - 90*sc, xe = side ? colR - cw*0.18 : colL + cw*0.18, vg = ctx.createLinearGradient(xs, 0, xe, 0);
      vg.addColorStop(0, 'rgba(0,0,0,0.55)'); vg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = vg; ctx.fillRect(Math.min(xs, xe), 0, w, H);
    }
  }
  // Paredes (coordenadas do mundo, já giradas): rocha em camadas com bordas em lóbulos, uma
  // lâmina de gelo translúcida entre a borda e o limite jogável, estratos, cristais, veias e ruínas.
  function drawVerticalCaveWalls(){
    const P = planetPalAt(planetCam.x + planetVW()*0.5), top = PLANET.skyTopY, gy = planetGroundY(), tt = performance.now()/1000, KK = planetCaveK(planetCam.x + planetVW()*0.5);
    const x0 = planetCam.x - 120, x1 = planetCam.x + planetVW() + 120, step = 30;
    const bnd = (x, side) => side ? planetGroundY(x) : planetTopY(x); // limite jogável em cada profundidade
    const back = caveBack, edge = caveEdge;
    // cont = true continua o contorno que já está aberto (senão o 1º ponto abriria um desenho novo e o preenchimento fecharia em diagonal)
    const trace = (fn, cont) => { for(let x = x0; x <= x1; x += step){ const y = fn(x); if(x === x0 && !cont) ctx.moveTo(x, y); else ctx.lineTo(x, y); } };
    for(let side = 0; side < 2; side++){
      const dir = side ? 1 : -1, bound = side ? gy : top;
      ctx.beginPath(); ctx.moveTo(x0, side ? 3800 : -3000); trace(x => edge(x, side), true); ctx.lineTo(x1, side ? 3800 : -3000); ctx.closePath();
      ctx.fillStyle = hexLerp(P.rock, '#04101c', 0.55); ctx.fill();
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineWidth = 46; ctx.strokeStyle = P.rock; ctx.globalAlpha = 0.55; // faixa mais clara junto à borda
      ctx.beginPath(); trace(x => edge(x, side) + dir*20); ctx.stroke(); ctx.restore();
      ctx.beginPath(); trace(x => edge(x, side)); for(let x = x1; x >= x0; x -= step) ctx.lineTo(x, bnd(x, side)); ctx.closePath(); // lâmina de gelo
      ctx.fillStyle = 'rgba(160,220,255,0.20)'; ctx.fill();
      ctx.strokeStyle = P.rockEdge; ctx.lineWidth = 1.5;
      for(let L = 1; L <= (planetLite ? 0 : 3); L++){ // estratos
        ctx.globalAlpha = 0.10; ctx.beginPath(); trace(x => edge(x, side) + dir*(L*38 + 10*Math.sin(x*0.02 + L))); ctx.stroke();
      }
      ctx.globalAlpha = 0.55; ctx.lineWidth = 3; ctx.beginPath(); trace(x => edge(x, side)); ctx.stroke();
      ctx.globalAlpha = 0.5; ctx.strokeStyle = 'rgb(215,245,255)'; ctx.lineWidth = 2; // limite jogável, em gelo
      ctx.beginPath(); trace(x => bnd(x, side)); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for(let k = Math.floor(x0/210); k*210 < x1 && !planetLite; k++){ // cristais pequenos na borda, alinhados à curva
      const cxk = k*210 + (k*47 % 80), sd = k % 2;
      drawEdgeCrystal(cxk, sd, Math.min(14 + (k*29 % 22), back(cxk, sd) + 10), 6, 0, P);
    }
    for(let k = Math.floor(x0/160); k*160 < x1 && !planetLite; k++){ // veias de luz fria pulsando dentro da rocha
      const vx = k*160 + (k*53 % 60), len = 50 + (k*37 % 90), kink = (k*53 % 40) - 20, sd = k % 2;
      const y0 = edge(vx, sd) + (sd ? 6 : -6), dir = sd ? 1 : -1;
      ctx.strokeStyle = P.rockEdge; ctx.globalAlpha = Math.min(1, (0.14 + 0.12*Math.sin(tt*1.5 + k))*(1 + 1.2*KK.aurora)); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(vx, y0); ctx.lineTo(vx + kink, y0 + dir*len*0.5); ctx.lineTo(vx - kink*0.5, y0 + dir*len); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for(let k = Math.floor(x0/650); k*650 < x1 && !planetLite; k++){ // aglomerados de cristal nascendo da parede, onde há mais espaço
      const sd = (k + 1) % 2, base0 = k*650 + 150 + (k*131 % 300);
      let bx = base0, bestB = 0;
      for(let t = -100; t <= 100; t += 20){ const bb = back(base0 + t, sd); if(bb > bestB){ bestB = bb; bx = base0 + t; } }
      const hs = [62, 88, 50];
      for(let i = 0; i < 3; i++) drawEdgeCrystal(bx + (i - 1)*15, sd, Math.min(hs[i] + (k*17 % 20), bestB + 8), 8 + (i % 2)*4, (i - 1)*0.35*hs[i]*0.3, P);
    }
    ctx.globalAlpha = 1;
    if(!planetLite) drawGlowSprite(ctx, '110,220,255', player.x, player.y, 300, 300, 0.16); // a nave ilumina a rocha e os cristais por perto
  }

  function renderPlanetScene(){
    const nowF = performance.now(); if(planetLastF) planetFpsMs += (Math.min(200, nowF - planetLastF) - planetFpsMs)*0.05; planetLastF = nowF;
    ctx.clearRect(0,0,canvas.width,canvas.height);

    const vert = !!planetCfg.vertical;
    if(vert) drawVerticalCaveBackdrop(); else drawPlanetLayers(planetCfg); // camadas do planeta atual (imagem ou código)

    drawPlanetTint();
    ctx.save();
    if(vert){ // (x, y) do mundo -> (y, x) da tela, com a coluna da caverna centralizada
      const sc = planetScale();
      ctx.translate((canvas.width - PLANET_VH*sc)/2, 0);
      ctx.transform(0, sc, sc, 0, 0, 0);
      ctx.save(); ctx.translate(-planetCam.x, -planetCam.y); // as paredes usam coordenadas absolutas do mundo: seguem a câmera
      drawVerticalCaveWalls();
      ctx.restore();
    } else ctx.scale(planetScale(), planetScale()); // entidades vivem no mundo virtual
    drawPlanetCombat();
    planetMech('drawWorld');
    drawPlanetBoss();
    camera.x = planetCam.x; camera.y = planetCam.y; // drawParticles usa a câmera global
    drawParticles();

    // nave: triângulo simples que inclina um pouco conforme sobe/desce —
    // sprite de verdade e rotação real ficam pra quando o sistema de
    // sprites entrar (mais pra frente no plano). Pisca durante a
    // invencibilidade curta depois de levar dano.
    const blinking = player.invuln > 0 && Math.floor(player.invuln*14)%2===0;
    if(!blinking){
      const tilt = planetShipTilt;
      const px = player.x - planetCam.x, py = player.y - planetCam.y;
      const shipR = player.r * PLANET.shipVisualScale; // só visual — colisão continua usando player.r
      const hullForGlow = HULL_SKINS.find(h => h.key === progress.equippedHull) || HULL_SKINS[0];
      drawGlow(px, py, shipR*4, hullForGlow.color, 0.35);
      ctx.save();
      ctx.translate(px, py);
      const shipSprite = hullForGlow.sprite || ASSETS.player;
      if(shipSprite){
        ctx.rotate(tilt + Math.PI/2); // sprite aponta pra cima; aqui a nave voa pra direita
        ctx.drawImage(shipSprite, -shipR*1.3, -shipR*1.3, shipR*2.6, shipR*2.6);
      } else {
        ctx.rotate(tilt);
        ctx.fillStyle = hullForGlow.color;
        ctx.beginPath();
        ctx.moveTo(shipR*1.3, 0);
        ctx.lineTo(-shipR, -shipR*0.8);
        ctx.lineTo(-shipR*0.5, 0);
        ctx.lineTo(-shipR, shipR*0.8);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore(); // fim do mundo virtual
    planetMech('drawFront');

    drawPlanetHud();
    drawPlanetAssetWarnings();
  }

  // ---------- HUD dos planetas ----------
  // Vida em segmentos (canto sup. esquerdo), pontos (sup. direito), progresso até o chefe (barra do topo, já existente),
  // medidor do planeta (inf. esquerdo, desenhado pela mecânica) e UMA faixa de texto no centro de baixo:
  // falas, legendas e dicas entram por hudSay() e só a de maior prioridade aparece, então nada se sobrepõe.
  let hudMsgs = [], planetHudT0 = 0;
  function hudSay(lines, color, prio, alpha, big){
    if(hudMsgs.length > 8) hudMsgs.length = 0;
    hudMsgs.push({ lines: [].concat(lines), color, prio: prio || 0, alpha: alpha == null ? 1 : alpha, big: !!big });
  }
  function drawPlanetHud(){
    if(planetPhase === 'finale') return; // cena final: sem HUD
    const W = canvas.width, H = canvas.height, t = (performance.now() - planetHudT0)/1000;
    ctx.save(); ctx.textAlign = 'left';
    // vida: um segmento por ponto (barra contínua se for muita vida)
    const mx = player.maxHp, hp = Math.max(0, player.hp), seg = mx <= 10;
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(12, 14, seg ? mx*30 + 4 : 208, 18);
    for(let i = 0; i < (seg ? mx : 1); i++){
      const on = seg ? i < hp : true, w = seg ? 26 : 200*hp/mx;
      ctx.fillStyle = on ? (hp <= 1 && seg ? '#ff6b6b' : '#6fffd3') : 'rgba(255,255,255,0.14)';
      ctx.fillRect(14 + (seg ? i*30 : 0), 16, w, 14);
    }
    // pontos
    ctx.textAlign = 'right'; ctx.font = 'bold 14px monospace'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText(String(planetScore), W - 16, 28);
    // controles: só nos primeiros segundos do planeta
    if(t < 7 && planetPhase === 'run') hudSay(['W/S ou ↑/↓: subir/descer    A/D: ajustar avanço', 'clique: atirar    ESC: sair'], '#ffffff', 0, Math.min(1, t/0.6, (7 - t)/0.8));
    // faixa única de texto: só a mensagem de maior prioridade
    if(hudMsgs.length){
      const m = hudMsgs.reduce((a, b) => b.prio > a.prio ? b : a), fs = Math.round((m.big ? 16 : 15)*(settings.textScale || 100)/100), lh = fs + 10;
      ctx.globalAlpha = Math.max(0, Math.min(1, m.alpha)); ctx.textAlign = 'center'; ctx.font = (m.big ? 'bold ' : '') + fs + 'px monospace';
      const bw = Math.min(W - 520, Math.max(...m.lines.map(l => ctx.measureText(l).width)) + 36), bh = m.lines.length*lh + 12, y0 = H - 40 - bh;
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(W/2 - bw/2, y0, bw, bh);
      ctx.fillStyle = m.color; m.lines.forEach((l, i) => ctx.fillText(l, W/2, y0 + 8 + lh*(i + 0.8)));
      hudMsgs.length = 0;
    }
    ctx.restore();
  }

  function startLevel(levelIndex){
    // cobre a tela de preto JÁ — sem transição — antes de montar qualquer
    // coisa da fase nova. Isso esconde o instante em que o cenário antigo
    // some e o novo é montado; o fade-in suave acontece só no final desta
    // função, depois de tudo pronto (ver fadeFromBlack no lugar do antigo
    // resetFade).
    fadeOverlay.style.transition = 'none';
    fadeOverlay.style.opacity = '1';

    planetLvl.active = false; planetLvl.phase = 'play';
    currentLevelIndex = levelIndex;
    const level = LEVELS[levelIndex];
    SFX.unlock();
    SFX.startDrone(); SFX.startEngine();
    if(level.musicTrack){
      playLevelMusic(level.musicTrack);
    } else {
      stopLevelMusic();
    }

    const size = level.worldSize || DEFAULT_WORLD;
    WORLD.w = size.w; WORLD.h = size.h;
    regenerateStars();

    if(level.escort && level.path && level.path.length > 0){
      core.x = level.path[0].x; core.y = level.path[0].y;
      core._path = level.path;
      core._pathIndex = 1; // já está no ponto 0, o próximo alvo é o ponto 1
      core._escortSpeed = level.escortSpeed || 36;
      core.star = level.star || null;
      core._orbiting = false;
    } else if(level.exploration || level.noCore){
      // sem núcleo nessa fase: manda ele pra bem longe do mapa, assim
      // inimigos nunca o escolhem como alvo por engano
      core.x = -99999; core.y = -99999;
      core._path = null; core.star = null; core._orbiting = false;
    } else {
      core.x = WORLD.w/2; core.y = WORLD.h/2;
      core._path = null;
      core.star = null;
      core._orbiting = false;
    }
    core.maxHp = level.coreMaxHp || 10;
    core.hp = core.maxHp;
    core.hitFlash = 0;
    core.hidden = !!(level.exploration || level.noCore);
    document.getElementById('core-bar-wrap').classList.toggle('hidden', core.hidden);

    applyUpgrades();
    // a penalidade temporária vale só pra essa fase — some depois de usada
    if(tempUpgradePenalty && tempUpgradePenalty.forLevelIndex === levelIndex){
      tempUpgradePenalty = null;
    }
    // jogador sempre nasce perto do núcleo, esteja ele parado ou em rota
    // (nas fases sem núcleo — exploração ou noCore — nasce no ponto de
    // retorno definido, ou no centro do mundo por padrão)
    if(level.exploration || level.noCore){
      const rp = level.returnPoint || { x: WORLD.w/2, y: WORLD.h/2 };
      player.x = rp.x; player.y = rp.y;
    } else {
      player.x = core.x; player.y = core.y + 160;
    }
    player.hp = player.maxHp; player.invuln = 0;

    // fragmentos de lore: totalmente opcionais, não contam pro alvo de
    // nenhum tipo de fase. Em fases de exploração livre, espalha por todo
    // o mapa (o jogador já vai estar vagando mesmo). Nas outras (defesa,
    // ondas, fuga...), nasce num raio alcançável perto de onde o jogador
    // começa — senão podia cair longe demais pra achar sem abandonar o
    // núcleo.
    loreFragments = [];
    if(level.lore && level.lore.length){
      for(const entry of level.lore){
        // aceita tanto string simples (lore comum) quanto {text, symbol}
        // (fragmento que também revela um símbolo da equação)
        const text = typeof entry === 'string' ? entry : entry.text;
        const symbol = typeof entry === 'string' ? null : (entry.symbol || null);
        let fx, fy;
        if(level.exploration){
          fx = 200 + Math.random()*(WORLD.w-400);
          fy = 200 + Math.random()*(WORLD.h-400);
        } else {
          const ang = Math.random()*Math.PI*2;
          const dist = 280 + Math.random()*420;
          fx = Math.max(60, Math.min(WORLD.w-60, player.x + Math.cos(ang)*dist));
          fy = Math.max(60, Math.min(WORLD.h-60, player.y + Math.sin(ang)*dist));
        }
        loreFragments.push({ x: fx, y: fy, r: 9, collected: false, text, symbol });
      }
    }

    companion = (progress.companionUnlocked && bringCompanionThisRun)
      ? { x: player.x-40, y: player.y-40, angleOffset: 0, shootCd: 0 }
      : null;
    renderWeaponLoadoutHud();
    document.getElementById('companion-hud').classList.toggle('hidden', !companion);
    bullets = []; enemies = []; particles = [];
    score = 0; wave = 1; scrapEarned = 0;
    killCount = 0; killSpawnCd = 0.3; killSpawned = 0;
    huntTargetEnemy = null;
    if(level.hunt){
      huntTimer = level.huntDuration;
      huntTargetEnemy = spawnEnemy('hunt', 500);
      enemies.push(huntTargetEnemy);
    }
    escapeElapsed = 0;
    escapeResources = (level.escapeResourcePoints || []).map(p => ({x:p.x, y:p.y, collected:false}));
    escapeObstacles = [];
    if(level.escape){
      decorativeWrecks = generateDecorativeWrecks(level.wreckCount || 10);
      const count = level.escapeObstacleCount || 0;
      const minX = level.returnPoint.x + 400, maxX = level.escapeExit.x - 300;
      for(let i=0;i<count;i++){
        escapeObstacles.push({
          x: minX + Math.random()*(maxX-minX),
          y: 120 + Math.random()*(WORLD.h-240),
          r: 26 + Math.random()*20,
          rot: Math.random()*Math.PI*2,
        });
      }
    } else if(!level.exploration){
      decorativeWrecks = [];
    }
    wormholeChasing = false; wormholePoint = null;
    gameOverFlag = false;
    phaseState = null; cutscene = null; qteSwarm = []; corePulses = [];
    qteOverlay.classList.add('hidden');

    loadHazardsForLevel(level);
    startSpaceObstacles(level);
    hintsFiredThisLevel = new Set();
    hintQueue = [];
    hintShowing = false;
    hintBanner.classList.add('hidden');

    document.getElementById('level-name-label').textContent = `SETOR ${levelIndex+1} — ${level.name}`;
    document.getElementById('wave-label').textContent = level.graveyard ? '' : (level.escape ? (level.escapeResourcePoints?.length ? 'recursos' : '') : (level.hunt ? 'alvo' : (level.killTarget ? 'abates' : (level.exploration ? 'recursos' : (level.duration ? '' : 'onda')))));
    document.getElementById('wave-total').textContent = level.graveyard ? '' : (level.escape ? (level.escapeResourcePoints?.length || '') : (level.hunt ? '' : (level.killTarget ? level.killTarget : (level.exploration ? level.resourceTarget : (level.duration ? '' : level.waves)))));
    document.getElementById('wave-num').textContent = level.graveyard ? '' : (level.escape ? 0 : (level.hunt ? '' : (level.killTarget ? killCount : (level.duration ? '' : (level.exploration ? 0 : wave)))));
    document.getElementById('coord-hud').classList.toggle('hidden', !level.exploration);
    canvas.classList.toggle('graveyard-tone', !!level.graveyard);
    if(!level.duration) document.getElementById('timer-hud').classList.add('hidden');
    document.getElementById('hunt-timer-hud').classList.toggle('hidden', !level.hunt);
    if(level.hunt) updateHuntTimerHud();
    document.getElementById('escape-timer-hud').classList.toggle('hidden', !level.escape);
    if(level.escape) updateEscapeTimerHud(level);

    if(level.exploration){
      startExploration(level);
    } else if(level.planetLevel){
      startPlanetLevel(level);
    } else if(level.duration){
      startTimerPhase(level);
    } else {
      startWave();
    }
    waveClearHandled = true;
    running = true;

    fireHintTrigger('start');
    fadeFromBlack(700);
  }

  // Soma a sucata ganha na sessão ao total salvo, e persiste. Chamado
  // sempre que uma fase termina, seja completando ou perdendo — a sucata
  // ganha não se perde mesmo se o jogador falhar na fase.
  function bankScrap(){
    progress.scrap += Math.round(scrapEarned);
    scrapEarned = 0;
    saveProgress(progress);
  }

  function completeLevel(){
    fadeOutLevelMusic(800);
    running = false;
    SFX.stopDrone(); SFX.stopEngine();
    SFX.levelComplete();
    bankScrap();
    unlockNextLevel(currentLevelIndex);

    const level = LEVELS[currentLevelIndex];
    if(level.graveyard && !progress.companionUnlocked){
      progress.companionUnlocked = true;
      saveProgress(progress);
    }

    const isLast = currentLevelIndex >= LEVELS.length - 1;
    const msg = document.getElementById('level-complete');
    document.getElementById('level-complete-score').textContent = `pontos: ${score}`;
    document.getElementById('level-complete-cost').textContent = level.completionCost || '';
    document.getElementById('level-complete-sub').textContent = isLast
      ? 'você limpou todos os setores disponíveis até agora!'
      : `próximo setor desbloqueado: ${LEVELS[currentLevelIndex+1].name}`;

    const nextBtn = document.getElementById('next-level-btn');
    nextBtn.style.display = isLast ? 'none' : 'block';

    msg.classList.remove('hidden');
  }

  function endGame(){
    running = false;
    gameOverFlag = true; fadeOutLevelMusic(500);
    SFX.stopDrone(); SFX.stopEngine();
    bankScrap();
    showGameOverScreen('SINAL PERDIDO', `o satélite resistiu até a onda ${wave} do setor ${currentLevelIndex+1}`, `PONTUAÇÃO ${score}`);
  }

  function endGameCore(){
    running = false;
    gameOverFlag = true; fadeOutLevelMusic(500);
    SFX.stopDrone(); SFX.stopEngine();
    bankScrap();
    showGameOverScreen('O NÓ FOI DESTRUÍDO', `o último lar não resistiu ao setor ${currentLevelIndex+1}`, `PONTUAÇÃO ${score}`);
  }

  function openLevelSelect(){
    stopLevelMusic(); // voltar ao mapa: a trilha da fase para
    document.getElementById('center-msg').classList.add('hidden');
    document.getElementById('level-complete').classList.add('hidden');
    document.getElementById('upgrades-screen').classList.add('hidden');
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('creditos-screen').classList.add('hidden');
    renderLevelSelect();
    document.getElementById('level-select').classList.remove('hidden');
  }

  function openUpgradesScreen(){
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('level-select').classList.add('hidden');
    document.getElementById('creditos-screen').classList.add('hidden');
    renderArsenal();
    document.getElementById('upgrades-screen').classList.remove('hidden');
  }

  // Fundo animado dos créditos: as mesmas camadas de parallax do planeta,
  // rolando devagar atrás do texto (no lugar da imagem estática antiga).
  function renderCreditsBg(){
    ctx.fillStyle = '#05030a';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    drawPlanetLayers(PLANETS.eco, true); // só as imagens, sem o desenho por código
  }

  function openCreditos(){
    planetCam.x = 0;
    gameMode = 'credits';
    document.getElementById('space-hud').classList.add('hidden');
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('level-select').classList.add('hidden');
    document.getElementById('upgrades-screen').classList.add('hidden');
    document.getElementById('creditos-screen').classList.remove('hidden');
  }

  // ---------- Diário (fragmentos de lore já coletados) ----------
  function openDiary(){
    document.getElementById('main-menu').classList.add('hidden');
    renderDiary();
    document.getElementById('diary-screen').classList.remove('hidden');
  }
  function closeDiary(){
    document.getElementById('diary-screen').classList.add('hidden');
    document.getElementById('main-menu').classList.remove('hidden');
  }
  // Nota do Diário ao atravessar o buraco de minhoca: a entrada é guardada com o marcador [[minhoca]] e
  // mostrada com o diagrama clássico (a folha do espaço dobrada e um atalho entre dois pontos distantes).
  const WORMHOLE_TAG = '[[minhoca]]';
  const WORMHOLE_NOTE = 'buraco de minhoca. imagine o espaço como uma folha: dois pontos distantes na folha ficam longe um do outro pelo caminho de sempre. se a folha se dobra, os dois pontos quase se encostam, e um túnel entre eles vira um atalho que foge do caminho comprido. foi isso que atravessamos. mas um atalho não tem a mesma geometria nem o mesmo tempo nos dois lados: a gravidade e a velocidade esticam o tempo (é a relatividade), e quem entra junto pode sair em lugares e em momentos diferentes. o Nó e a nave entraram pelo mesmo caminho. não saíram no mesmo ponto.';
  const WORMHOLE_SVG = `<svg viewBox="0 0 320 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Diagrama de um buraco de minhoca: uma folha de espaço dobrada, com um atalho ligando dois pontos distantes">
    <defs><linearGradient id="wh-sheet" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d68e8"/><stop offset="1" stop-color="#2a2060"/></linearGradient></defs>
    <path d="M 70 30 C 270 30 270 170 70 170" fill="none" stroke="url(#wh-sheet)" stroke-width="12" stroke-linecap="round" opacity="0.9"/>
    <path d="M 70 30 C 270 30 270 170 70 170" fill="none" stroke="#ffd27a" stroke-width="1.6" stroke-dasharray="5 5"/>
    <path d="M 70 30 L 70 170" stroke="#6fffd3" stroke-width="3" stroke-linecap="round"/>
    <path d="M 70 30 L 70 170" stroke="#6fffd3" stroke-width="9" stroke-linecap="round" opacity="0.18"/>
    <circle cx="70" cy="30" r="6" fill="#fff"/><circle cx="70" cy="170" r="6" fill="#fff"/>
    <g font-family="monospace" font-size="12" fill="#d7e2ff"><text x="44" y="34">A</text><text x="44" y="174">B</text>
    <text x="232" y="96" fill="#ffd27a">caminho</text><text x="232" y="110" fill="#ffd27a">pelo espaço</text>
    <text x="80" y="104" fill="#6fffd3">atalho</text></g></svg>`;

  function renderDiary(){
    const list = document.getElementById('diary-list');
    list.innerHTML = '';
    if(!progress.loreRead.length){
      const empty = document.createElement('div');
      empty.id = 'diary-empty';
      empty.textContent = 'nenhum fragmento encontrado ainda — explore os setores abertos pra descobrir registros.';
      list.appendChild(empty);
      return;
    }
    for(const text of progress.loreRead){
      const entry = document.createElement('div');
      entry.className = 'diary-entry';
      if(text.startsWith(WORMHOLE_TAG)){ // nota com diagrama
        entry.innerHTML = WORMHOLE_SVG;
        const p = document.createElement('div'); p.textContent = text.slice(WORMHOLE_TAG.length); entry.appendChild(p);
      } else entry.textContent = text;
      list.appendChild(entry);
    }
  }
  document.getElementById('menu-diario').addEventListener('click', openDiary);
  document.getElementById('diary-back-btn').addEventListener('click', closeDiary);

  // ---------- Equação (Ξ) ----------
  // Revela um símbolo (chamado quando um fragmento de lore vinculado a ele
  // é coletado, em qualquer fase/ato — ver runLevel/coleta de lore acima).
  function revealEquationSymbol(key, clueText){
    if(!progress.equationRevealed.includes(key)){
      progress.equationRevealed.push(key);
      if(clueText) progress.equationClues[key] = clueText;
      saveProgress(progress);
    }
  }

  // Normaliza a resposta digitada antes de gerar o hash: tira espaços,
  // troca vírgula decimal por ponto. Sem isso "42" e " 42 " dariam hashes
  // diferentes por besteira.
  function normalizeEquationAnswer(raw){
    return raw.trim().replace(',', '.');
  }
  // SHA-256 em JavaScript puro: o navegador só libera crypto.subtle em páginas seguras (HTTPS ou localhost), então testando no
  // celular por http://192.168.x.x ele não existia e a resposta da anomalia não era verificada. Com HTTPS usa a versão nativa.
  function sha256Fallback(text){
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const bytes = Array.from(new TextEncoder().encode(text)), bitLen = bytes.length*8;
    bytes.push(0x80); while(bytes.length % 64 !== 56) bytes.push(0);
    for(let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i*8)) & 0xff);
    let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for(let off = 0; off < bytes.length; off += 64){
      const w = new Array(64);
      for(let i = 0; i < 16; i++) w[i] = (bytes[off+i*4] << 24) | (bytes[off+i*4+1] << 16) | (bytes[off+i*4+2] << 8) | bytes[off+i*4+3];
      for(let i = 16; i < 64; i++){ const s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >>> 3), s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >>> 10); w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0; }
      let [a,b,c,d,e,f,gg,hh] = H;
      for(let i = 0; i < 64; i++){
        const S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25), ch = (e & f) ^ (~e & gg), t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0;
        hh = gg; gg = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H = [H[0]+a|0, H[1]+b|0, H[2]+c|0, H[3]+d|0, H[4]+e|0, H[5]+f|0, H[6]+gg|0, H[7]+hh|0];
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  async function sha256Hex(text){
    if(window.crypto && window.crypto.subtle){
      try{ const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join(''); }catch(e){}
    }
    return sha256Fallback(text);
  }

  function openEquation(){
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('level-select').classList.add('hidden');
    renderEquation();
    document.getElementById('equation-screen').classList.remove('hidden');
  }
  function closeEquation(){
    document.getElementById('equation-screen').classList.add('hidden');
    document.getElementById('level-select').classList.remove('hidden');
  }
  function renderEquation(){
    // Monta a equação como texto corrido, símbolo por símbolo — cada
    // ocorrência do mesmo glifo reflete o mesmo estado (revelado ou não),
    // já que é a mesma incógnita aparecendo mais de uma vez na fórmula.
    const glyphToSymbol = {};
    for(const s of EQUATION_SYMBOLS) glyphToSymbol[s.glyph] = s;
    const formulaEl = document.getElementById('equation-formula');
    formulaEl.innerHTML = '';
    for(const ch of Array.from(EQUATION_TEXT)){
      const sym = glyphToSymbol[ch];
      if(sym){
        const revealed = progress.equationRevealed.includes(sym.key);
        const span = document.createElement('span');
        span.className = 'eq-glyph-inline' + (revealed ? ' revealed' : '');
        span.textContent = ch;
        if(revealed) span.title = sym.label;
        formulaEl.appendChild(span);
      } else {
        formulaEl.appendChild(document.createTextNode(ch));
      }
    }

    // Pistas encontradas até agora — a frase abstrata de cada fragmento
    // que revelou um símbolo, na ordem em que os símbolos aparecem na
    // equação (não na ordem em que foram achados, pra não dar pista extra).
    const cluesEl = document.getElementById('equation-clues');
    cluesEl.innerHTML = '';
    const revealedSymbols = EQUATION_SYMBOLS.filter(s => progress.equationRevealed.includes(s.key));
    if(revealedSymbols.length === 0){
      cluesEl.innerHTML = '<div class="eq-clue-empty">nenhuma pista encontrada ainda. os fragmentos estão espalhados pelos setores.</div>';
    } else {
      for(const sym of revealedSymbols){
        const row = document.createElement('div');
        row.className = 'eq-clue-row';
        const clue = progress.equationClues[sym.key] || '';
        row.innerHTML = `<span class="eq-clue-glyph">${sym.glyph}</span><span class="eq-clue-text">${clue}</span>`;
        cluesEl.appendChild(row);
      }
    }

    const allRevealed = EQUATION_SYMBOLS.every(s => progress.equationRevealed.includes(s.key));
    const form = document.getElementById('equation-answer-form');
    const solvedMsg = document.getElementById('equation-solved-msg');
    const solved = progress.equationSolved, hasAnswer = !!progress.equationAnswer;
    const shownEl = document.getElementById('equation-answer-shown');
    form.classList.toggle('hidden', solved && hasAnswer);
    solvedMsg.classList.toggle('hidden', !solved);
    shownEl.classList.toggle('hidden', !(solved && hasAnswer));
    shownEl.textContent = hasAnswer ? `Ξ = ${progress.equationAnswer}` : '';
    document.getElementById('equation-replay-btn').classList.toggle('hidden', !solved);
    const canType = allRevealed || solved;
    document.getElementById('equation-answer-input').disabled = !canType;
    document.getElementById('equation-answer-btn').disabled = !canType;
    document.getElementById('equation-answer-hint').textContent =
      (solved && hasAnswer) ? ''
      : solved ? 'anomalia já resolvida — digite a resposta de novo para registrá-la aqui.'
      : allRevealed ? 'todas as incógnitas foram reveladas. qual o valor de Ξ?'
      : `${progress.equationRevealed.length} / ${EQUATION_SYMBOLS.length} incógnitas reveladas.`;
    document.getElementById('equation-answer-feedback').textContent = '';
  }
  async function submitEquationAnswer(){
    const input = document.getElementById('equation-answer-input');
    const feedback = document.getElementById('equation-answer-feedback');
    const answer = normalizeEquationAnswer(input.value);
    if(!answer){ return; }
    const hash = await sha256Hex(answer);
    if(hash === EQUATION_ANSWER_HASH){
      const first = !progress.equationSolved;
      progress.equationSolved = true;
      progress.equationAnswer = answer; // só é guardada depois de acertar, pra poder mostrar sempre
      saveProgress(progress);
      renderEquation();
      if(first){
        // epílogo só na primeira vez; ao terminar volta pra anomalia já mostrando a resposta
        closeEquation();
        playStoryIntro(EQUATION_EPILOGUE, () => openEquation());
      }
    } else {
      feedback.textContent = 'incorreto.';
      input.select();
    }
  }
  document.getElementById('menu-equacao').addEventListener('click', openEquation);
  document.getElementById('equation-back-btn').addEventListener('click', closeEquation);
  document.getElementById('equation-replay-btn').addEventListener('click', () => playStoryIntro(EQUATION_EPILOGUE, () => {}));
  document.getElementById('equation-answer-btn').addEventListener('click', submitEquationAnswer);
  document.getElementById('equation-answer-input').addEventListener('keydown', e => {
    if(e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); submitEquationAnswer(); }
  });
  document.getElementById('equation-answer-input').addEventListener('change', () => submitEquationAnswer()); // teclado do celular: o botão "ok" dispara change

  // ---------- Configurações ----------
  // Acessível pelo menu principal E pela pausa (ESC no meio do jogo).
  // Guarda de onde foi aberta pra voltar pro lugar certo ao fechar.
  let settingsOpenedFromPause = false;
  function openSettings(){
    SFX.unlock();
    settingsOpenedFromPause = !document.getElementById('center-msg').classList.contains('hidden');
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('center-msg').classList.add('hidden');
    document.getElementById('settings-master-volume').value = SFX.getVolume();
    document.getElementById('settings-master-volume-value').textContent = SFX.getVolume() + '%';
    document.getElementById('settings-music-volume').value = SFX.getMusicVolume();
    document.getElementById('settings-music-volume-value').textContent = SFX.getMusicVolume() + '%';
    document.getElementById('settings-sfx-volume').value = SFX.getSfxVolume();
    document.getElementById('settings-sfx-volume-value').textContent = SFX.getSfxVolume() + '%';
    document.getElementById('settings-mute-toggle').textContent = SFX.isMuted() ? 'ATIVAR SOM' : 'SILENCIAR TUDO';
    document.getElementById('settings-autosave-toggle').checked = settings.autoSave;
    document.querySelectorAll('.quality-btn').forEach(b=>{
      b.classList.toggle('active', b.dataset.quality === settings.graphicsQuality);
    });
    document.getElementById('settings-fps-toggle').checked = settings.showFPS;
    document.getElementById('settings-shake-toggle').checked = settings.screenShake;
    document.getElementById('settings-effects-toggle').checked = settings.visualEffects;
    document.getElementById('settings-vibration-toggle').checked = settings.vibration;
    document.getElementById('settings-grid-toggle').checked = settings.showGrid;
    document.getElementById('settings-manualfire-toggle').checked = settings.manualFire;
    document.getElementById('settings-textsize').value = settings.textScale;
    document.getElementById('settings-textsize-value').textContent = settings.textScale + '%';
    document.getElementById('settings-textspeed').value = settings.textSpeed;
    document.getElementById('settings-textspeed-value').textContent = TEXT_SPEED_LABELS[settings.textSpeed];
    document.getElementById('settings-contrast-toggle').checked = settings.highContrast;
    document.getElementById('settings-touch-toggle').checked = !!settings.touchControls;
    document.getElementById('settings-fullscreen-toggle').checked = !!settings.autoFullscreen;
    document.getElementById('settings-sens').value = settings.sensitivity;
    document.getElementById('settings-assist-toggle').checked = !!settings.touchAssist;
    document.getElementById('settings-difficulty').value = ['easy','normal','hard'].indexOf(settings.difficulty);
    document.getElementById('settings-difficulty-value').textContent = DIFF_LABELS[['easy','normal','hard'].indexOf(settings.difficulty)];
    document.getElementById('settings-sens-value').textContent = settings.sensitivity + '%';
    document.getElementById('settings-exit-match-block').classList.toggle('hidden', !settingsOpenedFromPause);
    document.getElementById('settings-screen').classList.remove('hidden');
  }
  function closeSettings(){
    document.getElementById('settings-screen').classList.add('hidden');
    if(settingsOpenedFromPause){
      document.getElementById('center-msg').classList.remove('hidden');
    } else {
      document.getElementById('main-menu').classList.remove('hidden');
    }
  }
  document.getElementById('settings-back-btn').addEventListener('click', closeSettings);
  document.getElementById('settings-master-volume').addEventListener('input', (e)=>{
    const pct = parseInt(e.target.value, 10);
    SFX.setVolume(pct);
    document.getElementById('settings-master-volume-value').textContent = pct + '%';
    applyMenuMusicVolume();
    applyLevelMusicVolume();
  });
  document.getElementById('settings-music-volume').addEventListener('input', (e)=>{
    const pct = parseInt(e.target.value, 10);
    SFX.setMusicVolume(pct);
    document.getElementById('settings-music-volume-value').textContent = pct + '%';
    applyMenuMusicVolume();
    applyLevelMusicVolume();
  });
  document.getElementById('settings-sfx-volume').addEventListener('input', (e)=>{
    const pct = parseInt(e.target.value, 10);
    SFX.setSfxVolume(pct);
    document.getElementById('settings-sfx-volume-value').textContent = pct + '%';
  });
  document.getElementById('settings-mute-toggle').addEventListener('click', ()=>{
    const nowMuted = SFX.toggleMute();
    document.getElementById('settings-mute-toggle').textContent = nowMuted ? 'ATIVAR SOM' : 'SILENCIAR TUDO';
    applyMenuMusicVolume();
    applyLevelMusicVolume();
  });
  document.getElementById('pause-config-btn').addEventListener('click', openSettings);
  document.getElementById('pause-exit-btn').addEventListener('click', () => { document.getElementById('center-msg').classList.add('hidden'); document.getElementById('pause-config-btn').classList.add('hidden'); exitPlanetTest(); });

  // ---------- Aba Jogo: autosave, salvar agora, restaurar, apagar progresso ----------
  document.getElementById('settings-autosave-toggle').addEventListener('change', (e)=>{
    settings.autoSave = e.target.checked;
    saveSettings();
  });

  document.getElementById('settings-save-now-btn').addEventListener('click', (e)=>{
    saveProgress(progress, true);
    saveSettings();
    const btn = e.target;
    const original = btn.textContent;
    btn.textContent = 'SALVO!';
    setTimeout(()=>{ btn.textContent = original; }, 1200);
  });

  document.getElementById('settings-restore-btn').addEventListener('click', ()=>{
    resetSettings();
    openSettings(); // reabre os campos já com os valores padrão
  });

  const resetConfirmOverlay = document.getElementById('reset-progress-confirm');
  document.getElementById('reset-progress-btn').addEventListener('click', ()=>{
    resetConfirmOverlay.classList.remove('hidden');
  });
  document.getElementById('reset-progress-cancel').addEventListener('click', ()=>{
    resetConfirmOverlay.classList.add('hidden');
  });
  document.getElementById('reset-progress-confirm-btn').addEventListener('click', ()=>{
    resetConfirmOverlay.classList.add('hidden');
    resetProgress();
  });

  // ---------- Aba Vídeo: qualidade gráfica ----------
  document.querySelectorAll('.quality-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      settings.graphicsQuality = btn.dataset.quality;
      saveSettings();
      document.querySelectorAll('.quality-btn').forEach(b=>b.classList.toggle('active', b === btn));
    });
  });

  // ---------- Aba Interface: FPS, tremor de tela, efeitos visuais ----------
  document.getElementById('settings-textsize').addEventListener('input', (e)=>{
    settings.textScale = parseInt(e.target.value, 10); applyAccessibility(); saveSettings();
    document.getElementById('settings-textsize-value').textContent = settings.textScale + '%';
  });
  document.getElementById('settings-textspeed').addEventListener('input', (e)=>{
    settings.textSpeed = parseInt(e.target.value, 10); saveSettings();
    document.getElementById('settings-textspeed-value').textContent = TEXT_SPEED_LABELS[settings.textSpeed];
  });
  document.getElementById('settings-touch-toggle').addEventListener('change', (e)=>{ settings.touchControls = e.target.checked; saveSettings(); });
  const DIFF_LABELS = ['Fácil', 'Normal', 'Difícil'];
  document.getElementById('settings-assist-toggle').addEventListener('change', (e)=>{ settings.touchAssist = e.target.checked; saveSettings(); recalcDiff(); });
  document.getElementById('settings-difficulty').addEventListener('input', (e)=>{ const i = parseInt(e.target.value, 10); settings.difficulty = ['easy','normal','hard'][i]; saveSettings(); recalcDiff(); document.getElementById('settings-difficulty-value').textContent = DIFF_LABELS[i]; });
  document.getElementById('settings-sens').addEventListener('input', (e)=>{ settings.sensitivity = parseInt(e.target.value, 10); saveSettings(); document.getElementById('settings-sens-value').textContent = settings.sensitivity + '%'; });
  document.getElementById('settings-fullscreen-toggle').addEventListener('change', (e)=>{ settings.autoFullscreen = e.target.checked; saveSettings(); if(e.target.checked) enterFullscreen(); else if(document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); });
  document.getElementById('settings-contrast-toggle').addEventListener('change', (e)=>{
    settings.highContrast = e.target.checked; applyAccessibility(); saveSettings();
  });
  document.getElementById('settings-fps-toggle').addEventListener('change', (e)=>{
    settings.showFPS = e.target.checked;
    saveSettings();
  });
  document.getElementById('settings-shake-toggle').addEventListener('change', (e)=>{
    settings.screenShake = e.target.checked;
    saveSettings();
  });
  document.getElementById('settings-effects-toggle').addEventListener('change', (e)=>{
    settings.visualEffects = e.target.checked;
    saveSettings();
  });
  document.getElementById('settings-vibration-toggle').addEventListener('change', (e)=>{
    settings.vibration = e.target.checked;
    saveSettings();
  });
  document.getElementById('settings-grid-toggle').addEventListener('change', (e)=>{
    settings.showGrid = e.target.checked;
    saveSettings();
  });
  document.getElementById('settings-manualfire-toggle').addEventListener('change', (e)=>{
    settings.manualFire = e.target.checked;
    saveSettings();
  });

  document.getElementById('settings-exit-match-btn').addEventListener('click', ()=>{
    running = false;
    document.getElementById('settings-screen').classList.add('hidden');
    document.getElementById('center-msg').classList.add('hidden');
    openMainMenu();
  });

  // categorias da tela de Configurações — clique na barra lateral mostra
  // o grupo com o 'data-cat' correspondente e esconde os outros
  document.querySelectorAll('.cfg-cat').forEach(cat=>{
    cat.addEventListener('click', ()=>{
      document.querySelectorAll('.cfg-cat').forEach(c=>c.classList.remove('active'));
      cat.classList.add('active');
      const target = cat.dataset.cat;
      document.querySelectorAll('.cfg-panel-body').forEach(p=>{
        p.classList.toggle('hidden', p.dataset.catPanel !== target);
      });
    });
  });

  function renderMainMenuStats(){
    const clearedCount = progress.unlocked;
    document.getElementById('menu-status-sector').textContent = String(Math.min(progress.unlocked + 1, LEVELS.length)).padStart(2, '0');
    document.getElementById('menu-status-scrap').textContent = progress.scrap;
    document.getElementById('menu-stat-cleared').textContent = `${clearedCount} / ${LEVELS.length}`;
    document.getElementById('menu-stat-scrap').textContent = progress.scrap;
    const activeUpgrades = Object.values(progress.upgrades).filter(v => v > 0).length;
    document.getElementById('menu-stat-upgrades').textContent = activeUpgrades;
    // flavor: coordenada decorativa, só pra parecer que o Nó está à
    // deriva — regenera cada vez que o menu abre, não tem efeito real
    const coordEl = document.getElementById('menu-hud-coord');
    if(coordEl) coordEl.textContent = `${(Math.random()*900+100).toFixed(1)} · ${(Math.random()*900+100).toFixed(1)}`;
  }

  // relógio de bordo: hora real do aparelho, atualiza a cada segundo,
  // roda o tempo todo (é barato, e só aparece quando o menu tá visível)
  function updateMenuClock(){
    const el = document.getElementById('menu-hud-clock');
    if(el) el.textContent = new Date().toLocaleTimeString('pt-BR', { hour12:false });
  }
  setInterval(updateMenuClock, 1000);
  updateMenuClock();

  function openMainMenu(){
    document.getElementById('level-select').classList.add('hidden');
    document.getElementById('upgrades-screen').classList.add('hidden');
    document.getElementById('creditos-screen').classList.add('hidden');
    document.getElementById('center-msg').classList.add('hidden');
    renderMainMenuStats();
    document.getElementById('main-menu').classList.remove('hidden');
    stopLevelMusic();
    playMenuMusic();
  }

  // ---------- Música do menu principal ----------
  // Arquivo próprio (fora do sintetizador do SFX), tocando em loop só
  // enquanto o menu principal está na tela. Coloque o arquivo em
  // assets/audio/menu-theme.mp3 (ou troque o src no HTML) — sem arquivo
  // ali, o <audio> simplesmente não toca nada, sem quebrar o resto.
  const menuMusicEl = document.getElementById('menu-music');
  function applyMenuMusicVolume(){
    menuMusicEl.volume = Math.max(0, Math.min(1, (settings.muted ? 0 : settings.masterVolume/100) * (settings.musicVolume/100)));
  }
  function playMenuMusic(){
    applyMenuMusicVolume();
    menuMusicEl.play().catch(()=>{}); // navegador pode bloquear até o primeiro toque/clique — sem problema, tenta de novo depois
  }
  function stopMenuMusic(){
    menuMusicEl.pause();
  }

  // ---------- Música por fase ----------
  // Toca JUNTO do drone sintetizado (SFX.startDrone), não no lugar dele.
  // Cada fase pode definir level.musicTrack = 'assets/audio/algo.mp3' —
  // sem esse campo, só o drone toca, igual sempre foi.
  const levelMusicEl = document.getElementById('level-music');
  function applyLevelMusicVolume(){
    levelMusicEl.volume = Math.max(0, Math.min(1, (settings.muted ? 0 : settings.masterVolume/100) * (settings.musicVolume/100)));
  }
  // Trilha das fases: começa do zero ao iniciar/recomeçar; PARA ao morrer, ao completar, ao voltar para o mapa ou para o menu;
  // pausa junto com o jogo. Nos planetas com checkpoint, ao recomeçar volta ao ponto da trilha em que o checkpoint foi pego.
  let musicFadeT = null;
  function musicNow(){ return (levelMusicEl && levelMusicEl.getAttribute('src') && !levelMusicEl.paused) ? levelMusicEl.currentTime : 0; }
  function fadeOutLevelMusic(ms){ // abaixa e para (usado ao morrer e ao completar a fase)
    if(!levelMusicEl.getAttribute('src') || levelMusicEl.paused) return;
    clearInterval(musicFadeT); const v0 = levelMusicEl.volume, t0 = performance.now();
    musicFadeT = setInterval(() => { const k = 1 - (performance.now() - t0)/(ms || 600); if(k <= 0){ clearInterval(musicFadeT); stopLevelMusic(); applyLevelMusicVolume(); } else levelMusicEl.volume = v0*k; }, 40);
  }
  function playLevelMusic(url, startAt){
    clearInterval(musicFadeT);
    if(levelMusicEl.getAttribute('src') !== url){
      levelMusicEl.src = url;
    }
    levelMusicEl.loop = true;
    levelMusicEl.onerror = () => console.warn(`[música] não consegui carregar "${url}". Confira o caminho (relativo ao index.html) e o nome/extensão do arquivo.`);
    applyLevelMusicVolume();
    const seekTo = () => { try{ levelMusicEl.currentTime = startAt || 0; }catch(e){} };
    if(levelMusicEl.readyState >= 1) seekTo(); else levelMusicEl.addEventListener('loadedmetadata', seekTo, { once: true });
    const pr = levelMusicEl.play();
    if(pr && pr.catch) pr.catch(err => console.warn(`[música] "${url}" não tocou (${err && err.name}). NotAllowedError = o navegador bloqueou até o 1º clique/tecla; NotSupportedError = formato ou caminho inválido.`));
  }
  function stopLevelMusic(){
    clearInterval(musicFadeT);
    levelMusicEl.pause();
    levelMusicEl.removeAttribute('src');
  }
  function retryMenuMusicOnInteraction(){
    if(!document.getElementById('main-menu').classList.contains('hidden') && menuMusicEl.paused){
      playMenuMusic();
    }
    const loadingScreen = document.getElementById('loading-screen');
    const loadingMusicEl = document.getElementById('loading-music');
    if(!loadingScreen.classList.contains('hidden') && loadingMusicEl.paused){
      loadingMusicEl.play().catch(()=>{});
    }
  }
  window.addEventListener('pointerdown', retryMenuMusicOnInteraction);
  window.addEventListener('keydown', retryMenuMusicOnInteraction);

  // ---------- Fundo animado do Menu Principal (campo de estrelas + grade) ----------
  // Independente do canvas principal do jogo, pra não depender da câmera/
  // estado da partida — só um visual ambiente atrás do menu.
  // ---------- Fundo compartilhado das telas secundárias ----------
  // Setor, Configurações, Diário, Melhorias e Armas não têm fundo próprio
  // — sem isso, o que aparecia atrás era o canvas do jogo congelado. Só
  // estrelas piscando num fundo preto, sem o planeta/grade do menu
  // principal (mais barato, e é exatamente o que foi pedido).
  const secondaryBgCanvas = document.getElementById('secondary-bg');
  const secondaryBgCtx = secondaryBgCanvas.getContext('2d');
  function resizeSecondaryBg(){ secondaryBgCanvas.width = window.innerWidth; secondaryBgCanvas.height = window.innerHeight; }
  window.addEventListener('resize', resizeSecondaryBg);
  resizeSecondaryBg();

  const secondaryStars = Array.from({length: 130}, () => ({
    x: Math.random()*window.innerWidth, y: Math.random()*window.innerHeight,
    r: Math.random()*1.4+0.3, tw: Math.random()*Math.PI*2
  }));
  let secondaryBgClock = 0;
  const SECONDARY_BG_SCREENS = ['level-select','settings-screen','diary-screen','upgrades-screen'];
  function secondaryBgLoop(){
    const anyVisible = SECONDARY_BG_SCREENS.some(id => !document.getElementById(id).classList.contains('hidden'));
    secondaryBgCanvas.classList.toggle('hidden', !anyVisible);
    if(anyVisible){
      secondaryBgClock += 0.016;
      secondaryBgCtx.clearRect(0,0,secondaryBgCanvas.width,secondaryBgCanvas.height);
      secondaryBgCtx.fillStyle = '#e6edf3';
      for(const s of secondaryStars){
        const b = 0.25 + 0.55*Math.sin(secondaryBgClock*1.1+s.tw);
        secondaryBgCtx.globalAlpha = Math.max(0.08,b);
        secondaryBgCtx.beginPath(); secondaryBgCtx.arc(s.x,s.y,s.r,0,Math.PI*2); secondaryBgCtx.fill();
      }
      secondaryBgCtx.globalAlpha = 1;
    }
    requestAnimationFrame(secondaryBgLoop);
  }
  secondaryBgLoop();

  const menuBgCanvas = document.getElementById('menu-bg');
  const menuBgCtx = menuBgCanvas.getContext('2d');
  function resizeMenuBg(){ menuBgCanvas.width = window.innerWidth; menuBgCanvas.height = window.innerHeight; }
  window.addEventListener('resize', resizeMenuBg);
  resizeMenuBg();

  const menuStars = Array.from({length: 110}, () => ({
    x: Math.random()*window.innerWidth, y: Math.random()*window.innerHeight,
    r: Math.random()*1.4+0.3, tw: Math.random()*Math.PI*2
  }));

  // Corpos celestes de fundo: posição em frações da tela (0 a 1), pra se
  // adaptar a qualquer tamanho de tela. driftAmp/driftSpeed dão uma deriva
  // lenta de paralaxe. São só formas com gradiente — trocáveis por sprite
  // depois, mesmo esquema do jogador/inimigos/núcleo (ASSETS/loadSprite).
  const CELESTIAL_BODIES = [
    { type:'planet', xFrac:0.10, yFrac:0.78, r:58, colorA:'#785d3d', colorB:'#0d0818', ring:false, driftAmp:16, driftSpeed:0.04, phase:0 },
    { type:'planet', xFrac:0.88, yFrac:0.16, r:30, colorA:'#2d6b63', colorB:'#04120f', ring:true,  driftAmp:10, driftSpeed:0.06, phase:2.1 },
    { type:'blackhole', xFrac:0.22, yFrac:0.20, r:20, driftAmp:9, driftSpeed:0.03, phase:4.2 },
  ];

  function drawPlanet(body, cx, cy){
    const grad = menuBgCtx.createRadialGradient(cx-body.r*0.35, cy-body.r*0.35, body.r*0.1, cx, cy, body.r);
    grad.addColorStop(0, body.colorA);
    grad.addColorStop(1, body.colorB);
    if(body.ring){
      menuBgCtx.save();
      menuBgCtx.translate(cx, cy);
      menuBgCtx.rotate(-0.3);
      menuBgCtx.strokeStyle = 'rgba(79,209,197,0.35)';
      menuBgCtx.lineWidth = 3;
      menuBgCtx.beginPath();
      menuBgCtx.ellipse(0, 0, body.r*1.7, body.r*0.4, 0, 0, Math.PI*2);
      menuBgCtx.stroke();
      menuBgCtx.restore();
    }
    menuBgCtx.beginPath();
    menuBgCtx.arc(cx, cy, body.r, 0, Math.PI*2);
    menuBgCtx.fillStyle = grad;
    menuBgCtx.fill();
  }

  function drawBlackHole(body, cx, cy, t){
    // disco de acreção: elipse girando devagar com brilho quente, e um
    // núcleo escuro sólido desenhado por cima (o "horizonte de eventos")
    menuBgCtx.save();
    menuBgCtx.translate(cx, cy);
    menuBgCtx.rotate(t*0.04);
    const ringGrad = menuBgCtx.createRadialGradient(0,0, body.r*0.9, 0,0, body.r*2.3);
    ringGrad.addColorStop(0, 'rgba(255,184,79,0.5)');
    ringGrad.addColorStop(0.55, 'rgba(255,93,93,0.16)');
    ringGrad.addColorStop(1, 'rgba(255,93,93,0)');
    menuBgCtx.beginPath();
    menuBgCtx.ellipse(0, 0, body.r*2.3, body.r*0.75, 0, 0, Math.PI*2);
    menuBgCtx.fillStyle = ringGrad;
    menuBgCtx.fill();
    menuBgCtx.restore();

    menuBgCtx.beginPath();
    menuBgCtx.arc(cx, cy, body.r, 0, Math.PI*2);
    menuBgCtx.fillStyle = '#020103';
    menuBgCtx.fill();
  }

  function drawCelestialBodies(t){
    for(const body of CELESTIAL_BODIES){
      const driftX = Math.sin(t*body.driftSpeed + body.phase) * body.driftAmp;
      const driftY = Math.cos(t*body.driftSpeed*0.7 + body.phase) * body.driftAmp * 0.6;
      const cx = body.xFrac*menuBgCanvas.width + driftX;
      const cy = body.yFrac*menuBgCanvas.height + driftY;
      if(body.type === 'planet') drawPlanet(body, cx, cy);
      else if(body.type === 'blackhole') drawBlackHole(body, cx, cy, t);
    }
  }

  let menuBgClock = 0;
  function drawMenuGrid(){
    menuBgCtx.strokeStyle = '#16112a'; menuBgCtx.lineWidth = 1;
    const step = 64;
    for(let x=0;x<menuBgCanvas.width;x+=step){ menuBgCtx.beginPath(); menuBgCtx.moveTo(x,0); menuBgCtx.lineTo(x,menuBgCanvas.height); menuBgCtx.stroke(); }
    for(let y=0;y<menuBgCanvas.height;y+=step){ menuBgCtx.beginPath(); menuBgCtx.moveTo(0,y); menuBgCtx.lineTo(menuBgCanvas.width,y); menuBgCtx.stroke(); }
  }
  function menuBgLoop(){
    menuBgClock += 0.016;
    menuBgCtx.clearRect(0,0,menuBgCanvas.width,menuBgCanvas.height);
    drawMenuGrid();
    drawCelestialBodies(menuBgClock);
    for(const s of menuStars){
      const b = 0.3 + 0.5*Math.sin(menuBgClock*1.2+s.tw);
      menuBgCtx.globalAlpha = Math.max(0.1,b);
      menuBgCtx.fillStyle = '#e6edf3';
      menuBgCtx.beginPath(); menuBgCtx.arc(s.x,s.y,s.r,0,Math.PI*2); menuBgCtx.fill();
    }
    menuBgCtx.globalAlpha = 1;
    requestAnimationFrame(menuBgLoop);
  }
  menuBgLoop();

  // Botão do modal de pausa/game over: pausado, retoma; em game over, volta
  // pro mapa de setores. O fallback (else) não deveria disparar mais, já
  // que o Menu Principal cobre a entrada inicial — mas por segurança volta
  // pro menu em vez de deixar a tela presa em algum estado estranho.
  document.getElementById('start-btn').addEventListener('click', ()=>{
    if(planetPaused){ togglePlanetPause(); return; }
    if(gameOverFlag){
      document.getElementById('center-msg').classList.add('hidden');
      gameOverFlag = false;
      openLevelSelect();
    } else if(!running && document.getElementById('start-btn').textContent === 'CONTINUAR'){
      document.getElementById('center-msg').classList.add('hidden');
      running = true;
    } else {
      document.getElementById('center-msg').classList.add('hidden');
      openMainMenu();
    }
  });

  document.getElementById('next-level-btn').addEventListener('click', ()=>{
    document.getElementById('level-complete').classList.add('hidden');
    const next = Math.min(currentLevelIndex+1, LEVELS.length-1);
    requestStartLevel(next);
  });

  document.getElementById('back-to-map-btn').addEventListener('click', ()=>{
    document.getElementById('level-complete').classList.add('hidden');
    resetFade();
    openLevelSelect();
  });


  // ---------- Menu Principal ----------
  document.getElementById('menu-continuar').addEventListener('click', ()=>{
    if(progress.unlocked >= LEVELS.length){
      // já concluiu todas as fases — não há próxima fase pra abrir direto,
      // então manda pra tela de Setores (dá pra rejogar qualquer um).
      // Os créditos só aparecem se o jogador clicar no botão de Créditos.
      openLevelSelect();
      return;
    }
    document.getElementById('main-menu').classList.add('hidden');
    requestStartLevel(progress.unlocked);
  });
  document.getElementById('menu-selecionar-setor').addEventListener('click', openLevelSelect);
  document.getElementById('menu-melhorias').addEventListener('click', openUpgradesScreen);
  document.getElementById('menu-creditos').addEventListener('click', openCreditos);
  const menuPlanetTestBtn = document.getElementById('menu-planet-test'); // botão de protótipo: removido do menu
  if(menuPlanetTestBtn) menuPlanetTestBtn.remove();
  document.getElementById('planet-choice-yes').addEventListener('click', () => {
    closePlanetChoice();
    if(planetLvl.active) beginLevelDescent(); else planetTransitioning = true;
  });
  document.getElementById('planet-choice-no').addEventListener('click', () => {
    closePlanetChoice();
    if(planetLvl.active) planetLvl.phase = 'play';
  });
  document.getElementById('menu-config').addEventListener('click', openSettings);

  // ---------- Créditos ----------
  document.getElementById('creditos-back-btn').addEventListener('click', () => { gameMode = 'space'; document.getElementById('space-hud').classList.remove('hidden'); openMainMenu(); });

  // ---------- Seleção de Setor / Melhorias: botões de voltar ----------
  document.getElementById('sector-back-btn').addEventListener('click', openMainMenu);
  document.getElementById('upgrades-back-btn').addEventListener('click', openMainMenu);

  // ---------- Tela de carregamento (estilo GTA) ----------
  // Carrossel de imagens (caminhos prontos em assets/loading/, sem
  // arquivo ainda — cada <img> que falhar simplesmente sai do rodízio,
  // sem quebrar nada) + dica de lore reaproveitada das fases que já têm
  // fragmento escrito + música própria. Duração mínima só pra dar tempo
  // de ler uma dica, mesmo o jogo carregando quase instantâneo.
  function runLoadingScreen(){
    const screen = document.getElementById('loading-screen');
    const slides = Array.from(document.querySelectorAll('.loading-slide'));
    const loadedSlides = [];
    slides.forEach(img => {
      const markLoaded = () => { if(!loadedSlides.includes(img)) loadedSlides.push(img); };
      if(img.complete && img.naturalWidth > 0){
        // já estava carregada (cache do navegador) antes do listener ser
        // preso — nesse caso o evento 'load' nunca dispara, então a imagem
        // ficava fora do rodízio mesmo existindo. Pega ela direto aqui.
        markLoaded();
      } else {
        img.addEventListener('load', markLoaded);
      }
      img.addEventListener('error', () => { img.style.display = 'none'; });
    });

    // dicas: junta o lore de todas as fases que já tiverem (Vastidão,
    // Confins, Cemitério, e qualquer uma nova que ganhar lore depois —
    // não precisa mexer aqui de novo)
    const tips = LEVELS.flatMap(l => l.lore || []);
    const tipEl = document.getElementById('loading-tip-text');
    let tipIndex = Math.floor(Math.random()*Math.max(1,tips.length));
    function showTip(){
      if(!tips.length){ tipEl.textContent = 'sintonizando frequência...'; return; }
      tipEl.classList.add('fading');
      setTimeout(()=>{
        tipEl.textContent = tips[tipIndex % tips.length];
        tipIndex++;
        tipEl.classList.remove('fading');
      }, 500);
    }
    showTip();
    const tipTimer = setInterval(showTip, 5000);

    let slideIndex = -1;
    function showNextSlide(){
      const pool = loadedSlides.length ? loadedSlides : [];
      if(!pool.length) return;
      slides.forEach(s => s.classList.remove('active'));
      slideIndex = (slideIndex+1) % pool.length;
      pool[slideIndex].classList.add('active');
    }
    const slideTimer = setInterval(showNextSlide, 4000);
    showNextSlide();

    const musicEl = document.getElementById('loading-music');
    musicEl.volume = Math.max(0, Math.min(1, (settings.muted?0:settings.masterVolume/100) * (settings.musicVolume/100)));
    musicEl.play().catch(()=>{});

    const fill = document.getElementById('loading-bar-fill');
    const MIN_DURATION = 3200;
    const start = performance.now();
    function tickProgress(){
      const pct = Math.min(100, ((performance.now()-start)/MIN_DURATION)*100);
      fill.style.width = pct + '%';
      if(pct < 100){
        requestAnimationFrame(tickProgress);
      } else {
        finishLoading();
      }
    }
    requestAnimationFrame(tickProgress);

    function finishLoading(){
      clearInterval(tipTimer);
      clearInterval(slideTimer);
      musicEl.pause();
      screen.classList.add('fading');
      setTimeout(()=>{
        screen.classList.add('hidden');
        document.getElementById('main-menu').classList.remove('hidden');
        playMenuMusic();
      }, 600);
    }
  }
  runLoadingScreen();
  requestAnimationFrame(loop);
})();