// ============================================================================
//  The player. Fixed 120 Hz movement with circle-vs-grid collision, plus the
//  feel work the old build was missing: head bob tied to real speed, a lean
//  that lets you peek round a corner without stepping into the light, and a
//  "visibility" figure the guards actually read off the baked light map.
// ============================================================================

class Player {
  constructor() {
    this.x = 0; this.z = 0;
    this.yaw = 0; this.pitch = 0;
    this.radius = 0.35;
    this.vx = 0; this.vz = 0;
    this.eye = 1.62;
    this.crouching = false;
    this.sprinting = false;
    this.keys = {};
    this.props = [];
    this.mobs = [];           // the floor's guards: living ones are solid circles too (radius e.r); main.js points this at the live list each frame
    this.speedMul = 1;
    this.slipT = 0; this.slipRate = 2.2;      // seconds of sliding left (ice), and how fast you can steer meanwhile
    this.canSprint = true;
    this.noiseBonus = 0;
    this.stealthMul = 1;
    this.acc = 0;
    this.noiseMul = 1; this.crouchNoise = 1; this.senseMul = 1;   // from stats and skills (main.js)
    this.dashS = { t: 0, vx: 0, vz: 0 };

    this.bob = 0; this.bobAmt = 0;
    this.lean = 0; this.leanWant = 0;
    this.roll = 0;
    this.lit = 0.5;              // 0 pitch dark .. 1 standing in a torch pool
    this.stepPhase = 0; this.onStep = null;
  }

  place(floor) {
    this.x = (floor.start.x + 0.5) * TILE;
    this.z = (floor.start.y + 0.5) * TILE;
    this.vx = this.vz = 0;
    const r = floor.rooms[1] || floor.rooms[0];
    this.yaw = Math.atan2(-(r.cx + 0.5) * TILE + this.x, -(r.cy + 0.5) * TILE + this.z);
    this.pitch = 0; this.lean = this.leanWant = 0;
  }

