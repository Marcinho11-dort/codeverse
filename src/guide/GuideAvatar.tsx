import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { useStore, type GuideState } from '../store';

/** The original companion robot from the portfolio (3dcompanion.glb), used unmodified. */
const MODEL_URL = `${import.meta.env.BASE_URL}models/companion.glb`;

const STATE_GLOW: Record<GuideState, { color: string; intensity: number }> = {
  idle: { color: '#7dffb0', intensity: 2.2 },
  listening: { color: '#4de1ff', intensity: 5 },
  thinking: { color: '#ffb547', intensity: 3.5 },
  speaking: { color: '#c6ff3d', intensity: 4.5 },
};

function Companion({ state }: { state: GuideState }) {
  const { scene, animations } = useGLTF(MODEL_URL);
  const root = useRef<THREE.Group>(null);
  // Clone so the hero and explorer can each mount their own instance.
  const model = useMemo(() => scene.clone(true), [scene]);
  const { actions, mixer } = useAnimations(animations, root);

  // Glow materials (eyes, antenna tips) are cloned so we can tint them per state.
  const glowMats = useMemo(() => {
    const mats: THREE.MeshStandardMaterial[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as THREE.MeshStandardMaterial;
      if (m?.name === 'EyeGlow' || /Glow/.test(mesh.name)) {
        const c = m.clone();
        mesh.material = c;
        mats.push(c);
      }
    });
    return mats;
  }, [model]);

  // Fit the model to a consistent height regardless of export scale.
  const fit = useMemo(() => {
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = 2.2 / Math.max(size.y, 0.001);
    return { s, offset: new THREE.Vector3(-center.x * s, -box.min.y * s, -center.z * s) };
  }, [model]);

  useEffect(() => {
    // Play the model's own baked animation clips together, as authored.
    Object.values(actions).forEach((a) => a?.reset().setLoop(THREE.LoopRepeat, Infinity).play());
    return () => { Object.values(actions).forEach((a) => a?.stop()); };
  }, [actions]);

  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const on = (e: PointerEvent) => { pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 }; };
    window.addEventListener('pointermove', on);
    return () => window.removeEventListener('pointermove', on);
  }, []);

  const glowColor = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const g = root.current;
    if (!g) return;
    mixer.timeScale = state === 'speaking' ? 1.6 : state === 'thinking' ? 0.6 : 1;
    // Procedural layer on the wrapper only, so baked animation stays intact.
    const targetYaw = pointer.current.x * 0.45 + (state === 'thinking' ? Math.sin(t * 0.8) * 0.25 : 0);
    const targetPitch = pointer.current.y * 0.12 + (state === 'listening' ? -0.08 : 0) + (state === 'speaking' ? Math.sin(t * 9) * 0.025 : 0);
    g.rotation.y += (targetYaw - g.rotation.y) * Math.min(1, dt * 4);
    g.rotation.x += (targetPitch - g.rotation.x) * Math.min(1, dt * 4);
    g.position.y = Math.sin(t * 1.6) * 0.04 + (state === 'listening' ? 0.05 : 0);
    const glow = STATE_GLOW[state];
    glowColor.set(glow.color);
    const pulse = state === 'speaking' ? 0.65 + Math.abs(Math.sin(t * 11)) * 0.6 : state === 'listening' ? 0.8 + Math.sin(t * 5) * 0.3 : 1;
    for (const m of glowMats) {
      m.emissive.lerp(glowColor, Math.min(1, dt * 6));
      m.emissiveIntensity = glow.intensity * pulse;
    }
  });

  return (
    <group ref={root}>
      <group scale={fit.s} position={fit.offset}>
        <primitive object={model} />
      </group>
    </group>
  );
}

useGLTF.preload(MODEL_URL);

export default function GuideAvatar({ className }: { className?: string }) {
  const state = useStore((s) => s.guide.state);
  return (
    <div className={className}>
      <Canvas dpr={[1, 2]} camera={{ position: [0, 1.25, 4.2], fov: 30 }} onCreated={({ camera }) => camera.lookAt(0, 1.05, 0)} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[2, 4, 3]} intensity={2.2} />
        <pointLight position={[-2, 1.5, 2]} intensity={6} color="#4de1ff" />
        <pointLight position={[2, 0.5, -1]} intensity={4} color="#c6ff3d" />
        <Suspense fallback={null}>
          <group position={[0, 0.05, 0]}>
            <Companion state={state} />
          </group>
        </Suspense>
      </Canvas>
    </div>
  );
}
