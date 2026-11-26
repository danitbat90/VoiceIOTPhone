export function attachGaiaWater(canvas, surface, rippleEl) {
  if (!canvas || !surface) {
    return { tap() {}, turn() {}, setEnabled() {}, destroy() {} };
  }

  const MAX_TAPS = 5;
  const MAX_RESOLUTION = 512;
  const FRAME_INTERVAL = 1000 / 32; // Smooth ~32fps cap for Raspberry Pi 5 efficiency

  let gl = null;
  let program = null;
  let uniforms = {};
  let enabled = true;
  let rafId = 0;
  let lastFrameTime = 0;
  let startTime = performance.now();

  // Rotational inertia when the UI turns toward a diner
  let swirlAngle = 0;
  let swirlVelocity = 0;
  let lastSimTime = performance.now();

  // Active tap wave-trains: { x, y, t0, seed, strength }
  const taps = [];

  const VERTEX_SHADER = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Natural, serene water caustics with calm outward swells
  const FRAGMENT_SHADER = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    varying vec2 v_uv;

    uniform float u_time;
    uniform float u_swirl;
    uniform vec4 u_taps[${MAX_TAPS}];
    uniform float u_tapSeeds[${MAX_TAPS}];

    mat2 rot(float a) {
      float c = cos(a), s = sin(a);
      return mat2(c, -s, s, c);
    }

    void addWave(vec2 q, vec2 k, float a, float ph, inout float hx, inout float hy, inout float hxy) {
      float c = -a * cos(dot(k, q) + ph);
      hx += c * k.x * k.x;
      hy += c * k.y * k.y;
      hxy += c * k.x * k.y;
    }

    void main() {
      vec2 p = vec2(v_uv.x, 1.0 - v_uv.y);
      vec2 centered = p - 0.5;
      float radius = length(centered) * 2.0;
      if (radius > 1.05) {
        gl_FragColor = vec4(0.0);
        return;
      }

      // Gentle rotational swirl when turned toward a diner
      float swirl = u_swirl * smoothstep(0.25, 0.95, radius);
      vec2 pr = rot(swirl) * centered;
      float theta = atan(pr.y, pr.x + 0.00001);

      // Deep inward fade keeping the center calm, building into perimeter waves
      float edge = pow(smoothstep(0.38, 0.94, radius), 1.5) * (1.0 - smoothstep(0.985, 1.035, radius));

      float t = u_time * 0.52;

      // Crossing wave domain coordinate with gentle drift
      vec2 q = p + vec2(0.038 * sin(p.y * 7.0 + t * 0.5), 0.032 * sin(p.x * 8.0 - t * 0.45));
      q *= 1.45;

      // 1. Natural crossing surface wave curvature (produces organic optical caustics)
      float hx = 0.0, hy = 0.0, hxy = 0.0;
      addWave(q, vec2(8.4, 3.2),   0.0058, t * 0.7 + 0.6,   hx, hy, hxy);
      addWave(q, vec2(-4.2, 9.6),  0.0036, -t * 0.55 + 1.8, hx, hy, hxy);
      addWave(q, vec2(6.8, -7.8),  0.0032, t * 0.45 + 3.4,  hx, hy, hxy);
      addWave(q, vec2(12.0, 5.0),  0.0008, -t * 0.35 + 2.3, hx, hy, hxy);
      addWave(q, vec2(-9.0, 13.0), 0.0006, t * 0.4 + 5.1,   hx, hy, hxy);
      addWave(q, vec2(2.6, 5.2),   0.0026, t * 0.25,        hx, hy, hxy);

      hx *= 1.15;
      hy *= 1.15;
      hxy *= 1.15;

      // 2. Cascading tap ripples (multi-ring wave packet)
      float tapLight = 0.0;
      float tapShadow = 0.0;

      for (int i = 0; i < ${MAX_TAPS}; i++) {
        vec4 tap = u_taps[i];
        float age = tap.z;
        float strength = tap.w;
        if (age >= 0.0 && age < 3.2 && strength > 0.001) {
          float seed = u_tapSeeds[i];
          vec2 dp = p - tap.xy;

          vec2 rotDp = rot(seed) * dp;
          rotDp.x *= 1.04;
          rotDp.y *= 0.96;
          float ang = atan(rotDp.y, rotDp.x + 0.00001);
          float wobble = 1.0 + 0.024 * sin(ang * 3.0 + seed) + 0.012 * cos(ang * 5.0 - seed * 1.5);
          float dist = length(rotDp) * wobble;

          float front = age * 0.24;
          float delta = dist - front;

          float width = 0.065 + age * 0.052;
          float env = exp(-pow(delta / width, 2.0));
          float fade = exp(-age * 1.15) * smoothstep(0.0, 0.07, age) * strength;
          float centerSoft = smoothstep(0.006, 0.045, dist);

          float wavePhase = dist * 52.0 - age * 15.5;
          float w1 = sin(wavePhase);
          float w2 = sin(wavePhase * 1.4 + 0.8);
          float crest = pow(max(0.0, w1 * 0.8 + w2 * 0.2), 2.0);
          float trough = pow(max(0.0, -sin(wavePhase + 0.38)), 1.6);

          float localAmp = env * fade * centerSoft;
          tapLight += localAmp * crest * 0.14;
          tapShadow += localAmp * trough * 0.045;

          vec2 dir = dp / max(length(dp), 0.001);
          float curv = localAmp * cos(wavePhase) * 0.28;
          hx += curv * dir.x * dir.x;
          hy += curv * dir.y * dir.y;
          hxy += curv * dir.x * dir.y;
        }
      }

      // Compute optical caustic determinant (focusing of refracted light)
      float det = (1.0 + hx) * (1.0 + hy) - hxy * hxy;
      float focus = exp(-abs(det) / 0.065);
      float shoulder = exp(-abs(det + 0.16) * 5.5);

      // 3. Gentle, broad organic swells traveling outward towards the perimeter
      float outFlow = t * 0.95;
      float phase = radius * 13.5 - outFlow + 1.4 * sin(theta * 3.0 + t * 0.4) + 0.7 * sin(theta * 5.0 - t * 0.3);
      float ridge = sin(phase) + 0.28 * sin(theta * 4.0 - radius * 7.0 + t * 0.3);
      float band = exp(-pow(ridge / 0.34, 2.0));
      float shade = exp(-pow((sin(phase + 0.28) + 0.22 * sin(theta * 4.0 - radius * 7.0 + t * 0.3)) / 0.48, 2.0));
      float variation = 0.65 + 0.22 * sin(theta * 4.0 + radius * 5.0 + t * 0.3) + 0.15 * sin(theta * 6.0 - radius * 4.0 - t * 0.25);

      // Combine into believable, calm yet moving water refraction
      float idleWater = edge * (
        variation * (0.13 * band - 0.03 * shade) +
        0.11 * focus -
        0.024 * shoulder -
        0.012
      );

      float rimMask = 1.0 - smoothstep(0.985, 1.04, radius);
      float water = idleWater + (tapLight - tapShadow) * rimMask;

      vec3 hiColor = vec3(1.0, 1.0, 0.985);
      vec3 loColor = vec3(0.55, 0.47, 0.34);

      float alpha = water >= 0.0
        ? min(water * 6.5, 0.60)
        : min(-water * 2.0, 0.15);

      vec3 color = water >= 0.0 ? hiColor : loColor;
      gl_FragColor = vec4(color, alpha);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('GAIA water shader error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function initWebGL() {
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false
      });
    } catch {
      gl = null;
    }
    if (!gl) return false;

    const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return false;

    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;

    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    uniforms.time = gl.getUniformLocation(program, 'u_time');
    uniforms.swirl = gl.getUniformLocation(program, 'u_swirl');
    uniforms.taps = gl.getUniformLocation(program, 'u_taps[0]') || gl.getUniformLocation(program, 'u_taps');
    uniforms.tapSeeds = gl.getUniformLocation(program, 'u_tapSeeds[0]') || gl.getUniformLocation(program, 'u_tapSeeds');

    resize();
    surface.classList.add('water-ready');
    return true;
  }

  function resize() {
    if (!gl) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(256, Math.min(MAX_RESOLUTION, Math.round((rect.width || 512) * dpr)));
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
      gl.viewport(0, 0, size, size);
    }
  }

  function triggerCssFallbackRipple(nx, ny) {
    if (!rippleEl) return;
    rippleEl.style.left = (nx * 100) + '%';
    rippleEl.style.top = (ny * 100) + '%';
    rippleEl.style.setProperty('--ripple-angle', Math.round(Math.random() * 180) + 'deg');
    rippleEl.classList.remove('show');
    void rippleEl.offsetWidth;
    rippleEl.classList.add('show');
  }

  function render(now) {
    if (!enabled || document.hidden) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(render);

    if (now - lastFrameTime < FRAME_INTERVAL) return;
    lastFrameTime = now;

    const dt = Math.min(0.06, (now - lastSimTime) * 0.001);
    lastSimTime = now;

    // Spring-damper physics for rotational water slosh
    const spring = -3.8 * swirlAngle - 2.4 * swirlVelocity;
    swirlVelocity += spring * dt;
    swirlAngle += swirlVelocity * dt;
    if (Math.abs(swirlAngle) < 0.0001 && Math.abs(swirlVelocity) < 0.0001) {
      swirlAngle = 0;
      swirlVelocity = 0;
    }

    const elapsed = (now - startTime) * 0.001;
    const tapData = new Float32Array(MAX_TAPS * 4);
    const seedData = new Float32Array(MAX_TAPS);

    for (let i = taps.length - 1; i >= 0; i--) {
      if (elapsed - taps[i].t0 > 3.2) taps.splice(i, 1);
    }

    for (let i = 0; i < MAX_TAPS; i++) {
      const idx = i * 4;
      if (i < taps.length) {
        const tap = taps[i];
        tapData[idx] = tap.x;
        tapData[idx + 1] = tap.y;
        tapData[idx + 2] = elapsed - tap.t0;
        tapData[idx + 3] = tap.strength;
        seedData[i] = tap.seed;
      } else {
        tapData[idx + 2] = -1.0;
        tapData[idx + 3] = 0.0;
      }
    }

    gl.uniform1f(uniforms.time, elapsed);
    gl.uniform1f(uniforms.swirl, swirlAngle);
    gl.uniform4fv(uniforms.taps, tapData);
    gl.uniform1fv(uniforms.tapSeeds, seedData);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function startLoop() {
    if (!gl || rafId || !enabled || document.hidden) return;
    lastSimTime = performance.now();
    rafId = requestAnimationFrame(render);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const hasWebGL = initWebGL();
  let resizeObserver = null;
  const onResize = () => resize();
  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else startLoop();
  };
  const onContextLost = (event) => {
    event.preventDefault();
    stopLoop();
    surface.classList.remove('water-ready');
  };
  const onContextRestored = () => {
    if (initWebGL()) startLoop();
  };
  if (hasWebGL) {
    window.addEventListener('resize', onResize, { passive: true });
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(surface);
    }
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    startLoop();
  }

  return {
    tap(nx, ny) {
      if (!enabled) return;
      const x = Math.max(0.05, Math.min(0.95, nx));
      const y = Math.max(0.05, Math.min(0.95, ny));
      if (hasWebGL) {
        const elapsed = (performance.now() - startTime) * 0.001;
        if (taps.length >= MAX_TAPS) taps.shift();
        taps.push({
          x,
          y,
          t0: elapsed,
          seed: (Math.random() * 6.283) - 3.1415,
          strength: 1.0
        });
        startLoop();
      } else {
        triggerCssFallbackRipple(x, y);
      }
    },
    turn(deltaDegrees) {
      if (!enabled || !hasWebGL) return;
      const clamped = Math.max(-120, Math.min(120, deltaDegrees));
      swirlVelocity += (clamped * Math.PI / 180) * 0.22;
      startLoop();
    },
    setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
      if (enabled) startLoop();
      else stopLoop();
    },
    destroy() {
      enabled = false;
      stopLoop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      resizeObserver?.disconnect();
      surface.classList.remove('water-ready');
    },
  };
}
