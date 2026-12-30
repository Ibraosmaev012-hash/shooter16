// ===== БАЗА =====
const canvas = document.createElement('canvas');
document.body.appendChild(canvas);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0a12);
scene.fog = new THREE.Fog(0x0a0a12, 18, 55);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 1.7, 8);

// ===== СВЕТ =====
const ambient = new THREE.AmbientLight(0x404060, 0.9);
scene.add(ambient);

const dir = new THREE.DirectionalLight(0xffffff, 0.8);
dir.position.set(10, 20, 10);
scene.add(dir);

// ===== ПОЛ =====
const floorMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2a, roughness: 0.95 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// сетка на полу
const grid = new THREE.GridHelper(60, 30, 0x2a2a44, 0x222238);
scene.add(grid);

// ===== СТЕНЫ =====
const wallMat = new THREE.MeshStandardMaterial({ color: 0x22223a, roughness: 0.85 });
function addWall(x, z, w, d, h = 3) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  wall.position.set(x, h / 2, z);
  scene.add(wall);
  return wall;
}

// периметр 60x60
addWall(0, -30, 60, 1);
addWall(0,  30, 60, 1);
addWall(-30, 0, 1, 60);
addWall( 30, 0, 1, 60);

// укрытия
addWall(-6, -6, 2, 2);
addWall( 6, -6, 2, 2);
addWall(-6,  6, 2, 2);
addWall( 6,  6, 2, 2);
addWall( 0, -12, 4, 1.5);
addWall( 0,  12, 4, 1.5);
addWall(-12,  0, 1.5, 4);
addWall( 12,  0, 1.5, 4);

// ===== HUD =====
const hpEl = document.getElementById('hp');
const scoreEl = document.getElementById('score');
const ammoEl = document.getElementById('ammo');
const waveEl = document.getElementById('wave');
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('start-btn');
const fireBtn = document.getElementById('fire-btn');
const reloadBtn = document.getElementById('reload-btn');
const joyLeft = document.getElementById('joystick-left');
const knobLeft = document.getElementById('joy-knob-left');

// ===== СОСТОЯНИЕ ИГРЫ =====
const state = {
  running: false,
  hp: 100,
  score: 0,
  wave: 1,
  ammo: 30,
  maxAmmo: 30,
  reloading: false,
  reloadT: 0,
  spawnT: 0,
  spawnInterval: 2.0,
  time: 0,
};

// ===== ИГРОК =====
const player = {
  x: 0, z: 8,
  yaw: Math.PI, // смотрит в -Z
  pitch: 0,
  speed: 6,
  radius: 0.5,
  height: 1.7,
};

// ===== БОТЫ =====
const bots = [];
const botMat = new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0x551111 });
const botGeo = new THREE.BoxGeometry(0.8, 1.8, 0.8);

function spawnBot() {
  const angle = Math.random() * Math.PI * 2;
  const dist = 18 + Math.random() * 8;
  const bx = Math.cos(angle) * dist;
  const bz = Math.sin(angle) * dist;

  const mesh = new THREE.Mesh(botGeo, botMat);
  mesh.position.set(bx, 0.9, bz);
  scene.add(mesh);

  bots.push({
    mesh,
    x: bx, z: bz,
    hp: 30,
    speed: 2.2 + state.wave * 0.25,
    shootT: 1 + Math.random() * 2,
    alive: true,
  });
}

// пуля-трассер
const tracers = [];
function addTracer(from, to, color = 0xffd34d) {
  const mat = new THREE.LineBasicMaterial({ color });
  const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  tracers.push({ line, life: 0.08 });
}

// ===== ВЫСТРЕЛ ИГРОКА =====
function shoot() {
  if (!state.running || state.reloading || state.ammo <= 0) return;
  state.ammo--;
  ammoEl.textContent = `${state.ammo} / ${state.maxAmmo}`;

  const origin = new THREE.Vector3(player.x, player.height, player.z);
  const dirVec = new THREE.Vector3(
    -Math.sin(player.yaw) * Math.cos(player.pitch),
    Math.sin(player.pitch),
    -Math.cos(player.yaw) * Math.cos(player.pitch)
  );
  const end = origin.clone().add(dirVec.clone().multiplyScalar(40));

  addTracer(origin, end);

  // проверка попадания по ботам
  for (const b of bots) {
    if (!b.alive) continue;
    const bPos = new THREE.Vector3(b.x, 0.9, b.z);
    const toBot = bPos.clone().sub(origin);
    const proj = toBot.dot(dirVec);
    if (proj < 0) continue;
    const closest = origin.clone().add(dirVec.clone().multiplyScalar(proj));
    const dist = closest.distanceTo(bPos);
    if (dist < 0.9 && proj < 40) {
      b.hp -= 15;
      if (b.hp <= 0) {
        b.alive = false;
        scene.remove(b.mesh);
        state.score += 10;
        scoreEl.textContent = state.score;
      }
      break;
    }
  }

  if (state.ammo === 0) startReload();
}

function startReload() {
  if (state.reloading) return;
  state.reloading = true;
  state.reloadT = 1.4;
  ammoEl.textContent = '...';
}

// ===== УПРАВЛЕНИЕ =====
// левый джойстик
let joyActive = false;
let joyId = null;
let joyVec = { x: 0, y: 0 };

joyLeft.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const t = e.changedTouches[0];
  joyActive = true;
  joyId = t.identifier;
  updateJoy(t);
}, { passive: false });

joyLeft.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) updateJoy(t);
  }
}, { passive: false });

joyLeft.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyActive = false;
      joyId = null;
      joyVec.x = 0; joyVec.y = 0;
      knobLeft.style.left = '50%';
      knobLeft.style.top = '50%';
    }
  }
});