  look(dx, dy) {
    const s = 0.0022 * (settings.sensitivity || 1);
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.45, 1.45);
  }

  static wallHit(floor, x, z, r, mob) {   // mob: a guard's collider, for which the safe room's open door is solid too (upgrades)
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    const z0 = Math.floor((z - r) / TILE), z1 = Math.floor((z + r) / TILE);
    for (let ty = z0; ty <= z1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const t = (tx < 0 || ty < 0 || tx >= floor.w || ty >= floor.h) ? T_WALL : floor.tiles[ty * floor.w + tx];
      if (t !== T_WALL && t !== T_DOOR && !(mob === true && t === T_SAFEDOOR)) continue;
      const cx = Math.max(tx * TILE, Math.min(x, (tx + 1) * TILE));
      const cz = Math.max(ty * TILE, Math.min(z, (ty + 1) * TILE));
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    }
    return false;
  }

  blocked(floor, x, z) {
    const r = this.radius;
    if (Player.wallHit(floor, x, z, r, this.mob)) return true;
    for (const p of this.props) if (p.r > 0 && (x - p.x) ** 2 + (z - p.z) ** 2 < (r + p.r) ** 2) return true;
    return false;
  }

  // Props are circles, and so are living guards (this.mobs): walking into one pushes you out along its surface.
  slideOffProps(floor) {
    const props = this.props, mobs = this.mobs;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < props.length; i++) this.slideOff(floor, props[i]);
      for (let i = 0; i < mobs.length; i++) if (!mobs[i].dead && !mobs[i].gone) this.slideOff(floor, mobs[i]);
    }
  }
  slideOff(floor, p) {
    if (p.r <= SMALL_PROP) return;
    const dx = this.x - p.x, dz = this.z - p.z, min = this.radius + p.r, d2 = dx * dx + dz * dz;
    if (d2 >= min * min || d2 < 1e-8) return;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
    const px = p.x + nx * min, pz = p.z + nz * min;
    if (!Player.wallHit(floor, px, pz, this.radius)) { this.x = px; this.z = pz; }
    const into = this.vx * nx + this.vz * nz;
    if (into < 0) { this.vx -= into * nx; this.vz -= into * nz; }
  }

  update(dt, floor) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) { this.acc -= STEP; this.step(floor); }

    // lean: eases in, and is refused when the shoulder would clip a wall
    const k = 1 - Math.exp(-11 * dt);
    let want = this.leanWant;
    if (want) {
      const px = this.x + Math.cos(this.yaw) * want * 0.55;
      const pz = this.z - Math.sin(this.yaw) * want * 0.55;
      if (Player.wallHit(floor, px, pz, this.radius * 0.6)) want = 0;
    }
    this.lean += (want - this.lean) * k;
    this.roll += (-this.lean * 0.17 - this.roll) * k;

    const sp = Math.hypot(this.vx, this.vz);
    this.bobAmt += (Math.min(1, sp / TUNE.sprintSpeed) - this.bobAmt) * (1 - Math.exp(-6 * dt));
    this.bob += sp * dt * 2.3;
    const ph = Math.sin(this.bob);
    if (ph < 0 && this.stepPhase >= 0 && sp > 0.8 && this.onStep) this.onStep(sp);
    this.stepPhase = ph;
  }

  step(floor) {
    const k = this.keys;
    let fx = (k[KEYS.forward] ? 1 : 0) - (k[KEYS.back] ? 1 : 0);
    let sx = (k[KEYS.right] ? 1 : 0) - (k[KEYS.left] ? 1 : 0);
    const len = Math.hypot(fx, sx) || 1;
    fx /= len; sx /= len;

    this.crouching = !!k[KEYS.crouch];
    this.sprinting = !!k[KEYS.sprint] && !this.crouching && fx > 0 && this.canSprint;
    const leaning = !!k[KEYS.lean];
    this.leanWant = leaning ? (k[KEYS.left] ? 1 : k[KEYS.right] ? -1 : 1) : 0;

    let speed = (this.crouching ? TUNE.crouchSpeed : this.sprinting ? TUNE.sprintSpeed : TUNE.walkSpeed) * this.speedMul;
    if (leaning) speed *= 0.35;
    if (fx < 0) speed *= 0.82;                 // backing up is slower, so retreating is a real choice

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = (-sin * fx + cos * sx) * speed;
    const wz = (-cos * fx - sin * sx) * speed;

    const a = 1 - Math.exp(-(this.slipT > 0 ? this.slipRate : 14) * STEP);
    this.vx += (wx - this.vx) * a;
    this.vz += (wz - this.vz) * a;

    if (this.dashS.t > 0) {              // a dash: fixed velocity, stopped by walls and solid props
      this.dashS.t -= STEP;
      const dx = this.x + this.dashS.vx * STEP, dz = this.z + this.dashS.vz * STEP;
      if (!this.blocked(floor, dx, this.z)) this.x = dx;
      if (!this.blocked(floor, this.x, dz)) this.z = dz;
      this.vx = this.vz = 0;
      const mobs = this.mobs;                                  // a dash cannot pass a guard either
      for (let i = 0; i < mobs.length; i++) if (!mobs[i].dead && !mobs[i].gone) this.slideOff(floor, mobs[i]);
      return;
    }
    const nx = this.x + this.vx * STEP;
    if (!Player.wallHit(floor, nx, this.z, this.radius)) this.x = nx; else this.vx = 0;
    const nz = this.z + this.vz * STEP;
    if (!Player.wallHit(floor, this.x, nz, this.radius)) this.z = nz; else this.vz = 0;
    this.slideOffProps(floor);

    const targetEye = this.crouching ? 1.02 : 1.62;
    this.eye += (targetEye - this.eye) * (1 - Math.exp(-12 * STEP));
  }

  // Along the movement keys, or straight ahead when standing still.
  startDash(dist, time) {
    const k = this.keys;
    let fx = (k[KEYS.forward] ? 1 : 0) - (k[KEYS.back] ? 1 : 0), sx = (k[KEYS.right] ? 1 : 0) - (k[KEYS.left] ? 1 : 0);
    if (!fx && !sx) fx = 1;
    const len = Math.hypot(fx, sx), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    fx /= len; sx /= len;
    this.dashS.t = time;
    this.dashS.vx = (-sin * fx + cos * sx) * dist / time;
    this.dashS.vz = (-cos * fx - sin * sx) * dist / time;
  }

  // Metres of noise the player's movement is currently making.
  get noiseRadius() {
    if (Math.hypot(this.vx, this.vz) < 0.6 * this.speedMul) return 0;
    const base = this.crouching ? 1.5 : this.sprinting ? 13 : 6;
    return (base + this.noiseBonus * (this.crouching ? 0.3 : 1)) * this.noiseMul * (this.crouching ? this.crouchNoise : 1);
  }

  // How easy the player is to pick out: standing in a torch pool is worse than
  // pressed into a dark alcove, and crouching helps either way. The guards
  // multiply their sight range by this.
  get exposure() {
    return (0.45 + 0.75 * this.lit) * (this.crouching ? 0.72 : 1) * (this.sprinting ? 1.18 : 1);
  }

  get tileX() { return Math.floor(this.x / TILE); }
  get tileY() { return Math.floor(this.z / TILE); }
}
