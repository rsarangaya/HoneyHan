// ============================================================================
//  THE BATCHER
// ----------------------------------------------------------------------------
//  The old build made a THREE.Mesh and a fresh MeshLambertMaterial for every
//  plank, candle and tusk: roughly 800 meshes and 1000 materials per floor,
//  which is 800 draw calls and 1000 shader lookups a frame.
//
//  Here, every primitive is written straight into shared typed arrays through
//  a matrix stack. A whole dungeon floor - walls, ceiling, every chest, bed,
//  bookshelf, chandelier, banner and bone - comes out as ONE BufferGeometry
//  drawn with ONE material in ONE call.
//
//  Things that need to move (chest lids, sliding doors, goblin limbs) are not
//  separate objects either: they get a bone index, and the vertex shader looks
//  up their matrix. So a chest opening still costs zero extra draw calls.
// ============================================================================

class Batch {
  constructor(hintVerts = 4096) {
    this.cap = hintVerts;
    this.n = 0;                       // vertices written
    this.pos  = new Float32Array(this.cap * 3);
    this.nrm  = new Float32Array(this.cap * 3);
    this.col  = new Uint8Array(this.cap * 4);
    this.mat  = new Uint8Array(this.cap * 4);
    this.dtA  = new Uint8Array(this.cap * 4);
    this.dtB  = new Uint8Array(this.cap * 4);
    this.bone = new Uint8Array(this.cap);
    this.idx  = [];
    this.stack = [new THREE.Matrix4()];
    this.m = this.stack[0];
    this._v = new THREE.Vector3();
    this._nm = new THREE.Matrix3();
    this.curBone = 0;
    this.aoScale = 1;                 // callers can dim a whole sub-assembly
    this.clear = 0;                   // aMat.a byte: 255 * (1 - opacity). Stored inverted so 0 (every other writer's default) is solid
    this.held = false;                // a first-person model: no world-height darkening (the hand is not standing on the floor)
  }

  // Opacity 0..1 for the primitives written next (1 = solid, the default). The surface shader screen-door dithers
  // it, so there is no blending, no sorting and no extra program. Call alpha_(1) to go back to solid.
  alpha_(a) { this.clear = Math.round((1 - Math.max(0, Math.min(1, a))) * 255); return this; }

  _grow(extra) {
    if (this.n + extra <= this.cap) return;
    while (this.n + extra > this.cap) this.cap *= 2;
    const cp = (old, stride, Type) => { const a = new Type(this.cap * stride); a.set(old); return a; };
    this.pos  = cp(this.pos, 3, Float32Array);
    this.nrm  = cp(this.nrm, 3, Float32Array);
    this.col  = cp(this.col, 4, Uint8Array);
    this.mat  = cp(this.mat, 4, Uint8Array);
    this.dtA  = cp(this.dtA, 4, Uint8Array);
    this.dtB  = cp(this.dtB, 4, Uint8Array);
    this.bone = cp(this.bone, 1, Uint8Array);
  }

