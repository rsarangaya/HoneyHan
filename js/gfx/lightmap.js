// ============================================================================
//  THE OTHER TEXTURE: A BAKED IRRADIANCE MAP, GENERATED PER FLOOR
// ----------------------------------------------------------------------------
//  Real-time point lights cannot see walls. That is why the old build looked
//  flat: six lights bled through stone and lit rooms you were not in.
//
//  Instead, when a floor is built we trace every emitter in it - torches,
//  hearths, cauldrons, braziers, candle rings, chandeliers, the glow of a
//  brewing pot - across the tile grid, with line-of-sight, into a 192x192 RGB
//  image. That image is the floor's bounce light. It has hard shadows at door
//  frames, soft pools under chandeliers, and genuine darkness two rooms away.
//
//  It costs about 30 ms once per floor, it is one texture, and it is the whole
//  reason the dungeon reads as a lit space rather than a lit object.
// ============================================================================

const LM_RES = 192;

class LightMap {
  constructor(worldW, worldH) {
    this.res = LM_RES;
    this.w = worldW; this.h = worldH;
    this.data = new Uint8Array(LM_RES * LM_RES * 3);
    this.accum = new Float32Array(LM_RES * LM_RES * 3);
    this.tex = new THREE.DataTexture(this.data, LM_RES, LM_RES, THREE.RGBFormat);
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
  }

  // emitters: [{ x, z, color (hex), power, range }]  world metres
  // solid(tx, ty) -> true if that tile blocks light
  bake(emitters, solid, tileSize, ambientFloor = 0.012) {
    const R = this.res, acc = this.accum;
    acc.fill(0);
    const cell = this.w / R;                 // metres per lightmap cell
    const col = new THREE.Color();

    for (const e of emitters) {
      col.setHex(e.color);
      const er = e.range;
      const c0 = Math.max(0, Math.floor((e.x - er) / cell));
      const c1 = Math.min(R - 1, Math.ceil((e.x + er) / cell));
      const r0 = Math.max(0, Math.floor((e.z - er) / cell));
      const r1 = Math.min(R - 1, Math.ceil((e.z + er) / cell));
      const etx = Math.floor(e.x / tileSize), ety = Math.floor(e.z / tileSize);

      for (let r = r0; r <= r1; r++) {
        const wz = (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const wx = (c + 0.5) * cell;
          const dx = wx - e.x, dz = wz - e.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > er * er) continue;
          const d = Math.sqrt(d2);

          // Falloff for BOUNCE light, not direct: a torch in a stone room
          // keeps throwing usable light well past where the inverse square
          // says it should, because the walls hand it back.
          let f = e.power / (1 + d2 * 0.12);
          f *= 1 - (d / er) * (d / er);
          if (f <= 0.001) continue;

          // line of sight over the tile grid - this is what the old six
          // point lights could never do
          if (!losTiles(etx, ety, Math.floor(wx / tileSize), Math.floor(wz / tileSize), solid)) {
            f *= 0.06;                      // a sliver of light under the door
          }

          const i = (r * R + c) * 3;
          acc[i]     += col.r * f;
          acc[i + 1] += col.g * f;
          acc[i + 2] += col.b * f;
        }
      }
    }

    // One blur pass: softens the tile-grid staircase on shadow edges without
    // losing the hard line a doorway casts.
    const blurred = new Float32Array(acc.length);
    for (let r = 0; r < R; r++) for (let c = 0; c < R; c++) {
      for (let k = 0; k < 3; k++) {
        let s = 0, wsum = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= R || cc >= R) continue;
          const wgt = (dr === 0 && dc === 0) ? 4 : (dr === 0 || dc === 0) ? 2 : 1;
          s += acc[(rr * R + cc) * 3 + k] * wgt; wsum += wgt;
        }
        blurred[(r * R + c) * 3 + k] = s / wsum;
      }
    }

    const d = this.data;
    for (let i = 0; i < d.length; i++) {
      // Soft shoulder so a torch core does not clip to flat white, but with a
      // long toe: most of the floor should sit low in the curve, because the
      // AI reads this map to decide how visible the player is. If everywhere
      // is "lit", nowhere is dark, and stealth has nothing to work with.
      const v = (blurred[i] + ambientFloor) * 0.45;
      d[i] = Math.min(255, Math.pow(v / (1 + v), 1.8) * 2.2 * 255) | 0;
    }
    this.tex.needsUpdate = true;
    return this;
  }

  // What the shader needs to turn a world xz into a lightmap uv.
  get rect() { return new THREE.Vector4(0, 0, 1 / this.w, 1 / this.h); }

  // CPU-side read, used by the AI to know how visible the player is.
  sample(x, z) {
    const c = Math.max(0, Math.min(this.res - 1, Math.floor(x / this.w * this.res)));
    const r = Math.max(0, Math.min(this.res - 1, Math.floor(z / this.h * this.res)));
    const i = (r * this.res + c) * 3;
    return (this.data[i] + this.data[i + 1] + this.data[i + 2]) / 765;
  }
}

// Bresenham-ish supercover walk over the tile grid.
function losTiles(x0, y0, x1, y1, solid) {
  let dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  let x = x0, y = y0;
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let guard = 0;
  while (guard++ < 256) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0) && solid(x, y)) return false;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx)  { err += dx; y += sy; }
  }
  return true;
}
