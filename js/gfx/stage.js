// ============================================================================
//  THE STAGE
// ----------------------------------------------------------------------------
//  Owns the renderer, the two shader programs, the shared uniform block, the
//  light pool and the post chain. Nothing else in the game touches THREE's
//  material system at all - if you want a new look, you ask for a batch and a
//  style name, and it comes out of the same program as everything else.
// ============================================================================

const QUALITY = {
  low:    { scale: 0.68, bloom: false, lights: 5,  grain: 0.015, aniso: 1, shadowDetail: 128 },
  medium: { scale: 0.92, bloom: true,  lights: 8,  grain: 0.028, aniso: 4, shadowDetail: 192 },
  high:   { scale: 1.00, bloom: true,  lights: 10, grain: 0.034, aniso: 8, shadowDetail: 192 },
};

// Per-theme grade. This is the other half of "clever use of light and dark":
// the same geometry and the same texture read as a sunken tavern, a frozen
// chapel or a mushroom cellar purely through exposure, lift, gain and fog.
// A grade is a mood, not a paint bucket. `gain` stays within a few percent of
// neutral on purpose: push it harder and every surface collapses into one hue,
// which is exactly how a themed dungeon stops reading as a place. The theme's
// colour belongs in the things that actually emit â€” the lights, the ambient
// floor and the fog â€” so that a stone statue still looks like stone.
const GRADES = {
// `shadow` is the colour unlit surfaces fall towards, and it is always the
// opposite temperature to the floor's fire. That one opposition does more for
// how a torchlit room reads than any amount of extra light.
  tavern:   { exposure: 1.02, contrast: 1.38, lift: [0.014, 0.010, 0.007], gain: [1.04, 1.00, 0.94], sat: 1.10, vign: 0.56, fog: 0x120c08, fogD: 0.036, amb: [0.038, 0.030, 0.022], ambEnv: [0.085, 0.067, 0.049], envGain: 2.60, indirect: 1.45, shadow: [0.051, 0.082, 0.139], scatter: 0.017, rim: 0.50 },
  orchard:  { exposure: 0.96, contrast: 1.46, lift: [0.006, 0.010, 0.019], gain: [0.96, 1.00, 1.06], sat: 1.00, vign: 0.62, fog: 0x0a1020, fogD: 0.032, amb: [0.022, 0.030, 0.050], ambEnv: [0.049, 0.067, 0.112], envGain: 2.60, indirect: 1.34, shadow: [0.037, 0.068, 0.133], scatter: 0.013, rim: 0.62 },
  library:  { exposure: 1.08, contrast: 1.32, lift: [0.017, 0.013, 0.008], gain: [1.04, 1.00, 0.93], sat: 1.04, vign: 0.50, fog: 0x0e0a08, fogD: 0.034, amb: [0.040, 0.033, 0.024], ambEnv: [0.090, 0.074, 0.053], envGain: 2.60, indirect: 1.50, shadow: [0.048, 0.071, 0.122], scatter: 0.015, rim: 0.46 },
  cellar:   { exposure: 0.98, contrast: 1.44, lift: [0.009, 0.013, 0.015], gain: [0.97, 1.01, 1.04], sat: 1.12, vign: 0.64, fog: 0x0a0812, fogD: 0.038, amb: [0.024, 0.034, 0.034], ambEnv: [0.053, 0.076, 0.076], envGain: 2.60, indirect: 1.46, shadow: [0.058, 0.051, 0.129], scatter: 0.019, rim: 0.58 },
  market:   { exposure: 1.10, contrast: 1.28, lift: [0.019, 0.013, 0.006], gain: [1.05, 1.00, 0.92], sat: 1.18, vign: 0.48, fog: 0x140c06, fogD: 0.033, amb: [0.044, 0.033, 0.022], ambEnv: [0.098, 0.074, 0.049], envGain: 2.60, indirect: 1.48, shadow: [0.041, 0.075, 0.136], scatter: 0.015, rim: 0.48 },
  chapel:   { exposure: 0.98, contrast: 1.48, lift: [0.008, 0.012, 0.020], gain: [0.95, 1.00, 1.07], sat: 0.94, vign: 0.60, fog: 0x0a1018, fogD: 0.031, amb: [0.028, 0.035, 0.052], ambEnv: [0.063, 0.078, 0.116], envGain: 2.60, indirect: 1.38, shadow: [0.044, 0.078, 0.146], scatter: 0.014, rim: 0.66 },
  // Open air. These two used to fall back to tavern's grade (no entry). Jungle is warm daylight and the brightest theme; the Final Chamber is dark purple but readable.
  jungle:   { exposure: 1.05, contrast: 1.22, lift: [0.022, 0.028, 0.016], gain: [1.03, 1.02, 0.95], sat: 1.12, vign: 0.34, fog: 0x4a6a46, fogD: 0.020, amb: [0.070, 0.075, 0.060], ambEnv: [0.160, 0.172, 0.136], envGain: 2.40, indirect: 1.45, shadow: [0.050, 0.080, 0.100], scatter: 0.010, rim: 0.34 },
  final:    { exposure: 1.02, contrast: 1.38, lift: [0.020, 0.010, 0.030], gain: [1.04, 0.96, 1.08], sat: 1.06, vign: 0.52, fog: 0x140a24, fogD: 0.034, amb: [0.034, 0.022, 0.054], ambEnv: [0.098, 0.064, 0.154], envGain: 2.60, indirect: 1.45, shadow: [0.095, 0.050, 0.165], scatter: 0.020, rim: 0.60 },
};

