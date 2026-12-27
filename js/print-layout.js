import * as THREE from 'three';
import { csgUnion, isManifoldActive } from './csg-engine.js';
import { mergeNormalized, normalizeGeometry } from './geometry-utils.js';
import { state } from './state.js';

/**
 * Extract and arrange all independent printable bodies onto a flat 3D-printer build plate (Y = 0).
 * Separates:
 *   1. Deckel (Top Housing + attached non-cap parts)
 *   2. Bottom Part / Boden (Bottom plate + attached non-cap parts)
 *   3. Detached Caps / Knobs / Diffusers (laid flat at Y = 0 so nothing hovers in mid-air!)
 *
 * Returns an array of PrintItems:
 *   {
 *     name: string,
 *     slug: string,
 *     parts: [{ geometry: BufferGeometry, colorSlot: number }], // already positioned on Y >= 0 build plate!
 *     size: [w, h, d]
 *   }
 */
export function buildPrintPlateItems(sceneManager, options = {}) {
  const { flipDeckel = false, flipBottom = false, spacingMm = 8 } = options;
  const rawItems = [];

  // Helper to collect world-baked meshes from a list
  const cloneWorldGeo = (mesh) => {
    mesh.updateWorldMatrix(true, false);
    const g = normalizeGeometry(mesh.geometry);
    g.applyMatrix4(mesh.matrixWorld);
    return g;
  };

  // Helper for detached caps/knobs/diffusers: strip the curved-dome / side-wall surface tilt
  // so every cap lays strictly upright (+Y) and flat at Z = 0 on the Print Bed!
  const cloneUprightCapGeo = (mesh, instRoot) => {
    mesh.updateWorldMatrix(true, false);
    const g = normalizeGeometry(mesh.geometry);
    if (instRoot) {
      instRoot.updateWorldMatrix(true, false);
      const localToInst = new THREE.Matrix4().copy(instRoot.matrixWorld).invert().multiply(mesh.matrixWorld);
      g.applyMatrix4(localToInst);
    } else {
      g.applyMatrix4(mesh.matrixWorld);
    }
    return g;
  };

  // Map instanceId -> { target, componentId }
  const instMap = new Map();
  for (const inst of sceneManager.getStateInstances()) {
    instMap.set(inst.id, { target: inst.target || 'host', componentId: inst.componentId });
  }

  // 1. Collect Deckel meshes, Bottom meshes, and detached Cap/Knob meshes
  const deckelParts = [];
  const bottomParts = [];
  const detachedCaps = [];

  if (sceneManager.hostMesh && state.host.showTopShell !== false) {
    deckelParts.push({
      geometry: cloneWorldGeo(sceneManager.hostMesh),
      colorSlot: Number(sceneManager.hostMesh.userData.colorSlot || 1),
    });
  }

  if (sceneManager.bottomPlateMesh) {
    bottomParts.push({
      geometry: cloneWorldGeo(sceneManager.bottomPlateMesh),
      colorSlot: Number(sceneManager.bottomPlateMesh.userData.colorSlot || 1),
    });
  }

  let capIndex = 1;
  const capByInstance = new Map();
  sceneManager.instancesGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    if (obj.userData.previewOnly || obj.userData.isBool) return;

    const slot = Number(obj.userData.colorSlot || 1);
    const role = obj.userData.role || 'core';
    const instId = obj.userData.instanceId;
    const meta = instMap.get(instId) || { target: 'host', componentId: 'part' };
    const target = meta.target;
    const slugBase = String(meta.componentId || 'part').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

    if (role === 'cap') {
      const instRoot = sceneManager.instanceMeshes?.get(instId) || null;
      const capGeo = cloneUprightCapGeo(obj, instRoot);
      // Group cap sub-parts (e.g. keycap + raised icon) by instanceId + capGroup so multi-piece assemblies
      // (like D-Pad Cross + D-Pad Header Bezel) stay separated on the Print Bed!
      const cg = obj.userData.capGroup || 'main';
      const key = instId ? `${instId}_${cg}` : `cap_${capIndex}`;
      if (!capByInstance.has(key)) {
        const suffix = obj.userData.capGroup ? `-${obj.userData.capGroup}` : '';
        const entry = {
          name: `Cap ${capIndex} (${meta.componentId}${suffix})`,
          slug: `cap-${capIndex}-${slugBase}${suffix}`,
          parts: [],
          flip: false,
        };
        capByInstance.set(key, entry);
        detachedCaps.push(entry);
        capIndex++;
      }
      capByInstance.get(key).parts.push({ geometry: capGeo, colorSlot: slot });
    } else if (target === 'bottom') {
      bottomParts.push({ geometry: cloneWorldGeo(obj), colorSlot: slot });
    } else {
      deckelParts.push({ geometry: cloneWorldGeo(obj), colorSlot: slot });
    }
  });

  if (deckelParts.length > 0) {
    rawItems.push({
      name: 'Top Shell',
      slug: 'top-shell',
      parts: deckelParts,
      flip: flipDeckel,
    });
  }
  if (bottomParts.length > 0) {
    rawItems.push({
      name: 'Bottom Part',
      slug: 'bottom-part',
      parts: bottomParts,
      flip: flipBottom,
    });
  }
  for (const cap of detachedCaps) {
    rawItems.push(cap);
  }

  // 2. Normalize each independent body: optionally flip 180° around X, center X/Z at 0, and seat min.y = 0!
  const normalizedItems = rawItems.map((item) => {
    // Group parts by colorSlot inside this body so each body stays clean & compact
    const bySlot = new Map();
    for (const p of item.parts) {
      if (!bySlot.has(p.colorSlot)) bySlot.set(p.colorSlot, []);
      bySlot.get(p.colorSlot).push(p.geometry);
    }

    const mergedParts = [];
    for (const [slot, geos] of bySlot.entries()) {
      // Use watertight Manifold CSG union when fusing overlapping parts (e.g. Deckel + MX sockets)
      // so exported STLs/3MFs are single-shell manifold solids with zero coplanar missing faces!
      let m;
      if (isManifoldActive() && geos.length > 1) {
        m = csgUnion(geos);
      } else {
        m = mergeNormalized(geos);
        geos.forEach((g) => g.dispose());
      }
      if (item.flip) {
        m.rotateX(Math.PI);
      }
      mergedParts.push({ geometry: m, colorSlot: slot });
    }

    // Compute combined bounding box of this independent body
    const box = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    for (const p of mergedParts) {
      p.geometry.computeBoundingBox();
      tmpBox.copy(p.geometry.boundingBox);
      box.union(tmpBox);
    }

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    // Center X/Z around 0 and rest lowest point strictly on Y = 0 (build plate!)
    for (const p of mergedParts) {
      p.geometry.translate(-center.x, -box.min.y, -center.z);
    }

    return {
      name: item.name,
      slug: item.slug,
      parts: mergedParts,
      size: [size.x, size.y, size.z],
    };
  });

  // 3. Shelf-pack all bodies cleanly side-by-side on a 256×256 mm build plate
  const maxRowWidth = 230;
  let cursorX = 0;
  let cursorZ = 0;
  let rowDepth = 0;
  const placements = [];

  for (const item of normalizedItems) {
    const [w, , d] = item.size;
    if (cursorX > 0 && cursorX + w > maxRowWidth) {
      cursorX = 0;
      cursorZ += rowDepth + spacingMm;
      rowDepth = 0;
    }
    const px = cursorX + w / 2;
    const pz = cursorZ + d / 2;
    placements.push({ item, px, pz });
    cursorX += w + spacingMm;
    rowDepth = Math.max(rowDepth, d);
  }

  // Center the entire packed layout around (0, 0) on the build plate
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { item, px, pz } of placements) {
    const [w, , d] = item.size;
    minX = Math.min(minX, px - w / 2);
    maxX = Math.max(maxX, px + w / 2);
    minZ = Math.min(minZ, pz - d / 2);
    maxZ = Math.max(maxZ, pz + d / 2);
  }
  const shiftX = Number.isFinite(minX) ? -(minX + maxX) / 2 : 0;
  const shiftZ = Number.isFinite(minZ) ? -(minZ + maxZ) / 2 : 0;

  for (const { item, px, pz } of placements) {
    for (const p of item.parts) {
      p.geometry.translate(px + shiftX, 0, pz + shiftZ);
    }
  }

  return normalizedItems;
}
