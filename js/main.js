import { PreviewManager } from './preview-manager.js';
import { SceneManager } from './scene-manager.js';
import { UIManager } from './ui-manager.js';
import { exportSeparateSTLsZip } from './exporter.js';
import { csgStats, initCSG, isManifoldActive } from './csg-engine.js';
import {
  emit,
  genInstanceId,
  isHostComponentId,
  on,
  resetConfigForComponent,
  state,
} from './state.js';

let startupRules = null;

async function init() {
  // 1. Initialize manifold-3d WASM CSG kernel, manifest, glyphs catalog, and startup rules in parallel
  const [, manifestRes, startupRes, glyphsRes] = await Promise.all([
    initCSG(),
    fetch('./library/manifest.json'),
    fetch('./library/startup.json'),
    fetch('./library/glyphs.json').catch(() => null),
  ]);
  state.manifest = await manifestRes.json();
  startupRules = await startupRes.json();
  if (glyphsRes && glyphsRes.ok) {
    const g = await glyphsRes.json();
    state.glyphs = {
      material: [...new Set(g.material || [])],
      emojis: Array.isArray(g.emojis) ? g.emojis : [],
    };
  }
  resetConfigForComponent('mx_key');

  // 2. Initialize Viewports & UI
  const ui = new UIManager();
  const preview = new PreviewManager(
    document.getElementById('preview-canvas'),
    document.getElementById('preview-dims')
  );
  const scene = new SceneManager(document.getElementById('scene-canvas'));

  ui.renderAll();
  preview.updatePreview();
  scene.rebuildAll();

  // 3. Wire Event Bus
  // Undo / Redo History Stack (⌘Z / ⌘⇧Z / ⌘Y / Ctrl+Z / Ctrl+Y)
  const MAX_HISTORY = 50;
  const undoStack = [];
  const redoStack = [];
  let isRestoringHistory = false;
  let historyTimer = null;

  const takeSnapshot = () =>
    JSON.stringify({
      host: state.host,
      tokens: state.tokens,
      filaments: state.filaments,
      instances: state.instances,
      selectedInstanceId: state.selectedInstanceId,
    });

  const pushHistoryNow = () => {
    if (isRestoringHistory) return;
    const snap = takeSnapshot();
    if (undoStack.length > 0 && undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
  };

  const scheduleHistoryPush = () => {
    if (isRestoringHistory) return;
    clearTimeout(historyTimer);
    historyTimer = setTimeout(pushHistoryNow, 120);
  };

  const restoreSnapshot = (snapStr) => {
    isRestoringHistory = true;
    clearTimeout(historyTimer);
    try {
      const snap = JSON.parse(snapStr);
      if (snap.host) Object.assign(state.host, snap.host);
      if (snap.tokens) Object.assign(state.tokens, snap.tokens);
      if (Array.isArray(snap.filaments)) {
        snap.filaments.forEach((f, idx) => {
          if (state.filaments[idx] && f?.color) state.filaments[idx].color = f.color;
        });
      }
      state.instances = Array.isArray(snap.instances) ? snap.instances : [];
      state.selectedInstanceId = snap.selectedInstanceId ?? null;
      state.draftHost = null;
      state.placingMode = false;

      if (ui.el.tokenGap) ui.el.tokenGap.value = state.tokens.gapMm;
      if (ui.el.tokenMargin) ui.el.tokenMargin.value = state.tokens.marginMm;
      ui.renderFilamentBar();
      ui.renderLibrary();
      ui.renderConfigurator();
      ui.renderPlacementBanner();
      scene.rebuildAll();
      ui.renderSceneOutliner();
      preview.updatePreview();
    } finally {
      isRestoringHistory = false;
    }
  };

  const performUndo = () => {
    if (undoStack.length <= 1) {
      ui.showToast('Nothing to undo');
      return;
    }
    const current = undoStack.pop();
    redoStack.push(current);
    restoreSnapshot(undoStack[undoStack.length - 1]);
    ui.showToast('Undo');
  };

  const performRedo = () => {
    if (redoStack.length === 0) {
      ui.showToast('Nothing to redo');
      return;
    }
    const next = redoStack.pop();
    undoStack.push(next);
    restoreSnapshot(next);
    ui.showToast('Redo');
  };

  let csgSyncTimer = null;
  on('config-changed', () => {
    preview.updatePreview();
    scene.updateGhostMesh();
    ui.syncCodeView();

    // Live-sync Center Configurator edits directly to the selected scene instance
    if (state.selectedInstanceId && !isHostComponentId(state.activeComponentId)) {
      const inst = state.instances.find((i) => i.id === state.selectedInstanceId);
      if (inst && inst.componentId === state.activeComponentId) {
        inst.config = structuredClone(state.config);
        scene.rebuildInstances();
        ui.renderSceneOutliner();
        clearTimeout(csgSyncTimer);
        csgSyncTimer = setTimeout(() => {
          scene.rebuildHostAndCsg();
          if (state.viewMode === 'export') scene.rebuildPrintBed();
        }, 60);
        scheduleHistoryPush();
      }
    }
  });

  on('placing-changed', () => {
    scene.updateGhostMesh();
    ui.renderPlacementBanner();
    ui.setStatus(
      state.placingMode
        ? 'Placement Mode · Click on host surface to snap & place (Esc to cancel)'
        : 'Ready · Select a part to inspect or click + Add to Design'
    );
  });

  on('tokens-changed', () => {
    preview.updatePreview();
    scene.rebuildAll();
    ui.syncCodeView();
    scheduleHistoryPush();
  });

  on('host-changed', ({ fromToolbar = false, newHost = false } = {}) => {
    scene.rebuildAll();
    if (newHost && state.viewMode !== 'export') {
      scene.frameSceneTopDown();
    }
    ui.renderSceneOutliner();
    if (isHostComponentId(state.activeComponentId)) {
      preview.updatePreview();
      if (fromToolbar) ui.renderConfigurator();
      else ui.syncCodeView();
    } else {
      ui.syncCodeView();
    }
    scheduleHistoryPush();
  });

  on('grid-changed', () => {
    scene.rebuildGridOverlay();
    if (isHostComponentId(state.activeComponentId)) {
      preview.updatePreview();
    }
  });

  on('render-mode-changed', () => {
    scene.syncRenderMode(true);
    const labels = {
      wireframe: 'Wireframe View · Mesh Topology & Internal Fit',
      simple: 'Simple CAD View',
      studio: 'Studio Render · Moody 3-Point Lighting & Satin Materials',
    };
    ui.showToast(labels[state.renderMode] || 'Simple CAD View');
  });

  on('caps-toggled', () => {
    scene.rebuildInstances();
    scene.updateGhostMesh();
    if (state.viewMode === 'export') {
      scene.rebuildPrintBed();
    }
    ui.showToast(
      state.hideCaps
        ? 'No Caps Mode: keycaps, knobs & diffusers hidden and excluded from export'
        : 'Caps & knobs restored'
    );
  });

  on('colors-changed', () => {
    preview.updatePreview();
    scene.rebuildAll();
    ui.renderSceneOutliner();
    scheduleHistoryPush();
  });

  on('view-mode-changed', () => {
    scene.syncViewMode();
    ui.setStatus(
      state.viewMode === 'export'
        ? 'Print Bed View · All parts separated & laid flat at Z=0 (ready for .STL / Parts .ZIP / .3MF export)'
        : 'Design Mode · Click & drag elements on Top Shell or Bottom Part'
    );
  });

  on('print-options-changed', () => {
    if (state.viewMode === 'export') {
      scene.rebuildPrintBed();
    }
  });

  on('scene-changed', ({ rebuildHost = false } = {}) => {
    if (rebuildHost) {
      scene.rebuildHostAndCsg();
      scene.rebuildGridOverlay();
    }
    scene.rebuildInstances();
    if (state.viewMode === 'export') {
      scene.rebuildPrintBed();
    }
    ui.renderSceneOutliner();
    scheduleHistoryPush();
  });

  on('focus-host-part', (part) => {
    if (state.viewMode !== 'export') {
      scene.focusHostPart(part);
    }
  });

  on('move-instance-target', ({ instId, target }) => {
    const moved = scene.moveInstanceToTarget(instId, target);
    if (moved) {
      const label = target === 'unused' ? 'Not Used' : target === 'bottom' ? 'Bottom Part' : 'Top Shell';
      ui.showToast(`Moved part to ${label}`);
    }
  });

  on('selection-changed', (instId) => {
    if (instId) {
      const inst = state.instances.find((i) => i.id === instId);
      if (inst) {
        state.activeComponentId = inst.componentId;
        state.config = structuredClone(inst.config);
        ui.renderLibrary();
        ui.renderConfigurator();
        preview.updatePreview();
      }
    }
    scene.rebuildInstances();
    ui.renderSceneOutliner();
  });

  // 4. Toolbar & Export Actions
  document.getElementById('btn-preview-reset').addEventListener('click', () => preview.resetCamera());
  document.getElementById('btn-scene-reset').addEventListener('click', () => scene.resetCamera());

  document.getElementById('btn-clear-scene').addEventListener('click', async () => {
    if (state.instances.length > 0) {
      const ok = await ui.confirmDialog(
        'Clear Current Design?',
        `Clearing the scene will delete all ${state.instances.length} placed elements from your host. Do you want to continue?`
      );
      if (!ok) return;
    }
    state.instances = [];
    state.selectedInstanceId = null;
    state.placingMode = false;
    ui.renderPlacementBanner();
    emit('scene-changed', { rebuildHost: true });
    ui.showToast('Cleared scene');
  });

  document.getElementById('btn-new-project').addEventListener('click', async () => {
    if (state.instances.length > 0) {
      const ok = await ui.confirmDialog(
        'Start New Project?',
        `Starting a new project will clear your current design (${state.instances.length} elements) and reset the Host to a blank 4×3U Square Box. Continue?`
      );
      if (!ok) return;
    }
    state.instances = [];
    state.selectedInstanceId = null;
    state.placingMode = false;
    state.draftHost = null;
    Object.assign(state.host, {
      shape: 'square',
      cols: 4,
      rows: 3,
      heightU: 3,
      diameterU: 5,
      thickness: 4.0,
      cornerRadius: 3.5,
      boxMode: true,
      wallsOn: 'bottom',
      depth: 18.0,
      wall: 2.4,
      connectorType: 'magnets',
      magnetPreset: '6x3',
      screwPreset: 'm3',
      sphereHeightPct: 50,
      showTopShell: true,
      showBottomPlate: true,
      colorSlot: 1,
    });
    const defaultColors = ['#ecc726', '#d8e4d8', '#7c2e4d', '#384241'];
    state.filaments.forEach((f, idx) => {
      if (defaultColors[idx]) f.color = defaultColors[idx];
    });
    state.activeComponentId = 'host_square';
    ui.renderFilamentBar();
    ui.renderColorSlotPicker();
    ui.renderLibrary();
    ui.renderConfigurator();
    ui.syncHostToolbar();
    ui.renderPlacementBanner();
    emit('host-changed', { newHost: true });
    preview.updatePreview();
    ui.showToast('Started a fresh 4×3U project');
  });

  document.getElementById('btn-demo-preset').addEventListener('click', async () => {
    if (state.instances.length > 0) {
      const ok = await ui.confirmDialog(
        'Generate New Random Design?',
        `Generating a random design will replace your current design (${state.instances.length} placed elements). Do you want to continue?`
      );
      if (!ok) return;
    }
    generateRandomPad(ui, false);
    preview.updatePreview();
    scene.frameSceneTopDown();
  });

  const STORAGE_KEY = 'casey_saved_projects_v1';
  const readSavedProjects = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const writeSavedProjects = (list) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  };

  let lastProjectName = '';
  const getDefaultProjectName = () => {
    const h = state.host;
    return (
      lastProjectName ||
      (h.shape === 'square'
        ? `casey-${h.cols}x${h.rows}u-box`
        : h.shape === 'cube'
        ? `casey-${h.cols}x${h.rows}x${h.heightU ?? 3}u-cube`
        : `casey-${h.shape}-${h.diameterU ?? 5}u`)
    );
  };

  document.getElementById('btn-save-project').addEventListener('click', async () => {
    const name = await ui.promptExportName(getDefaultProjectName(), {
      title: 'Save Project to Browser',
      desc: 'Store your current host, filament colors, and all placed elements in local storage.',
      suffix: '',
      okLabel: 'Save Project',
    });
    if (!name) return;

    lastProjectName = name;
    const snapshot = {
      name,
      savedAt: Date.now(),
      tokens: structuredClone(state.tokens),
      filaments: structuredClone(state.filaments),
      host: structuredClone(state.host),
      instances: structuredClone(state.instances),
    };
    const list = readSavedProjects().filter((p) => p.name !== name);
    list.unshift(snapshot);
    writeSavedProjects(list);
    ui.showToast(`Saved "${name}" to browser storage`);
  });

  document.getElementById('btn-load-project').addEventListener('click', () => {
    ui.openSavedProjectsModal(readSavedProjects(), {
      onLoad: (proj) => {
        if (proj.tokens) Object.assign(state.tokens, proj.tokens);
        if (Array.isArray(proj.filaments)) {
          proj.filaments.forEach((f, idx) => {
            if (state.filaments[idx] && f?.color) state.filaments[idx].color = f.color;
          });
        }
        if (proj.host) Object.assign(state.host, proj.host);
        state.instances = Array.isArray(proj.instances) ? structuredClone(proj.instances) : [];
        state.selectedInstanceId = null;
        state.placingMode = false;
        state.draftHost = null;
        lastProjectName = proj.name || '';
        ui.renderFilamentBar();
        ui.renderLibrary();
        ui.renderConfigurator();
        ui.syncHostToolbar();
        ui.renderPlacementBanner();
        emit('host-changed', { newHost: true });
        ui.showToast(`Loaded "${proj.name}"`);
      },
      onDelete: (name) => {
        const next = readSavedProjects().filter((p) => p.name !== name);
        writeSavedProjects(next);
        ui.showToast(`Deleted saved project "${name}"`);
        return next;
      },
    });
  });

  const exportZipBtn = document.getElementById('btn-export-stl-zip');
  exportZipBtn.addEventListener('click', async () => {
    if (exportZipBtn.disabled) return;

    const projectName = await ui.promptExportName(getDefaultProjectName(), {
      title: 'Export Parts .ZIP',
      desc: 'Enter a project name for your exported STL archive, or click OK to use the default.',
      suffix: '.zip',
      okLabel: 'OK, Export',
    });
    if (!projectName) return;

    lastProjectName = projectName;
    const zipFilename = `${projectName}.zip`;

    exportZipBtn.disabled = true;
    ui.showExportProgress(`Exporting ${zipFilename}`);
    try {
      await exportSeparateSTLsZip(scene, zipFilename, (prog) => {
        ui.updateExportProgress(prog);
      });
      await new Promise((r) => setTimeout(r, 550));
      ui.hideExportProgress();
      ui.showToast(`Exported ${zipFilename} (Top Shell, Bottom, Caps)`);
    } catch (err) {
      console.error(err);
      ui.hideExportProgress();
      ui.showToast(`ZIP export failed: ${err.message}`);
    } finally {
      exportZipBtn.disabled = false;
    }
  });

  // 5. Keyboard Shortcuts (Undo / Redo / Escape / Delete / Arrow Nudge)
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        performUndo();
        return;
      }
      if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        performRedo();
        return;
      }
    }
    if (e.key === 'Escape' && state.placingMode) {
      state.placingMode = false;
      emit('placing-changed');
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedInstanceId) {
      ui.deleteSelected();
    } else if (state.selectedInstanceId) {
      if (e.key === 'ArrowLeft') ui._nudgeSelected('x', -1);
      if (e.key === 'ArrowRight') ui._nudgeSelected('x', 1);
      if (e.key === 'ArrowUp') ui._nudgeSelected('y', -1);
      if (e.key === 'ArrowDown') ui._nudgeSelected('y', 1);
    }
  });

  // Ensure Material Symbols font is ready before tracing random keycap/knob icons
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  }

  // Generate a fresh randomized, coherent hardware pad on load from library/startup.json
  generateRandomPad(ui, true);
  preview.updatePreview();
  pushHistoryNow();
  scene.frameSceneTopDown();

  // Welcome / Release Notes popup powered directly by README.md
  const WELCOME_SEEN_KEY = 'casey_welcome_seen_version';
  let cachedReadme = '';
  let readmeVersion = 'v1.0';
  const loadReadme = async () => {
    if (cachedReadme) return cachedReadme;
    try {
      const res = await fetch('./README.md');
      if (res.ok) {
        cachedReadme = await res.text();
        const verMatch = cachedReadme.match(/\(v[\d.]+\)/i);
        if (verMatch) readmeVersion = verMatch[0].replace(/[()]/g, '');
      }
    } catch {
      cachedReadme = '# Casey\n\nModular browser-based 3D hardware design system.';
    }
    return cachedReadme;
  };

  const openWelcome = async (force = false) => {
    const md = await loadReadme();
    const seenVer = localStorage.getItem(WELCOME_SEEN_KEY);
    if (!force && seenVer === readmeVersion) return;
    ui.openWelcomeModal(md, {
      version: readmeVersion,
      dontShowChecked: seenVer === readmeVersion,
      onClose: (dontShow) => {
        if (dontShow) localStorage.setItem(WELCOME_SEEN_KEY, readmeVersion);
        else localStorage.removeItem(WELCOME_SEEN_KEY);
      },
    });
  };

  const openWelcomeBtn = document.getElementById('btn-open-welcome');
  if (openWelcomeBtn) {
    openWelcomeBtn.addEventListener('click', () => openWelcome(true));
  }
  openWelcome(false);
  ui.setStatus(
    isManifoldActive()
      ? `CSG Kernel: Manifold-3D WASM ✓ (${csgStats.manifoldOps} ops, ${csgStats.fallbackOps} fallbacks)`
      : 'CSG Kernel: three-bvh-csg fallback'
  );
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randStep(min, max, step = 0.5) {
  const steps = Math.round((max - min) / step);
  return Number((min + randInt(0, steps) * step).toFixed(2));
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generate a coherent, non-overlapping randomized hardware controller
 * bounded by library/startup.json.
 */
function generateRandomPad(ui, silent = false) {
  const rules = startupRules || {
    host: {
      cols: { min: 3, max: 5 },
      rows: { min: 2, max: 4 },
      boxMode: true,
      thicknessMm: 4.0,
      depthMm: { min: 16, max: 22 },
      wallMm: 2.4,
      cornerRadiusMm: { min: 2.5, max: 5.0 },
      connectorTypes: ['magnets', 'screws'],
      magnetPresets: ['6x2', '6x3'],
    },
    layout: {
      keycapStyles: ['dsa', 'cherry', 'dome'],
      knobStyles: ['knurled', 'smooth'],
      includeEncoderChance: 0.9,
      maxEncoders: 2,
      includeOledChance: 0.4,
      includeLedChance: 0.75,
      includeWideKeyChance: 0.45,
      tactileRowChance: 0.25,
      rearConnectors: {
        standards: ['usb_c', 'micro'],
        borderWidthMm: { min: 1.4, max: 2.2 },
        cableBootClearance: true,
      },
    },
  };

  const u = state.tokens.unitMm;
  const gap = Math.max(0, state.tokens.gapMm ?? 0);
  const pitch = u + gap;

  // Curated 3D-printable hardware colorways (strict 2-Neutral + 2-Hue color-theory balance from Casey's outfit)
  const COLORWAYS = [
    { name: 'Casey Electabuzz', colors: ['#ecc726', '#d8e4d8', '#7c2e4d', '#384241'] },
    { name: 'Electabuzz Stripes', colors: ['#ecc726', '#d8e4d8', '#384241', '#765f98'] },
    { name: 'Chikorita Mint', colors: ['#a2d1bd', '#d8e4d8', '#384241', '#7c2e4d'] },
    { name: 'Casey Violet', colors: ['#b89ed4', '#d8e4d8', '#ecc726', '#384241'] },
    { name: 'Sneaker Berry', colors: ['#7c2e4d', '#d8e4d8', '#ecc726', '#384241'] },
    { name: 'Cap Slate', colors: ['#6f7d7c', '#d8e4d8', '#ecc726', '#765f98'] },
  ];
  // Pick freely across all Casey colorways both on initial load and on Surprise Me clicks
  const colorway = pick(COLORWAYS);
  state.filaments.forEach((f, idx) => {
    if (colorway.colors[idx]) f.color = colorway.colors[idx];
  });
  ui.renderFilamentBar();
  ui.renderColorSlotPicker();

  const shapes = rules.host.shapes || ['square', 'circle', 'cube', 'sphere'];
  const pool = !silent && shapes.length > 1 ? shapes.filter((s) => s !== state.host.shape) : shapes;
  const shape = pick(pool);

  const squareArchetype = pick(['mixer', 'display_deck', 'sensor_pod', 'macro_pad']);
  let cols = shape === 'cube' ? randInt(3, 4) : randInt(rules.host.cols.min, rules.host.cols.max);
  let rows = shape === 'cube' ? randInt(3, 4) : randInt(rules.host.rows.min, rules.host.rows.max);
  if (shape === 'square' && squareArchetype === 'mixer') {
    cols = randInt(4, 6);
    rows = randInt(3, 4);
  } else if (shape === 'square' && squareArchetype === 'display_deck') {
    cols = randInt(5, 6);
    rows = randInt(3, 4);
  } else if (shape === 'square' && squareArchetype === 'sensor_pod') {
    cols = randInt(3, 5);
    rows = randInt(2, 3);
  } else if (shape === 'square' && squareArchetype === 'macro_pad') {
    cols = randInt(3, 4);
    rows = randInt(2, 3);
  }

  const heightU = 3;
  const diameterU = randInt(rules.host.diameterU?.min ?? 4, rules.host.diameterU?.max ?? 5);

  state.host.shape = shape;
  state.host.cols = cols;
  state.host.rows = rows;
  state.host.heightU = heightU;
  state.host.diameterU = diameterU;
  state.host.sphereHeightPct = shape === 'sphere' ? pick([45, 50, 50, 60]) : 50;
  state.host.thickness = rules.host.thicknessMm ?? 4.0;
  state.host.boxMode = rules.host.boxMode ?? true;
  state.host.depth = randInt(rules.host.depthMm.min, rules.host.depthMm.max);
  state.host.wall = rules.host.wallMm ?? 2.4;
  state.host.cornerRadius = randStep(rules.host.cornerRadiusMm.min, rules.host.cornerRadiusMm.max, 0.5);
  state.host.connectorType = pick(rules.host.connectorTypes);
  state.host.magnetPreset = pick(rules.host.magnetPresets);
  state.host.showTopShell = true;
  state.host.showBottomPlate = true;
  state.host.wallsOn = 'bottom';

  const baseCfg = (overrides) => ({
    mode: 'positive',
    rotation: 0,
    tilt: 0,
    zOffset: 0,
    skirtDepth: 3.0,
    colorSlot: 1,
    capColorSlot: 2,
    boolTolerance: 0.2,
    subHoleType: 'none',
    subHoleDia: 4.0,
    subHoleLen: 10.0,
    variants: {},
    params: {},
    ...overrides,
  });

  const instances = [];
  const keycapStyle = pick(rules.layout.keycapStyles);
  const knobStyle = pick(rules.layout.knobStyles);
  const padIconStyle = Math.random() < 0.65 ? 'etch' : 'extrude';
  const legendMode = pick(['material', 'material', 'emoji', 'text']);
  const legendFont = pick(['Roboto Flex', 'Space Grotesk', 'Orbitron', 'Roboto Mono']);
  const knobIcons = ['volume_up', 'tune', 'mic', 'light_mode'];
  const keyIconPool = [
    'play_arrow', 'pause', 'skip_next', 'skip_previous', 'mic_off', 'videocam',
    'bolt', 'music_note', 'photo_camera', 'terminal', 'favorite', 'star',
    'light_mode', 'lock', 'refresh', 'rocket_launch', 'headphones', 'settings',
  ].sort(() => Math.random() - 0.5);
  const emojiPool = ['⚡', '🎮', '🎵', '🔥', '⭐', '🚀', '🤖', '🎧', '📷', '💡', '🎯', '👾'].sort(() => Math.random() - 0.5);
  const textPool = ['A', 'B', 'C', 'D', 'F1', 'F2', 'F3', 'F4', 'REC', 'MUTE', 'ESC', 'GO'].sort(() => Math.random() - 0.5);
  let keyIconIdx = 0;

  const nextKeyLegend = () => {
    const i = keyIconIdx++;
    if (legendMode === 'emoji') return { kind: 'emoji', val: emojiPool[i % emojiPool.length] };
    if (legendMode === 'text') return { kind: 'text', val: textPool[i % textPool.length], font: legendFont };
    return { kind: 'material', val: keyIconPool[i % keyIconPool.length] };
  };

  let designLabel = '';

  if (shape === 'circle') {
    designLabel = `Ø${diameterU}U Circle Puck`;
    const totalDia = diameterU * u + Math.max(0, diameterU - 1) * gap + state.tokens.marginMm * 2;
    const radius = totalDia / 2;
    const centerIsRoundScreen = diameterU >= 4 && Math.random() < 0.55;

    if (centerIsRoundScreen) {
      instances.push({
        id: genInstanceId(),
        componentId: 'tft_display',
        target: 'host',
        position: [0, 0, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          variants: { model: 'gc9a01_128', showScreen: true },
          params: { bezelHeight: 2.2, borderWidth: 2.4 },
        }),
      });
    } else {
      instances.push({
        id: genInstanceId(),
        componentId: 'rotary_encoder',
        target: 'host',
        position: [0, 0, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: {
            knob: knobStyle,
            shaftType: 'd_shaft',
            previewOnlyKnob: false,
            capIconKind: legendMode === 'text' ? 'text' : 'material',
            capIconValue: legendMode === 'text' ? 'VOL' : pick(knobIcons),
            capIconFont: legendFont,
            capIconStyle: padIconStyle,
            capIconColorSlot: 1,
          },
          params: { knobDiameter: 24, knobHeight: 15 },
        }),
      });
    }

    const ringR = centerIsRoundScreen ? Math.max(pitch * 1.5, radius - 14) : pitch * 1.15;
    if (ringR + 9.5 < radius - 1.5) {
      const count = centerIsRoundScreen ? 6 : pick([4, 6]);
      const useTactile = Math.random() < 0.35;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + Math.PI / count;
        if (useTactile && i % 2 === 1) {
          instances.push({
            id: genInstanceId(),
            componentId: 'led_bezel',
            target: 'host',
            position: [Math.cos(ang) * ringR, 0, Math.sin(ang) * ringR],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 4,
              variants: { diffuser: 'dome' },
              params: { ledDia: 5.2 },
            }),
          });
        } else {
          const leg = nextKeyLegend();
          instances.push({
            id: genInstanceId(),
            componentId: 'mx_key',
            target: 'host',
            position: [Math.cos(ang) * ringR, 0, Math.sin(ang) * ringR],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: i === 0 ? 3 : 2,
              variants: {
                keycap: keycapStyle,
                previewOnlyCap: false,
                capIconKind: leg.kind,
                capIconValue: leg.val,
                capIconFont: leg.font || 'Roboto Flex',
                capIconStyle: padIconStyle,
                capIconColorSlot: i === 0 ? 1 : 4,
              },
              params: { keyUnitsX: 1, socketClearance: 0.05, bezelHeight: 0.6 },
            }),
          });
        }
      }
    }

    const tubH = Math.max(7.4, state.host.depth - state.host.thickness);
    instances.push({
      id: genInstanceId(),
      componentId: 'usb_port',
      target: 'bottom',
      position: [0, (2.4 + tubH) / 2, -radius],
      normal: [0, 0, -1],
      config: baseCfg({
        colorSlot: 3,
        skirtDepth: 2.4,
        variants: { standard: 'usb_c', cableBootClearance: true },
        params: { borderWidth: 1.8, bezelHeight: 1.8, cutDepth: 12 },
      }),
    });
    instances.push({
      id: genInstanceId(),
      componentId: 'mcu_mount',
      target: 'bottom',
      position: [0, 2.4, -(radius - state.host.wall - 13.5)],
      normal: [0, 1, 0],
      config: baseCfg({
        rotation: 180,
        colorSlot: 4,
        skirtDepth: 1.5,
        variants: { board: pick(['xiao', 'esp32_c3_mini']), alignWithWall: true, autoUsbCutout: false },
        params: { standoffHeight: 3.0 },
      }),
    });
  } else if (shape === 'sphere') {
    designLabel = `Ø${diameterU}U Sphere Orb`;
    const totalDia = diameterU * u + Math.max(0, diameterU - 1) * gap + state.tokens.marginMm * 2;
    const radius = totalDia / 2;
    const crownIsScreen = Math.random() < 0.5;

    if (crownIsScreen) {
      instances.push({
        id: genInstanceId(),
        componentId: 'tft_display',
        target: 'host',
        position: [0, radius, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          variants: { model: 'gc9a01_128', showScreen: true },
          params: { bezelHeight: 2.0, borderWidth: 2.2 },
        }),
      });
    } else {
      instances.push({
        id: genInstanceId(),
        componentId: 'rotary_encoder',
        target: 'host',
        position: [0, radius, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: {
            knob: knobStyle,
            shaftType: 'd_shaft',
            previewOnlyKnob: false,
            capIconKind: 'material',
            capIconValue: pick(knobIcons),
            capIconStyle: padIconStyle,
            capIconColorSlot: 1,
          },
          params: { knobDiameter: 20, knobHeight: 14 },
        }),
      });
    }

    const phi = ((crownIsScreen ? 52 : 42) * Math.PI) / 180;
    const ringCount = pick([4, 6]);
    for (let i = 0; i < ringCount; i++) {
      const theta = (i / ringCount) * Math.PI * 2 + Math.PI / 4;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      const leg = nextKeyLegend();
      instances.push({
        id: genInstanceId(),
        componentId: ringCount === 6 && i % 2 === 1 ? 'led_bezel' : 'mx_key',
        target: 'host',
        position: [nx * radius, ny * radius, nz * radius],
        normal: [nx, ny, nz],
        config:
          ringCount === 6 && i % 2 === 1
            ? baseCfg({
                colorSlot: 1,
                capColorSlot: 4,
                variants: { diffuser: 'dome' },
                params: { ledDia: 5.2 },
              })
            : baseCfg({
                colorSlot: 1,
                capColorSlot: i === 0 ? 3 : 2,
                variants: {
                  keycap: keycapStyle,
                  previewOnlyCap: false,
                  capIconKind: leg.kind,
                  capIconValue: leg.val,
                  capIconFont: leg.font || 'Roboto Flex',
                  capIconStyle: padIconStyle,
                  capIconColorSlot: i === 0 ? 1 : 4,
                },
                params: { keyUnitsX: 1, socketClearance: 0.05, bezelHeight: 0.6 },
              }),
      });
    }

    instances.push({
      id: genInstanceId(),
      componentId: 'mcu_mount',
      target: 'bottom',
      position: [0, 2.4, 0],
      normal: [0, 1, 0],
      config: baseCfg({
        colorSlot: 4,
        skirtDepth: 1.5,
        variants: { board: pick(['xiao', 'esp32_c3_mini']), alignWithWall: false, autoUsbCutout: false },
        params: { standoffHeight: 2.5 },
      }),
    });
  } else if (shape === 'cube') {
    designLabel = `${cols}×${rows}×${heightU}U Smart Cube`;
    const totalW = cols * u + Math.max(0, cols - 1) * gap + state.tokens.marginMm * 2;
    const totalD = rows * u + Math.max(0, rows - 1) * gap + state.tokens.marginMm * 2;
    const cubeH = heightU * u + Math.max(0, heightU - 1) * gap + state.tokens.marginMm * 2;
    const halfH = cubeH / 2;
    const cellX = (c) => (c - (cols - 1) / 2) * pitch;
    const cellZ = (r) => (r - (rows - 1) / 2) * pitch;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 && c === cols - 1) {
          instances.push({
            id: genInstanceId(),
            componentId: 'rotary_encoder',
            target: 'host',
            position: [cellX(c), halfH, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 3,
              variants: {
                knob: knobStyle,
                shaftType: 'd_shaft',
                previewOnlyKnob: false,
                capIconKind: 'material',
                capIconValue: 'volume_up',
                capIconStyle: padIconStyle,
                capIconColorSlot: 1,
              },
              params: { knobDiameter: 16, knobHeight: 14 },
            }),
          });
        } else if (r === 0 && c === 0) {
          instances.push({
            id: genInstanceId(),
            componentId: 'led_bezel',
            target: 'host',
            position: [cellX(c), halfH, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 4,
              variants: { diffuser: 'dome' },
              params: { ledDia: 5.2 },
            }),
          });
        } else {
          const isAccent = r === rows - 1 && c === cols - 1;
          const leg = nextKeyLegend();
          instances.push({
            id: genInstanceId(),
            componentId: 'mx_key',
            target: 'host',
            position: [cellX(c), halfH, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: isAccent ? 3 : 2,
              variants: {
                keycap: keycapStyle,
                previewOnlyCap: false,
                capIconKind: leg.kind,
                capIconValue: leg.val,
                capIconFont: leg.font || 'Roboto Flex',
                capIconStyle: padIconStyle,
                capIconColorSlot: isAccent ? 1 : 4,
              },
              params: { keyUnitsX: 1, socketClearance: 0.05, bezelHeight: 0.6 },
            }),
          });
        }
      }
    }

    const tubH = Math.max(8.4, cubeH - state.host.thickness);
    const frontY = tubH * 0.52;
    instances.push({
      id: genInstanceId(),
      componentId: Math.random() < 0.5 ? 'oled_096' : 'tft_display',
      target: 'bottom',
      position: [0, frontY, totalD / 2],
      normal: [0, 0, 1],
      config: baseCfg({
        colorSlot: 1,
        variants: { model: 'gc9a01_128', showScreen: true },
        params: { bezelHeight: 2.2, borderWidth: 2.4 },
      }),
    });

    instances.push({
      id: genInstanceId(),
      componentId: Math.random() < 0.5 ? 'rotary_encoder' : 'ultrasonic_hcsr04',
      target: 'bottom',
      position: [totalW / 2, frontY, 0],
      normal: [1, 0, 0],
      config: baseCfg({
        colorSlot: 1,
        capColorSlot: 3,
        variants: {
          knob: knobStyle,
          shaftType: 'd_shaft',
          previewOnlyKnob: false,
          capIconKind: 'material',
          capIconValue: 'tune',
          capIconStyle: padIconStyle,
          capIconColorSlot: 1,
        },
        params: { knobDiameter: 16, knobHeight: 12 },
      }),
    });

    instances.push({
      id: genInstanceId(),
      componentId: 'usb_port',
      target: 'bottom',
      position: [0, 10.0, -totalD / 2],
      normal: [0, 0, -1],
      config: baseCfg({
        colorSlot: 3,
        skirtDepth: 2.4,
        variants: { standard: 'usb_c', cableBootClearance: true },
        params: { borderWidth: 1.8, bezelHeight: 1.8, cutDepth: 12 },
      }),
    });
    instances.push({
      id: genInstanceId(),
      componentId: 'mcu_mount',
      target: 'bottom',
      position: [0, 2.4, -(totalD / 2 - state.host.wall - 18.9)],
      normal: [0, 1, 0],
      config: baseCfg({
        rotation: 180,
        colorSlot: 4,
        skirtDepth: 1.5,
        variants: { board: 'pro_micro', alignWithWall: true, autoUsbCutout: false },
        params: { standoffHeight: 3.0 },
      }),
    });
  } else {
    // 4 Distinct Square Archetypes: Studio Mixer, Display Deck, Sensor Pod, Compact Macro Pad
    const cellX = (c, spanX = 1) => ((c + (spanX - 1) / 2) - (cols - 1) / 2) * pitch;
    const cellZ = (r, spanZ = 1) => ((r + (spanZ - 1) / 2) - (rows - 1) / 2) * pitch;
    const occ = Array.from({ length: rows }, () => Array(cols).fill(false));
    const canPlace = (c, r, w = 1, h = 1) => {
      if (c < 0 || r < 0 || c + w > cols || r + h > rows) return false;
      for (let rr = r; rr < r + h; rr++) {
        for (let cc = c; cc < c + w; cc++) {
          if (occ[rr][cc]) return false;
        }
      }
      return true;
    };
    const mark = (c, r, w = 1, h = 1) => {
      for (let rr = r; rr < r + h; rr++) {
        for (let cc = c; cc < c + w; cc++) {
          occ[rr][cc] = true;
        }
      }
    };

    if (squareArchetype === 'mixer') {
      designLabel = `${cols}×${rows}U Studio Mixer`;
      // Left 2-3 columns: Linear Slide Potentiometer faders!
      const faderCount = Math.min(3, cols - 2);
      for (let c = 0; c < faderCount; c++) {
        if (canPlace(c, 0, 1, Math.min(3, rows))) {
          mark(c, 0, 1, Math.min(3, rows));
          instances.push({
            id: genInstanceId(),
            componentId: 'potentiometer',
            target: 'host',
            position: [cellX(c), 0, cellZ(0, Math.min(3, rows))],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 3,
              params: { travelMm: rows >= 4 ? 45 : 35 },
            }),
          });
        }
      }
      // Right columns: Rotary Encoders on top + Mute/Solo MX Keys below
      for (let c = faderCount; c < cols; c++) {
        if (canPlace(c, 0, 1, 1)) {
          mark(c, 0, 1, 1);
          instances.push({
            id: genInstanceId(),
            componentId: 'rotary_encoder',
            target: 'host',
            position: [cellX(c), 0, cellZ(0)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 3,
              variants: {
                knob: knobStyle,
                shaftType: 'd_shaft',
                previewOnlyKnob: false,
                capIconKind: 'material',
                capIconValue: knobIcons[(c - faderCount) % knobIcons.length],
                capIconStyle: padIconStyle,
                capIconColorSlot: 1,
              },
              params: { knobDiameter: 16, knobHeight: 14 },
            }),
          });
        }
      }
    } else if (squareArchetype === 'sensor_pod') {
      designLabel = `${cols}×${rows}U Sensor Pod`;
      // OLED + IR Sensor + LEDs + Tactile Buttons + Front Ultrasonic HC-SR04
      if (canPlace(0, 0, 2, 2)) {
        mark(0, 0, 2, 2);
        instances.push({
          id: genInstanceId(),
          componentId: 'oled_096',
          target: 'host',
          position: [cellX(0, 2), 0, cellZ(0, 2)],
          normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 3.6 } }),
        });
      }
      if (canPlace(cols - 1, 0, 1, 1)) {
        mark(cols - 1, 0, 1, 1);
        instances.push({
          id: genInstanceId(),
          componentId: 'ir_sensor',
          target: 'host',
          position: [cellX(cols - 1), 0, cellZ(0)],
          normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, params: { apertureDia: 5.2, shroudHeight: 5.0 } }),
        });
      }
      if (canPlace(cols - 1, 1, 1, 1)) {
        mark(cols - 1, 1, 1, 1);
        instances.push({
          id: genInstanceId(),
          componentId: 'led_bezel',
          target: 'host',
          position: [cellX(cols - 1), 0, cellZ(1)],
          normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { diffuser: 'dome' }, params: { ledDia: 5.2 } }),
        });
      }
      // Front-wall Ultrasonic HC-SR04 on Bottom Tub
      const totalDepthTmp = rows * u + Math.max(0, rows - 1) * gap + state.tokens.marginMm * 2;
      const tubHTmp = Math.max(7.4, state.host.depth - state.host.thickness);
      instances.push({
        id: genInstanceId(),
        componentId: 'ultrasonic_hcsr04',
        target: 'bottom',
        position: [0, (2.4 + tubHTmp) / 2, totalDepthTmp / 2],
        normal: [0, 0, 1],
        config: baseCfg({ colorSlot: 1 }),
      });
    } else if (squareArchetype === 'display_deck') {
      designLabel = `${cols}×${rows}U Display Deck`;
      const model = rows >= 4 ? pick(['ili9341_28', 'ili9341_24', 'lcd_1602']) : pick(['ili9341_24', 'lcd_1602', 'st7735_18']);
      const [sw, sh] = { ili9341_28: [4, 3], ili9341_24: [4, 2], lcd_1602: [4, 2], st7735_18: [3, 2] }[model];
      if (canPlace(0, 0, sw, sh)) {
        mark(0, 0, sw, sh);
        instances.push({
          id: genInstanceId(),
          componentId: 'tft_display',
          target: 'host',
          position: [cellX(0, sw), 0, cellZ(0, sh)],
          normal: [0, 1, 0],
          config: baseCfg({
            colorSlot: 1,
            variants: { model, showScreen: true },
            params: { bezelHeight: 2.2, borderWidth: 2.4 },
          }),
        });
      }
      // Right-column rotary encoders
      for (let r = 0; r < Math.min(2, rows); r++) {
        if (canPlace(cols - 1, r, 1, 1)) {
          mark(cols - 1, r, 1, 1);
          instances.push({
            id: genInstanceId(),
            componentId: 'rotary_encoder',
            target: 'host',
            position: [cellX(cols - 1), 0, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 3,
              variants: {
                knob: knobStyle,
                shaftType: 'd_shaft',
                previewOnlyKnob: false,
                capIconKind: 'material',
                capIconValue: knobIcons[r % knobIcons.length],
                capIconStyle: padIconStyle,
                capIconColorSlot: 1,
              },
              params: { knobDiameter: 16, knobHeight: 14 },
            }),
          });
        }
      }
    } else {
      designLabel = `${cols}×${rows}U Macro Pad`;
      // Compact Macro Pad: Encoder + LED + Wide 2U Text Key + Icon/Emoji Keys
      if (canPlace(cols - 1, 0, 1, 1)) {
        mark(cols - 1, 0, 1, 1);
        instances.push({
          id: genInstanceId(),
          componentId: 'rotary_encoder',
          target: 'host',
          position: [cellX(cols - 1), 0, cellZ(0)],
          normal: [0, 1, 0],
          config: baseCfg({
            colorSlot: 1,
            capColorSlot: 3,
            variants: {
              knob: knobStyle,
              shaftType: 'd_shaft',
              previewOnlyKnob: false,
              capIconKind: 'material',
              capIconValue: pick(knobIcons),
              capIconStyle: padIconStyle,
              capIconColorSlot: 1,
            },
            params: { knobDiameter: 16, knobHeight: 14 },
          }),
        });
      }
      if (canPlace(0, 0, 1, 1) && Math.random() < 0.6) {
        mark(0, 0, 1, 1);
        instances.push({
          id: genInstanceId(),
          componentId: 'led_bezel',
          target: 'host',
          position: [cellX(0), 0, cellZ(0)],
          normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { diffuser: 'dome' }, params: { ledDia: 5.2 } }),
        });
      }
      if (cols >= 3 && canPlace(cols - 2, rows - 1, 2, 1)) {
        mark(cols - 2, rows - 1, 2, 1);
        instances.push({
          id: genInstanceId(),
          componentId: 'mx_key',
          target: 'host',
          position: [cellX(cols - 2, 2), 0, cellZ(rows - 1)],
          normal: [0, 1, 0],
          config: baseCfg({
            colorSlot: 1,
            capColorSlot: 3,
            variants: {
              keycap: keycapStyle,
              previewOnlyCap: false,
              capIconKind: 'text',
              capIconValue: pick(['PLAY', 'REC', 'MUTE', 'GO']),
              capIconFont: legendFont,
              capIconStyle: padIconStyle,
              capIconColorSlot: 1,
            },
            params: { keyUnitsX: 2, socketClearance: 0.05, bezelHeight: 0.6 },
          }),
        });
      }
    }

    // Fill remaining open cells cleanly
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!canPlace(c, r, 1, 1)) continue;
        mark(c, r, 1, 1);
        const isAccent = r === rows - 1 && c === cols - 1;
        if (squareArchetype === 'sensor_pod') {
          instances.push({
            id: genInstanceId(),
            componentId: 'tactile_button',
            target: 'host',
            position: [cellX(c), 0, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: isAccent ? 3 : 2,
              variants: { capShape: pick(['round', 'square']) },
              params: { capHeight: 5.5 },
            }),
          });
        } else {
          const leg = nextKeyLegend();
          instances.push({
            id: genInstanceId(),
            componentId: 'mx_key',
            target: 'host',
            position: [cellX(c), 0, cellZ(r)],
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: isAccent ? 3 : 2,
              variants: {
                keycap: keycapStyle,
                previewOnlyCap: false,
                capIconKind: leg.kind,
                capIconValue: leg.val,
                capIconFont: leg.font || 'Roboto Flex',
                capIconStyle: padIconStyle,
                capIconColorSlot: isAccent ? 1 : 4,
              },
              params: { keyUnitsX: 1, socketClearance: 0.05, bezelHeight: 0.6 },
            }),
          });
        }
      }
    }

    // Rear USB Port + Internal MCU Tray inside Bottom Tub
    const totalDepth = rows * u + Math.max(0, rows - 1) * gap + state.tokens.marginMm * 2;
    const rearZ = -totalDepth / 2;
    const tubH = Math.max(7.4, state.host.depth - state.host.thickness);
    const wallCenterY = (2.4 + tubH) / 2;
    const usbStd = pick(rules.layout.rearConnectors.standards || ['usb_c', 'micro']);
    const borderW = randStep(
      rules.layout.rearConnectors.borderWidthMm.min,
      rules.layout.rearConnectors.borderWidthMm.max,
      0.2
    );
    instances.push({
      id: genInstanceId(),
      componentId: 'usb_port',
      target: 'bottom',
      position: [0, wallCenterY, rearZ],
      normal: [0, 0, -1],
      config: baseCfg({
        mode: 'positive',
        colorSlot: 3,
        skirtDepth: 2.4,
        variants: {
          standard: usbStd,
          cableBootClearance: rules.layout.rearConnectors.cableBootClearance,
        },
        params: { borderWidth: borderW, bezelHeight: 1.8, cutDepth: 12 },
      }),
    });

    const innerDepth = totalDepth - state.host.wall * 2;
    const boardPool =
      innerDepth >= 40 ? ['pro_micro', 'xiao', 'esp32_c3_mini'] : ['xiao', 'esp32_c3_mini'];
    const boardId = pick(boardPool);
    const trayHalfL = { pro_micro: 18.9, xiao: 12.7, esp32_c3_mini: 13.45 }[boardId] || 13.5;
    const maxInnerZ = totalDepth / 2 - state.host.wall;
    instances.push({
      id: genInstanceId(),
      componentId: 'mcu_mount',
      target: 'bottom',
      position: [0, 2.4, -(maxInnerZ - trayHalfL)],
      normal: [0, 1, 0],
      config: baseCfg({
        rotation: 180,
        colorSlot: 4,
        skirtDepth: 1.5,
        variants: {
          board: boardId,
          alignWithWall: true,
          autoUsbCutout: false,
        },
        params: { standoffHeight: 3.0 },
      }),
    });
  }

  state.instances = instances;
  state.selectedInstanceId = null;
  state.placingMode = false;

  ui.renderLibrary();
  ui.syncHostToolbar();
  ui.renderPlacementBanner();
  emit('scene-changed', { rebuildHost: true });

  if (!silent) {
    ui.showToast(`Generated ${designLabel} · ${colorway.name}`);
  }
}

init().catch((err) => {
  console.error('Initialization failed:', err);
});
