import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createComponentMeshGroup } from './component-factory.js';
import {
  buildBottomPlateGeometry,
  buildHostGeometry,
  createHostGridHelper,
  getHostDimensions,
} from './host-engine.js';
import { getFilamentColor, isHostComponentId, state } from './state.js';

export class PreviewManager {
  constructor(canvasEl, dimsLabelEl) {
    this.canvas = canvasEl;
    this.dimsLabel = dimsLabelEl;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.5, 1000);
    this.camera.position.set(28, 24, 30);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 3, 0);

    // Even CAD Studio Lighting (camera-attached headlamp + balanced ambient/hemi)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    this.scene.add(new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 0.65));
    this.scene.add(this.camera);
    const head = new THREE.DirectionalLight(0xffffff, 0.68);
    head.position.set(25, 40, 45);
    this.camera.add(head);
    const fill = new THREE.DirectionalLight(0xe2e8f0, 0.3);
    fill.position.set(-30, -20, -35);
    this.camera.add(fill);

    // M3 Dark Tonal reference plane at Y=0 (shown for component previews, hidden for Host previews)
    this.refGrid = new THREE.GridHelper(48, 12, 0xcfb4ff, 0x3b3650);
    this.refGrid.material.transparent = true;
    this.refGrid.material.opacity = 0.5;
    this.scene.add(this.refGrid);

    this.currentGroup = null;

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.canvas.parentElement);
    this.resize();
    this._animate();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 300;
    const h = parent.clientHeight || 220;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  resetCamera() {
    this.camera.position.set(30, 26, 32);
    this.controls.target.set(0, 3, 0);
    this.controls.update();
  }

  updatePreview() {
    if (this.currentGroup) {
      this.scene.remove(this.currentGroup);
      this._disposeGroup(this.currentGroup);
      this.currentGroup = null;
    }

    let group;
    let measureTarget;
    const isHost = isHostComponentId(state.activeComponentId);
    if (this.refGrid) this.refGrid.visible = !isHost;

    if (isHost) {
      const targetHost = state.draftHost || state.host;
      group = new THREE.Group();
      const baseColor = new THREE.Color(getFilamentColor(targetHost.colorSlot));
      const geo = buildHostGeometry(targetHost, state.tokens);
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.55,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: 1.5,
        polygonOffsetUnits: 1.5,
      });
      const hostMesh = new THREE.Mesh(geo, mat);
      group.add(hostMesh);

      const boundsGroup = new THREE.Group();
      boundsGroup.add(hostMesh);

      // In Box Mode, assemble the matching Bottom Part cleanly closed onto the Top Shell!
      if (targetHost.boxMode) {
        const previewHost = { ...targetHost, showBottomPlate: true };
        const bottomGeo = buildBottomPlateGeometry(previewHost, state.tokens, []);
        if (bottomGeo) {
          const bottomColor = baseColor.clone().multiplyScalar(0.88);
          const bottomMat = new THREE.MeshStandardMaterial({
            color: bottomColor,
            roughness: 0.58,
            metalness: 0.08,
            polygonOffset: true,
            polygonOffsetFactor: 1.5,
            polygonOffsetUnits: 1.5,
          });
          const bottomMesh = new THREE.Mesh(bottomGeo, bottomMat);

          const dims = getHostDimensions(previewHost, state.tokens);
          const thick = Math.max(1.5, previewHost.thickness);
          const boxDepth = Math.max(thick + 4, previewHost.depth);
          const wallsOnBottom = (previewHost.wallsOn || 'bottom') === 'bottom' && previewHost.shape !== 'sphere';
          let assembledY = -boxDepth;

          if (previewHost.shape === 'square' || previewHost.shape === 'circle' || previewHost.shape === 'gamepad') {
            if (wallsOnBottom) {
              const tubH = Math.max(previewHost.shape === 'gamepad' ? 8.4 : 7.4, previewHost.depth - thick);
              assembledY = -(thick + tubH);
            } else {
              assembledY = -boxDepth;
            }
          } else if (previewHost.shape === 'cube') {
            assembledY = -dims.cubeHeight / 2;
          } else if (previewHost.shape === 'sphere') {
            const pct = THREE.MathUtils.clamp(previewHost.sphereHeightPct ?? 50, 25, 100);
            const flatY = dims.radius - (pct / 100) * (2 * dims.radius);
            assembledY = pct <= 50.5 ? Math.max(0, flatY) - 2.4 : 0;
          }

          bottomMesh.position.y = assembledY;
          boundsGroup.add(bottomMesh);
        }
      }

      group.add(boundsGroup);

      // Visualize the exact parametric 1U / sub-grid overlay directly on the closed Host preview (top + all side walls!)
      const hostGrid = createHostGridHelper(targetHost, state.tokens, {
        includeSides: true,
      });
      group.add(hostGrid);
      if (targetHost.boxMode && targetHost.shape === 'sphere' && (targetHost.sphereHeightPct ?? 50) > 50.5) {
        const lowerGrid = createHostGridHelper(targetHost, state.tokens, {
          spherePart: 'bottom',
        });
        group.add(lowerGrid);
      }
      measureTarget = boundsGroup;
    } else {
      group = createComponentMeshGroup(state.activeComponentId, state.config, {
        tokens: state.tokens,
      });
      measureTarget = group;
    }

    this.currentGroup = group;
    this.scene.add(group);

    // Update bounding box badge & auto-frame camera distance for large hosts vs small parts
    const box = new THREE.Box3().setFromObject(measureTarget);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 18);
    const desiredDist = maxDim * 1.9;
    const currentDist = this.camera.position.distanceTo(this.controls.target);
    if (currentDist < desiredDist * 0.55 || currentDist > desiredDist * 2.2) {
      this.camera.position.set(desiredDist * 0.65, desiredDist * 0.55, desiredDist * 0.72);
      this.controls.target.copy(center);
      this.controls.update();
    }

    if (this.dimsLabel) {
      this.dimsLabel.textContent = `${size.x.toFixed(1)} × ${size.z.toFixed(1)} × ${size.y.toFixed(1)} mm`;
    }
  }

  _disposeGroup(group) {
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