  // ---- transform stack --------------------------------------------------
  push(x = 0, y = 0, z = 0, ry = 0, rz = 0, rx = 0, s = 1) {
    const m = new THREE.Matrix4();
    const e = new THREE.Euler(rx, ry, rz, 'YXZ');
    m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(e),
              new THREE.Vector3(s, s, s));
    const next = this.stack[this.stack.length - 1].clone().multiply(m);
    this.stack.push(next);
    this.m = next;
    return this;
  }
  // Push an arbitrary matrix (a spike turned along a direction, say).
  pushMat(mat) { const next = this.stack[this.stack.length - 1].clone().multiply(mat); this.stack.push(next); this.m = next; return this; }
  pop() { this.stack.pop(); this.m = this.stack[this.stack.length - 1]; return this; }
  bone_(i) { this.curBone = i; return this; }

  // ---- the one vertex writer -------------------------------------------
  // lo..hi is the primitive's own vertical span, used for contact darkening:
  // the bottom of every object sits in its own shadow. That single trick does
  // more for grounding objects than any amount of extra geometry.
  _vert(x, y, z, nx, ny, nz, st, rgb, lo, hi) {
    if (this.n >= this.cap) this._grow(64);   // belt and braces: never write past the end
    this._v.set(x, y, z).applyMatrix4(this.m);
    const wx = this._v.x, wy = this._v.y, wz = this._v.z;
    this._nm.setFromMatrix4(this.m);
    const n = new THREE.Vector3(nx, ny, nz).applyMatrix3(this._nm).normalize();

    const t = hi > lo ? (y - lo) / (hi - lo) : 1;
    let ao = (0.42 + 0.58 * Math.min(1, t * 1.5))          // contact shadow
           * (0.60 + 0.40 * (n.y * 0.5 + 0.5))             // downfacing is darker
           * (this.held ? 1 : 0.55 + 0.45 * Math.min(1, Math.max(0, wy) / 1.8));  // floor level is darker
    ao = Math.max(0.05, Math.min(1, ao * this.aoScale));

    const i = this.n;
    this.pos[i * 3] = wx; this.pos[i * 3 + 1] = wy; this.pos[i * 3 + 2] = wz;
    this.nrm[i * 3] = n.x; this.nrm[i * 3 + 1] = n.y; this.nrm[i * 3 + 2] = n.z;
    this.col[i * 4] = rgb[0]; this.col[i * 4 + 1] = rgb[1]; this.col[i * 4 + 2] = rgb[2];
    this.col[i * 4 + 3] = (ao * 255) | 0;
    this.mat[i * 4] = (st.rough * 255) | 0;
    this.mat[i * 4 + 1] = (Math.min(1, st.emis) * 255) | 0;
    this.mat[i * 4 + 2] = (st.base * 255) | 0;
    this.mat[i * 4 + 3] = this.clear;   // see-through share (0 = solid): the shader dithers it, see shaders.js
    for (let k = 0; k < 4; k++) {
      this.dtA[i * 4 + k] = (st.c[k] * 255) | 0;
      this.dtB[i * 4 + k] = (st.f[k] * 255) | 0;
    }
    this.bone[i] = this.curBone;
    this.n++;
    return i;
  }

  _quad(p, n, st, rgb, lo, hi) {
    const a = this._vert(p[0], p[1], p[2], n[0], n[1], n[2], st, rgb, lo, hi);
    const b = this._vert(p[3], p[4], p[5], n[0], n[1], n[2], st, rgb, lo, hi);
    const c = this._vert(p[6], p[7], p[8], n[0], n[1], n[2], st, rgb, lo, hi);
    const d = this._vert(p[9], p[10], p[11], n[0], n[1], n[2], st, rgb, lo, hi);
    this.idx.push(a, b, c, a, c, d);
  }

  // ---- primitives -------------------------------------------------------
  // Signature mirrors the old helper so prop recipes read the same:
  //   box(width, height, depth, style, colour, x, y, z, yaw, roll)
  box(w, h, d, st, rgb, x = 0, y = 0, z = 0, ry = 0, rz = 0, rx = 0) {
    this._grow(24);
    const spin = ry || rz || rx;
    if (spin) this.push(x, y, z, ry, rz, rx);
    const ox = spin ? 0 : x, oy = spin ? 0 : y, oz = spin ? 0 : z;
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const lo = oy - hh, hi = oy + hh;
    const X0 = ox - hw, X1 = ox + hw, Y0 = oy - hh, Y1 = oy + hh, Z0 = oz - hd, Z1 = oz + hd;
    this._quad([X0, Y0, Z1, X1, Y0, Z1, X1, Y1, Z1, X0, Y1, Z1], [0, 0, 1], st, rgb, lo, hi);
    this._quad([X1, Y0, Z0, X0, Y0, Z0, X0, Y1, Z0, X1, Y1, Z0], [0, 0, -1], st, rgb, lo, hi);
    this._quad([X1, Y0, Z1, X1, Y0, Z0, X1, Y1, Z0, X1, Y1, Z1], [1, 0, 0], st, rgb, lo, hi);
    this._quad([X0, Y0, Z0, X0, Y0, Z1, X0, Y1, Z1, X0, Y1, Z0], [-1, 0, 0], st, rgb, lo, hi);
    this._quad([X0, Y1, Z1, X1, Y1, Z1, X1, Y1, Z0, X0, Y1, Z0], [0, 1, 0], st, rgb, lo, hi);
    this._quad([X0, Y0, Z0, X1, Y0, Z0, X1, Y0, Z1, X0, Y0, Z1], [0, -1, 0], st, rgb, lo, hi);
    if (spin) this.pop();
    return this;
  }

  // A box whose top face is a different size from its bottom one. This is the
  // cheapest cure for a world made of cuboids: a tapered limb, a splayed table
  // leg or a battered wall base reads as a shape instead of as a brick, for
  // the same eight vertices. `t` is the top scale, `tz` its depth scale.
  wedge(w, h, d, t, st, rgb, x = 0, y = 0, z = 0, ry = 0, rz = 0, tz = t) {
    this._grow(24);
    const spin = ry || rz;
    if (spin) this.push(x, y, z, ry, rz);
    const ox = spin ? 0 : x, oy = spin ? 0 : y, oz = spin ? 0 : z;
    const hh = h / 2, lo = oy - hh, hi = oy + hh;
    const bw = w / 2, bd = d / 2, tw = w * t / 2, td = d * tz / 2;
    // bottom corners then top corners, so every side face is a true trapezoid
    const b0 = [ox - bw, lo, oz + bd], b1 = [ox + bw, lo, oz + bd],
          b2 = [ox + bw, lo, oz - bd], b3 = [ox - bw, lo, oz - bd];
    const t0 = [ox - tw, hi, oz + td], t1 = [ox + tw, hi, oz + td],
          t2 = [ox + tw, hi, oz - td], t3 = [ox - tw, hi, oz - td];
    const slope = (1 - t) * w / (2 * h), slopeZ = (1 - tz) * d / (2 * h);
    const nz = 1 / Math.hypot(1, slopeZ), nx = 1 / Math.hypot(1, slope);
    this._quad([...b0, ...b1, ...t1, ...t0], [0, slopeZ * nz, nz], st, rgb, lo, hi);
    this._quad([...b2, ...b3, ...t3, ...t2], [0, slopeZ * nz, -nz], st, rgb, lo, hi);
    this._quad([...b1, ...b2, ...t2, ...t1], [nx, slope * nx, 0], st, rgb, lo, hi);
    this._quad([...b3, ...b0, ...t0, ...t3], [-nx, slope * nx, 0], st, rgb, lo, hi);
    this._quad([...t0, ...t1, ...t2, ...t3], [0, 1, 0], st, rgb, lo, hi);
    this._quad([...b3, ...b2, ...b1, ...b0], [0, -1, 0], st, rgb, lo, hi);
    if (spin) this.pop();
    return this;
  }

  cyl(rt, rb, h, seg, st, rgb, x = 0, y = 0, z = 0, ry = 0, rz = 0) {
    this._grow(seg * 10 + 8);   // 4 side + 3 top fan + 3 bottom fan per segment
    const spin = ry || rz;
    if (spin) this.push(x, y, z, ry, rz);
    const ox = spin ? 0 : x, oy = spin ? 0 : y, oz = spin ? 0 : z;
    const lo = oy - h / 2, hi = oy + h / 2;
    const slope = (rb - rt) / h;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const ny = slope / Math.hypot(1, slope);
      const k = 1 / Math.hypot(1, slope);
      this._quad(
        [ox + c0 * rb, lo, oz + s0 * rb, ox + c0 * rt, hi, oz + s0 * rt,
         ox + c1 * rt, hi, oz + s1 * rt, ox + c1 * rb, lo, oz + s1 * rb],
        [(c0 + c1) * 0.5 * k, ny, (s0 + s1) * 0.5 * k], st, rgb, lo, hi);
      // caps as a triangle fan around the axis
      const tc = this._vert(ox, hi, oz, 0, 1, 0, st, rgb, lo, hi);
      const t0 = this._vert(ox + c0 * rt, hi, oz + s0 * rt, 0, 1, 0, st, rgb, lo, hi);
      const t1 = this._vert(ox + c1 * rt, hi, oz + s1 * rt, 0, 1, 0, st, rgb, lo, hi);
      this.idx.push(tc, t1, t0);
      const bc = this._vert(ox, lo, oz, 0, -1, 0, st, rgb, lo, hi);
      const b0 = this._vert(ox + c1 * rb, lo, oz + s1 * rb, 0, -1, 0, st, rgb, lo, hi);
      const b1 = this._vert(ox + c0 * rb, lo, oz + s0 * rb, 0, -1, 0, st, rgb, lo, hi);
      this.idx.push(bc, b1, b0);
    }
    if (spin) this.pop();
    return this;
  }

  // Horizontal plate: rugs, puddles of wax, water. One quad, faces up.
  plate(w, d, st, rgb, x = 0, y = 0, z = 0, ry = 0) {
    this._grow(4);
    if (ry) this.push(x, y, z, ry);
    const ox = ry ? 0 : x, oy = ry ? 0 : y, oz = ry ? 0 : z;
    this._quad([ox - w / 2, oy, oz + d / 2, ox + w / 2, oy, oz + d / 2,
                ox + w / 2, oy, oz - d / 2, ox - w / 2, oy, oz - d / 2],
               [0, 1, 0], st, rgb, oy, oy);
    if (ry) this.pop();
    return this;
  }

  // Vertical quad with an explicit normal: wall faces, banners, ceilings.
  face(w, h, st, rgb, x, y, z, nx, ny, nz) {
    this._grow(4);
    // build an orthonormal frame around the normal
    const n = new THREE.Vector3(nx, ny, nz).normalize();
    const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const r = new THREE.Vector3().crossVectors(up, n).normalize().multiplyScalar(w / 2);
    const u = new THREE.Vector3().crossVectors(n, r).normalize().multiplyScalar(h / 2);
    const P = (sr, su) => [x + r.x * sr + u.x * su, y + r.y * sr + u.y * su, z + r.z * sr + u.z * su];
    const a = P(-1, -1), b = P(1, -1), c = P(1, 1), d = P(-1, 1);
    this._quad([...a, ...b, ...c, ...d], [n.x, n.y, n.z], st, rgb, y - h / 2, y + h / 2);
    return this;
  }

  // Horizontal strip along a wall: `len` runs ALONG the wall (the wall's outward normal is (nx, 0, nz)), `depth` runs out from it, normal up (ny=1) or down (ny=-1).
  // (face() cannot do this: for a vertical normal its width axis is always world x, so on an east or west wall the strip stuck out of the wall.)
  ledge(len, depth, st, rgb, x, y, z, nx, nz, ny) {
    this._grow(4);
    const ax = -nz * len / 2, az = nx * len / 2, dx = nx * depth / 2, dz = nz * depth / 2;
    const q = ny > 0 ? [x - ax - dx, y, z - az - dz, x + ax - dx, y, z + az - dz, x + ax + dx, y, z + az + dz, x - ax + dx, y, z - az + dz]
                     : [x - ax - dx, y, z - az - dz, x - ax + dx, y, z - az + dz, x + ax + dx, y, z + az + dz, x + ax - dx, y, z + az - dz];
    this._quad(q, [0, ny > 0 ? 1 : -1, 0], st, rgb, y, y);
    return this;
  }

  // Irregular lump: rubble, rocks, bread, mushrooms. Deterministic from seed.
  // clip (optional, leaf walls): { nx, nz, px, pz, lim, back, half } squeezes every vertex into a slab: at most `lim` m out along the horizontal normal (nx, nz) from the plane point (px, pz),
  // at most `back` m behind it (so a lump cannot leak through a thin wall's far side), and within +-half along the plane. The corridor-side surface therefore stays a fixed, small distance from the wall, so a first-person camera can never end up inside it.
  blob(r, st, rgb, x = 0, y = 0, z = 0, seed = 1, squash = 1, clip = null, RINGS = 3, SEG = 6) {
    this._grow(RINGS * SEG * 4 + 8);
    const rnd = makeRng(seed >>> 0);
    const pts = [];
    for (let i = 0; i <= RINGS; i++) {
      const phi = i / RINGS * Math.PI;
      const row = [];
      for (let j = 0; j <= SEG; j++) {
        const th = j / SEG * Math.PI * 2;
        const jag = 0.68 + rnd() * 0.5;
        const p = [Math.sin(phi) * Math.cos(th) * r * jag,
                   Math.cos(phi) * r * jag * squash,
                   Math.sin(phi) * Math.sin(th) * r * jag];
        if (clip) {
          const dx = x + p[0] - clip.px, dz = z + p[2] - clip.pz;
          const out = dx * clip.nx + dz * clip.nz, al = -dx * clip.nz + dz * clip.nx;
          const eo = out > clip.lim ? out - clip.lim : out < -clip.back ? out + clip.back : 0, ea = al > clip.half ? al - clip.half : al < -clip.half ? al + clip.half : 0;
          p[0] -= eo * clip.nx - ea * clip.nz; p[2] -= eo * clip.nz + ea * clip.nx;
        }
        row.push(p);
      }
      row[SEG] = row[0];
      pts.push(row);
    }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEG; j++) {
      const A = pts[i][j], B = pts[i][j + 1], C = pts[i + 1][j + 1], D = pts[i + 1][j];
      const nx = (A[0] + B[0] + C[0] + D[0]) / 4, ny = (A[1] + B[1] + C[1] + D[1]) / 4,
            nz = (A[2] + B[2] + C[2] + D[2]) / 4;
      const L = Math.hypot(nx, ny, nz) || 1;
      this._quad([x + A[0], y + A[1], z + A[2], x + B[0], y + B[1], z + B[2],
                  x + C[0], y + C[1], z + C[2], x + D[0], y + D[1], z + D[2]],
                 [nx / L, ny / L, nz / L], st, rgb, y - r, y + r);
    }
    return this;
  }

  ring(R, r, segR, segT, st, rgb, x = 0, y = 0, z = 0, flat = true) {
    this._grow(segR * segT * 4 + 8);
    for (let i = 0; i < segR; i++) for (let j = 0; j < segT; j++) {
      const P = (di, dj) => {
        const a = (i + di) / segR * Math.PI * 2, b = (j + dj) / segT * Math.PI * 2;
        const cr = R + r * Math.cos(b);
        return flat ? [x + Math.cos(a) * cr, y + r * Math.sin(b), z + Math.sin(a) * cr]
                    : [x + Math.cos(a) * cr, y + Math.sin(a) * cr, z + r * Math.sin(b)];
      };
      const A = P(0, 0), B = P(1, 0), C = P(1, 1), D = P(0, 1);
      const a0 = (i + 0.5) / segR * Math.PI * 2;
      // the flat ring's (i, j) axes turn the opposite way to the upright one's
      const b0 = (j + 0.5) / segT * Math.PI * 2;
      this._quad(flat ? [...A, ...D, ...C, ...B] : [...A, ...B, ...C, ...D],
                 flat ? [Math.cos(a0) * Math.cos(b0), Math.sin(b0), Math.sin(a0) * Math.cos(b0)]
                      : [0, 0, 1], st, rgb, y - r, y + r);
    }
    return this;
  }

  // Smooth ellipsoid (w, h, d are full sizes): sacks, boulders, bushes, fruit.
  ell(w, h, d, st, rgb, x = 0, y = 0, z = 0, ry = 0, R = 5, S = 8) {   // R, S: rings and segments (small fruit does not need 80 triangles)
    const a = w / 2, bb = h / 2, c = d / 2;
    this.push(x, y, z, ry);
    this._grow((R + 1) * (S + 1));
    const base = this.n;
    for (let i = 0; i <= R; i++) {
      const ph = i / R * Math.PI, cy = Math.cos(ph), sr = Math.sin(ph);
      for (let j = 0; j <= S; j++) {
        const th = j / S * Math.PI * 2, px = sr * Math.cos(th) * a, py = cy * bb, pz = sr * Math.sin(th) * c;
        this._vert(px, py, pz, px / (a * a), py / (bb * bb), pz / (c * c), st, rgb, -bb, bb);
      }
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
      const A = base + i * (S + 1) + j, B = A + 1, D = A + S + 1, C = D + 1;
      this.idx.push(A, B, C, A, C, D);
    }
    return this.pop();
  }

  // Flat shape facing up: an ellipse, a ring (inner > 0, in units of rx), or
  // with jag and rnd an irregular blot.
  disc(rx, rz, st, rgb, x = 0, y = 0, z = 0, ry = 0, seg = 16, jag = 0, rnd = null, inner = 0) {
    this._grow(seg * 4);
    this.push(x, y, z, ry);
    const k = [];
    for (let i = 0; i < seg; i++) k.push(jag && rnd ? 1 - jag + rnd() * jag * 2 : 1);
    const P = (i, s) => { const a = i / seg * Math.PI * 2, m = k[i % seg] * s; return [Math.cos(a) * rx * m, 0, Math.sin(a) * rz * m]; };
    const up = p => this._vert(p[0], p[1], p[2], 0, 1, 0, st, rgb, 0, 0);
    const f = inner ? inner / rx : 0;
    for (let i = 0; i < seg; i++) {
      if (f) this._quad([...P(i, 1), ...P(i, f), ...P(i + 1, f), ...P(i + 1, 1)], [0, 1, 0], st, rgb, 0, 0);
      else { const c = up([0, 0, 0]), p1 = up(P(i + 1, 1)), p0 = up(P(i, 1)); this.idx.push(c, p1, p0); }
    }
    return this.pop();
  }

  // The upper half of a sphere of radius R about the origin, facing INWARD (seen from its centre), `rings` x `segs` quads. colAt(f) gives the rgb of the
  // ring at f = 0 (zenith) .. 1 (horizon). Used only for the sky (the bone it rides on carries tint alpha -1, which the surface shader draws unlit and unfogged).
  dome(R, rings, segs, colAt, st) {
    this._grow((rings + 1) * (segs + 1));
    const base = this.n;
    for (let i = 0; i <= rings; i++) {
      const th = i / rings * Math.PI / 2, y = Math.cos(th) * R, rr = Math.sin(th) * R, c = colAt(i / rings);
      for (let j = 0; j <= segs; j++) { const a = j / segs * Math.PI * 2, x = Math.cos(a) * rr, z = Math.sin(a) * rr; this._vert(x, y, z, -x / R, -y / R, -z / R, st, c, 0, R); }
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
      const A = base + i * (segs + 1) + j, B = A + 1, D = A + segs + 1, C = D + 1;
      this.idx.push(A, C, B, A, D, C);   // wound for a viewer inside
    }
    return this;
  }

  // A flat blade along +y: a bevelled hexagonal section (half width w, half thickness t) that narrows to `taper` at the shoulder (len - tip), then a point.
  // Faces are flat-shaded and wound outward whatever order the section is listed in (each triangle is checked against where it should point).
  blade(w, t, len, tip, taper, st, rgb, x = 0, y = 0, z = 0) {
    this._grow(80);
    this.push(x, y, z);
    const sec = [[-1, 0], [-0.5, 1], [0.5, 1], [1, 0], [0.5, -1], [-0.5, -1]], y1 = len - tip, n = sec.length;
    const ring = (yy, k) => sec.map(([a, b]) => [a * w * k, yy, b * t]), r0 = ring(0, 1), r1 = ring(y1, taper), apex = [0, len, 0];
    const tri = (a, b, c, out) => {
      let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * out[0] + ny * out[1] + nz * out[2] < 0) { const s = b; b = c; c = s; nx = -nx; ny = -ny; nz = -nz; }
      const L = Math.hypot(nx, ny, nz) || 1;
      this.idx.push(...[a, b, c].map(p => this._vert(p[0], p[1], p[2], nx / L, ny / L, nz / L, st, rgb, 0, len)));
    };
    const side = (p, q, r) => tri(p, q, r, [(p[0] + q[0] + r[0]) / 3, 0, (p[2] + q[2] + r[2]) / 3]);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; side(r0[i], r0[j], r1[j]); side(r0[i], r1[j], r1[i]); side(r1[i], r1[j], apex); }
    for (let i = 1; i < n - 1; i++) tri(r0[0], r0[i + 1], r0[i], [0, -1, 0]);
    return this.pop();
  }

  // A profile [[radius, height], ...] spun round the y axis, bottom to top.
  lathe(pts, seg, st, rgb, x = 0, y = 0, z = 0) {
    this._grow((pts.length - 1) * seg * 4);
    const lo = y + pts[0][1], hi = y + pts[pts.length - 1][1];
    for (let k = 0; k < pts.length - 1; k++) {
      const [r0, h0] = pts[k], [r1, h1] = pts[k + 1];
      const len = Math.hypot(r1 - r0, h1 - h0) || 1, nr = (h1 - h0) / len, ny = (r0 - r1) / len;
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
        const P = (a, r, h) => [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
        this._quad([...P(a0, r0, h0), ...P(a0, r1, h1), ...P(a1, r1, h1), ...P(a1, r0, h0)],
                   [Math.cos(am) * nr, ny, Math.sin(am) * nr], st, rgb, lo, hi);
      }
    }
    return this;
  }

  // ---- hand the whole thing to the GPU, once ----------------------------
  finish() {
    const g = new THREE.BufferGeometry();
    const slice = (arr, stride, Type) => new Type(arr.buffer, 0, this.n * stride);
    g.setAttribute('position', new THREE.BufferAttribute(slice(this.pos, 3, Float32Array), 3));
    g.setAttribute('normal',   new THREE.BufferAttribute(slice(this.nrm, 3, Float32Array), 3));
    g.setAttribute('aCol',     new THREE.BufferAttribute(slice(this.col, 4, Uint8Array), 4, true));
    g.setAttribute('aMat',     new THREE.BufferAttribute(slice(this.mat, 4, Uint8Array), 4, true));
    g.setAttribute('aDetA',    new THREE.BufferAttribute(slice(this.dtA, 4, Uint8Array), 4, true));
    g.setAttribute('aDetB',    new THREE.BufferAttribute(slice(this.dtB, 4, Uint8Array), 4, true));
    g.setAttribute('aBone',    new THREE.BufferAttribute(slice(this.bone, 1, Uint8Array), 1, false));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }

  get stats() { return { verts: this.n, tris: this.idx.length / 3 }; }
}

// Colour helper: hex -> the byte triple the batcher wants, with an optional
// brightness scale. Tinting is done here on the CPU so the GPU never needs a
// second material to render a darker plank.
const _c = new THREE.Color();
function rgb(hex, scale = 1) {
  _c.setHex(hex);
  return [Math.min(255, (_c.r * 255 * scale) | 0),
          Math.min(255, (_c.g * 255 * scale) | 0),
          Math.min(255, (_c.b * 255 * scale) | 0)];
}
function rgbHSL(h, s, l) {
  _c.setHSL(h, s, l);
  return [(_c.r * 255) | 0, (_c.g * 255) | 0, (_c.b * 255) | 0];
}
