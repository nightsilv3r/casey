import * as THREE from 'three';
import JSZip from 'jszip';
import { csgUnion, isManifoldActive } from './csg-engine.js';
import { mergeNormalized, normalizeGeometry } from './geometry-utils.js';
import { buildPrintPlateItems } from './print-layout.js';
import { state } from './state.js';

/**
 * Direct, spec-compliant Binary STL encoder.
 * Computes exact outward face normals from vertex winding and filters out any
 * degenerate zero-area or NaN triangles so slicers (Bambu Studio / OrcaSlicer / PrusaSlicer)
 * always load clean, valid geometry.
 */
function geometryToBinarySTL(geo) {
  const g = normalizeGeometry(geo);
  const pos = g.attributes.position;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  // First pass: collect valid non-degenerate triangles
  const validTris = [];
  for (let i = 0; i < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    if (
      !Number.isFinite(v0.x) || !Number.isFinite(v0.y) || !Number.isFinite(v0.z) ||
      !Number.isFinite(v1.x) || !Number.isFinite(v1.y) || !Number.isFinite(v1.z) ||
      !Number.isFinite(v2.x) || !Number.isFinite(v2.y) || !Number.isFinite(v2.z)
    ) {
      continue;
    }
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    n.crossVectors(e1, e2);
    const len = n.length();
    if (len > 0) {
      n.divideScalar(len);
    } else {
      n.set(0, 0, 1);
    }
    validTris.push(
      n.x, n.y, n.z,
      v0.x, v0.y, v0.z,
      v1.x, v1.y, v1.z,
      v2.x, v2.y, v2.z
    );
  }
  g.dispose();

  const triCount = validTris.length / 12;
  const byteLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = 'Casey Binary STL (mm)';
  for (let i = 0; i < header.length; i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < validTris.length; t += 12) {
    for (let k = 0; k < 12; k++) {
      view.setFloat32(offset, validTris[t + k], true);
      offset += 4;
    }
    view.setUint16(offset, 0, true); // attribute byte count
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Convert a Three.js Y-up BufferGeometry (resting at Y >= 0) to 3D-printing Z-up (resting at Z >= 0).
 */
function toSlicerZUp(geo) {
  const g = geo.clone();
  // Rotate +90° around X: (x, y, z) -> (x, -z, y), so Y=0 becomes Z=0!
  g.rotateX(Math.PI / 2);
  return g;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Export the laid-flat Print Bed layout as a single binary .STL (all parts flat at Z=0, no hovering caps!).
 */
export function exportBinarySTL(sceneManager, filename = 'casey-print-plate.stl') {
  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  const bodyGeos = [];
  for (const item of items) {
    const partGeos = item.parts.map((p) => {
      const zUp = toSlicerZUp(p.geometry);
      p.geometry.dispose();
      return zUp;
    });
    if (partGeos.length === 0) continue;
    // Fuse multi-color subparts of the SAME body (e.g. Deckel + USB bezel) into one watertight solid!
    const bodySolid =
      isManifoldActive() && partGeos.length > 1
        ? csgUnion(partGeos)
        : (() => {
            const m = mergeNormalized(partGeos);
            partGeos.forEach((g) => g.dispose());
            return m;
          })();
    bodyGeos.push(bodySolid);
  }
  if (bodyGeos.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const merged = mergeNormalized(bodyGeos);
  bodyGeos.forEach((g) => g.dispose());

  const buffer = geometryToBinarySTL(merged);
  merged.dispose();

  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, filename);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Export all printable parts separately collected into a single .ZIP archive:
 *  - Root of ZIP: every independent printable body (deckel.stl, bottom-part.stl, cap-1-mx-key.stl, ...)
 *  - separate-elements/: every individual placed element exported standalone & flat at Z = 0
 */
export async function exportSeparateSTLsZip(
  sceneManager,
  filename = 'casey-parts-stl.zip',
  onProgress = null
) {
  const report = (percent, label, detail = '') => {
    if (typeof onProgress === 'function') {
      onProgress({ percent: Math.max(0, Math.min(100, Math.round(percent))), label, detail });
    }
  };

  report(4, 'Laying out flat print bed…', 'Computing Z=0 orientations for Top Shell, Bottom & Caps');
  await nextFrame();

  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  if (items.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const zip = new JSZip();
  const stateInstances = sceneManager.getStateInstances();
  const totalSteps = Math.max(1, items.length + stateInstances.length);
  let completedSteps = 0;

  const writeFlatStl = (path, geos) => {
    const merged =
      isManifoldActive() && geos.length > 1
        ? csgUnion(geos)
        : (() => {
            const m = mergeNormalized(geos);
            geos.forEach((g) => g.dispose());
            return m;
          })();
    merged.computeBoundingBox();
    const c = new THREE.Vector3();
    merged.boundingBox.getCenter(c);
    merged.translate(-c.x, -c.y, -merged.boundingBox.min.z);
    const bytes = geometryToBinarySTL(merged);
    merged.dispose();
    zip.file(path, bytes);
  };

  // 1. All independent printable bodies (ready to drop into slicer without duplicates)
  for (const item of items) {
    const fileName = `${item.slug}.stl`;
    const pct = 10 + (completedSteps / totalSteps) * 62;
    report(pct, `Encoding ${fileName}…`, `Watertight manifold body (${completedSteps + 1}/${totalSteps})`);
    await nextFrame();

    const geos = item.parts.map((p) => {
      const zUp = toSlicerZUp(p.geometry);
      p.geometry.dispose();
      return zUp;
    });
    writeFlatStl(fileName, geos);
    completedSteps++;
  }

  // 2. Also export each placed element standalone inside separate-elements/
  let elemIdx = 1;
  for (const inst of stateInstances) {
    const group = sceneManager.instanceMeshes.get(inst.id);
    if (!group) {
      completedSteps++;
      continue;
    }
    const slug = String(inst.componentId || 'element').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const pad = String(elemIdx).padStart(2, '0');
    const relPath = `separate-elements/${pad}-${slug}.stl`;
    const pct = 10 + (completedSteps / totalSteps) * 62;
    report(pct, `Encoding ${pad}-${slug}.stl…`, `Standalone element (${completedSteps + 1}/${totalSteps})`);
    await nextFrame();

    const geos = [];
    group.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      if (obj.userData.previewOnly || obj.userData.isBool) return;
      obj.updateWorldMatrix(true, false);
      const g = normalizeGeometry(obj.geometry);
      g.applyMatrix4(obj.matrixWorld);
      const zUp = toSlicerZUp(g);
      g.dispose();
      geos.push(zUp);
    });
    if (geos.length > 0) {
      elemIdx++;
      writeFlatStl(relPath, geos);
    }
    completedSteps++;
  }

  report(74, 'Compressing .ZIP archive…', `Packaging ${filename}`);
  await nextFrame();

  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      const zipPct = 74 + (meta.percent / 100) * 24;
      report(
        zipPct,
        'Compressing .ZIP archive…',
        meta.currentFile ? `Deflating ${meta.currentFile}` : `Packaging ${filename}`
      );
    }
  );

  report(100, 'Export complete!', `${filename} (${(blob.size / 1024).toFixed(0)} KB)`);
  triggerDownload(blob, filename);
}

/**
 * Build a 3MF <mesh> XML block from a non-indexed BufferGeometry.
 */
function geometryTo3mfMeshXml(geo) {
  const pos = geo.attributes.position;
  const vertMap = new Map();
  const vertices = [];
  const triangles = [];

  const getVertIndex = (x, y, z) => {
    const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = vertices.length;
      vertMap.set(key, idx);
      vertices.push(`          <vertex x="${x.toFixed(4)}" y="${y.toFixed(4)}" z="${z.toFixed(4)}" />`);
    }
    return idx;
  };

  for (let i = 0; i < pos.count; i += 3) {
    const v1 = getVertIndex(pos.getX(i), pos.getY(i), pos.getZ(i));
    const v2 = getVertIndex(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
    const v3 = getVertIndex(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    if (v1 !== v2 && v2 !== v3 && v3 !== v1) {
      triangles.push(`          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`);
    }
  }

  return `        <mesh>
          <vertices>
${vertices.join('\n')}
          </vertices>
          <triangles>
${triangles.join('\n')}
          </triangles>
        </mesh>`;
}

/**
 * Export the laid-flat Print Bed layout as a multi-color, multi-part .3MF archive
 * (each independent body + filament color slot as its own named 3MF object, resting flat on Z=0).
 */
export async function exportMultiColor3MF(sceneManager, filename = 'casey-print-plate.3mf') {
  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  if (items.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const baseMaterialsXml = state.filaments
    .map((f) => {
      const hex = f.color.toUpperCase();
      return `      <base name="${escapeXml(f.name)}" displaycolor="${hex}FF" />`;
    })
    .join('\n');

  const objectsXml = [];
  const buildItemsXml = [];
  let objectId = 2; // ID 1 is basematerials

  for (const item of items) {
    for (const part of item.parts) {
      const zUp = toSlicerZUp(part.geometry);
      part.geometry.dispose();

      const filament = state.filaments.find((f) => f.slot === part.colorSlot) || {
        slot: part.colorSlot,
        name: `Filament ${part.colorSlot}`,
      };
      const pindex = Math.max(0, state.filaments.findIndex((f) => f.slot === part.colorSlot));
      const meshXml = geometryTo3mfMeshXml(zUp);
      zUp.dispose();

      objectsXml.push(
        `    <object id="${objectId}" name="${escapeXml(item.name)} (Slot ${part.colorSlot} - ${escapeXml(filament.name)})" type="model" pid="1" pindex="${pindex}">
${meshXml}
    </object>`
      );
      buildItemsXml.push(`    <item objectid="${objectId}" />`);
      objectId++;
    }
  }

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">Casey Hardware Design System</metadata>
  <resources>
    <basematerials id="1">
${baseMaterialsXml}
    </basematerials>
${objectsXml.join('\n')}
  </resources>
  <build>
${buildItemsXml.join('\n')}
  </build>
</model>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', relsXml);
  zip.file('3D/3dmodel.model', modelXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  triggerDownload(blob, filename);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
