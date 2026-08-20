(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini.getContext('2d');

  function resize(){
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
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
    background: null
  };

  function loadSprite(key, url){
    const img = new Image();
    img.onload = () => { ASSETS[key] = img; };
    img.onerror = () => console.warn(`Não consegui carregar a sprite "${key}" em ${url}, mantendo forma geométrica.`);
    img.src = url;
  }
  // Exemplo de uso futuro (descomente e ajuste o caminho quando tiver a arte):
  // loadSprite('player', 'src/assets/sprites/nave.png');
  // loadSprite('chaser', 'src/assets/sprites/virus_rapido.png');
  // loadSprite('orbiter', 'src/assets/sprites/drone.png');
  // loadSprite('brute', 'src/assets/sprites/firewall.png');
  window.loadSprite = loadSprite; // permite chamar pelo console do navegador pra testar rápido

  // ---------- Fases ----------
  // Cada fase tem um número fixo de ondas e um multiplicador de dificuldade.
  // Pra adicionar uma fase nova, é só acrescentar um objeto nessa lista.
  const LEVELS = [
    { name: 'Órbita Baixa',        waves: 3, difficulty: 1.0 },
    { name: 'Cinturão de Detritos', waves: 4, difficulty: 1.25 },
    { name: 'Zona Cega',            waves: 5, difficulty: 1.5 },
    { name: 'Núcleo do Nó',         waves: 6, difficulty: 1.8 },
  ];

  const SAVE_KEY = 'sinalUltimoNo_progresso';

  function loadProgress(){
    try{
      const raw = localStorage.getItem(SAVE_KEY);
      if(!raw) return { unlocked: 0 }; // só a fase 0 (primeira) desbloqueada
      const parsed = JSON.parse(raw);
      if(typeof parsed.unlocked !== 'number') return { unlocked: 0 };
      return parsed;
    } catch(err){
      console.warn('Não consegui ler o progresso salvo, começando do zero.', err);
      return { unlocked: 0 };
    }
  }

  function saveProgress(progress){
    try{
      localStorage.setItem(SAVE_KEY, JSON.stringify(progress));
    } catch(err){
      console.warn('Não consegui salvar o progresso (talvez o navegador esteja bloqueando localStorage).', err);
    }
  }

  let progress = loadProgress();
  let currentLevelIndex = 0;

  function unlockNextLevel(levelIndex){
    if(levelIndex + 1 > progress.unlocked && levelIndex + 1 < LEVELS.length){
      progress.unlocked = levelIndex + 1;
    } else if(levelIndex + 1 >= LEVELS.length){
      progress.unlocked = Math.max(progress.unlocked, LEVELS.length - 1);
    }
    saveProgress(progress);
  }

  function renderLevelSelect(){
    const list = document.getElementById('level-list');
    list.innerHTML = '';
    LEVELS.forEach((level, i) => {
      const unlocked = i <= progress.unlocked;
      const btn = document.createElement('button');
      btn.className = 'level-btn';
      btn.disabled = !unlocked;
      btn.innerHTML = `
        <span class="level-name">${unlocked ? level.name : '🔒 bloqueado'}</span>
        <span class="level-meta">${unlocked ? `SETOR ${i+1} · ${level.waves} ondas` : ''}</span>
      `;
      if(unlocked){
        btn.addEventListener('click', () => {
          document.getElementById('level-select').classList.add('hidden');
          startLevel(i);
        });
      }
      list.appendChild(btn);
    });
  }

  function resetProgress(){
    progress = { unlocked: 0 };
    saveProgress(progress);
    renderLevelSelect();
  }

  // ---------- Mundo ----------
  const WORLD = { w: 2200, h: 2200 };
  const camera = { x: 0, y: 0 };

  // ---------- Campo de estrelas (fundo) ----------
  const STAR_COUNT = 180;
  const stars = [];
  for(let i=0;i<STAR_COUNT;i++){
    stars.push({
      x: Math.random()*WORLD.w,
      y: Math.random()*WORLD.h,
      r: Math.random()*1.6 + 0.4,
      tw: Math.random()*Math.PI*2 // fase do "piscar"
    });
  }

  const player = {
    x: WORLD.w/2, y: WORLD.h/2, r: 14,
    speed: 260, hp: 5, maxHp: 5,
    invuln: 0,
    shootCooldown: 0
  };

  let bullets = [];
  let enemies = [];
  let particles = [];
  let score = 0;
  let wave = 1;
  let running = false;
  let gameOverFlag = false;

  // ---------- Teclado (movimento) ----------
  const keys = {};
  window.addEventListener('keydown', e=>{
    keys[e.key.toLowerCase()] = true;
    if(e.key === 'Escape') togglePause();
    if([' ','w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(e.key.toLowerCase())){
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', e=> keys[e.key.toLowerCase()] = false);

  function inputVector(){
    let dx = (keys['d']||keys['arrowright']?1:0) - (keys['a']||keys['arrowleft']?1:0);
    let dy = (keys['s']||keys['arrowdown']?1:0) - (keys['w']||keys['arrowup']?1:0);
    const len = Math.hypot(dx,dy);
    if(len>0){ dx/=len; dy/=len; }
    return {dx, dy};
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
  window.addEventListener('mousedown', ()=> mouse.held = true);
  window.addEventListener('mouseup', ()=> mouse.held = false);
  window.addEventListener('mouseleave', ()=> crosshair.style.display = 'none');

  // ---------- Pausa ----------
  function togglePause(){
    if(!running && !gameOverFlag) return; // ainda na tela inicial
    if(gameOverFlag) return;
    running = !running;
    const msg = document.getElementById('center-msg');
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
  function spawnEnemy(type){
    const angle = Math.random() * Math.PI * 2;
    const dist = 700 + Math.random()*300;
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
    } else {
      return {...base, r:20, hp:6, speed: (45 + wave*2) * diff, color: getComputedStyle(document.documentElement).getPropertyValue('--enemy-brute').trim()};
    }
  }

  function startWave(){
    const count = Math.round((3 + wave*2) * LEVELS[currentLevelIndex].difficulty);
    for(let i=0;i<count;i++){
      const roll = Math.random();
      let type = 'chaser';
      if(wave >= 2 && roll > 0.7) type = 'orbiter';
      if(wave >= 3 && roll > 0.9) type = 'brute';
      enemies.push(spawnEnemy(type));
    }
    document.getElementById('wave-num').textContent = wave;
  }

  // ---------- Tiro (mira do mouse, dispara sozinho) ----------
  function shoot(){
    const worldMouseX = mouse.x + camera.x;
    const worldMouseY = mouse.y + camera.y;
    const ang = Math.atan2(worldMouseY-player.y, worldMouseX-player.x);
    bullets.push({
      x: player.x, y: player.y,
      vx: Math.cos(ang)*420, vy: Math.sin(ang)*420,
      life: 1.2
    });
  }

  // ---------- Colisão / dano ----------
  function damagePlayer(amount){
    if(player.invuln > 0) return;
    player.hp -= amount;
    player.invuln = 1.0;
    spawnParticles(player.x, player.y, '#ff5d5d', 10);
    if(player.hp <= 0){
      player.hp = 0;
      endGame();
    }
  }

  function spawnParticles(x,y,color,n){
    for(let i=0;i<n;i++){
      const a = Math.random()*Math.PI*2;
      const s = 60 + Math.random()*120;
      particles.push({x,y, vx:Math.cos(a)*s, vy:Math.sin(a)*s, life: 0.4+Math.random()*0.3, color});
    }
  }

  // ---------- Update ----------
  let lastTime = performance.now();
  function update(dt){
    if(!running) return;

    // movimento jogador
    const {dx, dy} = inputVector();
    player.x += dx * player.speed * dt;
    player.y += dy * player.speed * dt;
    player.x = Math.max(player.r, Math.min(WORLD.w-player.r, player.x));
    player.y = Math.max(player.r, Math.min(WORLD.h-player.r, player.y));
    if(player.invuln > 0) player.invuln -= dt;

    // tiro automático
    player.shootCooldown -= dt;
    if(player.shootCooldown <= 0 && enemies.length>0){
      shoot();
      player.shootCooldown = 0.32;
    }

    // balas
    for(const b of bullets){
      b.x += b.vx*dt; b.y += b.vy*dt; b.life -= dt;
    }
    bullets = bullets.filter(b=>b.life>0);

    // inimigos
    for(const e of enemies){
      if(e.hitFlash>0) e.hitFlash -= dt;
      const angToPlayer = Math.atan2(player.y-e.y, player.x-e.x);
      if(e.type === 'chaser' || e.type === 'brute'){
        e.x += Math.cos(angToPlayer)*e.speed*dt;
        e.y += Math.sin(angToPlayer)*e.speed*dt;
      } else if(e.type === 'orbiter'){
        e.angleOffset += dt*0.6;
        const orbitDist = 160;
        const targetX = player.x + Math.cos(e.angleOffset)*orbitDist;
        const targetY = player.y + Math.sin(e.angleOffset)*orbitDist;
        e.x += (targetX-e.x)*Math.min(1, dt*2);
        e.y += (targetY-e.y)*Math.min(1, dt*2);
        e.shootCd -= dt;
        if(e.shootCd <= 0){
          e.shootCd = 1.8;
          const a = Math.atan2(player.y-e.y, player.x-e.x);
          bullets.push({x:e.x, y:e.y, vx:Math.cos(a)*220, vy:Math.sin(a)*220, life:2.2, enemyBullet:true});
        }
      }

      // colisão com jogador
      const dPlayer = Math.hypot(e.x-player.x, e.y-player.y);
      if(dPlayer < e.r + player.r){
        damagePlayer(e.type==='brute' ? 2 : 1);
      }
    }

    // colisão bala x inimigo
    for(const b of bullets){
      if(b.enemyBullet){
        const d = Math.hypot(b.x-player.x, b.y-player.y);
        if(d < player.r + 4){
          damagePlayer(1);
          b.life = 0;
        }
        continue;
      }
      for(const e of enemies){
        const d = Math.hypot(b.x-e.x, b.y-e.y);
        if(d < e.r + 4){
          e.hp -= 1;
          e.hitFlash = 0.15;
          b.life = 0;
          spawnParticles(b.x,b.y, e.color, 4);
          break;
        }
      }
    }
    bullets = bullets.filter(b=>b.life>0);

    // mortes
    const before = enemies.length;
    enemies = enemies.filter(e=>{
      if(e.hp <= 0){
        score += e.type==='brute'?30: e.type==='orbiter'?20:10;
        spawnParticles(e.x,e.y, e.color, 14);
        return false;
      }
      return true;
    });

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
    const heartsEl = document.getElementById('hearts');
    heartsEl.innerHTML = '';
    for(let i=0;i<player.maxHp;i++){
      const h = document.createElement('div');
      h.className = 'heart' + (i < player.hp ? '' : ' off');
      heartsEl.appendChild(h);
    }
  }

  // Quando os inimigos da onda atual acabam: ou começa a próxima onda,
  // ou, se era a última onda da fase, marca a fase como concluída.
  let waveClearHandled = true;
  function checkWaveClear(){
    if(!running) return;
    if(enemies.length === 0 && waveClearHandled){
      waveClearHandled = false;
      setTimeout(()=>{
        if(!running) return;
        const totalWaves = LEVELS[currentLevelIndex].waves;
        if(wave >= totalWaves){
          completeLevel();
        } else {
          wave++;
          startWave();
          waveClearHandled = true;
        }
      }, 900);
    }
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

  function drawPlayer(){
    const worldMouseX = mouse.x + camera.x;
    const worldMouseY = mouse.y + camera.y;
    const aimAngle = Math.atan2(worldMouseY-player.y, worldMouseX-player.x);

    ctx.save();
    ctx.translate(player.x-camera.x, player.y-camera.y);
    ctx.rotate(aimAngle + Math.PI/2); // nave aponta "pra cima" por padrão, então corrige o offset
    if(player.invuln > 0 && Math.floor(player.invuln*20)%2===0){
      ctx.globalAlpha = 0.3;
    }

    if(ASSETS.player){
      const size = player.r*2.6;
      ctx.drawImage(ASSETS.player, -size/2, -size/2, size, size);
    } else {
      // placeholder: nave em formato de triângulo (troque por sprite quando tiver a arte)
      const r = player.r;
      ctx.beginPath();
      ctx.moveTo(0, -r*1.3);
      ctx.lineTo(r*0.9, r*0.9);
      ctx.lineTo(0, r*0.4);
      ctx.lineTo(-r*0.9, r*0.9);
      ctx.closePath();
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--player').trim();
      ctx.fill();
      ctx.strokeStyle = '#090714';
      ctx.lineWidth = 2;
      ctx.stroke();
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

  function drawEnemies(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const e of enemies){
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
      else drawSquare(e.x, e.y, e.r, color);
    }
    ctx.restore();
  }

  function drawBullets(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for(const b of bullets){
      ctx.fillStyle = b.enemyBullet ? '#ffb84f' : '#e6edf3';
      ctx.beginPath();
      ctx.arc(b.x,b.y,4,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles(){
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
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

  function render(dt){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawStars(dt);
    drawGrid();
    drawParticles();
    drawEnemies();
    drawPlayer();
    drawBullets();
    drawMinimap();
  }

  function loop(now){
    const dt = Math.min(0.05, (now-lastTime)/1000);
    lastTime = now;
    update(dt);
    checkWaveClear();
    render(dt);
    requestAnimationFrame(loop);
  }

  // ---------- Início / fim de jogo / fases ----------
  function startLevel(levelIndex){
    currentLevelIndex = levelIndex;
    const level = LEVELS[levelIndex];

    player.x = WORLD.w/2; player.y = WORLD.h/2;
    player.hp = player.maxHp; player.invuln = 0;
    bullets = []; enemies = []; particles = [];
    score = 0; wave = 1;
    gameOverFlag = false;

    document.getElementById('level-name-label').textContent = `SETOR ${levelIndex+1} — ${level.name}`;
    document.getElementById('wave-total').textContent = level.waves;

    startWave();
    waveClearHandled = true;
    running = true;
  }

  function completeLevel(){
    running = false;
    unlockNextLevel(currentLevelIndex);

    const isLast = currentLevelIndex >= LEVELS.length - 1;
    const msg = document.getElementById('level-complete');
    document.getElementById('level-complete-score').textContent = `pontos: ${score}`;
    document.getElementById('level-complete-sub').textContent = isLast
      ? 'você limpou todos os setores disponíveis até agora!'
      : `próximo setor desbloqueado: ${LEVELS[currentLevelIndex+1].name}`;

    const nextBtn = document.getElementById('next-level-btn');
    nextBtn.style.display = isLast ? 'none' : 'block';

    msg.classList.remove('hidden');
  }

  function endGame(){
    running = false;
    gameOverFlag = true;
    const msg = document.getElementById('center-msg');
    msg.querySelector('h1').textContent = 'SINAL PERDIDO';
    msg.querySelector('p:nth-of-type(1)').textContent = `pontuação final: ${score}`;
    msg.querySelector('p:nth-of-type(2)').textContent = `o satélite resistiu até a onda ${wave} do setor ${currentLevelIndex+1}`;
    document.getElementById('start-btn').textContent = 'VOLTAR AO MAPA';
    msg.classList.remove('hidden');
  }

  function openLevelSelect(){
    document.getElementById('center-msg').classList.add('hidden');
    document.getElementById('level-complete').classList.add('hidden');
    renderLevelSelect();
    document.getElementById('level-select').classList.remove('hidden');
  }

  // Botão principal: na intro abre o mapa de setores; pausado, retoma;
  // em game over, volta pro mapa de setores.
  document.getElementById('start-btn').addEventListener('click', ()=>{
    if(gameOverFlag){
      document.getElementById('center-msg').classList.add('hidden');
      gameOverFlag = false;
      openLevelSelect();
    } else if(!running && document.getElementById('start-btn').textContent === 'CONTINUAR'){
      document.getElementById('center-msg').classList.add('hidden');
      running = true;
    } else {
      document.getElementById('center-msg').classList.add('hidden');
      openLevelSelect();
    }
  });

  document.getElementById('next-level-btn').addEventListener('click', ()=>{
    document.getElementById('level-complete').classList.add('hidden');
    const next = Math.min(currentLevelIndex+1, LEVELS.length-1);
    startLevel(next);
  });

  document.getElementById('back-to-map-btn').addEventListener('click', ()=>{
    document.getElementById('level-complete').classList.add('hidden');
    openLevelSelect();
  });

  document.getElementById('reset-progress-btn').addEventListener('click', ()=>{
    if(confirm('Isso apaga todo o progresso salvo de setores desbloqueados. Confirmar?')){
      resetProgress();
    }
  });

  requestAnimationFrame(loop);
})();
