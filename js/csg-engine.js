import * as THREE from 'three';
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg';
import { normalizeGeometry } from './geometry-utils.js';
import { buildComponentParts } from './component-factory.js';
import { normalToQuaternion } from './host-engine.js';

const bvhEvaluator = new Evaluator();
bvhEvaluator.useGroups = false;

let ManifoldClass = null;
let MeshClass = null;
let ErrorEnum = null;
let manifoldReady = false;

export const csgStats = {
  manifoldOps: 0,
  fallbackOps: 0,
};

/**
 * Initialize manifold-3d WASM (exact watertight CAD boolean kernel).
 * Falls back gracefully to three-bvh-csg if WASM cannot be loaded.
 */
export async function initCSG() {
  if (manifoldReady) return true;
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/manifold-3d@3.0.0/manifold.js');
    const Module = mod.default || mod;
    const wasm = await Module({
      locateFile: (path) => `https://cdn.jsdelivr.net/npm/manifold-3d@3.0.0/${path}`,
    });
    if (typeof wasm.setup === 'function') {
      wasm.setup();
    }
    ManifoldClass = wasm.Manifold;
    MeshClass = wasm.Mesh;
    ErrorEnum = wasm.Error || null;
    manifoldReady = Boolean(ManifoldClass && MeshClass);
    if (manifoldReady) {
      // Self-test Manifold with a quick cube subtraction so we know the exact API works
      const a = ManifoldClass.cube([10, 10, 10], true);
      const b = ManifoldClass.cube([4, 4, 20], true);
      const c = a.subtract(b);
      const vol = c.volume();
      a.delete();
      b.delete();
      c.delete();
      console.log(`Casey: manifold-3d WASM verified (self-test vol=${vol.toFixed(1)} mm³)`);
    }
  } catch (err) {
    console.warn('manifold-3d WASM unavailable, falling back to three-bvh-csg:', err);
    manifoldReady = false;
  }
  return manifoldReady;
}

function isManifoldStatusOk(m) {
  if (!m) return false;
  if (typeof m.status === 'function') {
    const st = m.status();
    const ok =
      st === 0 ||
      st === 'NoError' ||
      (ErrorEnum && st === ErrorEnum.NoError) ||
      (st && typeof st === 'object' && st.value === 0);
    if (!ok) return false;
  }
  if (typeof m.isEmpty === 'function' && m.isEmpty()) return false;
  return m.volume() > 1e-6;
}

export function isManifoldActive() {
  return manifoldReady;
}

/**
 * Convert a Three.js BufferGeometry into a welded, watertight Manifold solid.
 * Welds duplicate vertices cleanly (1e-4 mm quantization) and filters degenerate triangles.
 */
function geoToManifold(geo) {
  const g = normalizeGeometry(geo);
  const pos = g.attributes.position;

  const vertMap = new Map();
  const verts = [];
  const tris = [];

  const getVertIdx = (x, y, z) => {
    const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = verts.length / 3;
      vertMap.set(key, idx);
      verts.push(x, y, z);
    }
    return idx;
  };

  for (let i = 0; i < pos.count; i += 3) {
    const a = getVertIdx(pos.getX(i), pos.getY(i), pos.getZ(i));
    const b = getVertIdx(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
    const c = getVertIdx(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    if (a !== b && b !== c && c !== a) {
      tris.push(a, b, c);
    }
  }
  g.dispose();

  if (tris.length === 0) return null;

  const vertProperties = new Float32Array(verts);
  const triVerts = new Uint32Array(tris);

  const tryBuild = (indices) => {
    try {
      const mesh = new MeshClass({ numProp: 3, vertProperties, triVerts: indices });
      if (typeof mesh.merge === 'function') mesh.merge();
      const m = new ManifoldClass(mesh);
      if (isManifoldStatusOk(m)) {
        return m;
      }
      m.delete();
      return null;
    } catch {
      return null;
    }
  };

  let m = tryBuild(triVerts);
  if (!m) {
    // Retry with flipped triangle winding
    const flipped = new Uint32Array(triVerts.length);
    for (let i = 0; i < triVerts.length; i += 3) {
      flipped[i] = triVerts[i];
      flipped[i + 1] = triVerts[i + 2];
      flipped[i + 2] = triVerts[i + 1];
    }
    m = tryBuild(flipped);
  }
  return m;
}

/**
 * Convert a Manifold solid back into a normalized non-indexed Three.js BufferGeometry
 * with crisp computed vertex normals, and free WASM memory.
 */
function manifoldToGeo(manifold) {
  const m = manifold.getMesh();
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.vertProperties), 3));
  indexed.setIndex(new THREE.BufferAttribute(new Uint32Array(m.triVerts), 1));
  const nonIndexed = indexed.toNonIndexed();
  indexed.dispose();
  nonIndexed.computeVertexNormals();
  const count = nonIndexed.attributes.position.count;
  nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  manifold.delete();
  return nonIndexed;
}

