const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const ROUND_TIME_MS = 5 * 60 * 1000;
const RESPAWN_TIME_MS = 3000;
const TICK_RATE_MS = 1000 / 20;
const PLAYER_SPEED = 10;
const ATTACK_RANGE = 4;
const ATTACK_DAMAGE = 35;
const ATTACK_COOLDOWN_MS = 450;
const MAX_HEALTH = 100;
const ARENA_LIMIT = 45;
const POWER_BOX_SPAWN_INTERVAL_MS = 7000;
const MAX_POWER_BOXES = 10;
const POWER_DURATION_MS = 10000;

const POWER_TYPES = [
  "Rocket Blast",
  "Lightning Strike",
  "Speed Boost",
  "Shield",
  "Invisibility",
  "Teleport",
  "Gravity Slam",
  "Freeze Blast",
  "Fireball",
  "Health Boost",
  "Double Damage",
  "Shockwave",
  "Laser Beam",
  "Poison Cloud",
  "Rapid Fire",
  "Trap Mine",
];

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname)));

const gameState = {
  roundEndTime: Date.now() + ROUND_TIME_MS,
  players: {},
  powerBoxes: [],
};

function randomInArena() {
  return (Math.random() * 2 - 1) * (ARENA_LIMIT - 3);
}

function randomPosition() {
  return { x: randomInArena(), y: 1, z: randomInArena() };
}

function randomPowerType() {
  return POWER_TYPES[Math.floor(Math.random() * POWER_TYPES.length)];
}

function spawnPowerBox() {
  if (gameState.powerBoxes.length >= MAX_POWER_BOXES) return;
  gameState.powerBoxes.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ...randomPosition(),
    type: randomPowerType(),
  });
}

function resetRound() {
  gameState.roundEndTime = Date.now() + ROUND_TIME_MS;
  gameState.powerBoxes = [];

  Object.values(gameState.players).forEach((player) => {
    player.kills = 0;
    player.deaths = 0;
    player.health = MAX_HEALTH;
    player.activePower = null;
    player.powerExpiresAt = 0;
    player.damageMultiplier = 1;
    player.speedMultiplier = 1;
    player.isInvisible = false;
    player.hasShield = false;
    player.isDead = false;
    player.respawnAt = 0;
    player.position = randomPosition();
  });
}

function alivePlayers() {
  return Object.values(gameState.players).filter((p) => !p.isDead);
}

function clampPosition(position) {
  position.x = Math.max(-ARENA_LIMIT, Math.min(ARENA_LIMIT, position.x));
  position.z = Math.max(-ARENA_LIMIT, Math.min(ARENA_LIMIT, position.z));
}

function applyPower(player, type) {
  player.activePower = type;
  player.powerExpiresAt = Date.now() + POWER_DURATION_MS;
  player.damageMultiplier = 1;
  player.speedMultiplier = 1;
  player.isInvisible = false;
  player.hasShield = false;

  switch (type) {
    case "Speed Boost":
      player.speedMultiplier = 1.7;
      break;
    case "Shield":
      player.hasShield = true;
      break;
    case "Invisibility":
      player.isInvisible = true;
      break;
    case "Health Boost":
      player.health = Math.min(MAX_HEALTH, player.health + 50);
      break;
    case "Double Damage":
      player.damageMultiplier = 2;
      break;
    case "Rapid Fire":
      player.damageMultiplier = 0.8;
      break;
    default:
      break;
  }
}

function clearExpiredPower(player) {
  if (player.powerExpiresAt && Date.now() >= player.powerExpiresAt) {
    player.activePower = null;
    player.powerExpiresAt = 0;
    player.damageMultiplier = 1;
    player.speedMultiplier = 1;
    player.isInvisible = false;
    player.hasShield = false;
  }
}

function respawnPlayer(player) {
  player.isDead = false;
  player.health = MAX_HEALTH;
  player.position = randomPosition();
  player.activePower = null;
  player.powerExpiresAt = 0;
  player.damageMultiplier = 1;
  player.speedMultiplier = 1;
  player.isInvisible = false;
  player.hasShield = false;
}

