import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildComponentParts, createComponentMeshGroup } from './component-factory.js';
import {
  buildBottomPlateGeometry,
  buildHostGeometry,
  createHostGridHelper,
  getHostDimensions,
  normalToQuaternion,
  snapToHostSurface,
} from './host-engine.js';
import { applyBooleanSubtractions, csgSubtract, csgUnion } from './csg-engine.js';
import { makeBox } from './geometry-utils.js';
import { buildPrintPlateItems } from './print-layout.js';
import { MCU_PROFILES } from '../library/electronics/builders.js';
import { emit, genInstanceId, getComponentFootprint, getFilamentColor, state } from './state.js';

export class SceneManager {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.scene = new THREE.Scene();

    this.perspCamera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
    // Start looking cleanly from the TOP (tiny Z offset avoids OrbitControls gimbal lock)
    this.perspCamera.position.set(0, 185, 0.01);
    this.orthoCamera = new THREE.OrthographicCamera(-120, 120, 120, -120, -2000, 4000);
    this.orthoCamera.position.set(160, 160, 160);
    this.camera = this.perspCamera;

    // Studio Render Mode state (matches rendering.html)
    this.studioIso = false;
    this.studioDrift = false;
    this.studioTableIdx = 0;
    this.studioColorIdx = 0;
    this.studioGalleryActive = false;
    this._studioTableTextures = new Map();
    this._studioClock = new THREE.Clock();

    this.STUDIO_TABLE_MODES = [
      { id: 'oak', label: 'Oak', bg: '#e6dfd5', roughness: 0.72, metalness: 0.02 },
      { id: 'matte', label: 'Studio', bg: '#ece7df', roughness: 0.85, metalness: 0.02 },
      { id: 'pastel', label: 'Blush', bg: '#f5ece6', roughness: 0.86, metalness: 0.02 },
      { id: 'slate', label: 'Slate', bg: '#1c2022', roughness: 0.68, metalness: 0.04 },
      { id: 'tron', label: 'Tron', bg: '#060b14', roughness: 0.34, metalness: 0.22 },
      { id: 'matrix', label: 'Matrix', bg: '#040c06', roughness: 0.42, metalness: 0.16 },
    ];
    this.STUDIO_COLOR_MODES = [
      { id: 'original', label: 'Original', table: 'oak', palette: null },
      { id: 'field', label: 'Field', table: 'matte', palette: ['#f4efe6', '#ff5722', '#202426', '#ffd166'] },
      { id: 'casey', label: 'Casey', table: 'slate', palette: ['#ecc726', '#d8e4d8', '#7c2e4d', '#2b3231'] },
      { id: 'dmg', label: 'DMG', table: 'matte', palette: ['#e2e6e1', '#b41f5c', '#2e3438', '#566168'] },
      { id: 'coral', label: 'Coral', table: 'oak', palette: ['#ff7a59', '#fff4e6', '#1e4d5c', '#23292b'] },
      { id: 'bauhaus', label: 'Bauhaus', table: 'matte', palette: ['#2f66f5', '#f7f9fc', '#ffcf33', '#1c2230'] },
      { id: 'matcha', label: 'Matcha', table: 'oak', palette: ['#8ab17d', '#f4f1ea', '#e76f51', '#264653'] },
      { id: 'lavender', label: 'Lavender', table: 'pastel', palette: ['#b8a1f7', '#fcfbf7', '#f7c948', '#2c2738'] },
      { id: 'mint', label: 'Mint', table: 'pastel', palette: ['#2ec4b6', '#ffffff', '#ff4d6d', '#1d2428'] },
      { id: 'acid', label: 'Acid', table: 'matrix', palette: ['#25292b', '#c6f135', '#f0f4f1', '#ff6b35'] },
      { id: 'cmyk', label: 'CMYK', table: 'tron', palette: ['#ffd166', '#118ab2', '#ef476f', '#073b4c'] },
      { id: 'rams', label: 'Rams', table: 'matte', palette: ['#eae4dc', '#00a896', '#f25f5c', '#2c302e'] },
      { id: 'mono_light', label: 'Mono Light', table: 'matte', palette: ['#f2efe9', '#dcd7ce', '#8c8881', '#242627'] },
      { id: 'mono_dark', label: 'Mono Dark', table: 'slate', palette: ['#26292b', '#3a3f42', '#ecc726', '#141617'] },
    ];

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.panSpeed = 0.85;
    this.controls.rotateSpeed = 0.85;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 3000;
    this.controls.target.set(0, 0, 0);