function updateJoy(t) {
  const rect = joyLeft.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = t.clientX - cx;
  let dy = t.clientY - cy;
  const max = rect.width / 2 - 10;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  joyVec.x = dx / max;
  joyVec.y = dy / max;
  knobLeft.style.left = (50 + joyVec.x * 40) + '%';
  knobLeft.style.top  = (50 + joyVec.y * 40) + '%';
}

// правый свайп — поворот камеры
let lookId = null;
let lastLook = { x: 0, y: 0 };

canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) {
    // правая половина экрана, не кнопки
    if (t.clientX > window.innerWidth / 2 && t.target === canvas) {
      lookId = t.identifier;
      lastLook.x = t.clientX;
      lastLook.y = t.clientY;
    }
  }
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) {
      const dx = t.clientX - lastLook.x;
      const dy = t.clientY - lastLook.y;
      lastLook.x = t.clientX;
      lastLook.y = t.clientY;
      player.yaw -= dx * 0.004;
      player.pitch -= dy * 0.004;
      player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch));
    }
  }
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) lookId = null;
  }
});

// кнопки
fireBtn.addEventListener('touchstart', (e) => { e.preventDefault(); shoot(); }, { passive: false });
fireBtn.addEventListener('click', shoot);

reloadBtn.addEventListener('touchstart', (e) => { e.preventDefault(); startReload(); }, { passive: false });
reloadBtn.addEventListener('click', startReload);

// старт
startBtn.addEventListener('click', startGame);

function startGame() {
  state.running = true;
  state.hp = 100;
  state.score = 0;
  state.wave = 1;
  state.ammo = state.maxAmmo;
  state.reloading = false;
  state.reloadT = 0;
  state.spawnT = 0;
  state.spawnInterval = 2.0;
  state.time = 0;

  hpEl.textContent = '100 HP';
  scoreEl.textContent = '0';
  ammoEl.textContent = `${state.maxAmmo} / ${state.maxAmmo}`;
  waveEl.textContent = 'Волна 1';

  player.x = 0; player.z = 8;
  player.yaw = Math.PI;
  player.pitch = 0;

  // очистить ботов
  for (const b of bots) scene.remove(b.mesh);
  bots.length = 0;

  overlay.classList.add('hidden');
}

// ===== ЦИКЛ =====
let last = performance.now();

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  if (state.running) {
    state.time += dt;

    // волны
    const newWave = 1 + Math.floor(state.time / 20);
    if (newWave !== state.wave) {
      state.wave = newWave;
      waveEl.textContent = `Волна ${state.wave}`;
      state.spawnInterval = Math.max(0.8, 2.0 - state.wave * 0.12);
    }

    // спавн
    state.spawnT -= dt;
    if (state.spawnT <= 0 && bots.length < 8) {
      spawnBot();
      state.spawnT = state.spawnInterval * (0.7 + Math.random() * 0.6);
    }

    // движение игрока
    const forward = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const right   = new THREE.Vector3( Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    const move = new THREE.Vector3();
    move.addScaledVector(forward, -joyVec.y);
    move.addScaledVector(right, joyVec.x);
    if (move.length() > 1) move.normalize();
    player.x += move.x * player.speed * dt;
    player.z += move.z * player.speed * dt;

    // границы арены (простое ограничение)
    player.x = Math.max(-28, Math.min(28, player.x));
    player.z = Math.max(-28, Math.min(28, player.z));

    // камера
    camera.position.set(player.x, player.height, player.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;

    // боты
    for (const b of bots) {
      if (!b.alive) continue;

      const dx = player.x - b.x;
      const dz = player.z - b.z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;

      if (dist > 2.2) {
        b.x += nx * b.speed * dt;
        b.z += nz * b.speed * dt;
      }

      b.mesh.position.set(b.x, 0.9, b.z);
      b.mesh.lookAt(player.x, 0.9, player.z);

      // стрельба бота
      b.shootT -= dt;
      if (b.shootT <= 0 && dist < 22) {
        b.shootT = 1.2 + Math.random() * 1.2;
        const from = new THREE.Vector3(b.x, 1.4, b.z);
        const to = new THREE.Vector3(player.x, player.height, player.z);
        addTracer(from, to, 0xff5555);

        // шанс попадания
        if (Math.random() < 0.45) {
          state.hp -= 8;
          if (state.hp <= 0) {
            state.hp = 0;
            hpEl.textContent = '0 HP';
            endGame();
            break;
          }
          hpEl.textContent = `${state.hp} HP`;
        }
      }
    }

    // перезарядка
    if (state.reloading) {
      state.reloadT -= dt;
      if (state.reloadT <= 0) {
        state.reloading = false;
        state.ammo = state.maxAmmo;
        ammoEl.textContent = `${state.ammo} / ${state.maxAmmo}`;
      }
    }

    // авто-перезарядка при 0
    if (state.ammo === 0 && !state.reloading) startReload();
  }

  // трассеры
  for (let i = tracers.length - 1; i >= 0; i--) {
    tracers[i].life -= dt;
    if (tracers[i].life <= 0) {
      scene.remove(tracers[i].line);
      tracers[i].line.geometry.dispose();
      tracers[i].line.material.dispose();
      tracers.splice(i, 1);
    }
  }

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

function endGame() {
  state.running = false;
  overlay.querySelector('h1').textContent = 'Игра окончена';
  overlay.querySelector('p').textContent = `Счёт: ${state.score}`;
  startBtn.textContent = 'ЕЩЁ РАЗ';
  overlay.classList.remove('hidden');
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

requestAnimationFrame(loop);