/**
 * Watertight CSG Union of an array of BufferGeometries.
 * Disposes input geometries and returns a single manifold BufferGeometry.
 */
export function csgUnion(geos) {
  const valid = (geos || []).filter(Boolean);
  if (valid.length === 0) return new THREE.BoxGeometry(1, 1, 1);
  if (valid.length === 1) {
    const out = normalizeGeometry(valid[0]);
    valid[0].dispose();
    return out;
  }

  if (manifoldReady) {
    const manifolds = [];
    for (const g of valid) {
      try {
        const m = geoToManifold(g);
        if (m) manifolds.push(m);
      } catch (err) {
        console.warn('Manifold conversion skipped in union:', err);
      }
    }
    if (manifolds.length === valid.length && manifolds.length > 0) {
      try {
        const combined = manifolds.length === 1 ? manifolds[0] : ManifoldClass.union(manifolds);
        if (manifolds.length > 1) manifolds.forEach((m) => m.delete());
        valid.forEach((g) => g.dispose());
        csgStats.manifoldOps++;
        return manifoldToGeo(combined);
      } catch (err) {
        console.warn('Manifold union failed, falling back to BVH:', err);
        manifolds.forEach((m) => m.delete());
      }
    } else {
      console.warn(`Manifold union skipped (${manifolds.length}/${valid.length} valid manifolds), using BVH fallback`);
      manifolds.forEach((m) => m.delete());
    }
  }

  csgStats.fallbackOps++;
  // Fallback: three-bvh-csg
  let current = new Brush(normalizeGeometry(valid[0]));
  current.updateMatrixWorld(true);
  valid[0].dispose();
  for (let i = 1; i < valid.length; i++) {
    try {
      const next = new Brush(normalizeGeometry(valid[i]));
      next.updateMatrixWorld(true);
      valid[i].dispose();
      const merged = bvhEvaluator.evaluate(current, next, ADDITION);
      current.geometry.dispose();
      next.geometry.dispose();
      current = merged;
    } catch (err) {
      console.warn('BVH union skipped:', err);
    }
  }
  const out = normalizeGeometry(current.geometry);
  current.geometry.dispose();
  return out;
}

/**
 * Watertight CSG Subtraction: baseGeo - union(cutGeos).
 * Disposes baseGeo and all cutGeos, returning a clean watertight BufferGeometry.
 */
export function csgSubtract(baseGeo, cutGeos) {
  const validCuts = (cutGeos || []).filter(Boolean);
  if (validCuts.length === 0) {
    const out = normalizeGeometry(baseGeo);
    baseGeo.dispose();
    return out;
  }

  if (manifoldReady) {
    let baseM = null;
    const cutMs = [];
    try {
      baseM = geoToManifold(baseGeo);
      if (baseM) {
        for (const cg of validCuts) {
          const cm = geoToManifold(cg);
          if (cm) cutMs.push(cm);
        }
        if (cutMs.length > 0) {
          const combinedCuts = cutMs.length === 1 ? cutMs[0] : ManifoldClass.union(cutMs);
          if (cutMs.length > 1) cutMs.forEach((m) => m.delete());
          const resultM = baseM.subtract(combinedCuts);
          baseM.delete();
          combinedCuts.delete();
          baseGeo.dispose();
          validCuts.forEach((g) => g.dispose());
          csgStats.manifoldOps++;
          return manifoldToGeo(resultM);
        }
        baseM.delete();
        baseM = null;
      } else {
        console.warn('Manifold subtract: base geometry not manifold, using BVH fallback');
      }
    } catch (err) {
      console.warn('Manifold subtract failed, falling back to BVH:', err);
      if (baseM) baseM.delete();
      cutMs.forEach((m) => m.delete());
    }
  }

  csgStats.fallbackOps++;
  // Fallback: three-bvh-csg
  let current = new Brush(normalizeGeometry(baseGeo));
  current.updateMatrixWorld(true);
  baseGeo.dispose();
  for (const cg of validCuts) {
    try {
      const cutBrush = new Brush(normalizeGeometry(cg));
      cutBrush.updateMatrixWorld(true);
      cg.dispose();
      const next = bvhEvaluator.evaluate(current, cutBrush, SUBTRACTION);
      current.geometry.dispose();
      cutBrush.geometry.dispose();
      current = next;
    } catch (err) {
      console.warn('BVH subtract skipped:', err);
    }
  }
  const out = normalizeGeometry(current.geometry);
  current.geometry.dispose();
  return out;
}