    // Even CAD Studio Lighting (balanced ambient/hemi + camera-attached headlamp for consistent visibility from all angles)
    const ambient = new THREE.AmbientLight(0xffffff, 0.52);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 0.65);
    this.scene.add(hemi);

    // Camera-attached headlamp so rotating around sides/back/underside stays evenly lit with crisp edge shading
    this.scene.add(this.camera);
    const headLight = new THREE.DirectionalLight(0xffffff, 0.68);
    headLight.position.set(35, 55, 65);
    this.camera.add(headLight);

    const softBack = new THREE.DirectionalLight(0xe2e8f0, 0.32);
    softBack.position.set(-40, -30, -50);
    this.camera.add(softBack);

    this.cadLights = [ambient, hemi, headLight, softBack];

    // Photorealistic 3-Point Architectural Studio Rig + Procedural Table (matches rendering.html)
    this.studioLightGroup = new THREE.Group();
    this.studioLightGroup.visible = false;

    const studioBounce = new THREE.HemisphereLight('#fffaf2', '#b8afa4', 0.65);

    const studioKey = new THREE.DirectionalLight('#fff5e6', 2.2);
    studioKey.position.set(160, 320, 180);
    studioKey.castShadow = true;
    studioKey.shadow.mapSize.set(4096, 4096);
    studioKey.shadow.camera.near = 20;
    studioKey.shadow.camera.far = 1400;
    const sCam = 240;
    studioKey.shadow.camera.left = -sCam;
    studioKey.shadow.camera.right = sCam;
    studioKey.shadow.camera.top = sCam;
    studioKey.shadow.camera.bottom = -sCam;
    studioKey.shadow.bias = -0.00035;
    studioKey.shadow.normalBias = 0.03;
    this.studioKeyLight = studioKey;

    const studioFill = new THREE.DirectionalLight('#dcecff', 0.75);
    studioFill.position.set(-220, 160, -120);

    const studioRim = new THREE.DirectionalLight('#ffe4c4', 0.55);
    studioRim.position.set(0, 120, -260);

    this.studioTableMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.studioFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      this.studioTableMat
    );
    this.studioFloor.rotation.x = -Math.PI / 2;
    this.studioFloor.receiveShadow = true;
    this.studioFloor.position.y = -20;

    this.studioLightGroup.add(
      studioBounce,
      studioKey,
      studioKey.target,
      studioFill,
      studioRim,
      this.studioFloor
    );
    this.scene.add(this.studioLightGroup);
    this.studioEnvMap = null;

    // M3 Dark Tonal workbench floor grid (Casey Cap Brim Charcoal)
    this.floorGrid = new THREE.GridHelper(320, 32, 0x3b4545, 0x222929);
    this.floorGrid.position.y = -35;
    this.scene.add(this.floorGrid);

    // Scene Groups
    this.hostGroup = new THREE.Group();
    this.bottomPlateGroup = new THREE.Group();
    this.gridOverlayGroup = new THREE.Group();
    this.rulerGuideGroup = new THREE.Group();
    this.rulerGuideGroup.visible = false;
    this.measureGroup = new THREE.Group();
    this.measurePreviewGroup = new THREE.Group();
    this.instancesGroup = new THREE.Group();
    this.gizmoGroup = new THREE.Group();
    this.ghostGroup = new THREE.Group();
    this.printBedGroup = new THREE.Group();
    this.printBedGroup.visible = false;
    this.studioGalleryGroup = new THREE.Group();
    this.studioGalleryGroup.visible = false;

    this.scene.add(
      this.hostGroup,
      this.bottomPlateGroup,
      this.gridOverlayGroup,
      this.rulerGuideGroup,
      this.measureGroup,
      this.measurePreviewGroup,
      this.instancesGroup,
      this.gizmoGroup,
      this.ghostGroup,
      this.printBedGroup,
      this.studioGalleryGroup
    );

    // Pre-allocated live hover projection helper lines to the L-shaped XY ruler
    this._initRulerHoverGuide();
    this._initMeasureTool();

    this.hostMesh = null;
    this.rawHostCollider = null; // Un-subtracted Deckel mesh for smooth raycasting
    this.bottomPlateMesh = null;
    this.rawBottomCollider = null; // Un-subtracted Bottom Part mesh for raycasting top & underside
    this.bottomPlateOffset = new THREE.Vector3(0, 0, 0);
    this.instanceMeshes = new Map(); // id -> THREE.Group
    this._focusHostPart = 'center'; // 'center' (between both) | 'host' (Deckel) | 'bottom' (Bottom Part)
    this._targetAnim = null;

    // Raycasting, Direct Dragging & Rotation Gizmo
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._pointerDownPos = { x: 0, y: 0 };
    this._lastSnap = null;
    this._draggingInstance = null;
    this._hasDragged = false;
    this._dragOffHost = false;
    this._dragGhostId = null;
    this._rotatingInstance = null;
    this._rotatePlane = new THREE.Plane();
    this._rotateOrigin = new THREE.Vector3();
    this._rotateBasisX = new THREE.Vector3();
    this._rotateBasisZ = new THREE.Vector3();
    this._rotateStartAngle = 0;
    this._rotateStartDeg = 0;
    this._hasRotated = false;
    this._gizmoRotateRing = null;

    this._bindPointerEvents();
    this._initViewCube();
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.canvas.parentElement);
    this.resize();
    this._animate();
  }

  _initViewCube() {
    this.vcCanvas = document.getElementById('viewcube-canvas');
    if (!this.vcCanvas) return;

    this.vcScene = new THREE.Scene();
    this.vcCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.vcRenderer = new THREE.WebGLRenderer({
      canvas: this.vcCanvas,
      antialias: true,
      alpha: true,
    });
    this.vcRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.vcRenderer.setSize(92, 92, false);

    // Three.js BoxGeometry material order: +X (RIGHT), -X (LEFT), +Y (TOP), -Y (BOTTOM), +Z (FRONT), -Z (BACK)
    const faceDefs = [
      { label: 'RIGHT', dir: [1, 0, 0] },
      { label: 'LEFT', dir: [-1, 0, 0] },
      { label: 'TOP', dir: [0, 1, 0.001] },
      { label: 'BOTTOM', dir: [0, -1, 0.001] },
      { label: 'FRONT', dir: [0, 0, 1] },
      { label: 'BACK', dir: [0, 0, -1] },
    ];
    this._vcFaceDefs = faceDefs;
    this._vcHoverIndex = -1;

    const makeFaceTexture = (label, hovered = false) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = hovered ? '#ecc726' : '#222929';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = hovered ? '#261f00' : '#434d4c';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 122, 122);
      // Subtle inner bevel frame hinting clickable edges & corners
      ctx.strokeStyle = hovered ? 'rgba(38, 31, 0, 0.28)' : 'rgba(162, 209, 189, 0.18)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, 80, 80);
      ctx.fillStyle = hovered ? '#261f00' : '#e8efe8';
      ctx.font = '700 24px "Roboto Flex", Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 64, 65);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    this._vcMaterials = faceDefs.map((f) => {
      const normalTex = makeFaceTexture(f.label, false);
      const hoverTex = makeFaceTexture(f.label, true);
      const mat = new THREE.MeshBasicMaterial({ map: normalTex });
      mat.userData = { normalTex, hoverTex };
      return mat;
    });

    const vcSize = 1.35;
    const vcHalf = vcSize / 2;
    const vcEdgeThresh = vcHalf * 0.62;
    const vcBorder = vcHalf - vcEdgeThresh;

    this.vcCube = new THREE.Mesh(new THREE.BoxGeometry(vcSize, vcSize, vcSize), this._vcMaterials);
    this.vcScene.add(this.vcCube);

    // Reusable Electabuzz Gold highlight bar/block for hovering ViewCube edges & vertices
    this.vcHighlightMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xecc726 })
    );
    this.vcHighlightMesh.visible = false;
    this.vcScene.add(this.vcHighlightMesh);

    // Subtle RGB axes triad on the ViewCube corner
    const axes = new THREE.AxesHelper(1.05);
    axes.position.set(-0.72, -0.72, -0.72);
    this.vcScene.add(axes);

    this.vcRaycaster = new THREE.Raycaster();
    this.vcPointer = new THREE.Vector2();
    this._cameraAnim = null;

    const updateVcPointer = (e) => {
      const rect = this.vcCanvas.getBoundingClientRect();
      this.vcPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.vcPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickViewCubeZone = () => {
      this.vcRaycaster.setFromCamera(this.vcPointer, this.vcCamera);
      const hits = this.vcRaycaster.intersectObject(this.vcCube, false);
      if (hits.length === 0) return null;

      const hit = hits[0];
      const p = hit.point;
      const sx = Math.abs(p.x) >= vcEdgeThresh ? Math.sign(p.x) : 0;
      const sy = Math.abs(p.y) >= vcEdgeThresh ? Math.sign(p.y) : 0;
      const sz = Math.abs(p.z) >= vcEdgeThresh ? Math.sign(p.z) : 0;
      const count = (sx !== 0 ? 1 : 0) + (sy !== 0 ? 1 : 0) + (sz !== 0 ? 1 : 0);

      if (count <= 1) {
        const faceIdx = hit.face.materialIndex;
        return {
          kind: 'face',
          faceIdx,
          dir: new THREE.Vector3(...this._vcFaceDefs[faceIdx].dir).normalize(),
          label: this._vcFaceDefs[faceIdx].label,
        };
      }

      const labels = [];
      if (sy > 0) labels.push('TOP');
      else if (sy < 0) labels.push('BOTTOM');
      if (sz > 0) labels.push('FRONT');
      else if (sz < 0) labels.push('BACK');
      if (sx > 0) labels.push('RIGHT');
      else if (sx < 0) labels.push('LEFT');

      return {
        kind: count === 3 ? 'vertex' : 'edge',
        sx,
        sy,
        sz,
        dir: new THREE.Vector3(sx, sy, sz).normalize(),
        label: labels.join(' · '),
      };
    };

    const setHoverFace = (idx) => {
      if (idx === this._vcHoverIndex) return;
      if (this._vcHoverIndex >= 0) {
        const prev = this._vcMaterials[this._vcHoverIndex];
        prev.map = prev.userData.normalTex;
        prev.needsUpdate = true;
      }
      this._vcHoverIndex = idx;
      if (idx >= 0) {
        const cur = this._vcMaterials[idx];
        cur.map = cur.userData.hoverTex;
        cur.needsUpdate = true;
      }
    };

    const applyZoneHover = (zone) => {
      if (!zone) {
        setHoverFace(-1);
        this.vcHighlightMesh.visible = false;
        this.vcCanvas.title = 'Click any face, edge, or corner to snap view';
        return;
      }
      this.vcCanvas.title = `Snap to ${zone.label}`;
      if (zone.kind === 'face') {
        setHoverFace(zone.faceIdx);
        this.vcHighlightMesh.visible = false;
        return;
      }
      setHoverFace(-1);
      const lift = 0.014;
      const thick = vcBorder + lift * 2;
      const span = vcEdgeThresh * 2;
      const offset = vcHalf - vcBorder / 2 + lift;
      this.vcHighlightMesh.position.set(
        zone.sx ? zone.sx * offset : 0,
        zone.sy ? zone.sy * offset : 0,
        zone.sz ? zone.sz * offset : 0
      );
      this.vcHighlightMesh.scale.set(
        zone.sx ? thick : span,
        zone.sy ? thick : span,
        zone.sz ? thick : span
      );
      this.vcHighlightMesh.visible = true;
    };

    this.vcCanvas.addEventListener('pointermove', (e) => {
      updateVcPointer(e);
      applyZoneHover(pickViewCubeZone());
    });

    this.vcCanvas.addEventListener('pointerleave', () => applyZoneHover(null));

    this.vcCanvas.addEventListener('click', (e) => {
      updateVcPointer(e);
      const zone = pickViewCubeZone();
      if (zone) {
        this.animateCameraToDirection(zone.dir);
      }
    });

    const isoBtn = document.getElementById('btn-viewcube-iso');
    if (isoBtn) {
      isoBtn.addEventListener('click', () => {
        this.animateCameraToDirection(new THREE.Vector3(0.58, 0.62, 0.72).normalize());
      });
    }

    const rotateAzimuth = (deltaRad) => {
      const target = this.getActiveOrbitTarget();
      this.controls.target.copy(target);
      const offset = new THREE.Vector3().subVectors(this.camera.position, target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaRad);
      this.animateCameraToDirection(offset.normalize());
    };

    const rotLeftBtn = document.getElementById('btn-viewcube-rot-left');
    if (rotLeftBtn) {
      rotLeftBtn.addEventListener('click', () => rotateAzimuth(Math.PI / 2));
    }
    const rotRightBtn = document.getElementById('btn-viewcube-rot-right');
    if (rotRightBtn) {
      rotRightBtn.addEventListener('click', () => rotateAzimuth(-Math.PI / 2));
    }
  }

  getActiveOrbitTarget() {
    if (this.studioGalleryActive || state.viewMode === 'export' || !this.bottomPlateMesh) {
      return new THREE.Vector3(0, 0, 0);
    }
    if (this._focusHostPart === 'bottom') {
      return this.bottomPlateOffset.clone();
    }
    if (this._focusHostPart === 'center') {
      return this.bottomPlateOffset.clone().multiplyScalar(0.5);
    }
    return new THREE.Vector3(0, 0, 0);
  }

  focusHostPart(part = 'center') {
    if (part === 'bottom' && this.bottomPlateMesh) {
      this._focusHostPart = 'bottom';
    } else if (part === 'host') {
      this._focusHostPart = 'host';
    } else {
      this._focusHostPart = 'center';
    }
    const endTarget = this.getActiveOrbitTarget();
    const startTarget = this.controls.target.clone();
    if (startTarget.distanceToSquared(endTarget) < 1e-4) return;

    this._cameraAnim = null;
    const delta = endTarget.clone().sub(startTarget);
    this._targetAnim = {
      startTarget,
      endTarget,
      startCamPos: this.camera.position.clone(),
      endCamPos: this.camera.position.clone().add(delta),
      startTime: performance.now(),
      duration: 220,
    };
  }

  animateCameraToDirection(dirVec) {
    this._targetAnim = null;
    const target = this.controls.target.clone();
    const dist = Math.max(40, this.camera.position.distanceTo(target));
    const startDir = this.camera.position.clone().sub(target).normalize();
    const endDir = dirVec.clone().normalize();
    const qDelta = new THREE.Quaternion();
    if (startDir.dot(endDir) < -0.999) {
      const flipAxis =
        Math.abs(startDir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      qDelta.setFromAxisAngle(flipAxis, Math.PI);
    } else {
      qDelta.setFromUnitVectors(startDir, endDir);
    }
    this._cameraAnim = {
      target,
      dist,
      startDir,
      qDelta,
      startTime: performance.now(),
      duration: 240,
    };
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 600;
    const h = parent.clientHeight || 500;
    const aspect = w / h;
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();
    const frustum = this._orthoFrustum || 210;
    this.orthoCamera.left = (-frustum * aspect) / 2;
    this.orthoCamera.right = (frustum * aspect) / 2;
    this.orthoCamera.top = frustum / 2;
    this.orthoCamera.bottom = -frustum / 2;
    this.orthoCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  frameSceneTopDown() {
    this._cameraAnim = null;
    this._targetAnim = null;
    this._focusHostPart = 'center';
    const box = new THREE.Box3();
    if (this.hostMesh) box.expandByObject(this.hostGroup);
    if (this.bottomPlateMesh) box.expandByObject(this.bottomPlateGroup);
    if (this.instancesGroup.children.length > 0) box.expandByObject(this.instancesGroup);

    const target = this.getActiveOrbitTarget();
    const boxValid =
      !box.isEmpty() &&
      Number.isFinite(box.min.x) &&
      Number.isFinite(box.max.x) &&
      Number.isFinite(box.min.y) &&
      Number.isFinite(box.max.y) &&
      Number.isFinite(box.min.z) &&
      Number.isFinite(box.max.z);
    if (!boxValid) {
      this.controls.target.copy(target);
      this.camera.position.set(target.x, target.y + 185, target.z + 0.01);
      this.controls.update();
      return;
    }

    const size = new THREE.Vector3();
    box.getSize(size);

    const vFovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const aspect = Math.max(0.5, this.perspCamera.aspect);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    // Center camera & orbit pivot cleanly between Deckel and Bottom Part while framing both in view
    const maxRelX = Math.max(Math.abs(box.min.x - target.x), Math.abs(box.max.x - target.x));
    const maxRelZ = Math.max(Math.abs(box.min.z - target.z), Math.abs(box.max.z - target.z));
    const padFactor = 1.32;
    const distForZ = (maxRelZ * padFactor) / Math.tan(vFovRad / 2);
    const distForX = (maxRelX * padFactor) / Math.tan(hFovRad / 2);
    const dist = Math.max(120, distForX, distForZ) + size.y * 0.5;

    this.controls.target.copy(target);
    this.camera.position.set(target.x, target.y + dist, target.z + 0.01);
    this.controls.update();
  }

  framePrintBedIso() {
    this._cameraAnim = null;
    const box = new THREE.Box3().setFromObject(this.printBedGroup);
    const isoDir = new THREE.Vector3(0.58, 0.62, 0.72).normalize();

    if (box.isEmpty()) {
      this.controls.target.set(0, 0, 0);
      this.camera.position.copy(isoDir.multiplyScalar(420));
      this.controls.update();
      return;
    }

    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);

    const vFovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const aspect = Math.max(0.5, this.perspCamera.aspect);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
    const minHalfFov = Math.min(vFovRad, hFovRad) / 2;

    // Frame the full 256×256 build plate + all laid-flat parts comfortably in isometric view
    const radius = Math.max(sphere.radius, 182);
    const dist = Math.max(320, (radius * 1.18) / Math.sin(minHalfFov));

    this.controls.target.set(0, 0, 0);
    this.camera.position.copy(isoDir.multiplyScalar(dist));
    this.controls.update();
  }

  resetCamera() {
    if (state.viewMode === 'export') {
      this.framePrintBedIso();
    } else {
      this.frameSceneTopDown();
    }
  }

  moveInstanceToTarget(instId, newTarget) {
    const inst = state.instances.find((i) => i.id === instId);
    if (!inst) return false;
    const prevTarget = inst.target || 'host';
    if (prevTarget === newTarget) return false;

    if (newTarget === 'unused') {
      inst.target = 'unused';
      if (state.selectedInstanceId === instId) {
        state.selectedInstanceId = null;
        emit('selection-changed', null);
      }
      emit('scene-changed', { rebuildHost: true });
      return true;
    }

    if (newTarget === 'bottom' && !state.host.boxMode) return false;

    const dims = getHostDimensions(state.host, state.tokens);
    const fp = getComponentFootprint(inst.componentId, inst.config);
    const prevX = Number.isFinite(inst.position?.[0]) ? inst.position[0] : 0;
    const prevZ = Number.isFinite(inst.position?.[2]) ? inst.position[2] : 0;

    let hitPoint;
    let hitNormal = new THREE.Vector3(0, 1, 0);

    if (newTarget === 'bottom') {
      if (state.host.shape === 'sphere') {
        hitPoint = new THREE.Vector3(0, 0, 0);
      } else {
        hitPoint = new THREE.Vector3(prevX, 2.4, prevZ);
      }
    } else {
      if (state.host.shape === 'sphere') {
        hitPoint = new THREE.Vector3(0, dims.radius, 0);
      } else if (state.host.shape === 'cube') {
        hitPoint = new THREE.Vector3(prevX, dims.cubeHeight / 2, prevZ);
      } else {
        hitPoint = new THREE.Vector3(prevX, 0, prevZ);
      }
    }

    const snapped = snapToHostSurface(
      hitPoint,
      hitNormal,
      state.host,
      state.tokens,
      newTarget,
      fp
    );
    inst.target = newTarget;
    inst.position = snapped.position;
    inst.normal = snapped.normal;
    state.selectedInstanceId = inst.id;

    emit('scene-changed', { rebuildHost: true });
    emit('selection-changed', inst.id);
    this.focusHostPart(newTarget === 'bottom' ? 'bottom' : 'host');
    return true;
  }

  getStateInstances() {
    return state.instances;
  }

  rebuildAll() {
    this.rebuildHostAndCsg();
    this.rebuildInstances();
    this.rebuildGridOverlay();
    this.updateGhostMesh();
    if (state.viewMode === 'export') {
      this.rebuildPrintBed();
    }
    if (state.renderMode && state.renderMode !== 'simple') {
      this._applyRenderMaterials();
    }
    if (state.renderMode === 'studio') {
      this._updateStudioFloor();
    }
  }

  _ensureStudioEnvMap() {
    if (this.studioEnvMap) return this.studioEnvMap;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    const rt = pmrem.fromScene(roomEnv, 0.04);
    this.studioEnvMap = rt.texture;
    roomEnv.dispose();
    pmrem.dispose();
    return this.studioEnvMap;
  }

  _getStudioTableTexture(mode) {
    if (this._studioTableTextures.has(mode)) return this._studioTableTextures.get(mode);
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d');

    if (mode === 'oak') {
      ctx.fillStyle = '#d9c5ab';
      ctx.fillRect(0, 0, 1024, 1024);
      for (let y = 0; y < 1024; y += 2) {
        const wave = Math.sin(y * 0.028) * 8 + Math.sin(y * 0.11) * 3;
        const lum = 205 + Math.sin(y * 0.06 + wave * 0.12) * 10 + (Math.random() - 0.5) * 6;
        ctx.fillStyle = `rgb(${lum + 10}, ${lum - 8}, ${lum - 30})`;
        ctx.fillRect(0, y, 1024, 2);
      }
      ctx.strokeStyle = 'rgba(110, 86, 62, 0.10)';
      ctx.lineWidth = 2;
      for (let y = 256; y < 1024; y += 256) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(1024, y);
        ctx.stroke();
      }
    } else if (mode === 'matte') {
      ctx.fillStyle = '#ebe6de';
      ctx.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 24000; i++) {
        const x = Math.random() * 1024;
        const y = Math.random() * 1024;
        const v = 220 + Math.random() * 24;
        ctx.fillStyle = `rgba(${v},${v - 3},${v - 7},0.22)`;
        ctx.fillRect(x, y, 2, 2);
      }
    } else if (mode === 'pastel') {
      ctx.fillStyle = '#f5ece6';
      ctx.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 20000; i++) {
        const x = Math.random() * 1024;
        const y = Math.random() * 1024;
        const v = 232 + Math.random() * 18;
        ctx.fillStyle = `rgba(${v},${v - 9},${v - 14},0.22)`;
        ctx.fillRect(x, y, 2, 2);
      }
    } else if (mode === 'tron') {
      ctx.fillStyle = '#050a12';
      ctx.fillRect(0, 0, 1024, 1024);
      // Secondary micro-grid
      ctx.strokeStyle = 'rgba(0, 210, 255, 0.14)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i <= 1024; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      // Glowing major Tron grid lines
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.85)';
      ctx.lineWidth = 3;
      for (let i = 0; i <= 1024; i += 256) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      // Bright intersection nodes
      ctx.fillStyle = '#b8faff';
      for (let x = 0; x <= 1024; x += 256) {
        for (let y = 0; y <= 1024; y += 256) {
          ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
    } else if (mode === 'matrix') {
      ctx.fillStyle = '#030a05';
      ctx.fillRect(0, 0, 1024, 1024);
      // Subtle phosphor-green grid
      ctx.strokeStyle = 'rgba(0, 255, 95, 0.16)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i <= 1024; i += 128) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      // Digital rain glyph columns
      const glyphs = '01アイウエオカキクケコサシスセソタチツテトナニヌネノABCDEF79';
      ctx.font = 'bold 20px monospace';
      for (let col = 0; col < 32; col++) {
        const x = col * 32 + 8;
        const startRow = Math.floor(Math.random() * 24);
        const len = 8 + Math.floor(Math.random() * 16);
        for (let k = 0; k < len; k++) {
          const y = ((startRow + k) % 32) * 32 + 22;
          const head = k === len - 1;
          const alpha = head ? 0.85 : 0.08 + (k / len) * 0.42;
          ctx.fillStyle = head ? `rgba(185, 255, 210, ${alpha})` : `rgba(0, 255, 95, ${alpha})`;
          ctx.fillText(glyphs[Math.floor(Math.random() * glyphs.length)], x, y);
        }
      }
    } else {
      ctx.fillStyle = '#24292b';
      ctx.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 26000; i++) {
        const x = Math.random() * 1024;
        const y = Math.random() * 1024;
        const v = 30 + Math.random() * 20;
        ctx.fillStyle = `rgba(${v},${v + 3},${v + 4},0.28)`;
        ctx.fillRect(x, y, 2, 2);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this._studioTableTextures.set(mode, tex);
    return tex;
  }

  _applyStudioTableMode() {
    const tm = this.STUDIO_TABLE_MODES[this.studioTableIdx] || this.STUDIO_TABLE_MODES[0];
    this.studioTableMat.map = this._getStudioTableTexture(tm.id);
    this.studioTableMat.roughness = tm.roughness;
    this.studioTableMat.metalness = tm.metalness ?? 0.02;
    this.studioTableMat.needsUpdate = true;
    if (state.renderMode === 'studio') {
      this.scene.background = new THREE.Color(tm.bg);
      this.scene.fog = null;
    }
    return tm;
  }

  cycleStudioTable() {
    this.studioTableIdx = (this.studioTableIdx + 1) % this.STUDIO_TABLE_MODES.length;
    return this._applyStudioTableMode();
  }

  cycleStudioColorMode() {
    this.studioColorIdx = (this.studioColorIdx + 1) % this.STUDIO_COLOR_MODES.length;
    const cm = this.STUDIO_COLOR_MODES[this.studioColorIdx];
    this._applyRenderMaterials();
    return cm;
  }

  getStudioAssemblyBounds() {
    const box = new THREE.Box3();
    if (this.studioGalleryActive && this.studioGalleryGroup.visible) {
      box.expandByObject(this.studioGalleryGroup);
    } else if (state.viewMode === 'export') {
      box.expandByObject(this.printBedGroup);
    } else {
      if (this.hostMesh && this.hostGroup.visible) box.expandByObject(this.hostGroup);
      if (this.bottomPlateMesh && this.bottomPlateGroup.visible) box.expandByObject(this.bottomPlateGroup);
      if (this.instancesGroup.children.length > 0 && this.instancesGroup.visible) {
        box.expandByObject(this.instancesGroup);
      }
    }
    if (box.isEmpty()) {
      box.setFromCenterAndSize(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 30, 80));
    }
    return box;
  }

  enterStudioGallery(projects, { mode = 'saved', onPickProject = null } = {}) {
    if (!Array.isArray(projects) || projects.length === 0) return 0;
    if (!this._savedEditorCamera) {
      this._savedEditorCamera = {
        pos: this.camera.position.clone(),
        target: this.controls.target.clone(),
        wasIso: this.studioIso,
        orthoFrustum: this._orthoFrustum || 210,
        orthoZoom: this.orthoCamera.zoom,
      };
    }
    this._clearGroup(this.studioGalleryGroup);
    this.studioGalleryMode = mode;
    this._onGalleryPickProject = onPickProject;
    this._hoveredGalleryWrapper = null;

    const savedHost = structuredClone(state.host);
    const savedTokens = structuredClone(state.tokens);
    const savedFilaments = structuredClone(state.filaments);

    const builtDevices = [];
    let maxW = 90;
    let maxD = 90;

    try {
      for (const proj of projects) {
        if (!proj || !proj.host) continue;
        try {
          Object.assign(state.host, savedHost, proj.host);
          if (proj.tokens) Object.assign(state.tokens, savedTokens, proj.tokens);
          if (Array.isArray(proj.filaments) && proj.filaments.length > 0) {
            state.filaments.forEach((f, idx) => {
              if (proj.filaments[idx]?.color) f.color = proj.filaments[idx].color;
            });
          }

          const instances = Array.isArray(proj.instances) ? proj.instances : [];
          const devGroup = new THREE.Group();
          const hostInstances = instances.filter((i) => (i.target || 'host') === 'host');
          const bottomInstances = instances.filter((i) => i.target === 'bottom');

          const makeStdMat = (slot, isScreen = false) =>
            new THREE.MeshStandardMaterial({
              color: new THREE.Color(isScreen ? '#0c1317' : getFilamentColor(slot)),
              roughness: isScreen ? 0.1 : 0.42,
              metalness: isScreen ? 0.12 : 0.04,
            });

          // Top Shell
          const rawHostGeo = buildHostGeometry(state.host, state.tokens, instances);
          const finalHostGeo = applyBooleanSubtractions(rawHostGeo, hostInstances, state.tokens);
          rawHostGeo.dispose();
          const hostSlot = state.host.colorSlot || 1;
          const hostMesh = new THREE.Mesh(finalHostGeo, makeStdMat(hostSlot));
          hostMesh.userData = { isHost: true, colorSlot: hostSlot };
          hostMesh.castShadow = true;
          hostMesh.receiveShadow = true;
          devGroup.add(hostMesh);

          // Bottom Part
          let botAssembledY = 0;
          const rawBotGeo = buildBottomPlateGeometry(state.host, state.tokens, instances);
          if (rawBotGeo) {
            const finalBotGeo = applyBooleanSubtractions(rawBotGeo, bottomInstances, state.tokens);
            rawBotGeo.dispose();
            const dims = getHostDimensions(state.host, state.tokens);
            const thick = Math.max(1.5, state.host.thickness || 4.0);
            if (state.host.shape === 'sphere') {
              const pct = THREE.MathUtils.clamp(state.host.sphereHeightPct ?? 50, 25, 100);
              const flatY = dims.radius - (pct / 100) * (2 * dims.radius);
              botAssembledY = pct <= 50.5 ? Math.max(0, flatY) - 2.4 : 0;
            } else if (state.host.shape === 'cube') {
              botAssembledY = -dims.cubeHeight / 2;
            } else {
              const tubH = Math.max(state.host.shape === 'gamepad' ? 8.4 : 7.4, (state.host.depth || 20) - thick);
              botAssembledY = -(thick + tubH);
            }
            const botSlot = state.host.colorSlot || 1;
            const botMesh = new THREE.Mesh(finalBotGeo, makeStdMat(botSlot));
            botMesh.userData = { isBottomPlate: true, colorSlot: botSlot };
            botMesh.position.y = botAssembledY;
            botMesh.castShadow = true;
            botMesh.receiveShadow = true;
            devGroup.add(botMesh);
          }

          // Placed Components
          for (const inst of instances) {
            const parts = buildComponentParts(inst.componentId, inst.config, state.tokens);
            const compGroup = new THREE.Group();
            const inner = new THREE.Group();
            inner.rotation.y = THREE.MathUtils.degToRad(inst.config?.rotation || 0);
            compGroup.add(inner);

            for (const p of parts) {
              if (p.isHostCutout) {
                p.geometry?.dispose();
                continue;
              }
              const isScreen = p.previewOnly && (inst.componentId === 'oled_096' || inst.componentId === 'tft_display');
              if (p.previewOnly && !isScreen) {
                p.geometry?.dispose();
                continue;
              }
              const slot = p.colorSlot ?? inst.config?.colorSlot ?? 1;
              const mesh = new THREE.Mesh(p.geometry, makeStdMat(slot, isScreen));
              mesh.userData = {
                colorSlot: slot,
                role: p.role || 'body',
                previewOnly: Boolean(isScreen),
              };
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              inner.add(mesh);
            }

            const n = new THREE.Vector3(...(inst.normal || [0, 1, 0])).normalize();
            compGroup.quaternion.copy(normalToQuaternion(n));
            const yOff = inst.target === 'bottom' ? botAssembledY : 0;
            compGroup.position.set(inst.position[0], inst.position[1] + yOff, inst.position[2]);
            devGroup.add(compGroup);
          }

          // Seat device cleanly at Y = 0 and center X/Z
          const box = new THREE.Box3().setFromObject(devGroup);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          devGroup.position.set(-center.x, -box.min.y, -center.z);

          const wrapper = new THREE.Group();
          wrapper.add(devGroup);
          wrapper.userData.galleryProject = proj;
          builtDevices.push(wrapper);
          maxW = Math.max(maxW, size.x);
          maxD = Math.max(maxD, size.z);
        } catch (err) {
          console.warn('Skipped saved project in Render All:', proj?.name, err);
        }
      }
    } finally {
      Object.assign(state.host, savedHost);
      Object.assign(state.tokens, savedTokens);
      savedFilaments.forEach((f, idx) => {
        if (state.filaments[idx]) state.filaments[idx].color = f.color;
      });
    }

    if (builtDevices.length === 0) return 0;

    // Arrange neatly in a balanced grid on the studio table
    const count = builtDevices.length;
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const cellX = maxW + 28;
    const cellZ = maxD + 28;

    builtDevices.forEach((wrapper, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const rowItems = r === rows - 1 ? count - r * cols : cols;
      const gx = (c - (rowItems - 1) / 2) * cellX;
      const gz = (r - (rows - 1) / 2) * cellZ;
      wrapper.position.set(gx, 0, gz);
      this.studioGalleryGroup.add(wrapper);
    });

    this.studioGalleryActive = true;
    this.studioGalleryGroup.visible = true;
    this.studioGalleryGroup.updateMatrixWorld(true);
    this.hostGroup.visible = false;
    this.bottomPlateGroup.visible = false;
    this.instancesGroup.visible = false;
    this.gizmoGroup.visible = false;
    this.ghostGroup.visible = false;
    this.printBedGroup.visible = false;
    this.gridOverlayGroup.visible = false;
    this.rulerGuideGroup.visible = false;
    this.measureGroup.visible = false;
    this.measurePreviewGroup.visible = false;
    this.floorGrid.visible = false;

    this._applyRenderMaterials();
    this._updateStudioFloor();
    this.setStudioCameraPreset('hero');
    return builtDevices.length;
  }

  async enterStudioGalleryAsync(projects, { mode = 'explore', onPickProject = null, onProgress = null } = {}) {
    if (!Array.isArray(projects) || projects.length === 0) return 0;
    if (!this._savedEditorCamera) {
      this._savedEditorCamera = {
        pos: this.camera.position.clone(),
        target: this.controls.target.clone(),
        wasIso: this.studioIso,
        orthoFrustum: this._orthoFrustum || 210,
        orthoZoom: this.orthoCamera.zoom,
      };
    }
    const token = (this._galleryBuildToken = (this._galleryBuildToken || 0) + 1);
    this._clearGroup(this.studioGalleryGroup);
    this.studioGalleryMode = mode;
    this._onGalleryPickProject = onPickProject;
    this._hoveredGalleryWrapper = null;

    const savedHost = structuredClone(state.host);
    const savedTokens = structuredClone(state.tokens);
    const savedFilaments = structuredClone(state.filaments);

    const builtDevices = [];
    let maxW = 90;
    let maxD = 90;

    try {
      for (let i = 0; i < projects.length; i++) {
        if (this._galleryBuildToken !== token) return 0;
        const proj = projects[i];
        if (typeof onProgress === 'function') onProgress(i + 1, projects.length);
        if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
        if (this._galleryBuildToken !== token) return 0;
        if (!proj || !proj.host) continue;

        try {
          Object.assign(state.host, savedHost, proj.host);
          if (proj.tokens) Object.assign(state.tokens, savedTokens, proj.tokens);
          if (Array.isArray(proj.filaments) && proj.filaments.length > 0) {
            state.filaments.forEach((f, idx) => {
              if (proj.filaments[idx]?.color) f.color = proj.filaments[idx].color;
            });
          }

          const instances = Array.isArray(proj.instances) ? proj.instances : [];
          const devGroup = new THREE.Group();
          const hostInstances = instances.filter((inst) => (inst.target || 'host') === 'host');
          const bottomInstances = instances.filter((inst) => inst.target === 'bottom');

          const makeStdMat = (slot, isScreen = false) =>
            new THREE.MeshStandardMaterial({
              color: new THREE.Color(isScreen ? '#0c1317' : getFilamentColor(slot)),
              roughness: isScreen ? 0.1 : 0.42,
              metalness: isScreen ? 0.12 : 0.04,
            });

          const rawHostGeo = buildHostGeometry(state.host, state.tokens, instances);
          const finalHostGeo = applyBooleanSubtractions(rawHostGeo, hostInstances, state.tokens);
          rawHostGeo.dispose();
          const hostSlot = state.host.colorSlot || 1;
          const hostMesh = new THREE.Mesh(finalHostGeo, makeStdMat(hostSlot));
          hostMesh.userData = { isHost: true, colorSlot: hostSlot };
          hostMesh.castShadow = true;
          hostMesh.receiveShadow = true;
          devGroup.add(hostMesh);

          let botAssembledY = 0;
          const rawBotGeo = buildBottomPlateGeometry(state.host, state.tokens, instances);
          if (rawBotGeo) {
            const finalBotGeo = applyBooleanSubtractions(rawBotGeo, bottomInstances, state.tokens);
            rawBotGeo.dispose();
            const dims = getHostDimensions(state.host, state.tokens);
            const thick = Math.max(1.5, state.host.thickness || 4.0);
            if (state.host.shape === 'sphere') {
              const pct = THREE.MathUtils.clamp(state.host.sphereHeightPct ?? 50, 25, 100);
              const flatY = dims.radius - (pct / 100) * (2 * dims.radius);
              botAssembledY = pct <= 50.5 ? Math.max(0, flatY) - 2.4 : 0;
            } else if (state.host.shape === 'cube') {
              botAssembledY = -dims.cubeHeight / 2;
            } else {
              const tubH = Math.max(state.host.shape === 'gamepad' ? 8.4 : 7.4, (state.host.depth || 20) - thick);
              botAssembledY = -(thick + tubH);
            }
            const botSlot = state.host.colorSlot || 1;
            const botMesh = new THREE.Mesh(finalBotGeo, makeStdMat(botSlot));
            botMesh.userData = { isBottomPlate: true, colorSlot: botSlot };
            botMesh.position.y = botAssembledY;
            botMesh.castShadow = true;
            botMesh.receiveShadow = true;
            devGroup.add(botMesh);
          }

          for (const inst of instances) {
            const parts = buildComponentParts(inst.componentId, inst.config, state.tokens);
            const compGroup = new THREE.Group();
            const inner = new THREE.Group();
            inner.rotation.y = THREE.MathUtils.degToRad(inst.config?.rotation || 0);
            compGroup.add(inner);

            for (const p of parts) {
              if (p.isHostCutout) {
                p.geometry?.dispose();
                continue;
              }
              const isScreen = p.previewOnly && (inst.componentId === 'oled_096' || inst.componentId === 'tft_display');
              if (p.previewOnly && !isScreen) {
                p.geometry?.dispose();
                continue;
              }
              const slot = p.colorSlot ?? inst.config?.colorSlot ?? 1;
              const mesh = new THREE.Mesh(p.geometry, makeStdMat(slot, isScreen));
              mesh.userData = {
                colorSlot: slot,
                role: p.role || 'body',
                previewOnly: Boolean(isScreen),
              };
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              inner.add(mesh);
            }

            const n = new THREE.Vector3(...(inst.normal || [0, 1, 0])).normalize();
            compGroup.quaternion.copy(normalToQuaternion(n));
            const yOff = inst.target === 'bottom' ? botAssembledY : 0;
            compGroup.position.set(inst.position[0], inst.position[1] + yOff, inst.position[2]);
            devGroup.add(compGroup);
          }

          const box = new THREE.Box3().setFromObject(devGroup);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          devGroup.position.set(-center.x, -box.min.y, -center.z);

          const wrapper = new THREE.Group();
          wrapper.add(devGroup);
          wrapper.userData.galleryProject = proj;
          builtDevices.push(wrapper);
          maxW = Math.max(maxW, size.x);
          maxD = Math.max(maxD, size.z);
        } catch (err) {
          console.warn('Skipped device in Explore 10x10:', proj?.name, err);
        }
      }
    } finally {
      Object.assign(state.host, savedHost);
      Object.assign(state.tokens, savedTokens);
      savedFilaments.forEach((f, idx) => {
        if (state.filaments[idx]) state.filaments[idx].color = f.color;
      });
    }

    if (this._galleryBuildToken !== token || builtDevices.length === 0) return 0;

    const count = builtDevices.length;
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const cellX = Math.min(maxW + 24, 168);
    const cellZ = Math.min(maxD + 24, 152);

    builtDevices.forEach((wrapper, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const rowItems = r === rows - 1 ? count - r * cols : cols;
      const gx = (c - (rowItems - 1) / 2) * cellX;
      const gz = (r - (rows - 1) / 2) * cellZ;
      wrapper.position.set(gx, 0, gz);
      this.studioGalleryGroup.add(wrapper);
    });

    this.studioGalleryActive = true;
    this.studioGalleryGroup.visible = true;
    this.studioGalleryGroup.updateMatrixWorld(true);
    this.hostGroup.visible = false;
    this.bottomPlateGroup.visible = false;
    this.instancesGroup.visible = false;
    this.gizmoGroup.visible = false;
    this.ghostGroup.visible = false;
    this.printBedGroup.visible = false;
    this.gridOverlayGroup.visible = false;
    this.rulerGuideGroup.visible = false;
    this.measureGroup.visible = false;
    this.measurePreviewGroup.visible = false;
    this.floorGrid.visible = false;

    this._applyRenderMaterials();
    this._updateStudioFloor();
    if (!this.studioIso) this.setStudioIso(true);
    this._orthoFrustum = 560;
    this.resize();
    this.setStudioCameraPreset('hero');
    return builtDevices.length;
  }

  exitStudioGallery({ restoreCamera = true } = {}) {
    this._galleryBuildToken = (this._galleryBuildToken || 0) + 1;
    const wasActive = this.studioGalleryActive;
    const savedCam = this._savedEditorCamera;
    this._savedEditorCamera = null;
    this._studioCamAnim = null;
    this._cameraAnim = null;
    this._targetAnim = null;

    if (wasActive) {
      this.studioGalleryActive = false;
      this.studioGalleryMode = null;
      this._onGalleryPickProject = null;
      this._hoveredGalleryWrapper = null;
      document.getElementById('explore-hover-hint')?.classList.remove('visible');
      this.studioGalleryGroup.visible = false;
      this._clearGroup(this.studioGalleryGroup);

      const isExport = state.viewMode === 'export';
      const isStudio = state.renderMode === 'studio';
      this.hostGroup.visible = !isExport && state.host.showTopShell !== false;
      this.bottomPlateGroup.visible = !isExport;
      this.instancesGroup.visible = !isExport;
      this.gizmoGroup.visible = !isExport;
      this.ghostGroup.visible = !isExport && state.placingMode;
      this.printBedGroup.visible = isExport;
      this.gridOverlayGroup.visible = !isExport && !isStudio && state.showGrid;
      this.measureGroup.visible = true;
      this.measurePreviewGroup.visible = true;
      this.floorGrid.visible = !isExport && !isStudio;
      this._updateStudioFloor();
    }

    if (savedCam) {
      this._orthoFrustum = savedCam.orthoFrustum || 210;
      this.orthoCamera.zoom = savedCam.orthoZoom || 1.0;
      this.orthoCamera.updateProjectionMatrix();
      if (restoreCamera) {
        if (this.studioIso !== savedCam.wasIso) {
          this.setStudioIso(savedCam.wasIso);
        }
        this.perspCamera.position.copy(savedCam.pos);
        this.camera.position.copy(savedCam.pos);
        this.controls.target.copy(savedCam.target);
        this.controls.update();
      } else {
        if (this.studioIso) this.setStudioIso(false);
      }
    }
  }

  setStudioIso(enable) {
    const next = Boolean(enable);
    if (this.studioIso === next) return this.studioIso;
    this.studioIso = next;

    const prevPos = this.camera.position.clone();
    const prevTarget = this.controls.target.clone();
    const dir = prevPos.clone().sub(prevTarget);
    const prevDist = Math.max(20, dir.length());
    dir.normalize();
    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(this.perspCamera.fov / 2));

    if (this.studioIso) {
      // Match exact visible vertical height of the current Perspective view -> zero zoom jump!
      this._orthoFrustum = Math.max(40, 2 * prevDist * halfFovTan);
      this.camera = this.orthoCamera;
      this.orthoCamera.zoom = 1.0;
      this.resize();
      this.camera.position.copy(prevPos);
    } else {
      // Match exact visible vertical height of the current Ortho view -> zero zoom jump!
      const currentVisH = (this._orthoFrustum || 210) / Math.max(0.05, this.orthoCamera.zoom);
      const matchedDist = Math.max(25, Math.min(2800, currentVisH / (2 * halfFovTan)));
      this.camera = this.perspCamera;
      this.resize();
      this.camera.position.copy(prevTarget).addScaledVector(dir, matchedDist);
    }

    this.controls.object = this.camera;
    this.controls.target.copy(prevTarget);
    this.controls.update();
    return this.studioIso;
  }

  setStudioDrift(enable) {
    this.studioDrift = Boolean(enable);
    return this.studioDrift;
  }

  setStudioCameraPreset(preset) {
    this._cameraAnim = null;
    this._targetAnim = null;
    const box = this.getStudioAssemblyBounds();
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const span = Math.max(size.x, size.y, size.z, 80);

    let offset;
    let orthoZoom = 1.0;
    if (preset === 'top') {
      // Tiny (+X, +Z) 45° diagonal offset keeps exact same azimuth as Iso hero -> zero pole-snap jump!
      offset = new THREE.Vector3(1.5, span * 2.15, 1.5);
      orthoZoom = 0.88;
    } else if (preset === 'low') {
      offset = new THREE.Vector3(-span * 1.05, span * 0.55, span * 1.25);
      orthoZoom = 1.45;
    } else {
      // 'hero'
      offset = this.studioIso
        ? new THREE.Vector3(span * 1.4, span * 1.4, span * 1.4)
        : new THREE.Vector3(span * 0.95, span * 1.15, span * 1.45);
      orthoZoom = 1.05;
    }

    const startTarget = this.controls.target.clone();
    const endTarget = center.clone();
    const startVec = this.camera.position.clone().sub(startTarget);
    const endVec = offset.clone();
    const startDist = Math.max(10, startVec.length());
    const endDist = Math.max(10, endVec.length());
    const startDir = startVec.clone().normalize();
    const endDir = endVec.clone().normalize();
    const qDelta = new THREE.Quaternion().setFromUnitVectors(startDir, endDir);

    this._studioCamAnim = {
      startDir,
      qDelta,
      startDist,
      endDist,
      startTarget,
      endTarget,
      startZoom: this.camera.zoom,
      endZoom: orthoZoom,
      t: 0,
    };
  }

  async captureStudioPNG(logoSvgEl = null, { placement = 'center' } = {}) {
    // Capture the EXACT live WebGL canvas pixel buffer (no resize, no framing shift!)
    this.renderer.render(this.scene, this.camera);
    const srcCanvas = this.renderer.domElement;

    let dataUrl;
    if (!logoSvgEl) {
      dataUrl = srcCanvas.toDataURL('image/png');
    } else {
      if (document.fonts && document.fonts.load) {
        try {
          await document.fonts.load('400 70px Shrikhand');
        } catch {}
      }

      const out = document.createElement('canvas');
      out.width = srcCanvas.width;
      out.height = srcCanvas.height;
      const ctx = out.getContext('2d');
      ctx.drawImage(srcCanvas, 0, 0);

      // Measure exact on-screen DOM position & size of the live corner logo so the PNG matches pixel-for-pixel!
      const canvasRect = srcCanvas.getBoundingClientRect();
      const cornerSvg = document.querySelector('#explore-corner-logo svg');
      const liveRect = placement === 'top-left' && cornerSvg ? cornerSvg.getBoundingClientRect() : null;
      const scaleX = out.width / (canvasRect.width || out.width);
      const scaleY = out.height / (canvasRect.height || out.height);

      let ox, oy, scale;
      if (liveRect && liveRect.width > 0) {
        ox = (liveRect.left - canvasRect.left) * scaleX;
        oy = (liveRect.top - canvasRect.top) * scaleY;
        scale = (liveRect.width * scaleX) / 360;
      } else if (placement === 'top-left') {
        ox = 20 * scaleX;
        oy = 18 * scaleY;
        scale = (166 * scaleX) / 360;
      } else {
        scale = Math.min(out.width * 0.36, 520) / 360;
        ox = (out.width - 360 * scale) / 2;
        oy = (out.height - 128 * scale) / 2;
      }
      const drawW = 360 * scale;
      const drawH = 128 * scale;

      if (placement === 'top-left') {
        const cx = ox + drawW * 0.44;
        const cy = oy + drawH * 0.46;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1.55, 1.0);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, drawH * 1.35);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
        grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.44)');
        grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.12)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, drawH * 1.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const boltPath = new Path2D('M2.5 21.5L13 7L19 14L29.5 7L19.4 24.8L13.5 18.2L6.8 24.8Z');
      const swooshPath = new Path2D('M1 7.6C28 2.0 66 1.0 100 3.0C72 3.8 34 5.3 3 8.5Z');

      const drawBolt = (drawFn) => {
        ctx.save();
        ctx.translate(18 + 29, 16 + 29);
        ctx.rotate((-6 * Math.PI) / 180);
        ctx.translate(-29, -29);
        ctx.scale(1.82, 1.82);
        drawFn(boltPath);
        ctx.restore();
      };
      const drawWord = (drawFn) => {
        ctx.save();
        ctx.translate(200, 66);
        ctx.rotate((-3 * Math.PI) / 180);
        ctx.translate(-200, -66);
        ctx.font = '400 70px "Shrikhand", cursive';
        ctx.textBaseline = 'alphabetic';
        drawFn('Casey', 88, 79);
        ctx.restore();
      };
      const drawSwoosh = (drawFn) => {
        ctx.save();
        ctx.translate(22, 92);
        ctx.scale(3.05, 2.35);
        drawFn(swooshPath);
        ctx.restore();
      };

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Layer 1: Outer White Sticker Outline + Soft Drop Shadow (exact SVG stroke-widths!)
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
      ctx.shadowBlur = 14 * scale;
      ctx.shadowOffsetY = 5 * scale;
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = '#ffffff';
      drawBolt((p) => { ctx.lineWidth = 15; ctx.stroke(p); ctx.fill(p); });
      drawWord((t, x, y) => { ctx.lineWidth = 15; ctx.strokeText(t, x, y); ctx.fillText(t, x, y); });
      drawSwoosh((p) => { ctx.lineWidth = 13; ctx.stroke(p); ctx.fill(p); });
      ctx.restore();

      // Layer 2: Inner Crisp Black Outline (exact SVG stroke-widths!)
      ctx.strokeStyle = '#0b0a10';
      ctx.fillStyle = '#0b0a10';
      drawBolt((p) => { ctx.lineWidth = 7.5; ctx.stroke(p); ctx.fill(p); });
      drawWord((t, x, y) => { ctx.lineWidth = 7.5; ctx.strokeText(t, x, y); ctx.fillText(t, x, y); });
      drawSwoosh((p) => { ctx.lineWidth = 6.5; ctx.stroke(p); ctx.fill(p); });

      // Layer 3: Authentic Casey Fills
      ctx.fillStyle = '#ecc726';
      drawBolt((p) => ctx.fill(p));
      ctx.fillStyle = '#ffffff';
      drawWord((t, x, y) => ctx.fillText(t, x, y));
      ctx.fillStyle = '#ecc726';
      drawSwoosh((p) => ctx.fill(p));

      ctx.restore();
      dataUrl = out.toDataURL('image/png');
    }

    const a = document.createElement('a');
    a.download = `casey-${placement === 'top-left' ? 'explore' : 'studio'}-${this.studioIso ? 'iso-' : ''}${Date.now()}.png`;
    a.href = dataUrl;
    a.click();
  }

  _updateStudioFloor() {
    if (!this.studioFloor) return;
    if (!this.studioGalleryActive && state.viewMode === 'export') {
      this.studioFloor.position.y = -1.5;
      return;
    }
    const box = this.getStudioAssemblyBounds();
    const minY = box.isEmpty() ? -20 : box.min.y;
    this.studioFloor.position.y = minY - 0.12;

    // Keep key-light shadow frustum centered & fitted on the active hardware assembly
    if (this.studioKeyLight && !box.isEmpty()) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const rad = Math.max(size.x, size.y, size.z, 100) * 1.45;
      this.studioKeyLight.shadow.camera.left = -rad;
      this.studioKeyLight.shadow.camera.right = rad;
      this.studioKeyLight.shadow.camera.top = rad;
      this.studioKeyLight.shadow.camera.bottom = -rad;
      this.studioKeyLight.shadow.camera.far = Math.max(1400, rad * 5);
      this.studioKeyLight.shadow.camera.updateProjectionMatrix();
      this.studioKeyLight.position.set(center.x + rad * 0.9, center.y + rad * 1.75, center.z + rad * 1.0);
      this.studioKeyLight.target.position.copy(center);
      this.studioKeyLight.target.updateMatrixWorld();
    }
  }

  _applyRenderMaterials() {
    const mode = state.renderMode || 'simple';
    const isWire = mode === 'wireframe';
    const isStudio = mode === 'studio';
    const colorMode = this.STUDIO_COLOR_MODES[this.studioColorIdx] || this.STUDIO_COLOR_MODES[0];
    const overridePalette = isStudio && colorMode.palette ? colorMode.palette : null;

    const groups = [
      this.hostGroup,
      this.bottomPlateGroup,
      this.instancesGroup,
      this.printBedGroup,
      this.studioGalleryGroup,
    ];
    for (const grp of groups) {
      grp.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const isBuildPlate = grp === this.printBedGroup && !obj.castShadow;
        const isShell = Boolean(obj.userData?.isHost || obj.userData?.isBottomPlate);
        const isCap = obj.userData?.role === 'cap';
        const isPreview = Boolean(obj.userData?.previewOnly);
        const slot = Number(obj.userData?.colorSlot || 1);
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m.isMeshStandardMaterial) continue;
          if (m.userData._cadRoughness === undefined) {
            m.userData._cadRoughness = m.roughness;
            m.userData._cadMetalness = m.metalness;
          }
          if (m.userData._cadColor === undefined && m.color) {
            m.userData._cadColor = m.color.clone();
          }

          if (overridePalette && !isBuildPlate && !isPreview && m.color) {
            const hex = overridePalette[(Math.max(1, slot) - 1) % overridePalette.length];
            m.color.set(hex);
          } else if (m.userData._cadColor && m.color) {
            m.color.copy(m.userData._cadColor);
          }

          if (isWire) {
            m.wireframe = !isBuildPlate;
            m.envMapIntensity = 0.0;
            m.roughness = m.userData._cadRoughness;
            m.metalness = m.userData._cadMetalness;
          } else if (isStudio) {
            m.wireframe = false;
            if (isBuildPlate) {
              m.envMapIntensity = 0.4;
              m.roughness = 0.72;
              m.metalness = 0.18;
            } else if (isPreview) {
              // Glossy OLED/glass preview elements
              m.envMapIntensity = 0.95;
              m.roughness = 0.1;
              m.metalness = 0.12;
            } else if (isShell) {
              // Photorealistic satin 3D-printed filament (matches rendering.html)
              m.envMapIntensity = 0.72;
              m.roughness = 0.42;
              m.metalness = 0.03;
            } else if (isCap) {
              // Sleek satin PBT/ABS keycaps & knobs
              m.envMapIntensity = 0.80;
              m.roughness = 0.34;
              m.metalness = 0.05;
            } else {
              // Engineering polymer bezels, mounts & hardware accents
              m.envMapIntensity = 0.76;
              m.roughness = 0.38;
              m.metalness = 0.08;
            }
          } else {
            m.wireframe = false;
            m.envMapIntensity = 1.0;
            m.roughness = m.userData._cadRoughness;
            m.metalness = m.userData._cadMetalness;
          }
          m.needsUpdate = true;
        }
      });
    }
  }

  syncRenderMode(animateCamera = false) {
    const mode = state.renderMode || 'simple';
    const isStudio = mode === 'studio';
    const isExport = state.viewMode === 'export';

    for (const l of this.cadLights) l.visible = !isStudio;
    this.studioLightGroup.visible = isStudio;

    if (isStudio) {
      this.scene.environment = this._ensureStudioEnvMap();
      this.scene.environmentIntensity = 0.72;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      this._applyStudioTableMode();
    } else {
      if (this.studioGalleryActive) this.exitStudioGallery();
      if (this.studioIso) this.setStudioIso(false);
      this.studioDrift = false;
      this._studioCamAnim = null;
      this.scene.environment = null;
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.0;
    }

    this.canvas.parentElement?.classList.toggle('render-mode', isStudio);
    this.floorGrid.visible = !isExport && !isStudio;
    this.gridOverlayGroup.visible = !isExport && !isStudio && state.showGrid;
    this._applyRenderMaterials();
    if (isStudio) {
      this._updateStudioFloor();
      if (animateCamera && !isExport) {
        const target = this.getActiveOrbitTarget();
        const dir = this.camera.position.clone().sub(target).normalize();
        if (Math.abs(dir.y) > 0.94) {
          this.animateCameraToDirection(new THREE.Vector3(0.55, 0.52, 0.76));
        }
      }
    }
  }

  syncViewMode() {
    const isExport = state.viewMode === 'export';
    const wasExport = this.printBedGroup.visible;
    const isStudio = state.renderMode === 'studio';

    if (isExport && !wasExport) {
      this._savedDesignCamera = {
        pos: this.camera.position.clone(),
        target: this.controls.target.clone(),
      };
    }

    this.hostGroup.visible = !isExport && state.host.showTopShell !== false;
    this.bottomPlateGroup.visible = !isExport;
    this.gridOverlayGroup.visible = !isExport && state.showGrid;
    this.instancesGroup.visible = !isExport;
    this.gizmoGroup.visible = !isExport;
    this.ghostGroup.visible = !isExport && state.placingMode;
    this.floorGrid.visible = !isExport && !isStudio;
    this.printBedGroup.visible = isExport;

    if (isExport) {
      this.rebuildPrintBed();
      this.framePrintBedIso();
    } else if (wasExport && this._savedDesignCamera) {
      this._cameraAnim = null;
      this._targetAnim = null;
      this.camera.position.copy(this._savedDesignCamera.pos);
      this.controls.target.copy(this._savedDesignCamera.target);
      this.controls.update();
    }
    if (state.renderMode && state.renderMode !== 'simple') {
      this._applyRenderMaterials();
    }
    if (isStudio) {
      this._updateStudioFloor();
    }
  }

  rebuildPrintBed() {
    this._clearGroup(this.printBedGroup);

    // 256×256 mm Slicer Build Plate (e.g., Bambu X1/P1/A1) recessed 0.18 mm below Y = 0
    // so parts resting at exact Y = 0 (and the build plate grid) never z-fight
    const bedSize = 256;
    const plateGeo = new THREE.BoxGeometry(bedSize, 1.4, bedSize);
    plateGeo.translate(0, -0.88, 0);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x161b1b,
      roughness: 0.78,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: 2.5,
      polygonOffsetUnits: 2.5,
    });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.receiveShadow = true;
    this.printBedGroup.add(plateMesh);

    const bedGrid = new THREE.GridHelper(bedSize, 16, 0x5c7d70, 0x263030);
    bedGrid.position.y = -0.06;
    if (Array.isArray(bedGrid.material)) {
      bedGrid.material.forEach((m) => { m.depthWrite = false; });
    } else if (bedGrid.material) {
      bedGrid.material.depthWrite = false;
    }
    this.printBedGroup.add(bedGrid);

    // Perimeter outline on build plate
    const borderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bedSize, 0.2, bedSize));
    const border = new THREE.LineSegments(
      borderGeo,
      new THREE.LineBasicMaterial({ color: 0xecc726, transparent: true, opacity: 0.72, depthWrite: false })
    );
    border.position.y = -0.04;
    this.printBedGroup.add(border);

    // Laid-flat, separated printable bodies (Top Shell, Bottom Part, Detached Caps/Knobs)
    const items = buildPrintPlateItems(this, state.printOptions);
    for (const item of items) {
      const isShellBody = item.slug === 'top-shell' || item.slug === 'bottom-part';
      item.parts.forEach((p, idx) => {
        const isBaseSlot = isShellBody && p.colorSlot === state.host.colorSlot;
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(getFilamentColor(p.colorSlot)),
          roughness: 0.48,
          metalness: 0.08,
          polygonOffset: isBaseSlot || idx > 0,
          polygonOffsetFactor: isBaseSlot ? 1.5 : -0.5 * idx,
          polygonOffsetUnits: isBaseSlot ? 1.5 : -0.5 * idx,
        });
        const mesh = new THREE.Mesh(p.geometry, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.printBedGroup.add(mesh);
      });
    }
    if (state.renderMode && state.renderMode !== 'simple') {
      this._applyRenderMaterials();
    }
    if (state.renderMode === 'studio') {
      this._updateStudioFloor();
    }
  }

  /**
   * Compute outer-wall USB exit anchors for every wall-aligned MCU Tray in the scene.
   * Used to (1) magnetically snap external USB Ports onto the exact MCU USB axis, and
   * (2) suppress the MCU's raw rectangular wall cutout when an external USB Port covers it!
   */
  _getMcuWallUsbAnchors() {
    if (!state.host.boxMode || state.host.shape === 'sphere') return [];
    const dims = getHostDimensions(state.host, state.tokens);
    const wallsOnBottom = (state.host.wallsOn || 'bottom') === 'bottom';
    const anchors = [];

    for (const inst of state.instances) {
      if (inst.target === 'unused' || inst.componentId !== 'mcu_mount') continue;
      if ((inst.config?.variants?.alignWithWall ?? true) === false) continue;
      if (Math.abs(inst.normal?.[1] ?? 1) < 0.7) continue;

      const board = MCU_PROFILES[inst.config?.variants?.board ?? 'pro_micro'] ?? MCU_PROFILES.pico;
      const reverseBoard = Boolean(inst.config?.variants?.reverseBoard);
      const rawStandoffH = inst.config?.params?.standoffHeight ?? 4.0;
      const standoffH = reverseBoard ? Math.max(rawStandoffH, board.usbH + 0.4) : rawStandoffH;
      const usbX = reverseBoard ? -(board.usbOffsetX ?? 0) : (board.usbOffsetX ?? 0);
      const usbHeightOffset = inst.config?.params?.usbHeightOffset ?? 0;
      const usbBottomY = reverseBoard
        ? 1.6 + standoffH - board.usbH
        : 1.6 + standoffH + board.pcbT;
      const usbCenterY = usbBottomY + board.usbH / 2 + usbHeightOffset;
      const rotRad = THREE.MathUtils.degToRad(inst.config?.rotation ?? 0);
      const dirX = Math.sin(rotRad);
      const dirZ = Math.cos(rotRad);
      const rightX = Math.cos(rotRad);
      const rightZ = -Math.sin(rotRad);

      const instTarget = inst.target || 'host';
      const wallTarget = instTarget === 'bottom' && !wallsOnBottom ? 'host' : instTarget;
      const wallY =
        instTarget === 'bottom' && wallTarget === 'host'
          ? -state.host.depth + inst.position[1] + usbCenterY
          : inst.position[1] + usbCenterY;

      let wx, wz, nx, nz;
      if (state.host.shape === 'circle') {
        const r = dims.radius;
        wx = dirX * r + rightX * usbX;
        wz = dirZ * r + rightZ * usbX;
        const len = Math.hypot(wx, wz) || 1;
        nx = wx / len;
        nz = wz / len;
      } else if (Math.abs(dirZ) >= Math.abs(dirX)) {
        const sgn = Math.sign(dirZ) || 1;
        wx = inst.position[0] + rightX * usbX;
        wz = sgn * (dims.depth / 2);
        nx = 0;
        nz = sgn;
      } else {
        const sgn = Math.sign(dirX) || 1;
        wx = sgn * (dims.width / 2);
        wz = inst.position[2] + rightZ * usbX;
        nx = sgn;
        nz = 0;
      }

      anchors.push({
        mcuId: inst.id,
        wallTarget,
        position: [wx, wallY, wz],
        normal: [nx, 0, nz],
      });
    }
    return anchors;
  }

  _isMcuUsbCoveredByPort(mcuId, anchors) {
    const anchor = anchors.find((a) => a.mcuId === mcuId);
    if (!anchor) return false;
    const aPos = new THREE.Vector3(...anchor.position);
    const aNorm = new THREE.Vector3(...anchor.normal);

    for (const inst of state.instances) {
      if (inst.target === 'unused' || inst.componentId !== 'usb_port') continue;
      if ((inst.target || 'host') !== anchor.wallTarget) continue;
      const pNorm = new THREE.Vector3(...(inst.normal || [0, 1, 0])).normalize();
      if (pNorm.dot(aNorm) < 0.85) continue;
      const pPos = new THREE.Vector3(...inst.position);
      if (pPos.distanceTo(aPos) <= 8.5) return true;
    }
    return false;
  }

  rebuildHostAndCsg() {
    this._clearGroup(this.hostGroup);
    this._clearGroup(this.bottomPlateGroup);

    let rawHostGeo = buildHostGeometry(state.host, state.tokens);

    // Keep an invisible collider mesh of the un-subtracted host so placement raycasting works even over holes
    if (this.rawHostCollider) {
      this.rawHostCollider.geometry.dispose();
    }
    this.rawHostCollider = new THREE.Mesh(rawHostGeo.clone());
    this.rawHostCollider.userData.target = 'host';
    this.rawHostCollider.updateMatrixWorld(true);

    // Automatic mating Deckel Trigger Lip + Alignment-Lip Clearance Notch for Bottom Tub Shoulder Triggers!
    // When a Shoulder Trigger is placed on the Bottom Tub, its open-top U-notch opens the rim so the trigger
    // drops straight in from above — here the Top Deckel automatically grows the matching downward retaining lip
    // that closes the U-notch 0.35 mm above the trigger paddle AND notches its inner alignment lip for clearance!
    const wallsOnBottom =
      state.host.boxMode && (state.host.wallsOn || 'bottom') === 'bottom' && state.host.shape !== 'sphere';
    if (wallsOnBottom) {
      const bottomTriggers = state.instances.filter(
        (i) => i.target === 'bottom' && i.componentId === 'shoulder_trigger'
      );
      if (bottomTriggers.length > 0) {
        const dims = getHostDimensions(state.host, state.tokens);
        const thick = Math.max(1.5, state.host.thickness);
        const wall = Math.max(1.2, state.host.wall);
        const tubH =
          state.host.shape === 'cube'
            ? Math.max(7.4, dims.cubeHeight - thick)
            : Math.max(state.host.shape === 'gamepad' ? 8.4 : 7.4, state.host.depth - thick);
        const deckelTopY = state.host.shape === 'cube' ? dims.cubeHeight / 2 - thick : -thick;

        const deckelNotches = [];
        const deckelLips = [];
        for (const inst of bottomTriggers) {
          const nx = inst.normal?.[0] ?? 0;
          const nz = inst.normal?.[2] ?? 1;
          const nLen = Math.hypot(nx, nz);
          if (nLen < 0.1) continue;
          const ang = Math.atan2(nx / nLen, nz / nLen);

          const count = Number(inst.config?.variants?.triggerCount ?? 1) === 2 ? 2 : 1;
          const trigW = Math.max(12, inst.config?.params?.triggerWidth ?? 24.0);
          const trigH = Math.max(4.0, inst.config?.params?.triggerHeight ?? 6.0);
          const stackGap = Math.max(0.8, inst.config?.params?.triggerSpacing ?? 1.6);
          const totalTrigSpan = count === 2 ? trigH * 2 + stackGap : trigH;
          const slotW = trigW + 0.7;
          const trigCenterYInDeckel = deckelTopY - (tubH - inst.position[1]);
          const trigTopYInDeckel = trigCenterYInDeckel + totalTrigSpan / 2;

          // 1. Notch the Deckel's inner alignment lip behind the trigger so it never collides with trigger wings
          const notch = makeBox(slotW + 4.0, 3.4, 5.2, 0, deckelTopY - 3.2, -(wall + 2.5));
          notch.rotateY(ang);
          notch.translate(inst.position[0], 0, inst.position[2]);
          deckelNotches.push(notch);

          // 2. Grow the mating downward Trigger Lip on the Deckel closing the U-notch 0.35 mm above the trigger!
          const lipBottomY = trigTopYInDeckel + 0.35;
          const lipDropH = deckelTopY - lipBottomY;
          if (lipDropH > 0.3) {
            const lipTab = makeBox(slotW - 0.5, lipDropH + 0.35, wall, 0, lipBottomY, -wall / 2);
            lipTab.rotateY(ang);
            lipTab.translate(inst.position[0], 0, inst.position[2]);
            deckelLips.push(lipTab);
          }
        }
        if (deckelNotches.length > 0) {
          rawHostGeo = csgSubtract(rawHostGeo, deckelNotches);
        }
        if (deckelLips.length > 0) {
          rawHostGeo = csgUnion([rawHostGeo, ...deckelLips]);
        }
      }
    }

    // Apply CSG boolean subtractions for all Top Shell instances
    // + mirror USB wall cutouts from Bottom-Part MCU Trays only when high walls are on the Top Shell!
    // If an external USB Port is placed over an MCU Tray's wall hole, suppress the raw MCU cutout
    // so the external USB Port's finished faceplate + exact opening cleanly covers & replaces it!
    const mcuAnchors = this._getMcuWallUsbAnchors();
    const withCoveredMcuCheck = (inst) => {
      if (inst.componentId === 'mcu_mount' && this._isMcuUsbCoveredByPort(inst.id, mcuAnchors)) {
        return {
          ...inst,
          config: {
            ...inst.config,
            variants: { ...(inst.config?.variants || {}), autoUsbCutout: false },
          },
        };
      }
      return inst;
    };

    const hostInstances = state.instances
      .filter((i) => (i.target || 'host') === 'host')
      .map(withCoveredMcuCheck);
    const bottomMcuWallCuts =
      state.host.boxMode && (state.host.wallsOn || 'bottom') !== 'bottom'
        ? state.instances
            .filter(
              (i) =>
                i.target === 'bottom' &&
                i.componentId === 'mcu_mount' &&
                (i.config.variants?.alignWithWall ?? true) &&
                (i.config.variants?.autoUsbCutout ?? true) &&
                !this._isMcuUsbCoveredByPort(i.id, mcuAnchors)
            )
            .map((i) => ({
              ...i,
              target: 'host',
              position: [i.position[0], -state.host.depth + i.position[1], i.position[2]],
            }))
        : [];
    const finalHostGeo = applyBooleanSubtractions(
      rawHostGeo,
      [...hostInstances, ...bottomMcuWallCuts],
      state.tokens
    );
    rawHostGeo.dispose();

    const hostMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(getFilamentColor(state.host.colorSlot)),
      roughness: 0.55,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 1.5,
    });
    this.hostMesh = new THREE.Mesh(finalHostGeo, hostMat);
    this.hostMesh.castShadow = true;
    this.hostMesh.receiveShadow = true;
    this.hostMesh.userData = {
      isHost: true,
      colorSlot: state.host.colorSlot,
      previewOnly: false,
    };
    this.hostGroup.add(this.hostMesh);
    this.hostGroup.visible = state.viewMode !== 'export' && state.host.showTopShell !== false;

    // Matching Printable Bottom Part (Boden) in Box Mode for ALL 4 shapes (Square, Circle, Cube, Sphere)
    const rawBottomGeo = buildBottomPlateGeometry(state.host, state.tokens, hostInstances);
    this.bottomPlateMesh = null;
    if (this.rawBottomCollider) {
      this.rawBottomCollider.geometry.dispose();
      this.rawBottomCollider = null;
    }
    if (rawBottomGeo) {
      const dims = getHostDimensions(state.host, state.tokens);
      let offsetX = dims.width + 20;
      let bottomY = -state.host.depth;
      if (state.host.shape === 'circle') {
        offsetX = dims.radius * 2 + 20;
        bottomY = -state.host.depth;
      } else if (state.host.shape === 'cube') {
        offsetX = dims.width + 20;
        bottomY = -dims.cubeHeight / 2;
      } else if (state.host.shape === 'sphere') {
        offsetX = dims.radius * 2 + 20;
        bottomY = 0; // Lower hemisphere sits upright beside upper hemisphere equator
      }
      this.bottomPlateOffset.set(offsetX, bottomY, 0);

      // Collider for placing & dragging onto BOTH top (inside) and bottom (underside) of Bottom Part
      this.rawBottomCollider = new THREE.Mesh(rawBottomGeo.clone());
      this.rawBottomCollider.position.copy(this.bottomPlateOffset);
      this.rawBottomCollider.userData.target = 'bottom';
      this.rawBottomCollider.updateMatrixWorld(true);

      // Apply CSG boolean subtractions for all instances placed on the Bottom Part!
      const bottomInstances = state.instances
        .filter((i) => i.target === 'bottom')
        .map(withCoveredMcuCheck);
      const finalBottomGeo = applyBooleanSubtractions(rawBottomGeo, bottomInstances, state.tokens);
      rawBottomGeo.dispose();

      const bottomMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(getFilamentColor(state.host.colorSlot)),
        roughness: 0.55,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: 1.5,
        polygonOffsetUnits: 1.5,
      });
      this.bottomPlateMesh = new THREE.Mesh(finalBottomGeo, bottomMat);
      this.bottomPlateMesh.position.copy(this.bottomPlateOffset);
      this.bottomPlateMesh.castShadow = true;
      this.bottomPlateMesh.receiveShadow = true;
      this.bottomPlateMesh.userData = {
        isBottomPlate: true,
        colorSlot: state.host.colorSlot,
        previewOnly: false,
      };
      this.bottomPlateGroup.add(this.bottomPlateMesh);
    }

    // Position floor grid neatly below host
    const dims = getHostDimensions(state.host, state.tokens);
    const floorY =
      state.host.shape === 'sphere'
        ? -dims.radius - 12
        : state.host.shape === 'cube'
        ? -dims.cubeHeight / 2 - 8
        : state.host.boxMode
        ? -state.host.depth - 8
        : -18;
    this.floorGrid.position.y = floorY;
    if (state.renderMode && state.renderMode !== 'simple') {
      this._applyRenderMaterials();
    }
    if (state.renderMode === 'studio') {
      this._updateStudioFloor();
    }
  }

  rebuildGridOverlay() {
    this._clearGroup(this.gridOverlayGroup);
    this.gridOverlayGroup.visible = state.viewMode !== 'export' && state.showGrid;
    if (!state.showGrid) return;
    const wallsOnBottom =
      state.host.boxMode && (state.host.wallsOn || 'bottom') === 'bottom' && state.host.shape !== 'sphere';
    if (state.host.showTopShell !== false) {
      const flatTopLid = !state.host.boxMode || wallsOnBottom;
      const dims = getHostDimensions(state.host, state.tokens);
      const thick = Math.max(1.5, state.host.thickness);
      const topBottomY = !flatTopLid
        ? null
        : state.host.shape === 'cube'
        ? dims.cubeHeight / 2 - thick
        : -thick;
      const helper = createHostGridHelper(state.host, state.tokens, {
        includeSides: !wallsOnBottom,
        bottomY: topBottomY,
        showMmLabels: state.showGridMm,
      });
      this.gridOverlayGroup.add(helper);
    }

    // Also show matching snap grid on the Bottom Part in Box Mode (floor + underside + Bottom Tub outer side walls, or lower hemisphere)
    if (this.bottomPlateMesh) {
      if (
        state.host.shape === 'square' ||
        state.host.shape === 'circle' ||
        state.host.shape === 'cube' ||
        state.host.shape === 'gamepad'
      ) {
        const dims = getHostDimensions(state.host, state.tokens);
        const isErgoGamepad =
          state.host.shape === 'gamepad' && (state.host.gamepadBottom || 'flat') === 'ergonomic';
        const bottomFloorY = isErgoGamepad ? (wallsOnBottom ? 3.2 : 5.2) : 2.4;
        const tubH =
          state.host.shape === 'cube'
            ? Math.max(7.4, dims.cubeHeight - state.host.thickness)
            : Math.max(state.host.shape === 'gamepad' ? 8.4 : 7.4, state.host.depth - state.host.thickness);
        const gridHost =
          state.host.shape === 'cube' ? { ...state.host, shape: 'square' } : state.host;
        const bottomGrid = createHostGridHelper(gridHost, state.tokens, {
          includeSides: wallsOnBottom,
          sideRange: [0, Math.max(2, tubH - bottomFloorY)],
          bottomY: -bottomFloorY,
          showMmLabels: state.showGridMm,
        });
        bottomGrid.position.set(
          this.bottomPlateOffset.x,
          this.bottomPlateOffset.y + bottomFloorY,
          this.bottomPlateOffset.z
        );
        this.gridOverlayGroup.add(bottomGrid);
      } else if (state.host.shape === 'sphere') {
        const bottomSphereGrid = createHostGridHelper(state.host, state.tokens, {
          spherePart: 'bottom',
          showMmLabels: state.showGridMm,
        });
        bottomSphereGrid.position.copy(this.bottomPlateOffset);
        this.gridOverlayGroup.add(bottomSphereGrid);
      }
    }
    if (!state.showGrid || !state.showGridMm) {
      this.rulerGuideGroup.visible = false;
    }
  }

  _initRulerHoverGuide() {
    const lineMat = new THREE.LineDashedMaterial({
      color: 0xecc726,
      dashSize: 1.8,
      gapSize: 1.2,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });
    const makeGuideLine = () => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const ln = new THREE.Line(geo, lineMat);
      ln.renderOrder = 999;
      return ln;
    };
    const dotGeo = new THREE.SphereGeometry(0.65, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xecc726,
      depthTest: false,
    });
    const makeDot = () => {
      const m = new THREE.Mesh(dotGeo, dotMat);
      m.renderOrder = 1000;
      return m;
    };

    this._rulerGuideX = makeGuideLine();
    this._rulerGuideY = makeGuideLine();
    this._rulerGuideV = makeGuideLine();
    this._rulerDotHit = makeDot();
    this._rulerDotX = makeDot();
    this._rulerDotY = makeDot();
    this.rulerGuideGroup.add(
      this._rulerGuideX,
      this._rulerGuideY,
      this._rulerGuideV,
      this._rulerDotHit,
      this._rulerDotX,
      this._rulerDotY
    );
  }

  _setGuideSegment(line, a, b) {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    line.computeLineDistances();
    line.visible = true;
  }

  _updateRulerHoverGuide() {
    if (!state.showGrid || !state.showGridMm || state.viewMode !== 'design') {
      this.rulerGuideGroup.visible = false;
      return;
    }
    const targets = [];
    if (this.rawHostCollider && state.host.showTopShell !== false) targets.push(this.rawHostCollider);
    if (this.rawBottomCollider && this.bottomPlateMesh && state.host.showBottomPlate !== false) {
      targets.push(this.rawBottomCollider);
    }
    if (targets.length === 0) {
      this.rulerGuideGroup.visible = false;
      return;
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) {
      this.rulerGuideGroup.visible = false;
      return;
    }

    const hit = hits[0];
    const isBottom = hit.object === this.rawBottomCollider;
    const offset = isBottom ? this.bottomPlateOffset : new THREE.Vector3(0, 0, 0);
    const localPt = hit.point.clone().sub(offset);
    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
      : new THREE.Vector3(0, 1, 0);

    const h = state.host;
    const dims = getHostDimensions(h, state.tokens);
    let axisX;
    let axisZ;
    let guideY;

    if (h.shape === 'square' || h.shape === 'cube' || h.shape === 'gamepad') {
      axisX = -(dims.width / 2) - 1.4;
      axisZ = dims.depth / 2 + 1.4;
      const wallsOnBottom = h.boxMode && (h.wallsOn || 'bottom') === 'bottom';
      if (isBottom) {
        const tubH =
          h.shape === 'cube'
            ? Math.max(7.4, dims.cubeHeight - h.thickness)
            : Math.max(7.4, h.depth - h.thickness);
        guideY = wallsOnBottom ? tubH + 0.18 : 2.4 + 0.18;
      } else {
        guideY = h.shape === 'cube' ? dims.cubeHeight / 2 + 0.18 : 0.18;
      }
    } else if (h.shape === 'circle') {
      axisX = -dims.radius - 1.4;
      axisZ = dims.radius + 1.4;
      const wallsOnBottom = h.boxMode && (h.wallsOn || 'bottom') === 'bottom';
      if (isBottom) {
        const tubH = Math.max(7.4, h.depth - h.thickness);
        guideY = wallsOnBottom ? tubH + 0.18 : 2.4 + 0.18;
      } else {
        guideY = 0.18;
      }
    } else if (h.shape === 'sphere') {
      const pct = THREE.MathUtils.clamp(h.sphereHeightPct ?? 50, 25, 100);
      const flatY = dims.radius - (pct / 100) * (2 * dims.radius);
      const isDomeOnly = pct <= 50.5;
      const domeFloorY = isDomeOnly ? Math.max(0, flatY) : 0;
      const clampedWall = Math.min(Math.max(1.2, h.wall), dims.radius / 4);
      let limR = Math.sqrt(Math.max(4, dims.radius * dims.radius - domeFloorY * domeFloorY));
      guideY = domeFloorY + 0.18;
      if (isBottom && h.boxMode) {
        if (isDomeOnly) {
          guideY = 2.4 + 0.18;
        } else {
          const clampedFlatY = THREE.MathUtils.clamp(flatY, -dims.radius, -clampedWall - 2);
          limR =
            pct < 99.5
              ? Math.sqrt(Math.max(4, dims.radius * dims.radius - clampedFlatY * clampedFlatY))
              : dims.radius;
          guideY = clampedFlatY - 0.18;
        }
      }
      axisX = -limR - 1.4;
      axisZ = limR + 1.4;
    }

    const pHitW = hit.point.clone().addScaledVector(normal, 0.18);
    const pOnPlane = new THREE.Vector3(localPt.x, guideY, localPt.z).add(offset);
    const pToXAxis = new THREE.Vector3(localPt.x, guideY, axisZ).add(offset);
    const pToYAxis = new THREE.Vector3(axisX, guideY, localPt.z).add(offset);

    this._setGuideSegment(this._rulerGuideX, pOnPlane, pToXAxis);
    this._setGuideSegment(this._rulerGuideY, pOnPlane, pToYAxis);

    // If hovering above/below the L-ruler plane (e.g. on curved dome or side wall), draw a vertical drop line to the L-plane!
    if (Math.abs(pHitW.y - pOnPlane.y) > 0.6) {
      this._setGuideSegment(this._rulerGuideV, pHitW, pOnPlane);
    } else {
      this._rulerGuideV.visible = false;
    }

    this._rulerDotHit.position.copy(pHitW);
    this._rulerDotX.position.copy(pToXAxis);
    this._rulerDotY.position.copy(pToYAxis);
    this.rulerGuideGroup.visible = true;
  }

  _initMeasureTool() {
    this._measureAnchor = null;
    this._measureSnap = null;
    this._featureEdgesCache = new WeakMap();

    // Live snap cursor dot (Gold = vertex/edge snap, Mint = grid snap)
    const curGeo = new THREE.SphereGeometry(0.95, 16, 16);
    this._measureCursorMat = new THREE.MeshBasicMaterial({
      color: 0xecc726,
      depthTest: false,
    });
    this._measureCursor = new THREE.Mesh(curGeo, this._measureCursorMat);
    this._measureCursor.renderOrder = 1004;
    this._measureCursor.visible = false;
    this.measurePreviewGroup.add(this._measureCursor);

    // Live preview line (Point A -> hovered Point B)
    const prevLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const prevLineMat = new THREE.LineBasicMaterial({
      color: 0xecc726,
      depthTest: false,
    });
    this._measurePreviewLine = new THREE.Line(prevLineGeo, prevLineMat);
    this._measurePreviewLine.renderOrder = 1002;
    this._measurePreviewLine.visible = false;
    this.measurePreviewGroup.add(this._measurePreviewLine);

    // Point A anchor dot
    const anchorGeo = new THREE.SphereGeometry(0.85, 14, 14);
    const anchorMat = new THREE.MeshBasicMaterial({
      color: 0xecc726,
      depthTest: false,
    });
    this._measureAnchorDot = new THREE.Mesh(anchorGeo, anchorMat);
    this._measureAnchorDot.renderOrder = 1003;
    this._measureAnchorDot.visible = false;
    this.measurePreviewGroup.add(this._measureAnchorDot);

    this._measurePreviewSprite = null;
  }

  clearMeasurements() {
    this._measureAnchor = null;
    this._measureSnap = null;
    if (this._measureCursor) this._measureCursor.visible = false;
    if (this._measurePreviewLine) this._measurePreviewLine.visible = false;
    if (this._measureAnchorDot) this._measureAnchorDot.visible = false;
    if (this._measurePreviewSprite) {
      this.measurePreviewGroup.remove(this._measurePreviewSprite);
      this._measurePreviewSprite.material.map?.dispose();
      this._measurePreviewSprite.material.dispose();
      this._measurePreviewSprite = null;
    }
    this._clearGroup(this.measureGroup);
  }

  _makeMeasureSprite(text) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const fontPx = 38;
    ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
    const tw = Math.ceil(ctx.measureText(text).width);
    const padX = 22;
    const padY = 12;
    canvas.width = Math.max(80, tw + padX * 2);
    canvas.height = fontPx + padY * 2;

    const r = canvas.height / 2;
    ctx.fillStyle = 'rgba(19, 23, 23, 0.92)';
    ctx.beginPath();
    ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, r);
    ctx.fill();
    ctx.strokeStyle = '#ecc726';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
    ctx.fillStyle = '#ecc726';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    const spriteH = 5.4;
    sprite.scale.set(spriteH * (canvas.width / canvas.height), spriteH, 1);
    sprite.renderOrder = 1005;
    return sprite;
  }

  _getFeatureEdgePositions(geometry) {
    if (!geometry) return null;
    if (this._featureEdgesCache.has(geometry)) {
      return this._featureEdgesCache.get(geometry);
    }
    const edgesGeo = new THREE.EdgesGeometry(geometry, 25);
    const posArr = edgesGeo.attributes.position ? new Float32Array(edgesGeo.attributes.position.array) : null;
    edgesGeo.dispose();
    this._featureEdgesCache.set(geometry, posArr);
    return posArr;
  }

  _pickMeasureSnapPoint() {
    const targets = [];
    if (this.hostMesh && state.host.showTopShell !== false) targets.push(this.hostMesh);
    if (this.bottomPlateMesh && state.host.showBottomPlate !== false) targets.push(this.bottomPlateMesh);
    this.instancesGroup.traverse((obj) => {
      if (obj.isMesh && obj.visible) targets.push(obj);
    });
    if (targets.length === 0) return null;

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const pt = hit.point.clone();
    const obj = hit.object;

    // 1. Priority: Snap ONLY to real sharp CAD corners & edges (25° crease threshold via EdgesGeometry)
    // This completely ignores smooth tessellation triangles on Circle caps & Sphere domes!
    const edgeArr = this._getFeatureEdgePositions(obj.geometry);
    if (edgeArr && edgeArr.length >= 6) {
      const invMat = new THREE.Matrix4().copy(obj.matrixWorld).invert();
      const localPt = pt.clone().applyMatrix4(invMat);
      const vA = new THREE.Vector3();
      const vB = new THREE.Vector3();
      const seg = new THREE.Line3();
      const proj = new THREE.Vector3();

      let bestVert = null;
      let bestVertDistSq = 2.6 * 2.6;
      let bestEdgePt = null;
      let bestEdgeDistSq = 2.0 * 2.0;

      for (let i = 0; i < edgeArr.length; i += 6) {
        vA.set(edgeArr[i], edgeArr[i + 1], edgeArr[i + 2]);
        vB.set(edgeArr[i + 3], edgeArr[i + 4], edgeArr[i + 5]);

        const dA = vA.distanceToSquared(localPt);
        if (dA < bestVertDistSq) {
          bestVertDistSq = dA;
          bestVert = vA.clone();
        }
        const dB = vB.distanceToSquared(localPt);
        if (dB < bestVertDistSq) {
          bestVertDistSq = dB;
          bestVert = vB.clone();
        }

        // Quick bounding-sphere reject before segment projection
        const maxSegLenSq = vA.distanceToSquared(vB) + 16;
        if (dA > maxSegLenSq && dB > maxSegLenSq) continue;

        seg.set(vA, vB);
        seg.closestPointToPoint(localPt, true, proj);
        const dE = proj.distanceToSquared(localPt);
        if (dE < bestEdgeDistSq) {
          bestEdgeDistSq = dE;
          bestEdgePt = proj.clone();
        }
      }

      if (bestVert) {
        return { point: bestVert.applyMatrix4(obj.matrixWorld), kind: 'vertex' };
      }
      if (bestEdgePt) {
        return { point: bestEdgePt.applyMatrix4(obj.matrixWorld), kind: 'edge' };
      }
    }

    // 2. Fallback: Snap to active Host / Bottom Part grid (works on Square, Cube, Circle & Sphere Dome!)
    const isHostHit = obj === this.hostMesh || obj === this.bottomPlateMesh;
    if (isHostHit && hit.face) {
      const isBottom = obj === this.bottomPlateMesh;
      const offset = isBottom ? this.bottomPlateOffset : new THREE.Vector3(0, 0, 0);
      const localPt = pt.clone().sub(offset);
      const normal = hit.face.normal.clone().transformDirection(obj.matrixWorld).normalize();
      const snapped = snapToHostSurface(
        localPt,
        normal,
        state.host,
        state.tokens,
        isBottom ? 'bottom' : 'host',
        [1, 1]
      );
      if (snapped) {
        const gridPt = new THREE.Vector3(...snapped.position).add(offset);
        return { point: gridPt, kind: 'grid' };
      }
    }

    return { point: pt, kind: 'surface' };
  }

  _updateMeasureHover() {
    const snap = this._pickMeasureSnapPoint();
    this._measureSnap = snap;
    this.canvas.style.cursor = 'crosshair';

    if (!snap) {
      this._measureCursor.visible = false;
      if (this._measurePreviewLine) this._measurePreviewLine.visible = false;
      if (this._measurePreviewSprite) this._measurePreviewSprite.visible = false;
      return;
    }

    this._measureCursor.position.copy(snap.point);
    this._measureCursorMat.color.setHex(snap.kind === 'grid' ? 0x8fd9be : 0xecc726);
    this._measureCursor.visible = true;

    if (this._measureAnchor) {
      const pos = this._measurePreviewLine.geometry.attributes.position;
      pos.setXYZ(0, this._measureAnchor.x, this._measureAnchor.y, this._measureAnchor.z);
      pos.setXYZ(1, snap.point.x, snap.point.y, snap.point.z);
      pos.needsUpdate = true;
      this._measurePreviewLine.visible = true;

      const dist = this._measureAnchor.distanceTo(snap.point);
      const txt = `${dist.toFixed(1)} mm`;
      if (this._measurePreviewSprite) {
        this.measurePreviewGroup.remove(this._measurePreviewSprite);
        this._measurePreviewSprite.material.map?.dispose();
        this._measurePreviewSprite.material.dispose();
      }
      this._measurePreviewSprite = this._makeMeasureSprite(txt);
      this._measurePreviewSprite.position
        .addVectors(this._measureAnchor, snap.point)
        .multiplyScalar(0.5);
      this._measurePreviewSprite.position.y += 3.2;
      this.measurePreviewGroup.add(this._measurePreviewSprite);
    }
  }

  _handleMeasureClick() {
    const snap = this._pickMeasureSnapPoint();
    if (!snap) return;

    if (!this._measureAnchor) {
      this._measureAnchor = snap.point.clone();
      this._measureAnchorDot.position.copy(this._measureAnchor);
      this._measureAnchorDot.visible = true;
      return;
    }

    // Commit permanent measurement A -> B
    const pA = this._measureAnchor.clone();
    const pB = snap.point.clone();
    const dist = pA.distanceTo(pB);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([pA, pB]);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xecc726, depthTest: false });
    const line = new THREE.Line(lineGeo, lineMat);
    line.renderOrder = 1001;

    const dotGeo = new THREE.SphereGeometry(0.85, 14, 14);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xecc726, depthTest: false });
    const dotA = new THREE.Mesh(dotGeo, dotMat);
    const dotB = new THREE.Mesh(dotGeo, dotMat);
    dotA.position.copy(pA);
    dotB.position.copy(pB);
    dotA.renderOrder = 1002;
    dotB.renderOrder = 1002;

    const sprite = this._makeMeasureSprite(`${dist.toFixed(1)} mm`);
    sprite.position.addVectors(pA, pB).multiplyScalar(0.5);
    sprite.position.y += 3.2;

    this.measureGroup.add(line, dotA, dotB, sprite);

    // Reset anchor for the next measurement
    this._measureAnchor = null;
    this._measureAnchorDot.visible = false;
    this._measurePreviewLine.visible = false;
    if (this._measurePreviewSprite) {
      this.measurePreviewGroup.remove(this._measurePreviewSprite);
      this._measurePreviewSprite.material.map?.dispose();
      this._measurePreviewSprite.material.dispose();
      this._measurePreviewSprite = null;
    }
  }

  /**
   * Pan the 3D viewport camera + OrbitControls target in crisp screen-aligned steps (WASD / Arrow keys).
   */
  panByStep(dx, dy, stepMm = 12) {
    this._cameraAnim = null;
    this._targetAnim = null;
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    this.camera.updateMatrixWorld();
    right.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    const delta = new THREE.Vector3()
      .addScaledVector(right, dx * stepMm)
      .addScaledVector(up, dy * stepMm);
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.controls.update();
  }

  rebuildInstances() {
    this._clearGroup(this.instancesGroup);
    this.instanceMeshes.clear();

    for (const inst of state.instances) {
      if (inst.target === 'unused') continue;
      const isBottom = inst.target === 'bottom';
      if (isBottom && !this.bottomPlateMesh) continue;
      if (!isBottom && state.host.showTopShell === false) continue;

      const isSelected = inst.id === state.selectedInstanceId;
      const group = createComponentMeshGroup(inst.componentId, inst.config, {
        isSelected,
        hideCaps: state.hideCaps,
        tokens: state.tokens,
      });
      if (isBottom) {
        group.position.set(
          inst.position[0] + this.bottomPlateOffset.x,
          inst.position[1] + this.bottomPlateOffset.y,
          inst.position[2] + this.bottomPlateOffset.z
        );
      } else {
        group.position.set(inst.position[0], inst.position[1], inst.position[2]);
      }
      group.quaternion.copy(normalToQuaternion(new THREE.Vector3(...inst.normal)));
      group.userData.instanceId = inst.id;
      group.traverse((child) => {
        child.userData.instanceId = inst.id;
      });
      this.instancesGroup.add(group);
      this.instanceMeshes.set(inst.id, group);
    }

    this.rebuildSelectionGizmo();
    if (state.renderMode && state.renderMode !== 'simple') {
      this._applyRenderMaterials();
    }
    if (state.renderMode === 'studio') {
      this._updateStudioFloor();
    }
  }

  /**
   * Build a crisp, surface-aligned 3D Move + Rotate Gizmo around the currently selected instance.
   */
  rebuildSelectionGizmo() {
    this._clearGroup(this.gizmoGroup);
    this._gizmoRotateRing = null;
    if (!state.selectedInstanceId || state.viewMode === 'export') return;

    const inst = state.instances.find((i) => i.id === state.selectedInstanceId);
    if (!inst) return;
    if (inst.target === 'bottom' && !this.bottomPlateMesh) return;

    const meshGroup = this.instanceMeshes.get(inst.id);
    if (!meshGroup) return;

    const [fx, fz] = getComponentFootprint(inst.componentId, inst.config);
    const radius = Math.max(13, (Math.max(fx, fz) * state.tokens.unitMm) * 0.55 + 4);

    const gizmo = new THREE.Group();
    gizmo.position.copy(meshGroup.position);
    gizmo.quaternion.copy(meshGroup.quaternion);

    const yLift = 1.2;

    // 1. MOVE INDICATOR: Crisp Casey Violet arrows on the local XZ tangent plane (high contrast on Gold & Mint Chalk)
    const moveMat = new THREE.MeshBasicMaterial({
      color: 0x765f98,
      depthTest: false,
      transparent: true,
      opacity: 0.96,
    });
    const arrowDirs = [
      { dx: 1, dz: 0, rotZ: -Math.PI / 2, rotX: 0 },
      { dx: -1, dz: 0, rotZ: Math.PI / 2, rotX: 0 },
      { dx: 0, dz: 1, rotZ: 0, rotX: Math.PI / 2 },
      { dx: 0, dz: -1, rotZ: 0, rotX: -Math.PI / 2 },
    ];
    for (const d of arrowDirs) {
      const stemLen = 4.2;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, stemLen, 10), moveMat);
      stem.position.set(d.dx * (radius - 2.2), yLift, d.dz * (radius - 2.2));
      stem.rotation.set(d.rotX, 0, d.rotZ);
      stem.renderOrder = 20;
      stem.userData = { gizmoRole: 'move', instanceId: inst.id };

      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.2, 12), moveMat);
      cone.position.set(d.dx * (radius + 1.2), yLift, d.dz * (radius + 1.2));
      cone.rotation.set(d.rotX, 0, d.rotZ);
      cone.renderOrder = 20;
      cone.userData = { gizmoRole: 'move', instanceId: inst.id };

      gizmo.add(stem, cone);
    }

    // 2. ROTATE INDICATOR: Casey Sneaker Berry ring + Cap Charcoal grab knob
    const rotGroup = new THREE.Group();
    rotGroup.position.y = yLift;
    rotGroup.rotation.y = THREE.MathUtils.degToRad(inst.config.rotation ?? 0);

    const ringRadius = radius + 3.2;
    const rotMat = new THREE.MeshBasicMaterial({
      color: 0xb83b6a,
      depthTest: false,
      transparent: true,
      opacity: 0.96,
    });
    const ringGeo = new THREE.TorusGeometry(ringRadius, 0.58, 10, 48);
    ringGeo.rotateX(Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, rotMat);
    ringMesh.renderOrder = 21;
    ringMesh.userData = { gizmoRole: 'rotate', instanceId: inst.id };

    // Invisible slightly thicker hit-torus (tight enough not to steal clicks from adjacent 1U elements)
    const hitGeo = new THREE.TorusGeometry(ringRadius, 1.15, 8, 32);
    hitGeo.rotateX(Math.PI / 2);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.userData = { gizmoRole: 'rotate', instanceId: inst.id };

    // Matching Sneaker Berry grab knob marking the element's 0° forward orientation
    const knobMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xb83b6a, depthTest: false })
    );
    knobMesh.position.set(0, 0, -ringRadius);
    knobMesh.renderOrder = 22;
    knobMesh.userData = { gizmoRole: 'rotate', instanceId: inst.id };

    rotGroup.add(ringMesh, hitMesh, knobMesh);
    gizmo.add(rotGroup);
    this._gizmoRotateRing = rotGroup;

    this.gizmoGroup.add(gizmo);
  }

  updateGhostMesh() {
    this._clearGroup(this.ghostGroup);
    this._dragGhostId = null;
    this.ghostGroup.visible = false;
    if (!state.placingMode) return;

    const ghost = createComponentMeshGroup(state.activeComponentId, state.config, {
      isGhost: true,
      hideCaps: state.hideCaps,
      tokens: state.tokens,
    });
    this.ghostGroup.add(ghost);
  }

  /**
   * Collect all printable meshes (excluding preview-only parts and Bool cutters)
   * with world transforms baked into cloned BufferGeometries, grouped by colorSlot.
   */
  collectPrintablePartsByColor() {
    const bySlot = new Map();
    const pushMesh = (mesh) => {
      if (!mesh.isMesh || !mesh.geometry) return;
      if (mesh.userData.previewOnly || mesh.userData.isBool) return;
      const slot = Number(mesh.userData.colorSlot || 1);
      mesh.updateWorldMatrix(true, false);
      const cloned = mesh.geometry.clone();
      cloned.applyMatrix4(mesh.matrixWorld);
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot).push(cloned);
    };

    if (this.hostMesh) pushMesh(this.hostMesh);
    if (this.bottomPlateMesh) pushMesh(this.bottomPlateMesh);
    this.instancesGroup.traverse((obj) => {
      if (obj.isMesh) pushMesh(obj);
    });

    return bySlot;
  }

  _raycastSurfaces(footprint = [1, 1], componentId = null, cfg = null, grabOffset = null) {
    const colliders = [];
    if (this.rawHostCollider && state.host.showTopShell !== false) colliders.push(this.rawHostCollider);
    if (this.rawBottomCollider) colliders.push(this.rawBottomCollider);
    if (colliders.length === 0) return null;

    const hits = this.raycaster.intersectObjects(colliders, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const target = hit.object.userData.target || 'host';
    const localPoint = hit.object.worldToLocal(hit.point.clone());
    const worldNormal = hit.face.normal
      .clone()
      .transformDirection(hit.object.matrixWorld)
      .normalize();

    // Preserve cursor-to-center grab offset on the same face so grabbing a Move arrow or part edge never jumps!
    if (grabOffset && target === grabOffset.target && worldNormal.dot(grabOffset.normal) > 0.7) {
      const tangentOffset = grabOffset.offset
        .clone()
        .addScaledVector(worldNormal, -grabOffset.offset.dot(worldNormal));
      localPoint.add(tangentOffset);
    }

    const snapped = snapToHostSurface(
      localPoint,
      worldNormal,
      state.host,
      state.tokens,
      target,
      footprint
    );

    // Optional Wall Alignment for MCU Tray: snaps USB end (+Z) flush against nearest inner case wall!
    let autoRotation = null;
    if (
      componentId === 'mcu_mount' &&
      (cfg?.variants?.alignWithWall ?? true) &&
      Math.abs(snapped.normal[1]) > 0.7 &&
      (state.host.shape === 'square' || state.host.shape === 'circle' || state.host.shape === 'cube')
    ) {
      const board = MCU_PROFILES[cfg?.variants?.board ?? 'pro_micro'] ?? MCU_PROFILES.pico;
      const trayHalfW = board.w / 2 + 2.0;
      const trayHalfL = board.l / 2 + 2.0;
      const dims = getHostDimensions(state.host, state.tokens);
      const wallInset = state.host.boxMode ? Math.max(1.2, state.host.wall) : 0;

      if (state.host.shape === 'circle') {
        const innerR = Math.max(trayHalfL + 0.5, dims.radius - wallInset);
        const theta = Math.atan2(localPoint.x, localPoint.z);
        const snappedDeg = Math.round(THREE.MathUtils.radToDeg(theta) / 15) * 15;
        const rad = THREE.MathUtils.degToRad(snappedDeg);
        const rCenter = Math.max(0, innerR - trayHalfL);
        snapped.position[0] = Math.sin(rad) * rCenter;
        snapped.position[2] = Math.cos(rad) * rCenter;
        autoRotation = snappedDeg;
      } else {
        const maxX = Math.max(trayHalfL, dims.width / 2 - wallInset);
        const maxZ = Math.max(trayHalfL, dims.depth / 2 - wallInset);
        const dFront = Math.abs(maxZ - localPoint.z);
        const dBack = Math.abs(-maxZ - localPoint.z);
        const dRight = Math.abs(maxX - localPoint.x);
        const dLeft = Math.abs(-maxX - localPoint.x);
        const minD = Math.min(dFront, dBack, dRight, dLeft);
        const clampX = Math.max(0, maxX - trayHalfW);
        const clampZ = Math.max(0, maxZ - trayHalfW);

        if (minD === dFront) {
          snapped.position[2] = maxZ - trayHalfL;
          snapped.position[0] = THREE.MathUtils.clamp(snapped.position[0], -clampX, clampX);
          autoRotation = 0;
        } else if (minD === dBack) {
          snapped.position[2] = -(maxZ - trayHalfL);
          snapped.position[0] = THREE.MathUtils.clamp(snapped.position[0], -clampX, clampX);
          autoRotation = 180;
        } else if (minD === dRight) {
          snapped.position[0] = maxX - trayHalfL;
          snapped.position[2] = THREE.MathUtils.clamp(snapped.position[2], -clampZ, clampZ);
          autoRotation = 90;
        } else {
          snapped.position[0] = -(maxX - trayHalfL);
          snapped.position[2] = THREE.MathUtils.clamp(snapped.position[2], -clampZ, clampZ);
          autoRotation = -90;
        }
      }
    }

    // Magnetic Snap for external USB Port onto any wall-aligned MCU Tray's exact USB axis!
    if (componentId === 'usb_port' && Math.abs(snapped.normal[1]) < 0.35) {
      const anchors = this._getMcuWallUsbAnchors();
      const sNorm = new THREE.Vector3(...snapped.normal).normalize();
      let bestAnchor = null;
      let bestDist = 14.0;
      for (const a of anchors) {
        if (a.wallTarget !== target) continue;
        const aNorm = new THREE.Vector3(...a.normal);
        if (aNorm.dot(sNorm) < 0.85) continue;
        const d = localPoint.distanceTo(new THREE.Vector3(...a.position));
        if (d < bestDist) {
          bestDist = d;
          bestAnchor = a;
        }
      }
      if (bestAnchor) {
        snapped.position = [...bestAnchor.position];
        snapped.normal = [...bestAnchor.normal];
        snapped.quaternion = normalToQuaternion(new THREE.Vector3(...bestAnchor.normal));
        autoRotation = 0;
      }
    }

    const worldPos = new THREE.Vector3(...snapped.position);
    if (target === 'bottom') {
      worldPos.add(this.bottomPlateOffset);
    }
    return {
      target,
      localPosition: snapped.position,
      worldPosition: [worldPos.x, worldPos.y, worldPos.z],
      normal: snapped.normal,
      quaternion: snapped.quaternion,
      autoRotation,
    };
  }

  _beginInstanceDrag(inst) {
    this._draggingInstance = inst;
    this._hasDragged = false;
    this._dragGrabOffset = null;
    const meshGroup = this.instanceMeshes.get(inst.id);
    if (meshGroup) {
      const normal = new THREE.Vector3(...(inst.normal || [0, 1, 0])).normalize();
      const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, meshGroup.position);
      const grabPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(dragPlane, grabPt)) {
        this._dragGrabOffset = {
          target: inst.target || 'host',
          normal,
          offset: meshGroup.position.clone().sub(grabPt),
        };
      }
    }
    this.controls.enabled = false;
    this.canvas.style.cursor = 'grabbing';
  }

  /**
   * Pick the nearest visible, front-facing placed instance under the current raycaster ray.
   * Rejects wireframe LineSegments, elements facing away from the camera (back/underside walls),
   * and elements occluded behind solid Host shells (including through cutout holes via rawHostCollider).
   */
  _pickVisibleInstanceAtPointer() {
    const rawHits = this.raycaster.intersectObjects(this.instancesGroup.children, true);
    const meshHits = rawHits.filter((h) => h.object.isMesh);
    if (meshHits.length === 0) return null;

    const hostTargets = [];
    if (state.host.showTopShell !== false) {
      if (this.hostMesh) hostTargets.push(this.hostMesh);
      if (this.rawHostCollider) hostTargets.push(this.rawHostCollider);
    }
    if (this.bottomPlateMesh) hostTargets.push(this.bottomPlateMesh);
    const hostHits =
      hostTargets.length > 0 ? this.raycaster.intersectObjects(hostTargets, false) : [];
    const nearestHostDist = hostHits.length > 0 ? hostHits[0].distance : Infinity;

    for (const h of meshHits) {
      if (h.distance > nearestHostDist + 4.5) continue;
      const instId = h.object.userData.instanceId;
      const inst = state.instances.find((i) => i.id === instId);
      if (!inst) continue;

      // Reject back-facing elements (e.g. opposite face of Cube/Sphere or underside of Plate)
      const instNormal = new THREE.Vector3(...(inst.normal || [0, 1, 0])).normalize();
      const toCam = this.camera.position.clone().sub(h.point).normalize();
      if (toCam.dot(instNormal) < -0.15) continue;

      return inst;
    }
    return null;
  }

  _pickGalleryWrapper(e) {
    if (!this.studioGalleryActive || !this.studioGalleryGroup.visible) return null;
    this._updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.studioGalleryGroup.children, true);
    if (hits.length === 0) return null;
    let cur = hits[0].object;
    while (cur && cur.parent !== this.studioGalleryGroup) cur = cur.parent;
    return cur && cur.parent === this.studioGalleryGroup ? cur : null;
  }

  _bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this._cameraAnim = null;
      this._targetAnim = null;
      this._studioCamAnim = null;
      this._gizmoFallbackInstId = null;
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
      if (this.studioGalleryActive) return;
      if (state.viewMode === 'export' || e.button !== 0 || state.placingMode || state.measureMode) return;

      this._updatePointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      // 1. Check Move / Rotate Gizmo handles first (but remember any other element underneath in case of a plain click!)
      if (this.gizmoGroup.children.length > 0) {
        const gizmoHits = this.raycaster.intersectObjects(this.gizmoGroup.children, true);
        if (gizmoHits.length > 0) {
          const hitObj = gizmoHits[0].object;
          const role = hitObj.userData.gizmoRole;
          const inst = state.instances.find((i) => i.id === hitObj.userData.instanceId);
          const underInst = this._pickVisibleInstanceAtPointer();
          if (underInst && inst && underInst.id !== inst.id) {
            this._gizmoFallbackInstId = underInst.id;
          }
          if (inst && role === 'rotate') {
            const meshGroup = this.instanceMeshes.get(inst.id);
            if (meshGroup) {
              this._rotatingInstance = inst;
              this._hasRotated = false;
              this._rotateStartDeg = inst.config.rotation ?? 0;
              this._rotateOrigin.copy(meshGroup.position);
              const q = meshGroup.quaternion;
              const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();
              this._rotateBasisX.set(1, 0, 0).applyQuaternion(q).normalize();
              this._rotateBasisZ.set(0, 0, 1).applyQuaternion(q).normalize();
              this._rotatePlane.setFromNormalAndCoplanarPoint(normal, this._rotateOrigin);

              const hitPt = new THREE.Vector3();
              if (this.raycaster.ray.intersectPlane(this._rotatePlane, hitPt)) {
                const rel = hitPt.sub(this._rotateOrigin);
                this._rotateStartAngle = Math.atan2(
                  rel.dot(this._rotateBasisX),
                  rel.dot(this._rotateBasisZ)
                );
              }
              this.controls.enabled = false;
              this.canvas.style.cursor = 'ew-resize';
              return;
            }
          } else if (inst && role === 'move') {
            this._beginInstanceDrag(inst);
            return;
          }
        }
      }

      // 2. Check placed instances for selection + direct surface drag
      const picked = this._pickVisibleInstanceAtPointer();
      if (picked) {
        if (state.selectedInstanceId !== picked.id || state.activeComponentId !== picked.componentId) {
          state.selectedInstanceId = picked.id;
          emit('selection-changed', picked.id);
        }
        this._beginInstanceDrag(picked);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.studioGalleryActive) {
        const hintEl = document.getElementById('explore-hover-hint');
        const hintText = document.getElementById('explore-hover-hint-text');
        if (e.buttons !== 0 || !this._onGalleryPickProject) {
          hintEl?.classList.remove('visible');
          return;
        }
        const hit = this._pickGalleryWrapper(e);
        if (this._hoveredGalleryWrapper && this._hoveredGalleryWrapper !== hit) {
          this._hoveredGalleryWrapper.position.y = 0;
        }
        this._hoveredGalleryWrapper = hit;
        if (hit && hit.userData.galleryProject) {
          hit.position.y = 6;
          this.canvas.style.cursor = 'pointer';
          if (hintEl && hintText) {
            const rect = this.canvas.parentElement.getBoundingClientRect();
            hintText.textContent = `Open ${hit.userData.galleryProject.name || 'Design'} in Casey`;
            hintEl.style.left = `${e.clientX - rect.left}px`;
            hintEl.style.top = `${e.clientY - rect.top}px`;
            hintEl.classList.add('visible');
          }
        } else {
          this.canvas.style.cursor = 'grab';
          hintEl?.classList.remove('visible');
        }
        return;
      }
      if (state.viewMode === 'export') {
        this.canvas.style.cursor = 'default';
        return;
      }
      this._updatePointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      // -1. Interactive Point-to-Point CAD Ruler / Measure Tool
      if (state.measureMode) {
        this._updateMeasureHover();
        return;
      }

      // 0. Interactive Rotate Gizmo dragging
      if (this._rotatingInstance) {
        const hitPt = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this._rotatePlane, hitPt)) {
          const rel = hitPt.sub(this._rotateOrigin);
          const angle = Math.atan2(rel.dot(this._rotateBasisX), rel.dot(this._rotateBasisZ));
          const deltaDeg = THREE.MathUtils.radToDeg(angle - this._rotateStartAngle);
          const snapDeg = e.shiftKey ? 1 : 15;
          let newDeg = Math.round((this._rotateStartDeg + deltaDeg) / snapDeg) * snapDeg;
          newDeg = ((newDeg % 360) + 360) % 360;
          if (newDeg > 180) newDeg -= 360;

          if (newDeg !== this._rotatingInstance.config.rotation) {
            this._hasRotated = true;
            this._rotatingInstance.config.rotation = newDeg;
            state.config.rotation = newDeg;
            const rotInput = document.getElementById('param-rotation');
            if (rotInput) rotInput.value = newDeg;

            const meshGroup = this.instanceMeshes.get(this._rotatingInstance.id);
            if (meshGroup && meshGroup.children[0]) {
              meshGroup.children[0].rotation.y = THREE.MathUtils.degToRad(newDeg);
            }
            if (this._gizmoRotateRing) {
              this._gizmoRotateRing.rotation.y = THREE.MathUtils.degToRad(newDeg);
            }
          }
        }
        return;
      }

      // 1. Direct dragging an existing placed element across Deckel OR Bottom Part (top & underside)
      if (this._draggingInstance) {
        const dx = e.clientX - this._pointerDownPos.x;
        const dy = e.clientY - this._pointerDownPos.y;
        if (Math.hypot(dx, dy) > 3) {
          this._hasDragged = true;
        }
        if (this._hasDragged) {
          const fp = getComponentFootprint(
            this._draggingInstance.componentId,
            this._draggingInstance.config
          );
          const snapHit = this._raycastSurfaces(
            fp,
            this._draggingInstance.componentId,
            this._draggingInstance.config,
            this._dragGrabOffset
          );
          const meshGroup = this.instanceMeshes.get(this._draggingInstance.id);
          const unusedGroupEl = document.querySelector('.scene-host-group.unused-group');
          if (snapHit) {
            this._dragOffHost = false;
            this.canvas.style.cursor = 'grabbing';
            if (unusedGroupEl) unusedGroupEl.classList.remove('drop-target');
            this._draggingInstance.target = snapHit.target;
            this._draggingInstance.position = snapHit.localPosition;
            this._draggingInstance.normal = snapHit.normal;
            if (snapHit.autoRotation !== null && snapHit.autoRotation !== undefined) {
              this._draggingInstance.config.rotation = snapHit.autoRotation;
              state.config.rotation = snapHit.autoRotation;
              const rotInput = document.getElementById('param-rotation');
              if (rotInput) rotInput.value = snapHit.autoRotation;
            }

            if (meshGroup) {
              meshGroup.visible = true;
              meshGroup.position.set(...snapHit.worldPosition);
              meshGroup.quaternion.copy(snapHit.quaternion);
              if (snapHit.autoRotation !== null && snapHit.autoRotation !== undefined && meshGroup.children[0]) {
                meshGroup.children[0].rotation.y = THREE.MathUtils.degToRad(snapHit.autoRotation);
              }
            }
            if (this.gizmoGroup.children[0]) {
              this.gizmoGroup.children[0].visible = true;
              this.gizmoGroup.children[0].position.set(...snapHit.worldPosition);
              this.gizmoGroup.children[0].quaternion.copy(snapHit.quaternion);
            }
          } else {
            // Dragged outside the host surface -> releasing will stash into "Not Used"
            this._dragOffHost = true;
            this.canvas.style.cursor = 'alias';
            if (meshGroup) meshGroup.visible = false;
            if (this.gizmoGroup.children[0]) this.gizmoGroup.children[0].visible = false;
            if (unusedGroupEl) unusedGroupEl.classList.add('drop-target');
          }
        }
        return;
      }

      // 2. Ghost preview during placement mode (Top Shell OR Bottom Part top/underside)
      if (state.placingMode) {
        this.canvas.style.cursor = 'crosshair';
        const fp = getComponentFootprint(state.activeComponentId, state.config);
        const snapHit = this._raycastSurfaces(fp, state.activeComponentId, state.config);
        if (snapHit) {
          this._lastSnap = snapHit;
          this.ghostGroup.position.set(...snapHit.worldPosition);
          this.ghostGroup.quaternion.copy(snapHit.quaternion);
          if (snapHit.autoRotation !== null && snapHit.autoRotation !== undefined && this.ghostGroup.children[0]?.children?.[0]) {
            this.ghostGroup.children[0].children[0].rotation.y = THREE.MathUtils.degToRad(snapHit.autoRotation);
          }
          this.ghostGroup.visible = true;
        } else {
          this.ghostGroup.visible = false;
          this._lastSnap = null;
        }
        this._updateRulerHoverGuide();
        return;
      }

      // 3. Hover cursor feedback over Gizmo handles & placed instances
      if (this.gizmoGroup.children.length > 0) {
        const gHits = this.raycaster.intersectObjects(this.gizmoGroup.children, true);
        if (gHits.length > 0) {
          this.canvas.style.cursor =
            gHits[0].object.userData.gizmoRole === 'rotate' ? 'ew-resize' : 'grab';
          return;
        }
      }
      const hoverHits = this.raycaster.intersectObjects(this.instancesGroup.children, true);
      this.canvas.style.cursor = hoverHits.length > 0 ? 'grab' : 'default';
      this._updateRulerHoverGuide();
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (this.rulerGuideGroup) this.rulerGuideGroup.visible = false;
      if (this._measureCursor) this._measureCursor.visible = false;
    });

    const finishDrag = () => {
      if (this._rotatingInstance) {
        const wasRotated = this._hasRotated;
        const fallbackId = this._gizmoFallbackInstId;
        this._rotatingInstance = null;
        this._hasRotated = false;
        this._gizmoFallbackInstId = null;
        this.controls.enabled = true;
        this.canvas.style.cursor = 'default';
        if (wasRotated) {
          emit('config-changed');
          emit('scene-changed', { rebuildHost: true });
        } else if (fallbackId) {
          state.selectedInstanceId = fallbackId;
          emit('selection-changed', fallbackId);
        }
        return true;
      }
      if (!this._draggingInstance) return false;
      const draggedInst = this._draggingInstance;
      const wasDragged = this._hasDragged;
      const wasOffHost = this._dragOffHost;
      const fallbackId = this._gizmoFallbackInstId;
      this._draggingInstance = null;
      this._hasDragged = false;
      this._dragOffHost = false;
      this._gizmoFallbackInstId = null;
      this.controls.enabled = true;
      this.canvas.style.cursor = 'grab';
      const unusedGroupEl = document.querySelector('.scene-host-group.unused-group');
      if (unusedGroupEl) unusedGroupEl.classList.remove('drop-target');
      if (wasDragged && wasOffHost) {
        emit('move-instance-target', { instId: draggedInst.id, target: 'unused' });
      } else if (wasDragged) {
        emit('scene-changed', { rebuildHost: true });
      } else if (fallbackId) {
        state.selectedInstanceId = fallbackId;
        emit('selection-changed', fallbackId);
      }
      return true;
    };

    window.addEventListener('pointerup', (e) => {
      if (this.studioGalleryActive && this._onGalleryPickProject && this._pointerDownPos && e.button === 0) {
        const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
        this._pointerDownPos = null;
        if (dist <= 5) {
          const hit = this._pickGalleryWrapper(e);
          if (hit && hit.userData.galleryProject) {
            this._onGalleryPickProject(hit.userData.galleryProject);
            return;
          }
        }
      }
      finishDrag();
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (state.viewMode === 'export') return;
      // If we were dragging/clicking a placed instance, finalize drag and stop
      if (finishDrag()) return;

      // Ignore orbit drags
      const dx = e.clientX - this._pointerDownPos.x;
      const dy = e.clientY - this._pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return;

      this._updatePointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      if (state.measureMode) {
        this._handleMeasureClick();
        return;
      }

      if (state.placingMode) {
        const fp = getComponentFootprint(state.activeComponentId, state.config);
        const snapHit = this._raycastSurfaces(fp, state.activeComponentId, state.config);
        if (snapHit) {
          const placedCfg = structuredClone(state.config);
          if (snapHit.autoRotation !== null && snapHit.autoRotation !== undefined) {
            placedCfg.rotation = snapHit.autoRotation;
          }
          const newInst = {
            id: genInstanceId(),
            componentId: state.activeComponentId,
            target: snapHit.target,
            position: snapHit.localPosition,
            normal: snapHit.normal,
            config: placedCfg,
          };
          state.instances.push(newInst);
          state.selectedInstanceId = newInst.id;
          emit('scene-changed', { rebuildHost: true });
        }
        return;
      }

      // Clicking a Host part focuses around it; clicking empty background centers between Top Shell & Bottom Part
      const hostTargets = [];
      if (this.hostMesh && state.host.showTopShell !== false) hostTargets.push(this.hostMesh);
      if (this.bottomPlateMesh) hostTargets.push(this.bottomPlateMesh);
      const hostHits =
        hostTargets.length > 0 ? this.raycaster.intersectObjects(hostTargets, false) : [];
      if (hostHits.length > 0) {
        const clickedBottom = Boolean(hostHits[0].object.userData.isBottomPlate);
        this.focusHostPart(clickedBottom ? 'bottom' : 'host');
        emit('host-selected-in-scene', clickedBottom ? 'bottom' : 'host');
      } else {
        this.focusHostPart('center');
      }

      // Clicking empty space or host deselects
      if (state.selectedInstanceId !== null) {
        state.selectedInstanceId = null;
        emit('selection-changed', null);
      }
    });

    // HTML5 Drag & Drop from Scene Graph directly onto any 3D Host surface (with live snapped ghost!)
    this.canvas.addEventListener('dragover', (e) => {
      if (state.viewMode === 'export' || !state.draggingSceneInstanceId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      const inst = state.instances.find((i) => i.id === state.draggingSceneInstanceId);
      if (!inst) return;

      if (this._dragGhostId !== inst.id) {
        this._clearGroup(this.ghostGroup);
        const ghost = createComponentMeshGroup(inst.componentId, inst.config, {
          isGhost: true,
          hideCaps: state.hideCaps,
          tokens: state.tokens,
        });
        this.ghostGroup.add(ghost);
        this._dragGhostId = inst.id;
      }

      this._updatePointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const fp = getComponentFootprint(inst.componentId, inst.config);
      const snapHit = this._raycastSurfaces(fp);
      if (snapHit) {
        this.ghostGroup.position.set(...snapHit.worldPosition);
        this.ghostGroup.quaternion.copy(snapHit.quaternion);
        this.ghostGroup.visible = true;
      } else {
        this.ghostGroup.visible = false;
      }
    });

    this.canvas.addEventListener('dragleave', () => {
      if (this._dragGhostId) {
        this.ghostGroup.visible = false;
      }
    });

    this.canvas.addEventListener('drop', (e) => {
      if (state.viewMode === 'export') return;
      const instId = state.draggingSceneInstanceId || e.dataTransfer.getData('text/plain');
      if (!instId) return;
      e.preventDefault();
      state.draggingSceneInstanceId = null;
      this.updateGhostMesh();

      const inst = state.instances.find((i) => i.id === instId);
      if (!inst) return;

      this._updatePointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const fp = getComponentFootprint(inst.componentId, inst.config);
      const snapHit = this._raycastSurfaces(fp);
      if (snapHit) {
        inst.target = snapHit.target;
        inst.position = snapHit.localPosition;
        inst.normal = snapHit.normal;
        state.selectedInstanceId = inst.id;
        emit('scene-changed', { rebuildHost: true });
        emit('selection-changed', inst.id);
      } else {
        emit('move-instance-target', { instId: inst.id, target: 'unused' });
      }
    });
  }

  /**
   * Capture a crisp, top-down, auto-framed JPEG thumbnail of the Top Shell (Deckel) + its placed elements
   * using an offscreen WebGLRenderTarget + readRenderTargetPixels (100% reliable across all browsers/GPUs,
   * zero main-canvas flicker, exact 220×148 aspect fit!).
   */
  captureThumbnail(width = 220, height = 148) {
    let rt = null;
    try {
      // Save current scene visibility, background & camera state
      const prev = {
        bg: this.scene.background,
        gizmo: this.gizmoGroup.visible,
        ghost: this.ghostGroup.visible,
        floor: this.floorGrid.visible,
        grid: this.gridOverlayGroup.visible,
        host: this.hostGroup.visible,
        bottom: this.bottomPlateGroup.visible,
        instances: this.instancesGroup.visible,
        printBed: this.printBedGroup.visible,
        camPos: this.camera.position.clone(),
        camQuat: this.camera.quaternion.clone(),
        camFov: this.camera.fov,
        camAspect: this.camera.aspect,
        renderTarget: this.renderer.getRenderTarget(),
      };
      const hiddenInsts = [];

      // Isolate Top Shell (Deckel) + Top Shell instances only
      this.scene.background = new THREE.Color(0x131717);
      this.gizmoGroup.visible = false;
      this.ghostGroup.visible = false;
      this.floorGrid.visible = false;
      this.gridOverlayGroup.visible = false;
      this.bottomPlateGroup.visible = false;
      this.printBedGroup.visible = false;
      this.hostGroup.visible = true;
      this.instancesGroup.visible = true;

      for (const inst of state.instances) {
        if (inst.target === 'bottom') {
          const grp = this.instanceMeshes.get(inst.id);
          if (grp && grp.visible) {
            grp.visible = false;
            hiddenInsts.push(grp);
          }
        }
      }

      // Compute tight bounding box of the Deckel + its placed elements
      const box = new THREE.Box3();
      if (this.hostMesh) {
        this.hostMesh.updateWorldMatrix(true, false);
        box.expandByObject(this.hostMesh);
      }
      for (const inst of state.instances) {
        if ((inst.target || 'host') === 'host') {
          const grp = this.instanceMeshes.get(inst.id);
          if (grp) {
            grp.updateWorldMatrix(true, true);
            box.expandByObject(grp);
          }
        }
      }
      if (box.isEmpty()) {
        box.setFromCenterAndSize(new THREE.Vector3(0, 0, 0), new THREE.Vector3(80, 20, 60));
      }

      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);

      // Fit tightly to exact thumbnail aspect ratio from directly above (slight 6% tilt for 3D depth shading)
      const aspect = width / height;
      this.camera.fov = 34;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      const halfTanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const halfTanX = halfTanY * aspect;
      const dist = Math.max(
        (Math.max(size.z, 12) / 2) / halfTanY,
        (Math.max(size.x, 12) / 2) / halfTanX,
        18
      ) * 1.18;

      this.camera.position.set(center.x, box.max.y + dist, center.z + dist * 0.06);
      this.camera.lookAt(center.x, center.y, center.z);
      this.camera.updateMatrixWorld(true);

      // Render directly into an offscreen WebGLRenderTarget and read pixels cleanly
      rt = new THREE.WebGLRenderTarget(width, height, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
      });
      this.renderer.setRenderTarget(rt);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);

      const pixels = new Uint8Array(width * height * 4);
      this.renderer.readRenderTargetPixels(rt, 0, 0, width, height, pixels);

      // Restore scene, camera, and render target immediately
      this.renderer.setRenderTarget(prev.renderTarget);
      rt.dispose();
      rt = null;

      for (const grp of hiddenInsts) grp.visible = true;
      this.scene.background = prev.bg;
      this.gizmoGroup.visible = prev.gizmo;
      this.ghostGroup.visible = prev.ghost;
      this.floorGrid.visible = prev.floor;
      this.gridOverlayGroup.visible = prev.grid;
      this.hostGroup.visible = prev.host;
      this.bottomPlateGroup.visible = prev.bottom;
      this.instancesGroup.visible = prev.instances;
      this.printBedGroup.visible = prev.printBed;
      this.camera.position.copy(prev.camPos);
      this.camera.quaternion.copy(prev.camQuat);
      this.camera.fov = prev.camFov;
      this.camera.aspect = prev.camAspect;
      this.camera.updateProjectionMatrix();

      // Copy flipped-Y linear RGBA pixels -> sRGB onto a 2D canvas and encode compact JPEG
      // (Three.js WebGLRenderTarget outputs linear values, so linear->sRGB keeps Casey colors vivid!)
      const linToSrgb = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        const c = i / 255;
        const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
        linToSrgb[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
      }
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d');
      const imgData = ctx.createImageData(width, height);
      const dst = imgData.data;
      const rowBytes = width * 4;
      for (let y = 0; y < height; y++) {
        const srcRow = (height - 1 - y) * rowBytes;
        const dstRow = y * rowBytes;
        for (let x = 0; x < rowBytes; x += 4) {
          dst[dstRow + x] = linToSrgb[pixels[srcRow + x]];
          dst[dstRow + x + 1] = linToSrgb[pixels[srcRow + x + 1]];
          dst[dstRow + x + 2] = linToSrgb[pixels[srcRow + x + 2]];
          dst[dstRow + x + 3] = 255;
        }
      }
      ctx.putImageData(imgData, 0, 0);

      return out.toDataURL('image/jpeg', 0.84);
    } catch (err) {
      if (rt) {
        try {
          this.renderer.setRenderTarget(null);
          rt.dispose();
        } catch {}
      }
      console.warn('Thumbnail capture skipped:', err);
      return null;
    }
  }

  _updatePointer(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this._studioClock ? this._studioClock.getDelta() : 0.016);

    // Smooth spherical-arc Studio camera preset glide (supports both Perspective & Ortho Iso zoom)
    if (this._studioCamAnim) {
      const a = this._studioCamAnim;
      a.t = Math.min(1, a.t + dt * 2.4);
      const ease = 1 - Math.pow(1 - a.t, 3);
      const target = new THREE.Vector3().lerpVectors(a.startTarget, a.endTarget, ease);
      const qStep = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), a.qDelta, ease);
      const dir = a.startDir.clone().applyQuaternion(qStep).normalize();
      const dist = THREE.MathUtils.lerp(a.startDist, a.endDist, ease);
      this.controls.target.copy(target);
      this.camera.position.copy(target).addScaledVector(dir, dist);
      if (this.studioIso) {
        this.camera.zoom = THREE.MathUtils.lerp(a.startZoom, a.endZoom, ease);
        this.camera.updateProjectionMatrix();
      }
      if (a.t >= 1) this._studioCamAnim = null;
    } else if (this.studioDrift && state.renderMode === 'studio') {
      const offset = this.camera.position.clone().sub(this.controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.22);
      this.camera.position.copy(this.controls.target).add(offset);
    }

    // Smooth orbit pivot glide when focusing Deckel vs Bottom Part
    if (this._targetAnim) {
      const a = this._targetAnim;
      const t = Math.min(1, (performance.now() - a.startTime) / a.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.controls.target.lerpVectors(a.startTarget, a.endTarget, ease);
      this.camera.position.lerpVectors(a.startCamPos, a.endCamPos, ease);
      if (t >= 1) this._targetAnim = null;
    }

    // Smooth spherical camera snap animation around the active host part center
    if (this._cameraAnim) {
      const a = this._cameraAnim;
      const t = Math.min(1, (performance.now() - a.startTime) / a.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      const qStep = new THREE.Quaternion().slerpQuaternions(
        new THREE.Quaternion(),
        a.qDelta,
        ease
      );
      const dir = a.startDir.clone().applyQuaternion(qStep).normalize();
      this.camera.position.copy(a.target).addScaledVector(dir, a.dist);
      this.controls.target.copy(a.target);
      if (t >= 1) this._cameraAnim = null;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    // Sync 3D ViewCube camera orientation with main camera
    if (this.vcRenderer && this.vcCamera) {
      const dir = new THREE.Vector3()
        .subVectors(this.camera.position, this.controls.target)
        .normalize();
      this.vcCamera.position.copy(dir.multiplyScalar(4.1));
      this.vcCamera.lookAt(0, 0, 0);
      this.vcRenderer.render(this.vcScene, this.vcCamera);
    }
  }
}
