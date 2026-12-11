import { memo, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, Html, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';

type OrbitControlsImpl = { target: THREE.Vector3; update(): void };
import { useStore, type LoadedRepo } from '../../store';
import { LANG_COLORS } from '../../core/lang';
import { createEdgeMaterial, writeArc } from './edgeMaterial';

export type WorldMode = 'hero' | 'explore';

const C_SELECTED = new THREE.Color('#f4ffe0');
const C_OUT = new THREE.Color('#4de1ff');
const C_IN = new THREE.Color('#ffb547');
const C_HIGHLIGHT = new THREE.Color('#c6ff3d');
const C_DIM = new THREE.Color('#1a2027');

function useVisibility(repo: LoadedRepo) {
  const hiddenLangs = useStore((s) => s.hiddenLangs);
  const dirFilter = useStore((s) => s.dirFilter);
  return useMemo(() => {
    const vis = new Set<string>();
    for (const p of repo.graph.order) {
      const f = repo.graph.files[p];
      if (hiddenLangs.includes(f.lang)) continue;
      if (dirFilter && !(p === dirFilter || p.startsWith(`${dirFilter}/`))) continue;
      vis.add(p);
    }
    return vis;
  }, [repo, hiddenLangs, dirFilter]);
}

/** Selection neighbourhood: which files to emphasise and how. */
function useEmphasis(repo: LoadedRepo) {
  const selected = useStore((s) => s.selected);
  const highlight = useStore((s) => s.highlight);
  return useMemo(() => {
    const role = new Map<string, 'selected' | 'out' | 'in' | 'highlight'>();
    if (highlight) for (const p of highlight.paths) role.set(p, 'highlight');
    if (selected) {
      for (const e of repo.index.out.get(selected) ?? []) role.set(e.to, 'out');
      for (const e of repo.index.in.get(selected) ?? []) if (!role.has(e.from)) role.set(e.from, 'in');
      role.set(selected, 'selected');
    }
    return { role, active: role.size > 0 };
  }, [repo, selected, highlight]);
}

const tmpObj = new THREE.Object3D();

const Nodes = memo(function Nodes({ repo, visible, interactive }: { repo: LoadedRepo; visible: Set<string>; interactive: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const paths = repo.graph.order;
  const { role, active } = useEmphasis(repo);
  const hover = useStore((s) => s.hover);
  const select = useStore((s) => s.select);

  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.15 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGlow = { value: 0.55 };
      shader.fragmentShader = 'uniform float uGlow;\n' + shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance += vColor.rgb * uGlow;\n#endif',
      );
    };
    return m;
  }, []);
  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 2), []);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const col = new THREE.Color();
    paths.forEach((p, i) => {
      const n = repo.layout.nodes.get(p)!;
      const f = repo.graph.files[p];
      const show = visible.has(p);
      const r = role.get(p);
      const scale = show ? n.r * (r === 'selected' ? 1.35 : 1) : 0;
      tmpObj.position.set(n.x, n.y, n.z);
      tmpObj.scale.setScalar(scale);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
      const analyzed = f.status === 'parsed' || f.status === 'parse-error';
      col.set(LANG_COLORS[f.lang]);
      if (!analyzed) col.multiplyScalar(0.45);
      if (active) {
        if (r === 'selected') col.copy(C_SELECTED).multiplyScalar(1.6);
        else if (r === 'out') col.copy(C_OUT).multiplyScalar(1.3);
        else if (r === 'in') col.copy(C_IN).multiplyScalar(1.3);
        else if (r === 'highlight') col.copy(C_HIGHLIGHT).multiplyScalar(1.3);
        else col.copy(C_DIM);
      }
      mesh.setColorAt(i, col);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [repo, paths, visible, role, active]);

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined) return;
    const p = paths[e.instanceId];
    if (visible.has(p)) { hover(p); document.body.style.cursor = 'pointer'; }
  };
  const onOut = () => { hover(null); document.body.style.cursor = ''; };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!interactive || e.instanceId === undefined || e.delta > 4) return;
    const p = paths[e.instanceId];
    if (visible.has(p)) select(p, true);
  };

  return (
    <instancedMesh
      key={paths.length}
      ref={ref}
      args={[geometry, material, paths.length]}
      onPointerMove={onMove}
      onPointerOut={onOut}
      onClick={onClick}
    />
  );
});