/**
 * Watertight CSG Intersection: geoA ∩ geoB.
 * Disposes geoA and geoB, returning a clean watertight BufferGeometry.
 */
export function csgIntersect(geoA, geoB) {
  if (!geoA || !geoB) {
    const out = geoA ? normalizeGeometry(geoA) : null;
    if (geoA) geoA.dispose();
    if (geoB) geoB.dispose();
    return out;
  }

  if (manifoldReady) {
    let mA = null;
    let mB = null;
    try {
      mA = geoToManifold(geoA);
      mB = geoToManifold(geoB);
      if (mA && mB) {
        const resM = mA.intersect(mB);
        mA.delete();
        mB.delete();
        geoA.dispose();
        geoB.dispose();
        csgStats.manifoldOps++;
        return manifoldToGeo(resM);
      }
      if (mA) mA.delete();
      if (mB) mB.delete();
    } catch (err) {
      console.warn('Manifold intersect failed, falling back to BVH:', err);
      if (mA) mA.delete();
      if (mB) mB.delete();
    }
  }

  csgStats.fallbackOps++;
  const bA = new Brush(normalizeGeometry(geoA));
  const bB = new Brush(normalizeGeometry(geoB));
  bA.updateMatrixWorld(true);
  bB.updateMatrixWorld(true);
  geoA.dispose();
  geoB.dispose();
  try {
    const res = bvhEvaluator.evaluate(bA, bB, INTERSECTION);
    const out = normalizeGeometry(res.geometry);
    res.geometry.dispose();
    bA.geometry.dispose();
    bB.geometry.dispose();
    return out;
  } catch (err) {
    console.warn('BVH intersect failed:', err);
    const fallback = normalizeGeometry(bA.geometry);
    bA.geometry.dispose();
    bB.geometry.dispose();
    return fallback;
  }
}

/**
 * Apply all CSG subtractions against the host BufferGeometry in a single watertight batch:
 *  1. Explicit Pure Bool instances (full component + vertex-normal offset + sub-holes)
 *  2. Automatic `isHostCutout` cavities from positive components
 */
export function applyBooleanSubtractions(hostGeometry, instances, tokens) {
  const cutGeos = [];

  for (const inst of instances) {
    const parts = buildComponentParts(inst.componentId, inst.config, tokens);
    const matching =
      inst.config.mode === 'bool'
        ? parts
        : parts.filter((p) => {
            if (!p.isHostCutout) {
              p.geometry.dispose();
              return false;
            }
            return true;
          });

    if (matching.length === 0) continue;

    // Exact world transform matching the placed instance
    const container = new THREE.Object3D();
    container.position.set(inst.position[0], inst.position[1], inst.position[2]);
    container.quaternion.copy(normalToQuaternion(new THREE.Vector3(...inst.normal)));

    const inner = new THREE.Object3D();
    inner.position.y = inst.config.zOffset ?? 0;
    inner.rotation.order = 'YXZ';
    inner.rotation.y = THREE.MathUtils.degToRad(inst.config.rotation ?? 0);
    inner.rotation.x = THREE.MathUtils.degToRad(inst.config.tilt ?? 0);
    container.add(inner);
    container.updateMatrixWorld(true);

    for (const p of matching) {
      const cg = normalizeGeometry(p.geometry);
      p.geometry.dispose();
      cg.applyMatrix4(inner.matrixWorld);
      cutGeos.push(cg);
    }
  }

  return csgSubtract(hostGeometry.clone(), cutGeos);
}