function performAttack(attacker) {
  const now = Date.now();
  if (attacker.isDead || now - attacker.lastAttackAt < attacker.attackCooldownMs) return;
  attacker.lastAttackAt = now;

  const baseDamage = ATTACK_DAMAGE * attacker.damageMultiplier;
  Object.values(gameState.players).forEach((target) => {
    if (target.id === attacker.id || target.isDead) return;

    const dx = target.position.x - attacker.position.x;
    const dz = target.position.z - attacker.position.z;
    const distance = Math.hypot(dx, dz);

    if (distance <= ATTACK_RANGE) {
      let damage = baseDamage;
      if (target.hasShield) damage *= 0.5;
      target.health -= damage;

      if (target.health <= 0) {
        target.health = 0;
        target.isDead = true;
        target.respawnAt = now + RESPAWN_TIME_MS;
        target.deaths += 1;
        attacker.kills += 1;
      }
    }
  });
}

io.on("connection", (socket) => {
  const newPlayer = {
    id: socket.id,
    name: `Player-${socket.id.slice(0, 4)}`,
    position: randomPosition(),
    rotation: { yaw: 0, pitch: 0 },
    move: { forward: false, backward: false, left: false, right: false },
    health: MAX_HEALTH,
    kills: 0,
    deaths: 0,
    isDead: false,
    respawnAt: 0,
    lastAttackAt: 0,
    attackCooldownMs: ATTACK_COOLDOWN_MS,
    activePower: null,
    powerExpiresAt: 0,
    speedMultiplier: 1,
    damageMultiplier: 1,
    isInvisible: false,
    hasShield: false,
  };

  gameState.players[socket.id] = newPlayer;

  socket.on("playerInput", (input) => {
    const player = gameState.players[socket.id];
    if (!player) return;
    player.move = input.move || player.move;
    if (input.rotation) {
      player.rotation.yaw = Number(input.rotation.yaw) || 0;
      player.rotation.pitch = Number(input.rotation.pitch) || 0;
    }
  });

  socket.on("attack", () => {
    const player = gameState.players[socket.id];
    if (!player) return;
    performAttack(player);
  });

  socket.on("disconnect", () => {
    delete gameState.players[socket.id];
  });
});

setInterval(() => {
  const now = Date.now();

  if (now >= gameState.roundEndTime) {
    const leaderboard = Object.values(gameState.players)
      .map((p) => ({ id: p.id, name: p.name, kills: p.kills }))
      .sort((a, b) => b.kills - a.kills);

    io.emit("roundEnded", {
      leaderboard,
      winner: leaderboard[0] || null,
    });

    resetRound();
  }

  if (Math.random() < 0.15) spawnPowerBox();

  Object.values(gameState.players).forEach((player) => {
    if (player.isDead && now >= player.respawnAt) {
      respawnPlayer(player);
    }

    if (!player.isDead) {
      clearExpiredPower(player);

      const speed = PLAYER_SPEED * player.speedMultiplier * (TICK_RATE_MS / 1000);
      const yaw = player.rotation.yaw;
      let vx = 0;
      let vz = 0;

      const forwardX = Math.sin(yaw);
      const forwardZ = Math.cos(yaw);
      const rightX = Math.sin(yaw + Math.PI / 2);
      const rightZ = Math.cos(yaw + Math.PI / 2);

      if (player.move.forward) {
        vx += forwardX;
        vz += forwardZ;
      }
      if (player.move.backward) {
        vx -= forwardX;
        vz -= forwardZ;
      }
      if (player.move.left) {
        vx -= rightX;
        vz -= rightZ;
      }
      if (player.move.right) {
        vx += rightX;
        vz += rightZ;
      }

      const mag = Math.hypot(vx, vz) || 1;
      player.position.x += (vx / mag) * speed;
      player.position.z += (vz / mag) * speed;
      clampPosition(player.position);

      gameState.powerBoxes = gameState.powerBoxes.filter((box) => {
        const distance = Math.hypot(box.x - player.position.x, box.z - player.position.z);
        if (distance <= 2) {
          applyPower(player, box.type);
          return false;
        }
        return true;
      });
    }
  });

  io.emit("stateUpdate", {
    now,
    roundEndTime: gameState.roundEndTime,
    players: gameState.players,
    powerBoxes: gameState.powerBoxes,
  });
}, TICK_RATE_MS);

setInterval(spawnPowerBox, POWER_BOX_SPAWN_INTERVAL_MS);

server.listen(PORT, () => {
  console.log(`PowerBox Arena server running on http://localhost:${PORT}`);
});
