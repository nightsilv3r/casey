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

  on('measure-changed', () => {
    if (!state.measureMode) {
      scene.clearMeasurements();
    }
    const btn = document.getElementById('btn-measure-tool');
    if (btn) btn.classList.toggle('active', state.measureMode);
  });

  on('render-mode-changed', () => {
    scene.syncRenderMode(false);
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

  on('host-selected-in-scene', () => {
    const hostCompId = `host_${state.host.shape}`;
    state.draftHost = null;
    state.placingMode = false;
    state.activeComponentId = hostCompId;
    ui.setDetailPanelOpen(true);
    ui.renderLibrary();
    ui.renderConfigurator();
    ui.renderPlacementBanner();
    ui.renderSceneOutliner();
    preview.updatePreview();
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
        state.draftHost = null;
        state.placingMode = false;
        state.activeComponentId = inst.componentId;
        state.config = structuredClone(inst.config);
        ui.setDetailPanelOpen(true);
        ui.renderLibrary();
        ui.renderConfigurator();
        ui.renderPlacementBanner();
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
      lidClearance: 0.45,
      connectorType: 'magnets',
      magnetPreset: '6x3',
      screwPreset: 'm3',
      sphereHeightPct: 50,
      sphereLipOn: 'bottom',
      gridfinityBase: false,
      gridfinityHoles: 'magnets',
      gridfinityPartial: true,
      showTopShell: true,
      showBottomPlate: true,
      colorSlot: 1,
    });
    state.activeComponentId = 'host_square';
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Fallback if localStorage quota is tight: strip thumbnails from older entries
      const slim = list.map((p, idx) => (idx === 0 ? p : { ...p, thumbnail: null }));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
      } catch {
        const noThumbs = list.map((p) => ({ ...p, thumbnail: null }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(noThumbs));
      }
    }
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
    const thumbnail = scene.captureThumbnail(220, 148);
    const snapshot = {
      name,
      savedAt: Date.now(),
      thumbnail,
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

  const applyProjectSnapshot = (proj) => {
    if (!proj || typeof proj !== 'object') return false;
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
    return true;
  };

  document.getElementById('btn-load-project').addEventListener('click', () => {
    ui.openSavedProjectsModal(readSavedProjects(), {
      onLoad: (proj) => {
        applyProjectSnapshot(proj);
        ui.showToast(`Loaded "${proj.name}"`);
        // Auto-backfill crisp top-down Deckel thumbnail for older saved/imported projects!
        if (!proj.thumbnail && proj.name) {
          requestAnimationFrame(() => {
            const thumb = scene.captureThumbnail(220, 148);
            if (!thumb) return;
            const all = readSavedProjects();
            const entry = all.find((p) => p.name === proj.name);
            if (entry && !entry.thumbnail) {
              entry.thumbnail = thumb;
              writeSavedProjects(all);
            }
          });
        }
      },
      onRename: async (oldName) => {
        const newName = await ui.promptExportName(oldName, {
          title: 'Rename Saved Project',
          desc: `Enter a new name for "${oldName}".`,
          suffix: '',
          okLabel: 'Rename',
        });
        if (!newName || newName === oldName) return null;
        const list = readSavedProjects();
        const target = list.find((p) => p.name === oldName);
        if (!target) return null;
        const filtered = list.filter((p) => p.name !== newName);
        target.name = newName;
        writeSavedProjects(filtered);
        if (lastProjectName === oldName) lastProjectName = newName;
        ui.showToast(`Renamed "${oldName}" to "${newName}"`);
        return filtered;
      },
      onDelete: (name) => {
        const next = readSavedProjects().filter((p) => p.name !== name);
        writeSavedProjects(next);
        ui.showToast(`Deleted saved project "${name}"`);
        return next;
      },
      onExportAll: () => {
        const all = readSavedProjects();
        if (all.length === 0) {
          ui.showToast('No saved projects to export');
          return;
        }
        const payload = {
          format: 'casey-projects',
          version: 1,
          exportedAt: new Date().toISOString(),
          projects: all,
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `casey-projects-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        ui.showToast(`Exported ${all.length} Casey ${all.length === 1 ? 'project' : 'projects'} (.json)`);
      },
      onImportJson: (text, filename) => {
        const parsed = JSON.parse(text);
        let incoming = [];
        if (Array.isArray(parsed)) {
          incoming = parsed;
        } else if (parsed && Array.isArray(parsed.projects)) {
          incoming = parsed.projects;
        } else if (parsed && typeof parsed === 'object' && parsed.host) {
          incoming = [parsed];
        } else {
          throw new Error('Not a valid Casey project .json file');
        }
        const valid = incoming.filter((p) => p && typeof p === 'object' && p.host);
        if (valid.length === 0) {
          throw new Error('No valid Casey projects found in file');
        }
        const existing = readSavedProjects();
        const byName = new Map(existing.map((p) => [p.name, p]));
        let added = 0;
        for (const p of valid) {
          const baseName = String(p.name || filename.replace(/\.json$/i, '') || 'imported-casey-project').trim();
          let finalName = baseName;
          if (byName.has(finalName)) {
            let n = 2;
            while (byName.has(`${baseName} (${n})`)) n++;
            finalName = `${baseName} (${n})`;
          }
          const entry = {
            ...p,
            name: finalName,
            savedAt: p.savedAt || Date.now(),
          };
          byName.set(finalName, entry);
          added++;
        }
        const merged = Array.from(byName.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        writeSavedProjects(merged);
        ui.showToast(`Imported ${added} Casey ${added === 1 ? 'project' : 'projects'}`);
        return merged;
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
    if (e.key === 'Escape' && state.measureMode) {
      state.measureMode = false;
      emit('measure-changed');
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.measureMode) {
      scene.clearMeasurements();
      return;
    }
    if (e.key === 'Escape' && state.placingMode) {
      state.placingMode = false;
      emit('placing-changed');
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedInstanceId) {
      ui.deleteSelected();
      return;
    }

    if (e.metaKey || e.ctrlKey) return;
    const key = e.key.toLowerCase();

    // 1 / 2 / 3 = Switch Viewport Shading Mode (Wireframe / Simple / Studio)
    const renderModes = { '1': 'wireframe', '2': 'simple', '3': 'studio' };
    if (renderModes[e.key]) {
      e.preventDefault();
      const nextMode = renderModes[e.key];
      if (state.renderMode !== nextMode) {
        state.renderMode = nextMode;
        const sel = document.getElementById('render-mode-selector');
        if (sel) {
          sel.querySelectorAll('.seg-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.render === nextMode);
          });
        }
        emit('render-mode-changed');
      }
      return;
    }

    // Q = Toggle Point-to-Point Ruler / Measure Tool
    if (key === 'q') {
      e.preventDefault();
      state.measureMode = !state.measureMode;
      if (state.measureMode && state.placingMode) {
        state.placingMode = false;
        ui.renderPlacementBanner();
        emit('placing-changed');
      }
      emit('measure-changed');
      if (state.measureMode) {
        ui.showToast('Ruler Tool: Click 2 points (snaps to corners, edges & grid) · Q / Esc to exit');
      }
      return;
    }

    // E = Toggle Snap Grid
    if (key === 'e') {
      e.preventDefault();
      state.showGrid = !state.showGrid;
      const gBtn = document.getElementById('btn-toggle-grid');
      if (gBtn) gBtn.classList.toggle('active', state.showGrid);
      const mmBtn = document.getElementById('btn-toggle-grid-mm');
      if (mmBtn) mmBtn.classList.toggle('active', state.showGrid && state.showGridMm);
      emit('grid-changed');
      return;
    }

    // R = Toggle Grid Millimeter Ruler (L-shaped XY coordinate ruler & hover helper lines)
    if (key === 'r') {
      e.preventDefault();
      state.showGridMm = !state.showGridMm;
      if (state.showGridMm && !state.showGrid) {
        state.showGrid = true;
        const gBtn = document.getElementById('btn-toggle-grid');
        if (gBtn) gBtn.classList.add('active');
      }
      const mmBtn = document.getElementById('btn-toggle-grid-mm');
      if (mmBtn) mmBtn.classList.toggle('active', state.showGrid && state.showGridMm);
      emit('grid-changed');
      return;
    }

    // Alt + Arrow keys: nudge selected element; WASD / Arrow keys: pan 3D viewport in crisp steps (Shift = 3x)
    const stepMm = e.shiftKey ? 36 : 12;
    if (e.altKey && state.selectedInstanceId) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); ui._nudgeSelected('x', -1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); ui._nudgeSelected('x', 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ui._nudgeSelected('y', -1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); ui._nudgeSelected('y', 1); }
      return;
    }

    if (key === 'w' || e.key === 'ArrowUp') {
      e.preventDefault();
      scene.panByStep(0, 1, stepMm);
    } else if (key === 's' || e.key === 'ArrowDown') {
      e.preventDefault();
      scene.panByStep(0, -1, stepMm);
    } else if (key === 'a' || e.key === 'ArrowLeft') {
      e.preventDefault();
      scene.panByStep(-1, 0, stepMm);
    } else if (key === 'd' || e.key === 'ArrowRight') {
      e.preventDefault();
      scene.panByStep(1, 0, stepMm);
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
      const res = await fetch('./README.md', { cache: 'no-cache' });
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

  // Always use the exact 4 canonical Casey filaments (#ecc726, #d8e4d8, #7c2e4d, #384241) —
  // Surprise Me & startup permute which slot (S1-S4) gets which color with guaranteed high legend contrast!
  const COLORWAYS = [
    { name: 'Gold · Chalk · Berry · Charcoal', colors: ['#ecc726', '#d8e4d8', '#7c2e4d', '#384241'] },
    { name: 'Gold · Charcoal · Berry · Chalk', colors: ['#ecc726', '#384241', '#7c2e4d', '#d8e4d8'] },
    { name: 'Berry · Chalk · Gold · Charcoal', colors: ['#7c2e4d', '#d8e4d8', '#ecc726', '#384241'] },
    { name: 'Berry · Charcoal · Gold · Chalk', colors: ['#7c2e4d', '#384241', '#ecc726', '#d8e4d8'] },
    { name: 'Charcoal · Chalk · Gold · Berry', colors: ['#384241', '#d8e4d8', '#ecc726', '#7c2e4d'] },
    { name: 'Chalk · Charcoal · Berry · Gold', colors: ['#d8e4d8', '#384241', '#7c2e4d', '#ecc726'] },
  ];
  // Pick freely across all Casey colorways both on initial load and on Surprise Me clicks
  const colorway = pick(COLORWAYS);
  state.filaments.forEach((f, idx) => {
    if (colorway.colors[idx]) f.color = colorway.colors[idx];
  });
  ui.renderFilamentBar();
  ui.renderColorSlotPicker();

  const shapes = ['square', 'circle', 'cube'];
  const pool = !silent && shapes.length > 1 ? shapes.filter((s) => s !== state.host.shape) : shapes;
  const shape = pick(pool);

  // Truly random Host parameters within sensible 3D-printable hardware bounds
  const cols = shape === 'cube' ? randInt(3, 4) : randInt(3, 6);
  const rows = shape === 'cube' ? randInt(3, 4) : randInt(2, 4);
  const heightU = randInt(2, 4);
  const diameterU = randInt(4, 6);

  state.host.shape = shape;
  state.host.cols = cols;
  state.host.rows = rows;
  state.host.heightU = heightU;
  state.host.diameterU = diameterU;
  state.host.sphereHeightPct = shape === 'sphere' ? pick([40, 50, 50, 60, 70]) : 50;
  state.host.thickness = pick([3.5, 4.0, 4.5]);
  state.host.boxMode = true;
  state.host.depth = randInt(16, 24);
  state.host.wall = pick([2.2, 2.4, 2.8]);
  state.host.cornerRadius = randStep(1.5, 6.0, 0.5);
  state.host.connectorType = pick(['magnets', 'magnets', 'screws']);
  state.host.magnetPreset = pick(['5x2', '6x2', '6x3']);
  state.host.screwPreset = pick(['m2_5', 'm3']);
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
  const keycapStyle = pick(['dsa', 'cherry', 'dome', 'typewriter']);
  const knobStyle = pick(['knurled', 'smooth']);
  const padIconStyle = Math.random() < 0.65 ? 'etch' : 'extrude';
  const legendMode = pick(['material', 'material', 'emoji', 'text']);
  const legendFont = pick(['Roboto Flex', 'Space Grotesk', 'Orbitron', 'Roboto Mono', 'Playfair Display']);
  const knobIcons = ['volume_up', 'tune', 'mic', 'light_mode', 'speed', 'graphic_eq'];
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

  // Factory for diverse random 1x1 components
  const makeRandom1x1 = (pos, normal, isAccent = false) => {
    const roll = Math.random();
    if (roll < 0.44) {
      const leg = nextKeyLegend();
      return {
        id: genInstanceId(),
        componentId: 'mx_key',
        target: 'host',
        position: pos,
        normal,
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: isAccent ? 3 : 2,
          variants: {
            keycap: keycapStyle,
            hollowSkirt: true,
            previewOnlyCap: false,
            capIconKind: leg.kind,
            capIconValue: leg.val,
            capIconFont: leg.font || legendFont,
            capIconStyle: padIconStyle,
            capIconColorSlot: isAccent ? 1 : 4,
          },
          params: { keyWidthMm: 19.05, bezelHeight: 0 },
        }),
      };
    }
    if (roll < 0.62) {
      return {
        id: genInstanceId(),
        componentId: 'rotary_encoder',
        target: 'host',
        position: pos,
        normal,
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
          params: { knobDiameter: randInt(14, 17), knobHeight: randInt(11, 16) },
        }),
      };
    }
    if (roll < 0.78) {
      const btnSz = pick(['tac_6x6', 'tac_12x12', 'panel_12', 'panel_16']);
      return {
        id: genInstanceId(),
        componentId: 'tactile_button',
        target: 'host',
        position: pos,
        normal,
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: isAccent ? 3 : 2,
          variants: { buttonSize: btnSz, capShape: pick(['none', 'round', 'square']) },
          params: { capHeight: randStep(4, 7, 0.5) },
        }),
      };
    }
    if (roll < 0.88) {
      return {
        id: genInstanceId(),
        componentId: 'led_bezel',
        target: 'host',
        position: pos,
        normal,
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: pick([3, 4]),
          variants: { diffuser: 'dome' },
          params: { ledDia: 5.2 },
        }),
      };
    }
    if (roll < 0.94) {
      const leg = nextKeyLegend();
      return {
        id: genInstanceId(),
        componentId: 'icon_decal',
        target: 'host',
        position: pos,
        normal,
        config: baseCfg({
          colorSlot: 4,
          variants: {
            kind: leg.kind,
            style: padIconStyle,
            iconName: leg.kind === 'material' ? leg.val : 'bolt',
            emojiValue: leg.kind === 'emoji' ? leg.val : '⚡',
            textValue: leg.kind === 'text' ? leg.val : 'GO',
            textFont: legendFont,
          },
          params: { sizeMm: 12, depthMm: 0.9 },
        }),
      };
    }
    return {
      id: genInstanceId(),
      componentId: 'ir_sensor',
      target: 'host',
      position: pos,
      normal,
      config: baseCfg({
        colorSlot: 1,
        params: { apertureDia: 5.2, shroudHeight: 0 },
      }),
    };
  };

  // Generic 2D occupancy-grid packer for any rectangular face (zero overlaps guaranteed!)
  const populateRectFace = (gCols, gRows, cellToPos, normal, maxHeroes = 2) => {
    const occ = Array.from({ length: gCols }, () => Array(gRows).fill(false));
    const canFit = (c, r, w, h) => {
      if (c < 0 || r < 0 || c + w > gCols || r + h > gRows) return false;
      for (let x = c; x < c + w; x++) {
        for (let y = r; y < r + h; y++) {
          if (occ[x][y]) return false;
        }
      }
      return true;
    };
    const mark = (c, r, w, h) => {
      for (let x = c; x < c + w; x++) {
        for (let y = r; y < r + h; y++) occ[x][y] = true;
      }
    };
    const tryPlaceRandom = (w, h, buildFn) => {
      const candidates = [];
      for (let c = 0; c <= gCols - w; c++) {
        for (let r = 0; r <= gRows - h; r++) {
          if (canFit(c, r, w, h)) candidates.push([c, r]);
        }
      }
      if (candidates.length === 0) return false;
      const [c, r] = pick(candidates);
      mark(c, r, w, h);
      const pos = cellToPos(c + (w - 1) / 2, r + (h - 1) / 2);
      instances.push(buildFn(pos));
      return true;
    };

    const heroBuilders = [
      () =>
        tryPlaceRandom(2, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'gamepad_dpad',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            capColorSlot: 3,
            variants: { dpadStyle: pick(['cross', 'disc']), headerFit: 'press_fit' },
            params: { dpadSize: randInt(24, 28), armWidth: 8.4, capHeight: 4.2 },
          }),
        })),
      () =>
        tryPlaceRandom(3, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'tft_display',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            variants: { model: 'st7735_18', showScreen: true },
            params: { bezelHeight: 0, borderWidth: 2.2 },
          }),
        })),
      () =>
        tryPlaceRandom(4, 3, (pos) => ({
          id: genInstanceId(),
          componentId: 'tft_display',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            variants: { model: 'ili9341_28', showScreen: true },
            params: { bezelHeight: 0, borderWidth: 2.4 },
          }),
        })),
      () =>
        tryPlaceRandom(2, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'tft_display',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            variants: { model: 'gc9a01_128', showScreen: true },
            params: { bezelHeight: 0, borderWidth: 2.2 },
          }),
        })),
      () =>
        tryPlaceRandom(2, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'oled_096',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            variants: { showScreen: true },
            params: { bezelHeight: 0 },
          }),
        })),
      () =>
        tryPlaceRandom(1, 3, (pos) => ({
          id: genInstanceId(),
          componentId: 'potentiometer',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            capColorSlot: 3,
            variants: { faderCap: 'concave' },
            params: { travelMm: 45 },
          }),
        })),
      () =>
        tryPlaceRandom(2, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'tactile_button',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            capColorSlot: 3,
            variants: { buttonSize: pick(['arcade_24', 'arcade_30']), capShape: 'round' },
            params: { capHeight: 5.5 },
          }),
        })),
      () =>
        tryPlaceRandom(3, 1, (pos) => ({
          id: genInstanceId(),
          componentId: 'ultrasonic_hcsr04',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 1,
            params: { bezelHeight: 0, clearance: 0.25 },
          }),
        })),
      () =>
        tryPlaceRandom(2, 1, (pos) => {
          const leg = nextKeyLegend();
          return {
            id: genInstanceId(),
            componentId: 'mx_key',
            target: 'host',
            position: pos,
            normal,
            config: baseCfg({
              colorSlot: 1,
              capColorSlot: 3,
              variants: {
                keycap: keycapStyle,
                hollowSkirt: true,
                previewOnlyCap: false,
                capIconKind: leg.kind,
                capIconValue: leg.val,
                capIconFont: leg.font || legendFont,
                capIconStyle: padIconStyle,
                capIconColorSlot: 1,
              },
              params: { keyWidthMm: 38.1, bezelHeight: 0 },
            }),
          };
        }),
      () =>
        tryPlaceRandom(2, 2, (pos) => ({
          id: genInstanceId(),
          componentId: 'perfboard',
          target: 'host',
          position: pos,
          normal,
          config: baseCfg({
            colorSlot: 4,
            variants: { shape: pick(['rect', 'round']), flushBool: true },
            params: { widthMm: 30, heightMm: 30, pitchMm: 2.54, holeDia: 1.4, thicknessMm: 2.0, standoffHeight: 3.5 },
          }),
        })),
    ].sort(() => Math.random() - 0.5);

    let placedHeroes = 0;
    for (const fn of heroBuilders) {
      if (placedHeroes >= maxHeroes) break;
      if (fn()) placedHeroes++;
    }

    // Fill 100% of remaining open cells so every generated faceplate feels richly packed!
    for (let r = 0; r < gRows; r++) {
      for (let c = 0; c < gCols; c++) {
        if (occ[c][r]) continue;
        occ[c][r] = true;
        const pos = cellToPos(c, r);
        const isAccent = Math.random() < 0.24;
        instances.push(makeRandom1x1(pos, normal, isAccent));
      }
    }
  };

  let designLabel = '';

  if (shape === 'circle') {
    designLabel = `Ø${diameterU}U Circle Device`;
    const totalDia = diameterU * u + Math.max(0, diameterU - 1) * gap + state.tokens.marginMm * 2;
    const radius = totalDia / 2;

    const centerChoice = pick(['round_tft', 'dpad', 'big_knob', 'arcade']);
    if (centerChoice === 'round_tft') {
      instances.push({
        id: genInstanceId(),
        componentId: 'tft_display',
        target: 'host',
        position: [0, 0, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          variants: { model: 'gc9a01_128', showScreen: true },
          params: { bezelHeight: 0, borderWidth: 2.2 },
        }),
      });
    } else if (centerChoice === 'dpad') {
      instances.push({
        id: genInstanceId(),
        componentId: 'gamepad_dpad',
        target: 'host',
        position: [0, 0, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: { dpadStyle: pick(['cross', 'disc']), headerFit: 'press_fit' },
          params: { dpadSize: 24, armWidth: 8.4, capHeight: 4.2 },
        }),
      });
    } else if (centerChoice === 'arcade') {
      instances.push({
        id: genInstanceId(),
        componentId: 'tactile_button',
        target: 'host',
        position: [0, 0, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: { buttonSize: 'arcade_30', capShape: 'round' },
          params: { capHeight: 5.5 },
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
          params: { knobDiameter: randInt(22, 28), knobHeight: 15 },
        }),
      });
    }

    const ringR = Math.max(pitch * 1.32, radius - 13.5);
    if (ringR + 9.2 < radius) {
      const count = diameterU >= 6 ? 10 : diameterU >= 5 ? 8 : 6;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + Math.PI / count;
        instances.push(
          makeRandom1x1([Math.cos(ang) * ringR, 0, Math.sin(ang) * ringR], [0, 1, 0], i % 3 === 0)
        );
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
        variants: { standard: pick(['usb_c', 'micro']), cableBootClearance: true },
        params: { borderWidth: 1.8, bezelHeight: 0, cutDepth: 12 },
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
    designLabel = `Ø${diameterU}U Sphere Pod`;
    const totalDia = diameterU * u + Math.max(0, diameterU - 1) * gap + state.tokens.marginMm * 2;
    const radius = totalDia / 2;

    const crownChoice = pick(['round_tft', 'big_knob', 'arcade', 'led']);
    if (crownChoice === 'round_tft') {
      instances.push({
        id: genInstanceId(),
        componentId: 'tft_display',
        target: 'host',
        position: [0, radius, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          variants: { model: 'gc9a01_128', showScreen: true },
          params: { bezelHeight: 0, borderWidth: 2.0 },
        }),
      });
    } else if (crownChoice === 'arcade') {
      instances.push({
        id: genInstanceId(),
        componentId: 'tactile_button',
        target: 'host',
        position: [0, radius, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: { buttonSize: 'arcade_24', capShape: 'round' },
          params: { capHeight: 5.5 },
        }),
      });
    } else if (crownChoice === 'led') {
      instances.push({
        id: genInstanceId(),
        componentId: 'led_bezel',
        target: 'host',
        position: [0, radius, 0],
        normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: { diffuser: 'dome' },
          params: { ledDia: 5.2 },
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
          params: { knobDiameter: 22, knobHeight: 14 },
        }),
      });
    }

    const ringCount = pick([4, 5, 6]);
    const phi = 0.62 + Math.random() * 0.14;
    for (let i = 0; i < ringCount; i++) {
      const theta = (i / ringCount) * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      instances.push(makeRandom1x1([nx * radius, ny * radius, nz * radius], [nx, ny, nz], i === 0));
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
        params: { standoffHeight: 3.0 },
      }),
    });
  } else if (shape === 'cube') {
    designLabel = `${cols}×${rows}×${heightU}U Synth Cube`;
    const totalW = cols * u + Math.max(0, cols - 1) * gap + state.tokens.marginMm * 2;
    const totalD = rows * u + Math.max(0, rows - 1) * gap + state.tokens.marginMm * 2;
    const totalH = heightU * u + Math.max(0, heightU - 1) * gap + state.tokens.marginMm * 2;
    const halfH = totalH / 2;

    populateRectFace(
      cols,
      rows,
      (c, r) => [(c - (cols - 1) / 2) * pitch, halfH, (r - (rows - 1) / 2) * pitch],
      [0, 1, 0],
      randInt(1, 2)
    );

    const tubH = Math.max(7.4, totalH - state.host.thickness);
    const wallMidY = (2.4 + tubH) / 2;

    // Populate Front (+Z) wall of the Cube Bottom Tub with a hero (TFT / OLED / D-Pad / Ultrasonic)
    const frontHero = pick(['tft', 'dpad', 'oled', 'ultrasonic']);
    if (frontHero === 'tft' && cols >= 3) {
      instances.push({
        id: genInstanceId(),
        componentId: 'tft_display',
        target: 'bottom',
        position: [0, wallMidY, totalD / 2],
        normal: [0, 0, 1],
        config: baseCfg({
          colorSlot: 1,
          variants: { model: cols >= 4 && heightU >= 3 ? 'ili9341_28' : 'st7735_18', showScreen: true },
          params: { bezelHeight: 0, borderWidth: 2.2 },
        }),
      });
    } else if (frontHero === 'dpad') {
      instances.push({
        id: genInstanceId(),
        componentId: 'gamepad_dpad',
        target: 'bottom',
        position: [0, wallMidY, totalD / 2],
        normal: [0, 0, 1],
        config: baseCfg({
          colorSlot: 1,
          capColorSlot: 3,
          variants: { dpadStyle: pick(['cross', 'disc']), headerFit: 'press_fit' },
          params: { dpadSize: 24, armWidth: 8.4, capHeight: 4.2 },
        }),
      });
    } else if (frontHero === 'ultrasonic' && cols >= 3) {
      instances.push({
        id: genInstanceId(),
        componentId: 'ultrasonic_hcsr04',
        target: 'bottom',
        position: [0, wallMidY, totalD / 2],
        normal: [0, 0, 1],
        config: baseCfg({ colorSlot: 1, params: { bezelHeight: 0, clearance: 0.25 } }),
      });
    } else {
      instances.push({
        id: genInstanceId(),
        componentId: 'oled_096',
        target: 'bottom',
        position: [0, wallMidY, totalD / 2],
        normal: [0, 0, 1],
        config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 0 } }),
      });
    }

    // Populate Left (-X) & Right (+X) walls of the Cube Bottom Tub with encoders, buttons & LEDs
    for (const sideX of [-1, 1]) {
      const sideEl = makeRandom1x1([sideX * (totalW / 2), wallMidY, 0], [sideX, 0, 0], sideX === 1);
      sideEl.target = 'bottom';
      instances.push(sideEl);
    }

    instances.push({
      id: genInstanceId(),
      componentId: 'usb_port',
      target: 'bottom',
      position: [0, wallMidY, -totalD / 2],
      normal: [0, 0, -1],
      config: baseCfg({
        colorSlot: 3,
        skirtDepth: 2.4,
        variants: { standard: pick(['usb_c', 'micro']), cableBootClearance: true },
        params: { borderWidth: 1.8, bezelHeight: 0, cutDepth: 12 },
      }),
    });
    const innerD = totalD - state.host.wall * 2;
    const boardId = innerD >= 40 ? pick(['pro_micro', 'xiao', 'esp32_c3_mini']) : pick(['xiao', 'esp32_c3_mini']);
    const trayHalfL = { pro_micro: 18.9, xiao: 12.7, esp32_c3_mini: 13.45 }[boardId] || 13.5;
    instances.push({
      id: genInstanceId(),
      componentId: 'mcu_mount',
      target: 'bottom',
      position: [0, 2.4, -(totalD / 2 - state.host.wall - trayHalfL)],
      normal: [0, 1, 0],
      config: baseCfg({
        rotation: 180,
        colorSlot: 4,
        skirtDepth: 1.5,
        variants: { board: boardId, alignWithWall: true, autoUsbCutout: false },
        params: { standoffHeight: 3.0 },
      }),
    });
  } else {
    designLabel = `${cols}×${rows}U Custom Deck`;
    populateRectFace(
      cols,
      rows,
      (c, r) => [(c - (cols - 1) / 2) * pitch, 0, (r - (rows - 1) / 2) * pitch],
      [0, 1, 0],
      cols >= 5 ? randInt(2, 3) : randInt(1, 2)
    );

    const totalDepth = rows * u + Math.max(0, rows - 1) * gap + state.tokens.marginMm * 2;
    const rearZ = -totalDepth / 2;
    const tubH = Math.max(7.4, state.host.depth - state.host.thickness);
    const wallCenterY = (2.4 + tubH) / 2;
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
        variants: { standard: pick(['usb_c', 'micro', 'usb_a']), cableBootClearance: true },
        params: { borderWidth: randStep(1.4, 2.2, 0.2), bezelHeight: 0, cutDepth: 12 },
      }),
    });

    const innerDepth = totalDepth - state.host.wall * 2;
    const boardPool =
      innerDepth >= 56
        ? ['pro_micro', 'xiao', 'esp32_c3_mini', 'pico', 'esp32']
        : innerDepth >= 40
        ? ['pro_micro', 'xiao', 'esp32_c3_mini']
        : ['xiao', 'esp32_c3_mini'];
    const boardId = pick(boardPool);
    const trayHalfL =
      { pro_micro: 18.9, xiao: 12.7, esp32_c3_mini: 13.45, pico: 27.7, esp32: 27.9 }[boardId] || 13.5;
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
        variants: { board: boardId, alignWithWall: true, autoUsbCutout: false },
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
