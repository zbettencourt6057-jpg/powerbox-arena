import * as THREE from "https://unpkg.com/three@0.160.1/build/three.module.js";

const socket = io();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080b17);
scene.fog = new THREE.Fog(0x080b17, 40, 120);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const hemiLight = new THREE.HemisphereLight(0x80a6ff, 0x1e2030, 1.1);
scene.add(hemiLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
dirLight.position.set(20, 45, 25);
scene.add(dirLight);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100),
  new THREE.MeshStandardMaterial({ color: 0x151a2f, roughness: 0.8, metalness: 0.2 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const arenaGrid = new THREE.GridHelper(100, 40, 0x4466aa, 0x223354);
arenaGrid.position.y = 0.01;
scene.add(arenaGrid);

const playerMeshes = new Map();
const powerBoxMeshes = new Map();
let myId = null;
let worldState = { players: {}, powerBoxes: [], roundEndTime: Date.now() };

const statusEl = document.getElementById("status");
const timerEl = document.getElementById("timers");
const statsEl = document.getElementById("stats");
const powerEl = document.getElementById("power");
const leaderboardEl = document.getElementById("leaderboard");
const announcementEl = document.getElementById("announcement");

const inputState = {
  move: { forward: false, backward: false, left: false, right: false },
  rotation: { yaw: 0, pitch: 0 },
};

function createPlayerMesh(id) {
  const geometry = new THREE.CapsuleGeometry(0.9, 1.4, 4, 8);
  const material = new THREE.MeshStandardMaterial({
    color: id === myId ? 0x57f287 : 0x6da6ff,
    emissive: 0x0b1328,
    roughness: 0.45,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.position.y = 1;

  const hpBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.18, 0.1),
    new THREE.MeshBasicMaterial({ color: 0x30ff7a })
  );
  hpBar.position.set(0, 1.7, 0);
  mesh.add(hpBar);
  mesh.userData.hpBar = hpBar;

  scene.add(mesh);
  playerMeshes.set(id, mesh);
  return mesh;
}

function createPowerMesh(box) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 1.2, 1.2),
    new THREE.MeshStandardMaterial({
      color: 0xff8f4a,
      emissive: 0x6b2b00,
      metalness: 0.5,
      roughness: 0.3,
    })
  );
  mesh.position.set(box.x, 0.8, box.z);
  mesh.userData.type = box.type;
  scene.add(mesh);
  powerBoxMeshes.set(box.id, mesh);
  return mesh;
}

function updateLeaderboard(players) {
  const sorted = Object.values(players).sort((a, b) => b.kills - a.kills).slice(0, 8);
  leaderboardEl.innerHTML = `<strong>Leaderboard</strong><br>${sorted
    .map((p, i) => `${i + 1}. ${p.name} — ${p.kills} K / ${p.deaths} D`)
    .join("<br>")}`;
}

function showAnnouncement(text, ms = 2000) {
  announcementEl.textContent = text;
  announcementEl.classList.add("show");
  setTimeout(() => announcementEl.classList.remove("show"), ms);
}

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w") inputState.move.forward = true;
  if (k === "s") inputState.move.backward = true;
  if (k === "a") inputState.move.left = true;
  if (k === "d") inputState.move.right = true;
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w") inputState.move.forward = false;
  if (k === "s") inputState.move.backward = false;
  if (k === "a") inputState.move.left = false;
  if (k === "d") inputState.move.right = false;
});

renderer.domElement.addEventListener("click", () => {
  if (document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock();
    return;
  }
  socket.emit("attack");
});

window.addEventListener("mousemove", (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  inputState.rotation.yaw -= e.movementX * 0.0025;
  inputState.rotation.pitch -= e.movementY * 0.0025;
  inputState.rotation.pitch = Math.max(-1.2, Math.min(1.2, inputState.rotation.pitch));
});

socket.on("connect", () => {
  myId = socket.id;
  statusEl.textContent = `Connected as ${myId.slice(0, 6)}`;
  showAnnouncement("Click game to lock cursor", 2600);
});

socket.on("stateUpdate", (state) => {
  worldState = state;

  Object.entries(state.players).forEach(([id, player]) => {
    const mesh = playerMeshes.get(id) || createPlayerMesh(id);
    mesh.visible = !player.isDead;
    mesh.position.set(player.position.x, 1, player.position.z);
    mesh.rotation.y = player.rotation.yaw;

    if (player.isInvisible && id !== myId) mesh.material.opacity = 0.2;
    else mesh.material.opacity = 1;
    mesh.material.transparent = mesh.material.opacity < 1;

    const hpRatio = Math.max(0, player.health / 100);
    mesh.userData.hpBar.scale.x = hpRatio;
    mesh.userData.hpBar.position.x = -(1 - hpRatio) * 0.9 / 2;
    mesh.userData.hpBar.material.color.setHex(hpRatio > 0.4 ? 0x30ff7a : 0xff5959);
  });

  [...playerMeshes.keys()].forEach((id) => {
    if (!state.players[id]) {
      scene.remove(playerMeshes.get(id));
      playerMeshes.delete(id);
    }
  });

  state.powerBoxes.forEach((box) => {
    const mesh = powerBoxMeshes.get(box.id) || createPowerMesh(box);
    mesh.position.set(box.x, 0.8, box.z);
    mesh.rotation.x += 0.02;
    mesh.rotation.y += 0.03;
  });

  [...powerBoxMeshes.keys()].forEach((id) => {
    if (!state.powerBoxes.find((b) => b.id === id)) {
      scene.remove(powerBoxMeshes.get(id));
      powerBoxMeshes.delete(id);
    }
  });

  const me = state.players[myId];
  if (me) {
    statsEl.textContent = `Kills: ${me.kills} | Deaths: ${me.deaths} | HP: ${Math.ceil(me.health)}`;
    powerEl.textContent = `Power: ${me.activePower || "None"}`;
    if (me.isDead) statusEl.textContent = `Respawning in ${Math.max(0, Math.ceil((me.respawnAt - state.now) / 1000))}...`;
    else statusEl.textContent = `Connected as ${myId.slice(0, 6)}`;
  }

  const secs = Math.max(0, Math.ceil((state.roundEndTime - state.now) / 1000));
  const min = String(Math.floor(secs / 60)).padStart(2, "0");
  const sec = String(secs % 60).padStart(2, "0");
  timerEl.textContent = `Round: ${min}:${sec}`;

  updateLeaderboard(state.players);
});

socket.on("roundEnded", ({ winner }) => {
  if (winner) showAnnouncement(`${winner.name} wins the round with ${winner.kills} kills!`, 3500);
  else showAnnouncement("Round ended", 2500);
});

function animate() {
  requestAnimationFrame(animate);

  const me = worldState.players[myId];
  if (me) {
    socket.emit("playerInput", inputState);

    const headHeight = 2.5;
    const distance = 5;
    const target = new THREE.Vector3(me.position.x, headHeight, me.position.z);

    const camOffset = new THREE.Vector3(
      Math.sin(inputState.rotation.yaw) * -distance,
      2 + inputState.rotation.pitch * 2,
      Math.cos(inputState.rotation.yaw) * -distance
    );
    const desired = target.clone().add(camOffset);

    camera.position.lerp(desired, 0.18);
    camera.lookAt(target);
  }

  powerBoxMeshes.forEach((mesh) => {
    mesh.rotation.y += 0.01;
  });

  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