class Stage {
  constructor(canvas, settings, opts = {}) {
    this.settings = settings;
    // headless (?norender=1): no WebGL context at all. The stub answers only what this class asks of a renderer.
    this.headless = !!opts.headless;
    this.renderer = this.headless
      ? { capabilities: { isWebGL2: false, getMaxAnisotropy: () => 1 }, setPixelRatio() {}, setSize() {}, setClearColor() {}, setRenderTarget() {}, clear() {}, render() {} }
      : new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = true;
    this.renderer.setClearColor(0x000000, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.04, 140);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.atlas = buildAtlas(THREE, 512);
    this.lightMap = null;

    // ---- the one shared uniform block -----------------------------------
    this.shared = {
      uAtlas:      { value: this.atlas },
      uLightMap:   { value: new THREE.DataTexture(new Uint8Array([20, 18, 16]), 1, 1, THREE.RGBFormat) },
      uMapRect:    { value: new THREE.Vector4(0, 0, 1, 1) },
      uLightPos:   { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
      uLightCol:   { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
      uLightRange: { value: new Float32Array(MAX_LIGHTS).fill(1) },
      uLightCount: { value: 0 },
      uAmbient:    { value: new THREE.Vector3(0.03, 0.025, 0.02) },
      uAmbientEnv: { value: new THREE.Vector3(0.03, 0.025, 0.02) },
      uEnvGain:    { value: 1.0 },
      uIndirect:   { value: 1.0 },
      uFogColor:   { value: new THREE.Color(0x120c08) },
      uFogDensity: { value: 0.055 },
      uTime:       { value: 0 },
      uCamPos:     { value: new THREE.Vector3() },
      uShadowTint: { value: new THREE.Vector3(0.05, 0.07, 0.11) },
      uScatter:    { value: 0.05 },
      uRim:        { value: 0.5 },
    };
    this.shared.uLightMap.value.needsUpdate = true;

    // ---- post chain -----------------------------------------------------
    // Kept on the Stage, not only in the uniform: render() rewrites uBloom
    // every frame, so a value set anywhere else was being thrown away.
    this.bloomStrength = 1.15;
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tBloom: { value: null },
        uTexel: { value: new THREE.Vector2() }, uDir: { value: new THREE.Vector2(1, 0) },
        uMode: { value: 2 }, uThreshold: { value: 0.55 }, uBloom: { value: 1.15 },
        uExposure: { value: 1.1 }, uContrast: { value: 1.18 },
        uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
        uSaturation: { value: 1.05 }, uVignette: { value: 0.5 },
        // aberration is a fraction of the radius: anything above ~0.02 stops
        // reading as a lens and starts reading as a bug
        uGrain: { value: 0.03 }, uAberration: { value: 0.012 }, uTime: { value: 0 },
      },
      vertexShader: POST_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false,
    });
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);

    this.rtType = this.renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneRT = null; this.bloomA = null; this.bloomB = null;
    this.applyQuality();
    this.resize();
  }

  // ---- one program, many instances -------------------------------------
  // Every material the game ever makes comes from here. They differ only in
  // their bone table, so THREE compiles the shader exactly once and every
  // one of them hits the same cached program.
  // env: true for the world's own meshes (walls, floor, ceiling, doors, lids): they get the brighter ambient and light gain. Held items, creatures, props, drops and projectiles keep env 0.
  makeMaterial({ transparent = false, depthWrite = true, side = THREE.FrontSide, env = false } = {}) {
    const u = {};
    for (const k in this.shared) u[k] = this.shared[k];      // shared by reference
    u.uBones = { value: Array.from({ length: MAX_BONES }, () => new THREE.Matrix4()) };
    u.uBoneTint = { value: Array.from({ length: MAX_BONES }, () => new THREE.Vector4(1, 1, 1, 0)) };
    u.uEnv = { value: env ? 1 : 0 };
    u.uOpacity = { value: 1 };                               // per material, so one creature fades without touching the rest
    const m = new THREE.ShaderMaterial({
      uniforms: u, vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG,
      transparent, depthWrite, side,
      extensions: { derivatives: true },
    });
    return m;
  }

  applyQuality() {
    const q = QUALITY[qualityKey(this.settings)] || QUALITY.medium;   // qualityKey (core/perf.js): the chosen preset, or one lower per Auto level
    this.q = q;
    this.atlas.anisotropy = Math.min(q.aniso, this.renderer.capabilities.getMaxAnisotropy());
    this.atlas.needsUpdate = true;
    this.postMat.uniforms.uGrain.value = this.settings.grain ? q.grain : 0;
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const s = this.q.scale;
    const rw = Math.max(320, Math.floor(w * dpr * s));
    const rh = Math.max(240, Math.floor(h * dpr * s));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.headless) { this.rw = rw; this.rh = rh; return; }   // no render targets without a GL context

    const mk = (tw, th) => new THREE.WebGLRenderTarget(tw, th, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat, type: this.rtType, depthBuffer: true, stencilBuffer: false,
    });
    for (const rt of [this.sceneRT, this.bloomA, this.bloomB]) if (rt) rt.dispose();
    this.sceneRT = mk(rw, rh);
    this.bloomA = mk(rw >> 1, rh >> 1);
    this.bloomB = mk(rw >> 1, rh >> 1);
    this.rw = rw; this.rh = rh;
  }

  setTheme(key) {
    const g = GRADES[key] || GRADES.tavern;
    this.grade = g;
    const p = this.postMat.uniforms;
    p.uExposure.value = g.exposure; p.uContrast.value = g.contrast;
    p.uLift.value.set(...g.lift); p.uGain.value.set(...g.gain);
    p.uSaturation.value = g.sat; p.uVignette.value = g.vign;
    this.shared.uFogColor.value.setHex(g.fog);
    this.shared.uFogDensity.value = g.fogD;
    this.shared.uAmbient.value.set(...g.amb);
    this.shared.uAmbientEnv.value.set(...(g.ambEnv || g.amb)); this.shared.uEnvGain.value = g.envGain || 1;
    this.shared.uIndirect.value = g.indirect;
    this.shared.uShadowTint.value.set(...g.shadow);
    this.shared.uScatter.value = g.scatter;
    this.shared.uRim.value = g.rim;
  }

  setLightMap(lm) {
    this.lightMap = lm;
    this.shared.uLightMap.value = lm.tex;
    this.shared.uMapRect.value.copy(lm.rect);
  }

  // ---- the light pool ---------------------------------------------------
  // Slot 0 is always the player's own lantern and is never occluded by the
  // baked map. The rest are the nearest emitters, each with its own flicker
  // signature so a hearth breathes differently from a candle.
  updateLights(emitters, px, py, pz, lanternColor, lanternPower, t) {
    const n = Math.min(MAX_LIGHTS - 1, this.q.lights - 1);
    const scored = [];
    for (const e of emitters) {
      const d2 = (e.x - px) ** 2 + (e.z - pz) ** 2;
      if (d2 > e.range * e.range * 1.6) continue;
      scored.push({ e, d2 });
    }
    scored.sort((a, b) => a.d2 - b.d2);

    const P = this.shared.uLightPos.value, C = this.shared.uLightCol.value, R = this.shared.uLightRange.value;
    P[0].set(px, py, pz);
    const lc = new THREE.Color(lanternColor);
    C[0].set(lc.r * lanternPower, lc.g * lanternPower, lc.b * lanternPower, 0);
    R[0] = 8.5;

    let k = 1;
    const col = new THREE.Color();
    for (let i = 0; i < scored.length && k <= n; i++, k++) {
      const e = scored[i].e;
      col.setHex(e.color);
      // flicker: two incommensurate sines plus a rare guttering dip
      const ph = e.phase;
      let f = 0.88 + 0.12 * Math.sin(t * 9.1 + ph) + 0.06 * Math.sin(t * 23.7 + ph * 2.3);
      if (e.kind === 'torch' || e.kind === 'candle') {
        const gut = Math.sin(t * 1.7 + ph * 5.1);
        if (gut > 0.985) f *= 0.55;
      }
      const p = e.power * f;
      P[k].set(e.x, e.y, e.z);
      C[k].set(col.r * p, col.g * p, col.b * p, 1);
      R[k] = e.range;
    }
    for (; k < MAX_LIGHTS; k++) { C[k].set(0, 0, 0, 1); R[k] = 1; }
    this.shared.uLightCount.value = Math.min(MAX_LIGHTS, Math.max(1, n + 1));
  }

  render(t) {
    this.shared.uTime.value = t;
    this.postMat.uniforms.uTime.value = t;
    this.camera.getWorldPosition(this.shared.uCamPos.value);
    if (this.headless) return;

    const r = this.renderer, p = this.postMat.uniforms;
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(this.scene, this.camera);

    if (this.q.bloom) {
      // Unbind tBloom first. It still points at bloomA from the previous
      // frame, and binding a texture as a sampler while rendering into it is a
      // feedback loop: the driver is free to return black, which it does, and
      // the whole bloom chain silently produces nothing.
      p.tBloom.value = null;
      p.uMode.value = 0; p.tScene.value = this.sceneRT.texture;
      p.uTexel.value.set(1 / this.rw, 1 / this.rh);
      r.setRenderTarget(this.bloomA); r.render(this.quadScene, this.quadCam);

      // Two separable rounds, the second four times wider. One narrow round
      // gave a six-pixel glow that was invisible next to a flame; a tight core
      // plus a wide skirt is what reads as light in air.
      p.uMode.value = 1;
      for (const spread of [2, 8]) {
        p.uTexel.value.set(spread / this.rw, spread / this.rh);
        p.tScene.value = this.bloomA.texture; p.uDir.value.set(1, 0);
        r.setRenderTarget(this.bloomB); r.render(this.quadScene, this.quadCam);

        p.tScene.value = this.bloomB.texture; p.uDir.value.set(0, 1);
        r.setRenderTarget(this.bloomA); r.render(this.quadScene, this.quadCam);
      }
      p.tBloom.value = this.bloomA.texture;
      p.uBloom.value = this.bloomStrength;
    } else {
      p.tBloom.value = this.bloomA.texture;
      p.uBloom.value = 0;
    }

    p.uMode.value = 2; p.tScene.value = this.sceneRT.texture;
    p.uTexel.value.set(1 / this.rw, 1 / this.rh);
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }
}

// ---------------------------------------------------------------------------
//  Settings, remembered between runs.
// ---------------------------------------------------------------------------
const SETTINGS_STORE = 'honeyhan-reforged-settings-1';
const settings = {
  quality: 'medium', fov: 78, sensitivity: 1.0, grain: true,
  headbob: true, shake: true, hints: true, minimap: true,
  autoQuality: true, autoLevel: 0,   // W12: Auto drops below `quality` when frames are slow (core/perf.js); autoLevel is where it last settled
};
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_STORE)) || {}); } catch (e) {}
function saveSettings() { try { localStorage.setItem(SETTINGS_STORE, JSON.stringify(settings)); } catch (e) {} }