const Zones = memo(function Zones({ repo, visible }: { repo: LoadedRepo; visible: Set<string> }) {
  const discRef = useRef<THREE.InstancedMesh>(null);
  const zones = useMemo(() => repo.layout.zones.filter((z) => z.depth > 0), [repo]);
  const dirFilter = useStore((s) => s.dirFilter);

  const ringGeo = useMemo(() => {
    const SEG = 72;
    const pos = new Float32Array(zones.length * SEG * 6);
    let k = 0;
    for (const z of zones) {
      for (let i = 0; i < SEG; i++) {
        const a0 = (i / SEG) * Math.PI * 2; const a1 = ((i + 1) / SEG) * Math.PI * 2;
        pos.set([z.x + Math.cos(a0) * z.r, z.y + 0.06, z.z + Math.sin(a0) * z.r, z.x + Math.cos(a1) * z.r, z.y + 0.06, z.z + Math.sin(a1) * z.r], k);
        k += 6;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [zones]);

  useEffect(() => {
    const mesh = discRef.current;
    if (!mesh) return;
    const col = new THREE.Color();
    zones.forEach((z, i) => {
      const inFilter = !dirFilter || z.path === dirFilter || z.path.startsWith(`${dirFilter}/`);
      tmpObj.position.set(z.x, z.y - 0.05, z.z);
      tmpObj.scale.set(z.r, 1, z.r);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
      const shade = 0.07 + Math.min(z.depth, 6) * 0.018;
      col.setRGB(shade * 0.9, shade * 1.05, shade * 1.15);
      if (!inFilter) col.multiplyScalar(0.35);
      mesh.setColorAt(i, col);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [zones, dirFilter, visible]);

  if (!zones.length) return null;
  return (
    <group>
      <instancedMesh key={zones.length} ref={discRef} args={[undefined, undefined, zones.length]} raycast={() => null}>
        <cylinderGeometry args={[1, 1, 0.1, 64, 1]} />
        <meshStandardMaterial roughness={0.9} metalness={0.05} transparent opacity={0.92} />
      </instancedMesh>
      <lineSegments geometry={ringGeo} raycast={() => null}>
        <lineBasicMaterial color="#2c3a46" transparent opacity={0.9} />
      </lineSegments>
    </group>
  );
});

const Edges = memo(function Edges({ repo, visible, mode }: { repo: LoadedRepo; visible: Set<string>; mode: WorldMode }) {
  const edgeMode = useStore((s) => s.edgeMode);
  const hideTypeOnly = useStore((s) => s.hideTypeOnly);
  const selected = useStore((s) => s.selected);
  const highlight = useStore((s) => s.highlight);
  const baseMat = useMemo(() => createEdgeMaterial(0.16, 0.25), []);
  const hiMat = useMemo(() => createEdgeMaterial(0.95, 0.7), []);

  const build = (edges: typeof repo.graph.edges, colorFor: (e: (typeof edges)[number]) => [THREE.Color, THREE.Color], segments: number) => {
    const n = edges.length * segments * 2;
    const pos = new Float32Array(n * 3); const col = new Float32Array(n * 3); const tt = new Float32Array(n);
    const a = new THREE.Vector3(); const b = new THREE.Vector3();
    let off = 0;
    for (const e of edges) {
      const na = repo.layout.nodes.get(e.from)!; const nb = repo.layout.nodes.get(e.to)!;
      a.set(na.x, na.y, na.z); b.set(nb.x, nb.y, nb.z);
      const [ca, cb] = colorFor(e);
      off = writeArc(pos, col, tt, off, a, b, ca, cb, segments);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('t', new THREE.BufferAttribute(tt, 1));
    return g;
  };

  const usable = useMemo(
    () => repo.graph.edges.filter((e) => visible.has(e.from) && visible.has(e.to) && !(hideTypeOnly && e.typeOnly)),
    [repo, visible, hideTypeOnly],
  );

  const baseGeo = useMemo(() => {
    if (edgeMode !== 'all') return null;
    const MAX = 6000;
    const list = usable.length > MAX ? usable.slice(0, MAX) : usable;
    const ca = new THREE.Color('#3f6f86'); const cb = new THREE.Color('#9fd8c4');
    return build(list, () => [ca, cb], list.length > 2500 ? 6 : 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usable, edgeMode]);

  const hiGeo = useMemo(() => {
    if (edgeMode === 'none') return null;
    let list: typeof usable = [];
    if (selected) list = usable.filter((e) => e.from === selected || e.to === selected);
    else if (highlight) { const s = new Set(highlight.paths); list = usable.filter((e) => s.has(e.from) && s.has(e.to)); }
    if (!list.length) return null;
    return build(list, (e) => (e.from === selected ? [C_SELECTED, C_OUT] : e.to === selected ? [C_IN, C_SELECTED] : [C_HIGHLIGHT, C_HIGHLIGHT]), 24);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usable, selected, highlight, edgeMode]);

  useEffect(() => () => { baseGeo?.dispose(); }, [baseGeo]);
  useEffect(() => () => { hiGeo?.dispose(); }, [hiGeo]);

  useFrame((_, dt) => {
    baseMat.uniforms.uTime.value += dt;
    hiMat.uniforms.uTime.value += dt;
    const target = selected || highlight ? 0.05 : mode === 'hero' ? 0.22 : 0.16;
    baseMat.uniforms.uOpacity.value += (target - baseMat.uniforms.uOpacity.value) * Math.min(1, dt * 6);
  });

  return (
    <group>
      {baseGeo && <lineSegments geometry={baseGeo} material={baseMat} raycast={() => null} />}
      {hiGeo && <lineSegments geometry={hiGeo} material={hiMat} raycast={() => null} />}
    </group>
  );
});

function EntryHalos({ repo, visible }: { repo: LoadedRepo; visible: Set<string> }) {
  const entries = useMemo(() => {
    const ids = new Set<string>();
    for (const id of ['entry-verified', 'entry-heuristic']) repo.insights.find((i) => i.id === id)?.items.forEach((x) => ids.add(x.path));
    return [...ids].filter((p) => repo.layout.nodes.has(p));
  }, [repo]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((c, i) => { c.rotation.z = clock.elapsedTime * 0.6 + i; });
  });
  return (
    <group ref={group}>
      {entries.filter((p) => visible.has(p)).map((p) => {
        const n = repo.layout.nodes.get(p)!;
        return (
          <mesh key={p} position={[n.x, n.y, n.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <torusGeometry args={[n.r * 1.9, Math.max(0.05, n.r * 0.08), 8, 48, Math.PI * 1.6]} />
            <meshBasicMaterial color="#c6ff3d" toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

function Labels({ repo, visible, mode }: { repo: LoadedRepo; visible: Set<string>; mode: WorldMode }) {
  const hovered = useStore((s) => s.hovered);
  const selected = useStore((s) => s.selected);
  const focusZone = useStore((s) => s.focusZone);
  const zoneLabels = useMemo(() => {
    const zs = repo.layout.zones.filter((z) => z.depth > 0 && z.depth <= 3).sort((a, b) => b.r - a.r);
    return mode === 'hero' ? [] : zs.slice(0, 28);
  }, [repo, mode]);

  const nodeLabel = (p: string, kind: 'hover' | 'selected') => {
    const n = repo.layout.nodes.get(p);
    const f = repo.graph.files[p];
    if (!n || !f || !visible.has(p)) return null;
    const deps = repo.index.in.get(p)?.length ?? 0;
    const imps = repo.index.out.get(p)?.length ?? 0;
    return (
      <Html portal={labelLayer} key={`${kind}-${p}`} position={[n.x, n.y + n.r + 0.6, n.z]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
        <div className={`node-tag ${kind}`}>
          <span className="node-tag-name">{f.name}</span>
          <span className="node-tag-meta">{f.loc ? `${f.loc} loc · ` : ''}↓{imps} ↑{deps}</span>
        </div>
      </Html>
    );
  };

  return (
    <>
      {zoneLabels.map((z) => (
        <Html portal={labelLayer} key={z.path} position={[z.x, z.y + 0.2, z.z + z.r]} center zIndexRange={[5, 0]} distanceFactor={mode === 'hero' ? 90 : undefined}>
          <button className={`zone-tag depth-${Math.min(z.depth, 3)}`} onClick={() => mode === 'explore' && focusZone(z.path)} tabIndex={-1}>
            {z.name}/<span>{z.fileCount}</span>
          </button>
        </Html>
      ))}
      {mode === 'explore' && selected && nodeLabel(selected, 'selected')}
      {hovered && hovered !== selected && nodeLabel(hovered, 'hover')}
    </>
  );
}

const DEFAULT_CAM = new THREE.Vector3(0, 78, 112);

function CameraRig({ repo, mode }: { repo: LoadedRepo; mode: WorldMode }) {
  const focus = useStore((s) => s.focus);
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: OrbitControlsImpl | null };
  const anim = useRef<{ fromPos: THREE.Vector3; toPos: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t: number } | null>(null);

  useEffect(() => {
    if (!controls || !focus || mode !== 'explore') return;
    let toT = new THREE.Vector3();
    let dist: number;
    if (focus.kind === 'reset') {
      anim.current = { fromPos: camera.position.clone(), toPos: DEFAULT_CAM.clone(), fromT: controls.target.clone(), toT, t: 0 };
      return;
    }
    if (focus.kind === 'node' && focus.target) {
      const n = repo.layout.nodes.get(focus.target);
      if (!n) return;
      toT = new THREE.Vector3(n.x, n.y, n.z);
      dist = Math.max(16, n.r * 14);
    } else if (focus.kind === 'zone' && focus.target !== undefined) {
      const z = repo.layout.zones.find((x) => x.path === focus.target);
      if (!z) return;
      toT = new THREE.Vector3(z.x, z.y, z.z);
      dist = Math.max(12, z.r * 2.4);
    } else if (focus.kind === 'paths' && focus.paths?.length) {
      const box = new THREE.Box3();
      for (const p of focus.paths) { const n = repo.layout.nodes.get(p); if (n) box.expandByPoint(new THREE.Vector3(n.x, n.y, n.z)); }
      if (box.isEmpty()) return;
      box.getCenter(toT);
      dist = Math.max(24, box.getSize(new THREE.Vector3()).length() * 1.1);
    } else return;
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.35) { dir.y = 0.55; dir.normalize(); }
    anim.current = { fromPos: camera.position.clone(), toPos: toT.clone().add(dir.multiplyScalar(dist)), fromT: controls.target.clone(), toT, t: 0 };
  }, [focus, controls, camera, repo, mode]);

  useFrame((_, dt) => {
    const a = anim.current;
    if (!a || !controls) return;
    a.t = Math.min(1, a.t + dt / 1.1);
    const k = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
    camera.position.lerpVectors(a.fromPos, a.toPos, k);
    controls.target.lerpVectors(a.fromT, a.toT, k);
    controls.update();
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

function Scene({ repo, mode }: { repo: LoadedRepo; mode: WorldMode }) {
  const visible = useVisibility(repo);
  const select = useStore((s) => s.select);
  const setHighlight = useStore((s) => s.setHighlight);
  return (
    <>
      <color attach="background" args={['#07090b']} />
      <fog attach="fog" args={['#07090b', 140, 320]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[60, 120, 40]} intensity={1.4} color="#e8f4ff" />
      <pointLight position={[-80, 40, -60]} intensity={2500} color="#4de1ff" distance={260} />
      <pointLight position={[80, 30, 80]} intensity={1800} color="#c6ff3d" distance={240} />
      <Grid
        position={[0, -0.2, 0]} args={[400, 400]} cellSize={2} cellThickness={0.5} cellColor="#141b22"
        sectionSize={20} sectionThickness={0.9} sectionColor="#1d2a33" fadeDistance={260} fadeStrength={1.6} infiniteGrid
      />
      <Zones repo={repo} visible={visible} />
      <Nodes repo={repo} visible={visible} interactive={mode === 'explore'} />
      <Edges repo={repo} visible={visible} mode={mode} />
      <EntryHalos repo={repo} visible={visible} />
      <Labels repo={repo} visible={visible} mode={mode} />
      <OrbitControls
        makeDefault enableDamping dampingFactor={0.08} maxDistance={320} minDistance={3}
        maxPolarAngle={Math.PI * 0.49} autoRotate={mode === 'hero'} autoRotateSpeed={0.35}
        enableZoom={mode === 'explore'} enablePan={mode === 'explore'}
      />
      <CameraRig repo={repo} mode={mode} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.85} luminanceThreshold={0.55} luminanceSmoothing={0.3} mipmapBlur />
        <Vignette offset={0.25} darkness={0.75} />
      </EffectComposer>
      {mode === 'explore' && <MissHandler onMiss={() => { select(null); setHighlight(null); }} />}
    </>
  );
}

function MissHandler({ onMiss }: { onMiss: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    // Deselect on a click on empty space (not a drag).
    let down: { x: number; y: number } | null = null;
    const el = gl.domElement;
    const pd = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const pu = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4 && !useStore.getState().hovered) onMiss();
      down = null;
    };
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointerup', pu);
    return () => { el.removeEventListener('pointerdown', pd); el.removeEventListener('pointerup', pu); };
  }, [gl, onMiss]);
  return null;
}

export default function CodeWorld({ repo, mode, onCanvas }: { repo: LoadedRepo; mode: WorldMode; onCanvas?: (c: HTMLCanvasElement) => void }) {
  return (
    <Canvas
      className="world-canvas"
      dpr={[1, 2]}
      camera={{ position: mode === 'hero' ? [0, 62, 96] : DEFAULT_CAM.toArray(), fov: 42, near: 0.5, far: 900 }}
      gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => onCanvas?.(gl.domElement)}
    >
      <Scene repo={repo} mode={mode} />
    </Canvas>
  );
}

/**
 * HTML labels render into one persistent, viewport-sized layer instead of the canvas
 * container: drei's <Html> otherwise throws removeChild errors when the Canvas unmounts.
 */
const labelLayer = { current: (() => {
  if (typeof document === 'undefined') return null as unknown as HTMLElement;
  let el = document.getElementById('cv-labels');
  if (!el) { el = document.createElement('div'); el.id = 'cv-labels'; document.body.appendChild(el); }
  return el;
})() };
