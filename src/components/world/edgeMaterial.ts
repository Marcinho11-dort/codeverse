import * as THREE from 'three';

/**
 * Line material whose brightness pulses travel from importer → imported file,
 * so dependency direction is readable at a glance. Attribute `t` is 0..1 along each arc.
 */
export function createEdgeMaterial(opacity: number, speed: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: opacity }, uSpeed: { value: speed } },
    vertexShader: /* glsl */ `
      attribute float t;
      attribute vec3 color;
      varying float vT;
      varying vec3 vColor;
      void main() {
        vT = t;
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpeed;
      varying float vT;
      varying vec3 vColor;
      void main() {
        float phase = fract(vT - uTime * uSpeed);
        float pulse = smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.12, 0.35, phase));
        float a = uOpacity * (0.35 + 1.4 * pulse);
        gl_FragColor = vec4(vColor * (0.7 + 0.9 * pulse), a);
      }`,
  });
}

/** Samples a raised quadratic Bézier between two points into line-segment pairs. */
export function writeArc(
  pos: Float32Array, col: Float32Array, tt: Float32Array, offset: number,
  a: THREE.Vector3, b: THREE.Vector3, cA: THREE.Color, cB: THREE.Color, segments: number,
): number {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const lift = Math.min(28, a.distanceTo(b) * 0.38 + 1.5);
  mid.y = Math.max(a.y, b.y) + lift;
  const p = new THREE.Vector3();
  const prev = a.clone();
  const c = new THREE.Color();
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const t0 = (i - 1) / segments;
    const u = 1 - t;
    p.set(u * u * a.x + 2 * u * t * mid.x + t * t * b.x, u * u * a.y + 2 * u * t * mid.y + t * t * b.y, u * u * a.z + 2 * u * t * mid.z + t * t * b.z);
    const k = offset * 3;
    pos[k] = prev.x; pos[k + 1] = prev.y; pos[k + 2] = prev.z;
    pos[k + 3] = p.x; pos[k + 4] = p.y; pos[k + 5] = p.z;
    c.copy(cA).lerp(cB, t0); col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
    c.copy(cA).lerp(cB, t); col[k + 3] = c.r; col[k + 4] = c.g; col[k + 5] = c.b;
    tt[offset] = t0; tt[offset + 1] = t;
    offset += 2;
    prev.copy(p);
  }
  return offset;
}
