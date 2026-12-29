(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("scoreValue");
  const levelEl = document.getElementById("levelValue");
  const daylightEl = document.getElementById("daylightValue");
  const collectorStatusEl = document.getElementById("collectorStatus");
  const comboEl = document.getElementById("comboValue");
  const timeEl = document.getElementById("timeValue");
  const quotaEl = document.getElementById("quotaValue");
  const batteryAFill = document.getElementById("batteryAFill");
  const batteryAVal = document.getElementById("batteryAVal");
  const batteryBFill = document.getElementById("batteryBFill");
  const batteryBVal = document.getElementById("batteryBVal");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayDesc = document.getElementById("overlayDesc");
  const finalStats = document.getElementById("finalStats");
  const finalScoreEl = document.getElementById("finalScore");
  const finalEruptionsEl = document.getElementById("finalEruptions");
  const startBtn = document.getElementById("startBtn");
  const restartBtn = document.getElementById("restartBtn");
  const soundToggle = document.getElementById("soundToggle");

  const ROUND_SECONDS = 90;
  const REQUIRED_ILLUMINATION_SECONDS = 25;
  const MIRROR_LENGTH = 110;
  const BEAM_MAX_DIST = 2200;

  let width = 0;
  let height = 0;
  let dpr = 1;

  let audioCtx = null;
  let soundEnabled = true;

  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    rotLeft: false,
    rotRight: false,
    dash: false,
  };

  const pointer = {
    x: 0,
    y: 0,
    active: false,
  };

  const state = {
    running: false,
    paused: false,
    level: 1,
    score: 0,
    combo: 1,
    comboTimer: 0,
    timeLeft: ROUND_SECONDS,
    illuminationTime: 0,
    levelIllumTime: 0,
    levelEruptions: 0,
    levelCollectorCharges: 0,
    batteryA: 50,
    batteryB: 50,
    eruptions: 0,
    sunAngle: 0,
    heliostat: {
      x: 0,
      y: 0,
      angle: -Math.PI / 4,
      targetAngle: -Math.PI / 4,
    },
    wingman: {
      x: 0,
      y: 0,
      angle: -Math.PI / 4,
    },
    geysers: [],
    collectorTracks: [],
    collectors: [],
    clouds: [],
    particles: [],
    floatingTexts: [],
    lastTime: 0,
  };

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playEruptionSound(combo) {
    const ac = ensureAudio();
    if (!ac) return;

    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();

    osc.type = "triangle";
    const baseFreq = 220 + Math.min(combo, 6) * 55;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, now + 0.28);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    state.heliostat.y = height - 62;
    if (state.heliostat.x === 0) {
      state.heliostat.x = width * 0.5;
    } else {
      state.heliostat.x = Math.max(90, Math.min(width - 90, state.heliostat.x));
    }

    layoutGeysers();
    layoutCollectorTracks();
  }

  function layoutCollectorTracks() {
    state.collectorTracks = [
      {
        x1: width * 0.14,
        y1: height * 0.48,
        x2: width * 0.46,
        y2: height * 0.36,
      },
      {
        x1: width * 0.54,
        y1: height * 0.36,
        x2: width * 0.86,
        y2: height * 0.48,
      },
      {
        x1: width * 0.28,
        y1: height * 0.25,
        x2: width * 0.72,
        y2: height * 0.25,
      },
      {
        x1: width * 0.12,
        y1: height * 0.30,
        x2: width * 0.36,
        y2: height * 0.20,
      },
      {
        x1: width * 0.64,
        y1: height * 0.20,
        x2: width * 0.88,
        y2: height * 0.30,
      },
    ];

    if (state.collectors.length === 0) {
      state.collectors = state.collectorTracks.map((track, idx) => ({
        trackIndex: idx,
        t: idx === 0 ? 0.25 : 0.75,
        dir: idx === 0 ? 1 : -1,
        speed: 0.22 + idx * 0.04,
        x: 0,
        y: 0,
        radius: 20,
        charge: 0,
        illuminated: false,
      }));
    }

    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
      const tr = state.collectorTracks[c.trackIndex];
      c.x = tr.x1 + (tr.x2 - tr.x1) * c.t;
      c.y = tr.y1 + (tr.y2 - tr.y1) * c.t;
    }
  }

  function layoutGeysers() {
    const groundY = height - 46;
    const positions = [0.16, 0.36, 0.64, 0.84];
    if (state.geysers.length === 0) {
      state.geysers = positions.map((ratio, idx) => ({
        id: idx,
        x: width * ratio,
        y: groundY - (idx % 2 === 0 ? 12 : 34),
        radius: 26,
        heat: 0,
        pressure: 0,
        pressurePhase: idx * 1.4,
        pressureSpeed: 0.7 + idx * 0.18,
        pressureActive: idx % 2 === 0,
        pressureStateTimer: 4 + idx * 1.2,
        erupting: false,
        eruptTimer: 0,
        cooldown: 0,
      }));
    } else {
      state.geysers.forEach((g, idx) => {
        g.x = width * positions[idx];
        g.y = groundY - (idx % 2 === 0 ? 12 : 34);
      });
    }
  }

  function resetGame() {
    state.running = true;
    state.paused = false;
    state.level = 1;
    state.score = 0;
    state.combo = 1;
    state.comboTimer = 0;
    state.timeLeft = ROUND_SECONDS;
    state.illuminationTime = 0;
    state.levelIllumTime = 0;
    state.levelEruptions = 0;
    state.levelCollectorCharges = 0;
    state.batteryA = 50;
    state.batteryB = 50;
    state.eruptions = 0;
    state.sunAngle = 0;
    state.heliostat.x = width * 0.5;
    state.heliostat.y = height - 62;
    state.heliostat.angle = -Math.PI / 4;
    state.heliostat.targetAngle = -Math.PI / 4;
    state.wingman.x = width * 0.28;
    state.wingman.y = height - 62;
    state.wingman.angle = -Math.PI / 4;
    state.particles = [];
    state.floatingTexts = [];
    state.clouds = [
      { x: width * 0.25, y: height * 0.24, r: 44, speed: 24 },
      { x: width * 0.72, y: height * 0.32, r: 52, speed: -19 },
    ];
    state.geysers.forEach((g) => {
      g.heat = 0;
      g.erupting = false;
      g.eruptTimer = 0;
      g.cooldown = 0;
    });
    state.collectors.forEach((c, idx) => {
      c.t = idx === 0 ? 0.25 : 0.75;
      c.dir = idx === 0 ? 1 : -1;
      c.charge = 0;
    });
    layoutCollectorTracks();
    // Level 1 -> Show Level 1 Completed board before starting Level 2
    if (state.level === 1 && state.levelCollectorCharges >= 4) {
      state.running = false;
      overlayTitle.textContent = "Level 1 Completed!";
      overlayDesc.textContent =
        "You activated 4 solar collectors! Ready for Level 2: Multi-Node Basin with 5 collectors?";
      finalScoreEl.textContent = String(Math.floor(state.score));
      finalEruptionsEl.textContent = String(state.eruptions);
      finalStats.classList.remove("hidden");
      startBtn.textContent = "Start Level 2";
      overlay.classList.remove("hidden");
      return;
    }

    // Level 2 Win condition: activate collectors 7 times before daylight ends
    if (state.level === 2 && state.levelCollectorCharges >= 7) {
      endGame(true);
      return;
    }

    updateHud();
  }

  function updateHud() {
    const progress = Math.max(0, Math.min(1, 1 - state.timeLeft / ROUND_SECONDS));
    const phase = getDaylightPhase(progress);
    const litCount = state.collectors.filter((c) => c.illuminated).length;

    levelEl.textContent = String(state.level);
    daylightEl.textContent = `${phase.label} ${Math.round(progress * 100)}%`;
    scoreEl.textContent = String(Math.floor(state.score));
    comboEl.textContent = `x${state.combo}`;
    collectorStatusEl.textContent = `${litCount}/${state.collectors.length} Lit`;
    timeEl.textContent = `${Math.ceil(state.timeLeft)}s`;
    const illum = Math.min(REQUIRED_ILLUMINATION_SECONDS, Math.floor(state.illuminationTime));
    quotaEl.textContent = `${illum}/${REQUIRED_ILLUMINATION_SECONDS}s`;

    const batA = Math.round(state.batteryA);
    const batB = Math.round(state.batteryB);
    batteryAFill.style.width = `${batA}%`;
    batteryAVal.textContent = `${batA}%`;
    batteryBFill.style.width = `${batB}%`;
    batteryBVal.textContent = `${batB}%`;
  }

  function spawnSteamParticles(x, y, count, isEruption) {
    for (let i = 0; i < count; i++) {
      const spread = isEruption ? 0.55 : 0.9;
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread;
      const speed = isEruption ? 160 + Math.random() * 240 : 35 + Math.random() * 55;
      state.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y - 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: isEruption ? 5 + Math.random() * 9 : 3 + Math.random() * 4,
        life: 0,
        maxLife: isEruption ? 0.8 + Math.random() * 0.6 : 0.5 + Math.random() * 0.4,
        color: isEruption
          ? Math.random() > 0.3
            ? "rgba(123, 227, 255, 0.85)"
            : "rgba(255, 255, 255, 0.9)"
          : "rgba(255, 210, 120, 0.7)",
      });
    }
  }

  function addFloatingText(x, y, text, color) {
    state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 1.1,
    });
  }

  function rayCircleIntersect(ox, oy, dx, dy, cx, cy, r) {
    const fx = ox - cx;
    const fy = oy - cy;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / 2;
    const t2 = (-b + sqrtDisc) / 2;
    if (t1 > 0) return t1;
    if (t2 > 0) return t2;
    return null;
  }

  function getSunPosition() {
    const progress = 1 - state.timeLeft / ROUND_SECONDS;
    const x = width * (0.18 + 0.64 * progress);
    const y = 78 + Math.sin(progress * Math.PI) * -28;
    return { x, y };
  }

  function resolveCollisions(isDashing) {
    const hx = state.heliostat.x;
    const hy = state.heliostat.y;
    const rigRadius = 26;

    // 1. Track & basin floor boundaries
    const trackLeft = 85;
    const trackRight = width - 85;
    const minY = height - 125;
    const maxY = height - 52;
    state.heliostat.x = Math.max(trackLeft, Math.min(trackRight, hx));
    state.heliostat.y = Math.max(minY, Math.min(maxY, hy));

    // 2. Obstacles: geyser cones & active eruption steam columns (Level 2 only)
    if (state.level >= 2 && !isDashing) {
      for (const g of state.geysers) {
        if (g.erupting || (g.pressureActive && g.pressure > 0.78)) {
          const blockHalfW = 28;
          const dx = state.heliostat.x - g.x;
          if (Math.abs(dx) < blockHalfW) {
            state.heliostat.x = dx >= 0 ? g.x + blockHalfW : g.x - blockHalfW;
          }
        }
      }
    }

    // 3. Moving collectors: circle-circle collision with heliostat rig
    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
      const dx = state.heliostat.x - c.x;
      const dy = state.heliostat.y - c.y;
      const dist = Math.hypot(dx, dy) || 1;
      const minDist = rigRadius + c.radius;
      if (dist < minDist) {
        const overlap = minDist - dist;
        state.heliostat.x += (dx / dist) * overlap;
        state.heliostat.y += (dy / dist) * overlap;
      }
    }
  }

  function update(dt) {
    if (!state.running || state.paused) return;

    state.timeLeft = Math.max(0, state.timeLeft - dt);
    if (state.timeLeft <= 0) {
      endGame();
      return;
    }

    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) {
        state.combo = 1;
      }
    }

    const baseSpeed = 340;
    const isDashing = keys.dash && state.batteryA > 0;
    const moveSpeed = isDashing ? baseSpeed * 2.15 : baseSpeed;
    if (isDashing && (keys.left || keys.right || keys.up || keys.down)) {
      state.batteryA = Math.max(0, state.batteryA - 18 * dt);
    }

    if (keys.left) state.heliostat.x -= moveSpeed * dt;
    if (keys.right) state.heliostat.x += moveSpeed * dt;
    if (keys.up) state.heliostat.y -= moveSpeed * 0.55 * dt;
    if (keys.down) state.heliostat.y += moveSpeed * 0.55 * dt;

    resolveCollisions(isDashing);

    if (keys.rotLeft || keys.rotRight) {
      pointer.active = false;
      const rotSpeed = 2.4;
      if (keys.rotLeft) state.heliostat.targetAngle -= rotSpeed * dt;
      if (keys.rotRight) state.heliostat.targetAngle += rotSpeed * dt;
    } else if (pointer.active) {
      const dx = pointer.x - state.heliostat.x;
      const dy = pointer.y - state.heliostat.y;
      const desiredNormal = Math.atan2(dy, dx);
      state.heliostat.targetAngle = desiredNormal + Math.PI / 2;
    }

    let diff = state.heliostat.targetAngle - state.heliostat.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    state.heliostat.angle += diff * Math.min(1, dt * 14);

    if (state.level >= 2) {
      const targetWingX = width - state.heliostat.x;
      state.wingman.x += (targetWingX - state.wingman.x) * Math.min(1, dt * 3);
      state.wingman.y = height - 62;
      state.wingman.angle = state.heliostat.angle;
    }

    const cloudSpeedScale = state.level === 1 ? 0.5 : 1;
    for (const cloud of state.clouds) {
      cloud.x += cloud.speed * cloudSpeedScale * dt;
      if (cloud.x < -80) cloud.x = width + 80;
      if (cloud.x > width + 80) cloud.x = -80;
    }

    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
      c.t += c.dir * c.speed * dt;
      if (c.t >= 1) {
        c.t = 1;
        c.dir = -1;
      } else if (c.t <= 0) {
        c.t = 0;
        c.dir = 1;
      }
      const tr = state.collectorTracks[c.trackIndex];
      c.x = tr.x1 + (tr.x2 - tr.x1) * c.t;
      c.y = tr.y1 + (tr.y2 - tr.y1) * c.t;
    }

    const sun = getSunPosition();
    const hx = state.heliostat.x;
    const hy = state.heliostat.y;

    const inDx = hx - sun.x;
    const inDy = hy - sun.y;
    const inLen = Math.hypot(inDx, inDy) || 1;
    const ux = inDx / inLen;
    const uy = inDy / inLen;

    let cloudBlocked = false;
    for (const cloud of state.clouds) {
      const t = rayCircleIntersect(sun.x, sun.y, ux, uy, cloud.x, cloud.y, cloud.r * 0.85);
      if (t !== null && t < inLen) {
        cloudBlocked = true;
        break;
      }
    }

    const nx = Math.cos(state.heliostat.angle - Math.PI / 2);
    const ny = Math.sin(state.heliostat.angle - Math.PI / 2);
    const dot = ux * nx + uy * ny;
    const rx = ux - 2 * dot * nx;
    const ry = uy - 2 * dot * ny;

    let hitGeyser = null;
    let minHitDist = BEAM_MAX_DIST;

    let hitCollector = null;
    if (!cloudBlocked && dot < 0) {
      for (const g of state.geysers) {
        const t = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 8, g.radius + 8);
        if (t !== null && t < minHitDist) {
          minHitDist = t;
          hitGeyser = g;
        }
        // In Level 2, tall erupting steam plumes block sunlight from reaching collectors
        if (state.level >= 2 && g.erupting) {
          const plumeT1 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 55, 36);
          const plumeT2 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 125, 36);
          const plumeT3 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 195, 36);
          if (plumeT1 !== null && plumeT1 < minHitDist) minHitDist = plumeT1;
          if (plumeT2 !== null && plumeT2 < minHitDist) minHitDist = plumeT2;
          if (plumeT3 !== null && plumeT3 < minHitDist) minHitDist = plumeT3;
        }
      }
      for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
        const t = rayCircleIntersect(hx, hy, rx, ry, c.x, c.y, c.radius + 6);
        if (t !== null && t < minHitDist) {
          hitCollector = c;
        }
      }
    }

    if (hitCollector) {
      state.illuminationTime += dt;
      state.levelIllumTime += dt;
      state.batteryA = Math.min(100, state.batteryA + 22 * dt);
    }
    state.batteryB = Math.max(0, state.batteryB - 2.5 * dt);

    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
      c.illuminated = c === hitCollector;
      if (c.illuminated) {
        c.charge = Math.min(100, c.charge + 85 * dt);
        if (c.charge >= 100) {
          c.charge = 0;
          state.levelCollectorCharges += 1;
          const bonus = 150 * state.combo;
          state.score += bonus;
          state.combo = Math.min(8, state.combo + 1);
          state.comboTimer = 5.5;
          spawnSteamParticles(c.x, c.y, 16, true);
          addFloatingText(c.x, c.y - 28, `+${bonus} COLLECTOR!`, "#7be3ff");
          playEruptionSound(state.combo);
        }
      } else {
        c.charge = Math.max(0, c.charge - 18 * dt);
      }
    }

    const cycleScale = state.level >= 2 ? 1.45 : 1;
    for (const g of state.geysers) {
      g.pressureStateTimer -= dt * cycleScale;
      if (g.pressureStateTimer <= 0) {
        g.pressureActive = !g.pressureActive;
        g.pressureStateTimer = g.pressureActive ? 6.0 : 3.5;
      }

      if (g.pressureActive) {
        g.pressurePhase += g.pressureSpeed * cycleScale * dt;
        g.pressure = 0.5 + 0.5 * Math.sin(g.pressurePhase);
        // In Level 2, peak pressure triggers automatic tall eruptions to challenge sunlight routing
        if (state.level >= 2 && !g.erupting && g.pressure > 0.94) {
          g.erupting = true;
          g.eruptTimer = 2.4;
          spawnSteamParticles(g.x, g.y - 16, 24, true);
        }
      } else {
        g.pressure = Math.max(0, g.pressure - 1.5 * dt);
      }

      if (g.erupting) {
        g.eruptTimer -= dt;
        if (Math.random() < 0.75) {
          spawnSteamParticles(g.x, g.y - 16, 2, true);
        }
        if (g.eruptTimer <= 0) {
          g.erupting = false;
          g.heat = 0;
        }
      } else if (state.level >= 2 && g === hitGeyser && g.pressureActive) {
        const pressureBoost = 0.8 + g.pressure * 0.6;
        g.heat = Math.min(100, g.heat + 68 * pressureBoost * dt);
        if (Math.random() < 0.35) {
          spawnSteamParticles(g.x, g.y - 12, 1, false);
        }
        if (g.heat >= 100) {
          g.erupting = true;
          g.eruptTimer = 2.0;
          state.eruptions += 1;
          state.levelEruptions += 1;
          state.batteryB = Math.min(100, state.batteryB + 30);
          const points = 100 * state.combo;
          state.score += points;
          state.combo = Math.min(8, state.combo + 1);
          state.comboTimer = 5.5;
          spawnSteamParticles(g.x, g.y - 16, 28, true);
          addFloatingText(g.x, g.y - 44, `+${points}`, "#ffca4b");
          playEruptionSound(state.combo);
        }
      } else {
        g.heat = Math.max(0, g.heat - 14 * dt);
      }
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 90 * dt;
    }

    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.life += dt;
      ft.y -= 36 * dt;
      if (ft.life >= ft.maxLife) {
        state.floatingTexts.splice(i, 1);
      }
    }

    // Level 1 -> Show Level 1 Completed board before starting Level 2
    if (state.level === 1 && state.levelCollectorCharges >= 4) {
      state.running = false;
      overlayTitle.textContent = "Level 1 Completed!";
      overlayDesc.textContent =
        "You activated 4 solar collectors! Ready for Level 2: Multi-Node Basin with 5 collectors?";
      finalScoreEl.textContent = String(Math.floor(state.score));
      finalEruptionsEl.textContent = String(state.eruptions);
      finalStats.classList.remove("hidden");
      startBtn.textContent = "Start Level 2";
      overlay.classList.remove("hidden");
      return;
    }

    // Level 2 Win condition: activate collectors 7 times before daylight ends
    if (state.level === 2 && state.levelCollectorCharges >= 7) {
      endGame(true);
      return;
    }

    updateHud();
  }

  function getDaylightPhase(progress) {
    if (progress < 0.2) {
      return {
        label: "Dawn",
        skyTop: "#131c36",
        skyMid: "#35466e",
        skyLow: "#8c5b6e",
        sunCore: "#ffe0a3",
        sunGlow: "rgba(255, 168, 92, 0.72)",
      };
    }
    if (progress < 0.45) {
      return {
        label: "Morning",
        skyTop: "#0b2240",
        skyMid: "#1b4973",
        skyLow: "#437796",
        sunCore: "#fff5cc",
        sunGlow: "rgba(255, 214, 102, 0.75)",
      };
    }
    if (progress < 0.68) {
      return {
        label: "Solar Noon",
        skyTop: "#0a2a52",
        skyMid: "#1d5b8c",
        skyLow: "#5392b3",
        sunCore: "#ffffff",
        sunGlow: "rgba(255, 232, 140, 0.85)",
      };
    }
    if (progress < 0.86) {
      return {
        label: "Golden Hour",
        skyTop: "#162040",
        skyMid: "#4d3e66",
        skyLow: "#b36752",
        sunCore: "#ffd480",
        sunGlow: "rgba(255, 159, 64, 0.78)",
      };
    }
    return {
      label: "Dusk",
      skyTop: "#0d1326",
      skyMid: "#2c2547",
      skyLow: "#7a3b4e",
      sunCore: "#ff9e66",
      sunGlow: "rgba(255, 107, 74, 0.65)",
    };
  }

  function drawSkyAndSun(sun) {
    const progress = 1 - state.timeLeft / ROUND_SECONDS;
    const phase = getDaylightPhase(progress);

    const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
    skyGrad.addColorStop(0, phase.skyTop);
    skyGrad.addColorStop(0.55, phase.skyMid);
    skyGrad.addColorStop(1, phase.skyLow);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    const sunGlow = ctx.createRadialGradient(sun.x, sun.y, 8, sun.x, sun.y, 95);
    sunGlow.addColorStop(0, phase.sunCore);
    sunGlow.addColorStop(0.32, phase.sunGlow);
    sunGlow.addColorStop(1, "rgba(255, 159, 28, 0)");
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 95, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = phase.sunCore;
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(phase.label.toUpperCase(), width - 18, 24);
  }

  function drawScenery(groundY) {
    // Distant volcanic ridge
    ctx.fillStyle = "#122436";
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width * 0.12, groundY - 125);
    ctx.lineTo(width * 0.28, groundY - 68);
    ctx.lineTo(width * 0.45, groundY - 155);
    ctx.lineTo(width * 0.62, groundY - 82);
    ctx.lineTo(width * 0.79, groundY - 140);
    ctx.lineTo(width * 0.93, groundY - 75);
    ctx.lineTo(width, groundY - 105);
    ctx.lineTo(width, groundY);
    ctx.closePath();
    ctx.fill();

    // Closer basalt basin rim
    ctx.fillStyle = "#192d3e";
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width * 0.08, groundY - 54);
    ctx.lineTo(width * 0.22, groundY - 28);
    ctx.lineTo(width * 0.38, groundY - 64);
    ctx.lineTo(width * 0.54, groundY - 32);
    ctx.lineTo(width * 0.72, groundY - 58);
    ctx.lineTo(width * 0.88, groundY - 26);
    ctx.lineTo(width, groundY - 48);
    ctx.lineTo(width, groundY);
    ctx.closePath();
    ctx.fill();

    // Glowing geothermal hot-spring pools
    const pools = [
      { x: width * 0.26, w: 72 },
      { x: width * 0.5, w: 92 },
      { x: width * 0.74, w: 68 },
    ];
    for (const pool of pools) {
      const poolGrad = ctx.createRadialGradient(
        pool.x,
        groundY - 4,
        4,
        pool.x,
        groundY - 4,
        pool.w * 0.6
      );
      poolGrad.addColorStop(0, "rgba(123, 227, 255, 0.55)");
      poolGrad.addColorStop(1, "rgba(42, 130, 165, 0.05)");
      ctx.fillStyle = poolGrad;
      ctx.beginPath();
      ctx.ellipse(pool.x, groundY - 2, pool.w * 0.5, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBasinAndTracks(groundY) {
    // Basin floor
    const floorGrad = ctx.createLinearGradient(0, groundY, 0, height);
    floorGrad.addColorStop(0, "#24323f");
    floorGrad.addColorStop(1, "#131b24");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, groundY, width, height - groundY);

    // Playable heliostat rail track
    const trackLeft = 65;
    const trackRight = width - 65;
    const trackY = groundY + 10;

    // Rail ties / sleepers
    ctx.fillStyle = "#3c4a57";
    for (let x = trackLeft; x <= trackRight; x += 26) {
      ctx.fillRect(x - 3, trackY - 3, 6, 12);
    }

    // Steel rails
    ctx.fillStyle = "#7d90a3";
    ctx.fillRect(trackLeft, trackY, trackRight - trackLeft, 4);
    ctx.fillStyle = "#4b5c6d";
    ctx.fillRect(trackLeft, trackY + 4, trackRight - trackLeft, 3);

    // End-stop bumpers
    ctx.fillStyle = "#ff9f1c";
    ctx.fillRect(trackLeft - 6, trackY - 6, 8, 14);
    ctx.fillRect(trackRight - 2, trackY - 6, 8, 14);
  }

  function drawCollectorTracksAndPods(groundY) {
    const activeCount = state.level === 1 ? 2 : state.collectorTracks.length;
    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const tr = state.collectorTracks[i];
      // Support pylons down to the basin floor
      ctx.strokeStyle = "rgba(95, 118, 140, 0.45)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x1, groundY);
      ctx.moveTo(tr.x2, tr.y2);
      ctx.lineTo(tr.x2, groundY);
      ctx.stroke();

      // Overhead collector rail path
      ctx.strokeStyle = "#5f768c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();

      // Track end-nodes
      ctx.fillStyle = "#ffca4b";
      ctx.beginPath();
      ctx.arc(tr.x1, tr.y1, 5, 0, Math.PI * 2);
      ctx.arc(tr.x2, tr.y2, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
      ctx.save();
      ctx.translate(c.x, c.y);

      // Collector pod body
      ctx.fillStyle = c.illuminated ? "#2a4b66" : "#1f3447";
      ctx.strokeStyle = c.illuminated ? "#ffca4b" : "#7be3ff";
      ctx.lineWidth = c.illuminated ? 3.5 : 2.5;
      if (c.illuminated) {
        ctx.shadowColor = "#ffca4b";
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Inner solar core
      ctx.fillStyle = `rgba(255, 202, 75, ${0.25 + (c.charge / 100) * 0.75})`;
      ctx.beginPath();
      ctx.arc(0, 0, c.radius * 0.55, 0, Math.PI * 2);
      ctx.fill();

      // Charge ring
      if (c.charge > 0) {
        ctx.strokeStyle = "#ffca4b";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(
          0,
          0,
          c.radius + 5,
          -Math.PI / 2,
          -Math.PI / 2 + (Math.PI * 2 * c.charge) / 100
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawHeliostatRig(hx, hy, angle = state.heliostat.angle) {
    const trackY = height - 46 + 10;

    // Articulated steam-piston mast from rail carriage to mirror mount
    ctx.strokeStyle = "#5c6f82";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(hx, trackY);
    ctx.lineTo(hx, hy + 10);
    ctx.stroke();

    // Rail carriage with wheels
    ctx.fillStyle = "#2b3a4a";
    ctx.fillRect(hx - 22, trackY - 10, 44, 12);
    ctx.fillStyle = "#ff9f1c";
    ctx.fillRect(hx - 14, trackY - 7, 28, 4);

    ctx.fillStyle = "#9fb2c6";
    ctx.beginPath();
    ctx.arc(hx - 14, trackY + 2, 5, 0, Math.PI * 2);
    ctx.arc(hx + 14, trackY + 2, 5, 0, Math.PI * 2);
    ctx.fill();

    // Vent-steam nozzles on rig body
    ctx.fillStyle = "#3f5368";
    ctx.fillRect(hx - 14, hy + 2, 28, 16);
    ctx.fillStyle = keys.dash ? "#7be3ff" : "rgba(123, 227, 255, 0.45)";
    ctx.beginPath();
    ctx.arc(hx - 16, hy + 10, 3.5, 0, Math.PI * 2);
    ctx.arc(hx + 16, hy + 10, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Movable sun-mirror mount (gimbal + reflective mirror)
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(angle);

    // Gimbal yoke
    ctx.fillStyle = "#233140";
    ctx.fillRect(-MIRROR_LENGTH / 2, -6, MIRROR_LENGTH, 12);

    // Reflective mirror surface
    const mirrorGrad = ctx.createLinearGradient(-MIRROR_LENGTH / 2, 0, MIRROR_LENGTH / 2, 0);
    mirrorGrad.addColorStop(0, "#7be3ff");
    mirrorGrad.addColorStop(0.5, "#e6fbff");
    mirrorGrad.addColorStop(1, "#7be3ff");
    ctx.fillStyle = mirrorGrad;
    ctx.fillRect(-MIRROR_LENGTH / 2 + 4, -8, MIRROR_LENGTH - 8, 5);
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);

    const sun = getSunPosition();
    const groundY = height - 46;

    drawSkyAndSun(sun);
    drawScenery(groundY);

    const hx = state.heliostat.x;
    const hy = state.heliostat.y;
    const inDx = hx - sun.x;
    const inDy = hy - sun.y;
    const inLen = Math.hypot(inDx, inDy) || 1;
    const ux = inDx / inLen;
    const uy = inDy / inLen;

    let cloudBlocked = false;
    for (const cloud of state.clouds) {
      const t = rayCircleIntersect(sun.x, sun.y, ux, uy, cloud.x, cloud.y, cloud.r * 0.85);
      if (t !== null && t < inLen) {
        cloudBlocked = true;
        break;
      }
    }

    ctx.save();
    ctx.strokeStyle = cloudBlocked ? "rgba(255, 202, 75, 0.22)" : "rgba(255, 224, 110, 0.72)";
    ctx.lineWidth = cloudBlocked ? 4 : 8;
    ctx.beginPath();
    ctx.moveTo(sun.x, sun.y);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    const nx = Math.cos(state.heliostat.angle - Math.PI / 2);
    const ny = Math.sin(state.heliostat.angle - Math.PI / 2);
    const dot = ux * nx + uy * ny;

    if (!cloudBlocked && dot < 0) {
      const rx = ux - 2 * dot * nx;
      const ry = uy - 2 * dot * ny;
      let beamDist = BEAM_MAX_DIST;
      let hitPoint = null;

      for (const g of state.geysers) {
        const t = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 8, g.radius + 8);
        if (t !== null && t < beamDist) {
          beamDist = t;
          hitPoint = { x: hx + rx * t, y: hy + ry * t };
        }
        if (state.level >= 2 && g.erupting) {
          const plumeT1 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 55, 36);
          const plumeT2 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 125, 36);
          const plumeT3 = rayCircleIntersect(hx, hy, rx, ry, g.x, g.y - 195, 36);
          if (plumeT1 !== null && plumeT1 < beamDist) {
            beamDist = plumeT1;
            hitPoint = { x: hx + rx * plumeT1, y: hy + ry * plumeT1 };
          }
          if (plumeT2 !== null && plumeT2 < beamDist) {
            beamDist = plumeT2;
            hitPoint = { x: hx + rx * plumeT2, y: hy + ry * plumeT2 };
          }
          if (plumeT3 !== null && plumeT3 < beamDist) {
            beamDist = plumeT3;
            hitPoint = { x: hx + rx * plumeT3, y: hy + ry * plumeT3 };
          }
        }
      }
      for (let i = 0; i < (state.level === 1 ? 2 : state.collectors.length); i++) {
      const c = state.collectors[i];
        const t = rayCircleIntersect(hx, hy, rx, ry, c.x, c.y, c.radius + 6);
        if (t !== null && t < beamDist) {
          beamDist = t;
          hitPoint = { x: hx + rx * t, y: hy + ry * t };
        }
      }

      ctx.strokeStyle = "rgba(255, 238, 150, 0.88)";
      ctx.lineWidth = 7;
      ctx.shadowColor = "#ffca4b";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + rx * beamDist, hy + ry * beamDist);
      ctx.stroke();

      if (hitPoint) {
        ctx.fillStyle = "rgba(255, 245, 180, 0.9)";
        ctx.beginPath();
        ctx.arc(hitPoint.x, hitPoint.y, 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    for (const cloud of state.clouds) {
      ctx.fillStyle = "rgba(205, 225, 245, 0.35)";
      ctx.beginPath();
      ctx.arc(cloud.x, cloud.y, cloud.r, 0, Math.PI * 2);
      ctx.arc(cloud.x - cloud.r * 0.55, cloud.y + 8, cloud.r * 0.7, 0, Math.PI * 2);
      ctx.arc(cloud.x + cloud.r * 0.55, cloud.y + 10, cloud.r * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    drawBasinAndTracks(groundY);
    drawCollectorTracksAndPods(groundY);

    for (const g of state.geysers) {
      ctx.fillStyle = "#3b4754";
      ctx.beginPath();
      ctx.moveTo(g.x - 30, groundY);
      ctx.lineTo(g.x - 16, g.y - 14);
      ctx.lineTo(g.x + 16, g.y - 14);
      ctx.lineTo(g.x + 30, groundY);
      ctx.closePath();
      ctx.fill();

      const barW = 48;
      const barH = 7;
      const barX = g.x - barW / 2;
      const barY = g.y + 10;
      ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = g.erupting ? "#7be3ff" : "#ff9f1c";
      ctx.fillRect(barX, barY, (barW * g.heat) / 100, barH);

      // Eruption pressure cycle indicator dot (active vs inactive)
      ctx.fillStyle = g.pressureActive
        ? `rgba(123, 227, 255, ${0.35 + g.pressure * 0.65})`
        : "rgba(120, 135, 150, 0.35)";
      ctx.beginPath();
      ctx.arc(g.x, g.y - 16, g.pressureActive ? 4 + g.pressure * 3 : 3, 0, Math.PI * 2);
      ctx.fill();

      // Upcoming eruption pressure warning & blocked route (Level 2 only)
      if (state.level >= 2) {
        const upcomingActive = !g.pressureActive && g.pressureStateTimer <= 1.5;
        const upcomingPeak = g.pressureActive && !g.erupting && g.pressure > 0.65 && g.pressure <= 0.78;
        if (upcomingActive || upcomingPeak) {
          const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.012);
          ctx.strokeStyle = `rgba(255, 190, 64, ${0.45 + pulse * 0.5})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(g.x, g.y - 16, 14 + pulse * 5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = "#ffca4b";
          ctx.font = "bold 11px Segoe UI, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("⚠", g.x, g.y - 34);
        }

        // Blocked route indicator when geyser is erupting or at peak active pressure
        if (g.erupting || (g.pressureActive && g.pressure > 0.78)) {
          const plumeH = g.erupting ? 240 : 90;
          ctx.fillStyle = "rgba(123, 227, 255, 0.16)";
          ctx.fillRect(g.x - 24, g.y - plumeH, 48, groundY - (g.y - plumeH));

          ctx.strokeStyle = "rgba(255, 159, 28, 0.75)";
          ctx.lineWidth = 2;
          ctx.strokeRect(g.x - 24, g.y - plumeH, 48, groundY - (g.y - plumeH));

          ctx.fillStyle = "#ff9f1c";
          ctx.font = "bold 10px Segoe UI, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(g.erupting ? "ERUPTING" : "BLOCKED", g.x, g.y - plumeH - 6);
        }
      }
    }

    for (const p of state.particles) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    drawHeliostatRig(hx, hy, state.heliostat.angle);
    if (state.level >= 2) {
      drawHeliostatRig(state.wingman.x, state.wingman.y, state.wingman.angle);
    }

    for (const ft of state.floatingTexts) {
      const alpha = 1 - ft.life / ft.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = "bold 18px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    // Level objective & guided starter banner
    if (state.running) {
      let tip = "";
      if (state.level === 1) {
        const c1 = Math.min(4, state.levelCollectorCharges);
        tip = `LEVEL 1 GOAL: Activate Collectors with Sunlight ${c1}/4`;
      } else {
        const c2 = Math.min(7, state.levelCollectorCharges);
        tip = `LEVEL 2 GOAL: Activate Collectors with Sunlight ${c2}/7`;
      }

      ctx.fillStyle = "rgba(11, 22, 34, 0.78)";
      ctx.fillRect(width / 2 - 250, 14, 500, 26);
      ctx.fillStyle = state.level === 1 ? "#ffca4b" : "#7be3ff";
      ctx.font = "600 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(tip, width / 2, 31);
    }
  }

  function endGame(won = false) {
    state.running = false;
    if (won) {
      overlayTitle.textContent = "Victory! Basin Harvested";
      overlayDesc.textContent = `You completed Level 1 & Level 2 with ${Math.floor(state.timeLeft)}s of daylight remaining!`;
    } else {
      overlayTitle.textContent = "Daylight Ended";
      overlayDesc.textContent =
        state.level === 1
          ? `Reached Level 1 (${state.levelEruptions}/3 eruptions, ${Math.floor(state.levelIllumTime)}/10s illum).`
          : `Reached Level 2 (${state.levelEruptions}/5 eruptions, ${Math.floor(state.levelIllumTime)}/15s illum).`;
    }
    finalScoreEl.textContent = String(Math.floor(state.score));
    finalEruptionsEl.textContent = String(state.eruptions);
    finalStats.classList.remove("hidden");
    startBtn.textContent = "Play Again";
    overlay.classList.remove("hidden");
  }

  function loop(timestamp) {
    if (!state.lastTime) state.lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - state.lastTime) / 1000);
    state.lastTime = timestamp;

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function togglePause() {
    if (!state.running) return;
    state.paused = !state.paused;
    if (state.paused) {
      overlayTitle.textContent = "Paused";
      overlayDesc.textContent = "Press P or click Resume to continue your solar harvest.";
      finalStats.classList.add("hidden");
      startBtn.textContent = "Resume";
      overlay.classList.remove("hidden");
    } else {
      overlay.classList.add("hidden");
    }
  }

  function restartCurrentLevel() {
    const currentLevel = state.level;
    resetGame();
    state.level = currentLevel;
    updateHud();
  }

  window.addEventListener("resize", resize);

  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = true;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = true;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") keys.up = true;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") keys.down = true;
    if (e.key === "q" || e.key === "Q") keys.rotLeft = true;
    if (e.key === "e" || e.key === "E") keys.rotRight = true;
    if (e.key === "Shift") keys.dash = true;

    if ((e.key === "p" || e.key === "P") && !e.repeat) {
      togglePause();
    }
    if ((e.key === "r" || e.key === "R") && !e.repeat) {
      ensureAudio();
      overlay.classList.add("hidden");
      finalStats.classList.add("hidden");
      restartCurrentLevel();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = false;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = false;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") keys.up = false;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") keys.down = false;
    if (e.key === "q" || e.key === "Q") keys.rotLeft = false;
    if (e.key === "e" || e.key === "E") keys.rotRight = false;
    if (e.key === "Shift") keys.dash = false;
  });

  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.active = true;
  });

  canvas.addEventListener("pointerdown", (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.active = true;
    ensureAudio();
  });

  startBtn.addEventListener("click", () => {
    ensureAudio();
    if (state.paused) {
      togglePause();
      return;
    }
    overlay.classList.add("hidden");
    finalStats.classList.add("hidden");
    if (startBtn.textContent === "Start Level 2") {
      state.level = 2;
      state.levelEruptions = 0;
      state.levelIllumTime = 0;
      state.levelCollectorCharges = 0;
      state.timeLeft = ROUND_SECONDS;
      state.running = true;
      addFloatingText(width / 2, height * 0.36, "LEVEL 2: MULTI-NODE BASIN!", "#7be3ff");
      updateHud();
      return;
    }
    resetGame();
  });

  restartBtn.addEventListener("click", () => {
    ensureAudio();
    overlay.classList.add("hidden");
    finalStats.classList.add("hidden");
    restartCurrentLevel();
  });

  soundToggle.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundToggle.textContent = soundEnabled ? "🔊" : "🔇";
  });

  resize();
  requestAnimationFrame(loop);
})();
