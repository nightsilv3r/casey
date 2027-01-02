import {
  applyCustomComponentCode,
  clearCustomBuilderOverride,
  generateLiveComponentCode,
  hasCustomBuilderOverride,
} from './component-factory.js';
import {
  emit,
  genInstanceId,
  getComponentDef,
  getFilamentColor,
  isHostComponentId,
  resetConfigForComponent,
  state,
} from './state.js';

const COMP_ICONS = {
  mx_key: 'keyboard_alt',
  rotary_encoder: 'tune',
  rotary_poti: 'speed',
  tactile_button: 'radio_button_checked',
  switch_mount: 'toggle_on',
  gamepad_dpad: 'gamepad',
  potentiometer: 'linear_scale',
  shoulder_trigger: 'touch_app',
  freeform_button: 'interests',
  ultrasonic_hcsr04: 'sensors',
  ir_sensor: 'visibility',
  camera_module: 'photo_camera',
  oled_096: 'monitor',
  tft_display: 'tablet',
  led_bezel: 'lightbulb',
  perfboard: 'grid_4x4',
  mcu_mount: 'developer_board',
  battery_compartment: 'battery_charging_full',
  usb_port: 'usb',
  cable_grommet: 'settings_input_component',
  magnet_pocket: 'adjust',
  screw_standoff: 'build_circle',
  cable_clip: 'attachment',
  icon_decal: 'emoji_symbols',
  blank_tile: 'crop_square',
  angled_wedge: 'signal_cellular_4_bar',
};

export class UIManager {
  constructor() {
    this.activeCategory = 'all';
    this.activeDetailTab = 'configure';
    this._collapsedSceneGroups = new Set();
    this._focusedHostPart = 'host';
    this._cacheElements();
    this._bindStaticControls();
    this._bindWorkbenchLayout();
  }

  _cacheElements() {
    this.el = {
      // Workbench layout & resizers
      workbench: document.querySelector('.workbench'),
      resizerLeft: document.getElementById('resizer-left'),
      resizerCenter: document.getElementById('resizer-center'),
      resizerRight: document.getElementById('resizer-right'),
      btnCloseDetail: document.getElementById('btn-close-detail'),
      btnOpenDetail: document.getElementById('btn-open-detail'),
      btnCloseSceneGraph: document.getElementById('btn-close-scene-graph'),
      btnOpenSceneGraph: document.getElementById('btn-open-scene-graph'),

      // Top bar
      tokenUnit: document.getElementById('token-unit'),
      tokenGap: document.getElementById('token-gap'),
      tokenMargin: document.getElementById('token-margin'),
      snapSelector: document.getElementById('snap-selector'),
      filamentBar: document.getElementById('filament-bar'),

      // Left M3 Nav Rail & Library
      navRail: document.getElementById('m3-nav-rail'),
      libraryCatTitle: document.getElementById('library-cat-title'),
      libraryCatSub: document.getElementById('library-cat-sub'),
      libraryCount: document.getElementById('library-count'),
      librarySearch: document.getElementById('library-search'),
      libraryAccordion: document.getElementById('library-accordion'),
      detailTabs: document.getElementById('detail-tabs'),
      configForm: document.getElementById('config-form'),

      // Center configurator
      configTitle: document.getElementById('config-title'),
      configDesc: document.getElementById('config-desc'),
      placementSection: document.getElementById('param-rotation').closest('.config-section'),
      placementGrid: document.getElementById('param-rotation').closest('.param-grid'),
      variantsSection: document.getElementById('variants-section'),
      variantsContainer: document.getElementById('variants-container'),
      paramsSection: document.getElementById('params-section'),
      paramsContainer: document.getElementById('params-container'),
      paramRotation: document.getElementById('param-rotation'),
      paramTilt: document.getElementById('param-tilt'),
      paramZoffset: document.getElementById('param-zoffset'),
      paramSkirt: document.getElementById('param-skirt'),
      configColorSlots: document.getElementById('config-color-slots'),
      capColorRow: document.getElementById('cap-color-row'),
      configCapColorSlots: document.getElementById('config-cap-color-slots'),
      coverColorRow: document.getElementById('cover-color-row'),
      configCoverColorSlots: document.getElementById('config-cover-color-slots'),
      codeSection: document.getElementById('code-section'),
      codeBody: document.getElementById('code-body'),
      codeEditor: document.getElementById('code-editor'),
      codeStatus: document.getElementById('code-status'),
      codeError: document.getElementById('code-error'),
      btnCodeRun: document.getElementById('btn-code-run'),
      btnCodeReset: document.getElementById('btn-code-reset'),
      btnAddToDesign: document.getElementById('btn-add-to-design'),
      btnUpdateSelected: document.getElementById('btn-update-selected'),

      // Right host toolbar & outliner
      viewModeSelector: document.getElementById('view-mode-selector'),
      printFlipDeckel: document.getElementById('print-flip-deckel'),
      printFlipBottom: document.getElementById('print-flip-bottom'),
      hostActiveBadge: document.getElementById('host-active-badge'),
      hostActiveLabel: document.getElementById('host-active-label'),
      renderModeSelector: document.getElementById('render-mode-selector'),
      btnToggleGrid: document.getElementById('btn-toggle-grid'),
      btnToggleGridMm: document.getElementById('btn-toggle-grid-mm'),
      btnMeasureTool: document.getElementById('btn-measure-tool'),
      placementBanner: document.getElementById('placement-banner'),
      placementName: document.getElementById('placement-name'),
      btnCancelPlace: document.getElementById('btn-cancel-place'),
      statusMessage: document.getElementById('status-message'),
      sceneStats: document.getElementById('scene-stats'),
      sceneCount: document.getElementById('scene-count'),
      toggleHideCaps: document.getElementById('toggle-hide-caps'),
      sceneList: document.getElementById('scene-list'),
      selectedActions: document.getElementById('selected-actions'),
      btnDuplicateSelected: document.getElementById('btn-duplicate-selected'),
      btnDeleteSelected: document.getElementById('btn-delete-selected'),
      toastContainer: document.getElementById('toast-container'),
      confirmModal: document.getElementById('confirm-modal'),
      confirmTitle: document.getElementById('confirm-title'),
      confirmMessage: document.getElementById('confirm-message'),
      confirmYes: document.getElementById('confirm-yes'),
      confirmNo: document.getElementById('confirm-no'),
    };
  }

  renderAll() {
    this.renderFilamentBar();
    this.renderLibrary();
    this.renderConfigurator();
    this.syncHostToolbar();
    this.renderSceneOutliner();
  }

  showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    this.el.toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 2800);
  }

  confirmDialog(title, message) {
    return new Promise((resolve) => {
      this.el.confirmTitle.textContent = title;
      this.el.confirmMessage.textContent = message;
      this.el.confirmModal.classList.remove('hidden');

      const cleanup = (answer) => {
        this.el.confirmModal.classList.add('hidden');
        this.el.confirmYes.removeEventListener('click', onYes);
        this.el.confirmNo.removeEventListener('click', onNo);
        this.el.confirmModal.removeEventListener('click', onBackdrop);
        resolve(answer);
      };
      const onYes = () => cleanup(true);
      const onNo = () => cleanup(false);
      const onBackdrop = (e) => {
        if (e.target === this.el.confirmModal) cleanup(false);
      };

      this.el.confirmYes.addEventListener('click', onYes);
      this.el.confirmNo.addEventListener('click', onNo);
      this.el.confirmModal.addEventListener('click', onBackdrop);
    });
  }

  setStatus(message) {
    this.el.statusMessage.textContent = message;
  }

  renderFilamentBar() {
    this.el.filamentBar.innerHTML = '';
    for (const f of state.filaments) {
      const label = document.createElement('label');
      label.className = 'filament-chip';
      label.title = `AMS Slot ${f.slot}: ${f.name}`;
      const input = document.createElement('input');
      input.type = 'color';
      input.value = f.color;
      input.addEventListener('input', () => {
        f.color = input.value;
        this.renderColorSlotPicker();
        emit('colors-changed');
      });
      const span = document.createElement('span');
      span.textContent = `S${f.slot}`;
      label.append(input, span);
      this.el.filamentBar.appendChild(label);
    }
  }

  renderLibrary() {
    const query = (this.el.librarySearch.value || '').trim().toLowerCase();
    const railDefs = [
      { id: 'all', name: 'All', sub: 'All bases & components', icon: 'apps' },
      { id: 'hosts', name: 'Hosts', sub: 'Enclosures & base shapes', icon: 'deployed_code', isHost: true },
      { id: 'inputs', name: 'Inputs', sub: 'Keys, encoders & faders', icon: 'keyboard' },
      { id: 'sensors', name: 'Sensors', sub: 'Ultrasonic & optical', icon: 'sensors' },
      { id: 'feedback', name: 'Output', sub: 'OLED screens, LEDs & displays', icon: 'light_mode' },
      { id: 'electronics', name: 'Boards', sub: 'Perfboards & MCUs', icon: 'memory' },
      { id: 'connectors', name: 'Ports', sub: 'USB & cable grommets', icon: 'usb' },
      { id: 'mounting', name: 'Mount', sub: 'Magnets, standoffs & clips', icon: 'hardware' },
      { id: 'layout', name: 'Layout', sub: 'Tiles & tenting wedges', icon: 'dashboard' },
    ];

    const compIcons = COMP_ICONS;

    const hostItems = [
      { id: 'square', name: 'Square Box', meta: 'Flat / Box', icon: 'crop_square', desc: 'Rectangular parametric grid plate or hollow box enclosure' },
      { id: 'circle', name: 'Circle Box', meta: 'Radial', icon: 'circle', desc: 'Circular disc plate or cylindrical enclosure' },
      { id: 'cube', name: 'Cube Host', meta: '6-Face', icon: 'deployed_code', desc: 'Multi-face cubic hardware housing' },
      { id: 'sphere', name: 'Sphere Dome', meta: 'Curved', icon: 'public', desc: 'Half-sphere dome or full spherical host' },
      { id: 'gamepad', name: 'Gamepad Case', meta: 'Retro', icon: 'sports_esports', desc: 'Original-size SNES, NES, PSX & N64 controller enclosures' },
    ];

    // 1. Render M3 Navigation Rail
    if (this.el.navRail) {
      this.el.navRail.innerHTML = '';
      for (const r of railDefs) {
        const btn = document.createElement('button');
        const catClass = r.id !== 'all' ? `cat-${r.id}` : '';
        btn.className = `rail-item ${catClass} ${r.isHost ? 'rail-host' : ''} ${this.activeCategory === r.id ? 'active' : ''}`;
        btn.innerHTML = `
          <span class="rail-pill"><span class="ms">${r.icon}</span></span>
          <span class="rail-label">${r.name}</span>
        `;
        btn.addEventListener('click', () => {
          this.activeCategory = r.id;
          this.renderLibrary();
        });
        this.el.navRail.appendChild(btn);
      }

      // Bottom-left M3 Navigation Rail utility slot: Ko-fi
      const coffeeLink = document.createElement('a');
      coffeeLink.className = 'rail-item rail-coffee';
      coffeeLink.href = 'https://ko-fi.com/steffen69128';
      coffeeLink.target = '_blank';
      coffeeLink.rel = 'noopener noreferrer';
      coffeeLink.title = 'Support Casey on Ko-fi';
      coffeeLink.innerHTML = `
        <span class="rail-pill" aria-hidden="true">
          <svg class="kofi-icon" width="36" height="36" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M18.6 6.2H4.2C3.5 6.2 3 6.7 3 7.4V14.4C3 17.5 5.5 20 8.6 20H12.2C15.1 20 17.5 17.8 17.8 15H18.6C20.6 15 22.2 13.4 22.2 11.4V9.8C22.2 7.8 20.6 6.2 18.6 6.2ZM18.6 12.6H17.8V8.6H18.6C19.3 8.6 19.8 9.1 19.8 9.8V11.4C19.8 12.1 19.3 12.6 18.6 12.6Z" fill="currentColor"/>
            <path d="M10.4 16.4C10.4 16.4 7.2 14.4 7.2 12.3C7.2 11.2 8 10.4 9 10.4C9.7 10.4 10.1 10.8 10.4 11.3C10.7 10.8 11.1 10.4 11.8 10.4C12.8 10.4 13.6 11.2 13.6 12.3C13.6 14.4 10.4 16.4 10.4 16.4Z" fill="#e07a9f"/>
          </svg>
        </span>
        <span class="rail-label">Tip Jar</span>
      `;
      this.el.navRail.appendChild(coffeeLink);
    }

    const activeRail = railDefs.find((r) => r.id === this.activeCategory) || railDefs[0];
    if (this.el.libraryCatTitle) this.el.libraryCatTitle.textContent = query ? 'Search Results' : activeRail.name;
    if (this.el.libraryCatSub) this.el.libraryCatSub.textContent = query ? `Filtering "${query}"` : activeRail.sub;

    // 2. Render Visual 2-Column M3 Cards
    this.el.libraryAccordion.innerHTML = '';
    let shownCount = 0;

    // Host cards
    if (query || this.activeCategory === 'all' || this.activeCategory === 'hosts') {
      const filteredHosts = hostItems.filter((h) => {
        if (!query) return true;
        return (
          h.name.toLowerCase().includes(query) ||
          h.desc.toLowerCase().includes(query) ||
          'host base plate enclosure'.includes(query)
        );
      });
      for (const h of filteredHosts) {
        shownCount++;
        const hostCompId = `host_${h.id}`;
        const isCurrent = state.host.shape === h.id;
        const isInspecting = state.activeComponentId === hostCompId;
        const card = document.createElement('button');
        card.className = `m3-comp-card cat-hosts ${isInspecting ? 'active' : isCurrent ? 'host-active' : ''}`;
        card.title = h.desc;
        card.innerHTML = `
          <div class="comp-card-top">
            <span class="comp-icon-badge"><span class="ms">${h.icon}</span></span>
            ${isCurrent ? '<span class="tag-host">ACTIVE</span>' : `<span class="comp-card-meta">${h.meta}</span>`}
          </div>
          <div class="comp-card-name">${h.name}</div>
        `;
        card.addEventListener('click', () => {
          const isDifferent = state.host.shape !== h.id;
          state.draftHost = isDifferent
            ? { ...structuredClone(state.host), shape: h.id }
            : null;
          state.activeComponentId = hostCompId;
          state.placingMode = false;
          this.setDetailPanelOpen(true);
          this.renderLibrary();
          this.renderConfigurator();
          this.renderPlacementBanner();
          emit('config-changed');
        });
        this.el.libraryAccordion.appendChild(card);
      }
    }

    // Component cards
    const allComponents = state.manifest?.components || [];
    const filteredComps = allComponents.filter((c) => {
      if (query) {
        return (
          c.name.toLowerCase().includes(query) ||
          c.description.toLowerCase().includes(query) ||
          c.category.toLowerCase().includes(query)
        );
      }
      if (this.activeCategory === 'all') return true;
      return c.category === this.activeCategory;
    });

    for (const comp of filteredComps) {
      shownCount++;
      const card = document.createElement('button');
      card.className = `m3-comp-card cat-${comp.category} ${comp.id === state.activeComponentId ? 'active' : ''}`;
      card.title = comp.description;
      const iconName = compIcons[comp.id] || 'extension';
      card.innerHTML = `
        <div class="comp-card-top">
          <span class="comp-icon-badge"><span class="ms">${iconName}</span></span>
          <span class="comp-card-meta">${comp.footprint[0]}×${comp.footprint[1]}U</span>
        </div>
        <div class="comp-card-name">${comp.name}</div>
      `;
      card.addEventListener('click', () => {
        state.draftHost = null;
        state.selectedInstanceId = null;
        resetConfigForComponent(comp.id);
        this.setDetailPanelOpen(true);
        this.renderLibrary();
        this.renderConfigurator();
        emit('selection-changed', null);
        emit('config-changed');
      });
      this.el.libraryAccordion.appendChild(card);
    }

    this.el.libraryCount.textContent = String(shownCount);
  }

  _createM3SliderRow(labelText, value, { min = 0, max = 100, step = 1 } = {}, onChange) {
    const field = document.createElement('div');
    field.className = 'm3-slider-field';

    const unitMatch = labelText.match(/\s*\((mm|U|°|%)\)\s*$/i);
    const rawUnit = unitMatch ? unitMatch[1] : '';
    const isMm = rawUnit.toLowerCase() === 'mm';
    const isU = rawUnit.toUpperCase() === 'U';
    const isLinear = isMm || isU;
    const cleanLabel = unitMatch ? labelText.slice(0, unitMatch.index).trim() : labelText;

    const header = document.createElement('div');
    header.className = 'm3-slider-header';
    const lbl = document.createElement('label');
    lbl.textContent = cleanLabel;
    lbl.title = cleanLabel;

    const fitInputWidth = (inp) => {
      const chars = Math.max(1, String(inp.value ?? '').length);
      inp.style.setProperty('--ch', String(chars));
    };

    const makeUnitBox = (unitTxt, initVal, tooltip, inputStep = 0.1, floorVal = -Infinity) => {
      const box = document.createElement('div');
      box.className = 'm3-slider-box';
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = inputStep;
      inp.value = initVal;
      inp.title = `${tooltip} · Drag up/down to scrub, click to type`;
      fitInputWidth(inp);
      box.appendChild(inp);
      if (unitTxt) {
        const uSpan = document.createElement('span');
        uSpan.className = 'm3-slider-box-unit';
        uSpan.textContent = unitTxt;
        uSpan.title = 'Drag up/down to adjust, click to type';
        box.appendChild(uSpan);
      }

      // Blender/Figma-style vertical drag-to-scrub (up = increase, down = decrease)
      box.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        // If user is already focused inside the input and clicking to place caret, let normal text selection work unless they drag vertically
        const startY = e.clientY;
        const startVal = parseFloat(inp.value) || 0;
        let dragging = false;
        let lastApplied = startVal;

        const onMove = (ev) => {
          const dy = startY - ev.clientY;
          if (!dragging && Math.abs(dy) < 3) return;
          if (!dragging) {
            dragging = true;
            inp.blur();
            box.classList.add('scrubbing');
            document.body.classList.add('is-scrubbing');
            document.body.style.userSelect = 'none';
          }
          ev.preventDefault();
          const stepSize = ev.shiftKey ? inputStep * 0.5 : ev.altKey ? inputStep * 10 : inputStep;
          const steps = Math.round(dy / 5);
          const next = Math.max(floorVal, Number((startVal + steps * stepSize).toFixed(2)));
          if (next !== lastApplied) {
            lastApplied = next;
            inp.value = next;
            fitInputWidth(inp);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          }
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          if (dragging) {
            box.classList.remove('scrubbing');
            document.body.classList.remove('is-scrubbing');
            document.body.style.userSelect = '';
            // Suppress trailing click focus after a scrub drag
            const eatClick = (ce) => {
              ce.preventDefault();
              ce.stopPropagation();
            };
            box.addEventListener('click', eatClick, { capture: true, once: true });
            setTimeout(() => box.removeEventListener('click', eatClick, { capture: true }), 50);
          } else if (e.target !== inp) {
            inp.focus();
            inp.select();
          }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });

      return { box, input: inp, fit: () => fitInputWidth(inp) };
    };

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'm3-slider';

    if (isLinear) {
      const unitMm = state.tokens?.unitMm || 19.05;
      const useUnitSlider = isU || max >= 10;
      const hardFloorMm = min >= 0 ? 0 : -Infinity;
      const hardFloorU = min >= 0 ? 0 : -Infinity;

      const fmtMm = (v) => (Math.abs(v) < 0.005 ? 0 : Number(v.toFixed(2)));
      const fmtU = (v) => (Math.abs(v) < 0.005 ? 0 : Number(v.toFixed(2)));

      const initVal = Number(value);
      const initMm = isU ? initVal * unitMm : initVal;
      const initU = isU ? initVal : initVal / unitMm;

      let curMinS = useUnitSlider
        ? Math.floor((isU ? Math.min(min, initU) : Math.min(min, initMm) / unitMm) * 8) / 8
        : Math.min(min, initMm);
      let curMaxS = useUnitSlider
        ? Math.ceil((isU ? Math.max(max, initU) : Math.max(max, initMm) / unitMm) * 8) / 8
        : Math.max(max, initMm);

      slider.min = curMinS;
      slider.max = curMaxS;
      slider.step = useUnitSlider ? 0.125 : step;
      slider.value = useUnitSlider ? initU : initMm;

      const syncTrack = (sVal) => {
        const span = Math.max(1e-6, curMaxS - curMinS);
        const pct = Math.max(0, Math.min(100, ((sVal - curMinS) / span) * 100));
        slider.style.setProperty('--slider-pct', `${pct}%`);
      };
      syncTrack(useUnitSlider ? initU : initMm);

      const mmBox = makeUnitBox('mm', fmtMm(initMm), `Millimeters (1U = ${unitMm} mm)`, 0.1, hardFloorMm);
      const uBox = makeUnitBox('U', fmtU(initU), `Grid units (1U = ${unitMm} mm, slider steps in 1/8 U)`, 0.1, hardFloorU);

      const expandAndSyncSlider = (sVal) => {
        if (sVal > curMaxS) {
          curMaxS = useUnitSlider ? Math.ceil(sVal * 8) / 8 : sVal;
          slider.max = curMaxS;
        } else if (sVal < curMinS) {
          curMinS = useUnitSlider ? Math.floor(sVal * 8) / 8 : sVal;
          slider.min = curMinS;
        }
        slider.value = sVal;
        syncTrack(sVal);
      };

      slider.addEventListener('input', () => {
        const sVal = parseFloat(slider.value);
        if (Number.isNaN(sVal)) return;
        if (useUnitSlider) {
          const u = sVal;
          const mm = Math.max(hardFloorMm, fmtMm(u * unitMm));
          uBox.input.value = fmtU(u);
          mmBox.input.value = mm;
          uBox.fit();
          mmBox.fit();
          syncTrack(u);
          onChange(isU ? u : mm);
        } else {
          const mm = Math.max(hardFloorMm, sVal);
          const u = mm / unitMm;
          mmBox.input.value = fmtMm(mm);
          uBox.input.value = fmtU(u);
          mmBox.fit();
          uBox.fit();
          syncTrack(mm);
          onChange(mm);
        }
      });

      mmBox.input.addEventListener('input', () => {
        mmBox.fit();
        const raw = parseFloat(mmBox.input.value);
        if (Number.isNaN(raw)) return;
        const mm = Math.max(hardFloorMm, raw);
        const u = mm / unitMm;
        uBox.input.value = fmtU(u);
        uBox.fit();
        expandAndSyncSlider(useUnitSlider ? u : mm);
        onChange(isU ? u : mm);
      });

      uBox.input.addEventListener('input', () => {
        uBox.fit();
        const raw = parseFloat(uBox.input.value);
        if (Number.isNaN(raw)) return;
        const u = Math.max(hardFloorU, raw);
        const mm = fmtMm(u * unitMm);
        mmBox.input.value = mm;
        mmBox.fit();
        expandAndSyncSlider(useUnitSlider ? u : mm);
        onChange(isU ? u : mm);
      });

      const rightWrap = document.createElement('div');
      rightWrap.className = 'm3-slider-right';
      rightWrap.append(mmBox.box, uBox.box);
      header.append(lbl, rightWrap);
      field.append(header, slider);
      return field;
    }

    // Non-linear sliders (° / % / unitless)
    let curMin = Math.min(min, Number(value));
    let curMax = Math.max(max, Number(value));
    const hardFloor = min >= 0 ? 0 : -Infinity;

    const valBox = makeUnitBox(rawUnit, value, 'Type any value to adjust or expand the slider range', step, hardFloor);

    slider.min = curMin;
    slider.max = curMax;
    slider.step = step;
    slider.value = value;

    const syncTrack = (v) => {
      const span = Math.max(1e-6, curMax - curMin);
      const pct = Math.max(0, Math.min(100, ((v - curMin) / span) * 100));
      slider.style.setProperty('--slider-pct', `${pct}%`);
    };
    syncTrack(Number(value));

    slider.addEventListener('input', () => {
      const v = parseFloat(slider.value);
      if (!Number.isNaN(v)) {
        valBox.input.value = Number(v.toFixed(2));
        valBox.fit();
        syncTrack(v);
        onChange(v);
      }
    });

    valBox.input.addEventListener('input', () => {
      valBox.fit();
      const raw = parseFloat(valBox.input.value);
      if (Number.isNaN(raw)) return;
      const v = Math.max(hardFloor, raw);
      if (v > curMax) {
        curMax = v;
        slider.max = curMax;
      } else if (v < curMin) {
        curMin = v;
        slider.min = curMin;
      }
      slider.value = v;
      syncTrack(v);
      onChange(v);
    });

    header.append(lbl, valBox.box);
    field.append(header, slider);
    return field;
  }

  renderConfigurator() {
    if (isHostComponentId(state.activeComponentId)) {
      this._renderHostConfigurator();
      return;
    }

    // Restore component-specific sections
    this.el.placementGrid.classList.remove('hidden');
    this.el.btnAddToDesign.classList.remove('hidden');

    const def = getComponentDef(state.activeComponentId);
    if (!def) return;

    if (def.printTested) {
      this.el.configTitle.innerHTML = `${def.name}<span class="tested-sticker" title="Physically 3D-printed & fit-tested"><svg viewBox="0 0 88 44" aria-hidden="true"><polygon points="44,1 51.5,6.8 61.5,3.0 64.5,9.8 75.5,8.2 74.2,15.5 85.2,17.2 79.0,22 85.2,26.8 74.2,28.5 75.5,35.8 64.5,34.2 61.5,41.0 51.5,37.2 44,43 36.5,37.2 26.5,41.0 23.5,34.2 12.5,35.8 13.8,28.5 2.8,26.8 9.0,22 2.8,17.2 13.8,15.5 12.5,8.2 23.5,9.8 26.5,3.0 36.5,6.8" fill="currentColor"/></svg><span class="tested-sticker-text">TESTED</span></span>`;
    } else {
      this.el.configTitle.textContent = def.name;
    }
    this.el.configDesc.textContent = def.description;

    // Helper: evaluate optional manifest `showWhen` contextual visibility rules
    const matchesShowWhen = (rule) => {
      if (!rule || typeof rule !== 'object') return true;
      for (const [k, expected] of Object.entries(rule)) {
        if (k === '_any' && Array.isArray(expected)) {
          if (!expected.some((sub) => matchesShowWhen(sub))) return false;
          continue;
        }
        const actual = state.config.variants[k];
        if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
          if ('not' in expected && actual === expected.not) return false;
        } else if (Array.isArray(expected)) {
          if (!expected.includes(actual)) return false;
        } else if (actual !== expected) {
          return false;
        }
      }
      return true;
    };

    // Variants (auto M3 Segmented Button for 2-3 short choices, M3 Dropdown for 4+, M3 Switch for booleans)
    const allVariants = def.variants || [];
    const visibleVariants = allVariants.filter(
      (v) => v.type !== 'hidden' && !(def.id === 'icon_decal' && v.id === 'iconKind') && matchesShowWhen(v.showWhen)
    );
    const hasCapIcon =
      (def.id === 'mx_key' && (state.config.variants.keycap ?? 'dsa') !== 'none') ||
      (def.id === 'rotary_encoder' && (state.config.variants.knob ?? 'knurled') !== 'none') ||
      (def.id === 'gamepad_dpad' &&
        ['cross', 'disc'].includes(state.config.variants.dpadStyle ?? 'cross')) ||
      def.id === 'freeform_button';
    this.el.variantsSection.classList.toggle(
      'hidden',
      visibleVariants.length === 0 && !hasCapIcon && def.id !== 'icon_decal'
    );
    this.el.variantsContainer.innerHTML = '';

    // Special M3 Searchable Material Icon & Emoji Picker for icon_decal
    if (def.id === 'icon_decal') {
      this._renderIconEmojiPicker();
    }

    for (const v of visibleVariants) {
      if (v.type === 'select') {
        const opts = v.options || [];
        const curVal = state.config.variants[v.id] ?? v.default;
        const maxLabelLen = Math.max(0, ...opts.map((o) => String(o.label || '').length));
        const useSegmented = opts.length >= 2 && opts.length <= 3 && maxLabelLen <= 14;

        if (useSegmented) {
          const segRow = document.createElement('div');
          segRow.className = 'param-row conn-toggle-row';
          const lbl = document.createElement('label');
          lbl.textContent = v.label;
          const seg = document.createElement('div');
          seg.className = 'segmented';
          seg.style.width = '100%';
          seg.style.display = 'grid';
          seg.style.gridTemplateColumns = `repeat(${opts.length}, 1fr)`;
          for (const opt of opts) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `seg-btn ${curVal === opt.value ? 'active' : ''}`;
            b.textContent = opt.label;
            b.addEventListener('click', () => {
              if (state.config.variants[v.id] === opt.value) return;
              state.config.variants[v.id] = opt.value;
              this.renderConfigurator();
              emit('config-changed');
            });
            seg.appendChild(b);
          }
          segRow.append(lbl, seg);
          this.el.variantsContainer.appendChild(segRow);
          continue;
        }

        const row = document.createElement('div');
        row.className = 'param-row';
        const label = document.createElement('label');
        label.textContent = v.label;
        const sel = document.createElement('select');
        for (const opt of opts) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          o.selected = curVal === opt.value;
          sel.appendChild(o);
        }
        sel.addEventListener('change', () => {
          state.config.variants[v.id] = sel.value;
          this.renderConfigurator();
          emit('config-changed');
        });
        row.append(label, sel);
        this.el.variantsContainer.appendChild(row);
      } else if (v.type === 'checkbox') {
        const switchRow = document.createElement('label');
        switchRow.className = 'param-row param-switch-row';
        const textSpan = document.createElement('span');
        textSpan.className = 'param-switch-label';
        textSpan.textContent = v.label;
        const switchWrap = document.createElement('span');
        switchWrap.className = 'm3-switch';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = Boolean(state.config.variants[v.id]);
        chk.addEventListener('change', () => {
          state.config.variants[v.id] = chk.checked;
          this.renderConfigurator();
          emit('config-changed');
        });
        const track = document.createElement('span');
        track.className = 'm3-switch-track';
        track.innerHTML = '<span class="m3-switch-thumb"><span class="ms">check</span></span>';
        switchWrap.append(chk, track);
        switchRow.append(textSpan, switchWrap);
        this.el.variantsContainer.appendChild(switchRow);
      }
    }

    // Optional Cap / Knob / D-Pad Icon Etching or Extrusion Picker
    if (
      def.id === 'gamepad_dpad' &&
      (state.config.variants.dpadStyle ?? 'cross') !== 'none' &&
      state.config.variants.armMarkings === 'icons'
    ) {
      this._renderDpadArmIconPicker();
    }
    if (hasCapIcon) {
      const iconLbl =
        def.id === 'rotary_encoder'
          ? 'Knob Icon'
          : def.id === 'gamepad_dpad'
          ? 'Center Icon'
          : def.id === 'freeform_button'
          ? 'Button Icon'
          : 'Keycap Icon';
      this._renderCapIconPicker(iconLbl);
    }

    // Parameters -> Material Design 3 Sliders with synced numeric value pills (filtered by showWhen)
    const params = (def.params || []).filter((p) => matchesShowWhen(p.showWhen));
    this.el.paramsSection.classList.toggle('hidden', params.length === 0);
    this.el.paramsContainer.innerHTML = '';
    for (const p of params) {
      const val = state.config.params[p.id] ?? p.default;
      const row = this._createM3SliderRow(
        p.label,
        val,
        {
          min: p.min ?? 0,
          max: p.max ?? Math.max(10, val * 2),
          step: p.step ?? 0.5,
        },
        (v) => {
          state.config.params[p.id] = v;
          emit('config-changed');
        }
      );
      this.el.paramsContainer.appendChild(row);
    }

    // Placement fields
    this.el.paramRotation.value = state.config.rotation;
    this.el.paramTilt.value = state.config.tilt;
    this.el.paramZoffset.value = state.config.zOffset;
    this.el.paramSkirt.value = state.config.skirtDepth;

    this.renderColorSlotPicker();
    this.el.btnUpdateSelected.textContent = 'Done Editing (Deselect)';
    this.el.btnUpdateSelected.classList.toggle('hidden', !state.selectedInstanceId);
    this.syncCodeView();
  }

  _renderIconEmojiPicker() {
    const MATERIAL_CATALOG =
      state.glyphs?.material?.length > 0
        ? state.glyphs.material
        : ['bolt', 'play_arrow', 'pause', 'volume_up', 'mic', 'settings', 'favorite', 'star'];
    const EMOJI_CATALOG =
      state.glyphs?.emojis?.length > 0
        ? state.glyphs.emojis
        : [['⚡', 'bolt'], ['🎮', 'game'], ['🎵', 'music'], ['🔥', 'fire'], ['⭐', 'star']];

    const kind = state.config.variants.iconKind || 'material';
    const wrap = document.createElement('div');
    wrap.className = 'icon-picker-wrap';

    // Segmented Toggle: Icons | Emoji | Text
    const seg = document.createElement('div');
    seg.className = 'segmented';
    seg.style.width = '100%';
    seg.style.display = 'grid';
    seg.style.gridTemplateColumns = '1fr 1fr 1fr';
    for (const opt of [
      { value: 'material', label: 'Icons', icon: 'interests' },
      { value: 'emoji', label: 'Emoji', icon: 'mood' },
      { value: 'text', label: 'Text', icon: 'title' },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `seg-btn ${kind === opt.value ? 'active' : ''}`;
      b.style.display = 'inline-flex';
      b.style.alignItems = 'center';
      b.style.justifyContent = 'center';
      b.style.gap = '4px';
      b.innerHTML = `<span class="ms" style="font-size:14px">${opt.icon}</span> ${opt.label}`;
      b.addEventListener('click', () => {
        if (state.config.variants.iconKind === opt.value) return;
        state.config.variants.iconKind = opt.value;
        this.renderConfigurator();
        emit('config-changed');
      });
      seg.appendChild(b);
    }
    wrap.appendChild(seg);

    // Search / Custom Text Input
    const searchRow = document.createElement('div');
    searchRow.className = 'icon-picker-search';
    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder =
      kind === 'material'
        ? 'Search 300+ Material Icons or type any name...'
        : kind === 'emoji'
        ? 'Search 200+ Emojis (e.g. cat, fire, music) or paste...'
        : 'Type custom text...';
    if (kind === 'text') {
      if (state.config.variants.textValue === undefined) {
        state.config.variants.textValue = 'Text';
      }
      searchInput.value = state.config.variants.textValue;
    }
    searchRow.appendChild(searchInput);
    const clearIconSearch = document.createElement('button');
    clearIconSearch.type = 'button';
    clearIconSearch.className = `search-clear-btn ${searchInput.value ? '' : 'hidden'}`;
    clearIconSearch.title = 'Clear';
    clearIconSearch.innerHTML = '<span class="ms">close</span>';
    clearIconSearch.addEventListener('click', () => {
      searchInput.value = '';
      clearIconSearch.classList.add('hidden');
      searchInput.dispatchEvent(new Event('input'));
      searchInput.focus();
    });
    searchInput.addEventListener('input', () => {
      clearIconSearch.classList.toggle('hidden', !searchInput.value);
    });
    searchRow.appendChild(clearIconSearch);
    wrap.appendChild(searchRow);

    let textPreviewEl = null;
    const updateTextPreview = () => {
      if (!textPreviewEl) return;
      const font = state.config.variants.textFont || 'Roboto Flex';
      const val = state.config.variants.textValue ?? 'Text';
      textPreviewEl.style.fontFamily = `"${font}", sans-serif`;
      textPreviewEl.textContent = val.trim().length > 0 ? val : 'Text';
      textPreviewEl.classList.toggle('empty', val.trim().length === 0);
    };

    // Font selector dropdown + live font preview when Text mode is active
    if (kind === 'text') {
      const fontRow = document.createElement('div');
      fontRow.className = 'param-row';
      const fontLbl = document.createElement('label');
      fontLbl.textContent = 'Font';
      const fontSel = document.createElement('select');
      const fonts = [
        { value: 'Roboto Flex', label: 'Roboto Flex (Clean Sans)' },
        { value: 'Space Grotesk', label: 'Space Grotesk (Hardware)' },
        { value: 'Roboto Mono', label: 'Roboto Mono (Tech Mono)' },
        { value: 'Orbitron', label: 'Orbitron (Sci-Fi)' },
        { value: 'Press Start 2P', label: 'Press Start 2P (Pixel)' },
        { value: 'Playfair Display', label: 'Playfair Display (Serif)' },
      ];
      const activeFont = state.config.variants.textFont || 'Roboto Flex';
      for (const f of fonts) {
        const o = document.createElement('option');
        o.value = f.value;
        o.textContent = f.label;
        o.selected = f.value === activeFont;
        fontSel.appendChild(o);
      }
      fontSel.addEventListener('change', async () => {
        state.config.variants.textFont = fontSel.value;
        if (document.fonts && document.fonts.load) {
          await document.fonts.load(`800 58px "${fontSel.value}"`).catch(() => {});
        }
        updateTextPreview();
        emit('config-changed');
      });
      fontRow.append(fontLbl, fontSel);
      wrap.appendChild(fontRow);

      textPreviewEl = document.createElement('div');
      textPreviewEl.className = 'text-font-preview';
      wrap.appendChild(textPreviewEl);
      updateTextPreview();
    }

    const grid = kind === 'text' ? null : document.createElement('div');
    if (grid) {
      grid.className = 'icon-picker-grid';
      wrap.appendChild(grid);
    }

    const renderGrid = (q = '') => {
      if (!grid) {
        updateTextPreview();
        return;
      }
      grid.innerHTML = '';
      const query = q.trim().toLowerCase();
      if (kind === 'material') {
        const matches = query
          ? MATERIAL_CATALOG.filter((n) => n.includes(query))
          : MATERIAL_CATALOG;
        const list = query && !matches.includes(query) ? [query, ...matches] : matches;
        const activeName = state.config.variants.iconName || 'bolt';
        for (const name of list.slice(0, 120)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `icon-pick-cell ${name === activeName ? 'active' : ''}`;
          btn.title = name;
          btn.innerHTML = `<span class="ms">${name}</span>`;
          btn.addEventListener('click', () => {
            state.config.variants.iconName = name;
            renderGrid(searchInput.value);
            emit('config-changed');
          });
          grid.appendChild(btn);
        }
      } else if (kind === 'emoji') {
        const activeEmoji = state.config.variants.emojiValue ?? '⚡';
        const matches = query
          ? EMOJI_CATALOG.filter(([em, kw]) => em.includes(query) || kw.includes(query))
          : EMOJI_CATALOG;
        const isDirectEmoji = query && /[^\x00-\x7F]/.test(query);
        const list =
          isDirectEmoji && !matches.some(([em]) => em === query)
            ? [[query, 'custom'], ...matches]
            : matches;
        for (const [em, kw] of list.slice(0, 120)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `icon-pick-cell emoji-cell ${em === activeEmoji ? 'active' : ''}`;
          btn.title = `${em} ${kw}`;
          btn.textContent = em;
          btn.addEventListener('click', () => {
            state.config.variants.emojiValue = em;
            renderGrid(searchInput.value);
            emit('config-changed');
          });
          grid.appendChild(btn);
        }
      }
    };

    searchInput.addEventListener('input', () => {
      if (kind === 'material') {
        renderGrid(searchInput.value);
      } else if (kind === 'emoji') {
        const raw = searchInput.value.trim();
        renderGrid(raw);
        // If user pasted/typed an actual emoji character (non-ASCII), apply it immediately!
        if (!raw || /[^\x00-\x7F]/.test(raw)) {
          state.config.variants.emojiValue = raw;
          emit('config-changed');
        }
      } else {
        state.config.variants.textValue = searchInput.value;
        renderGrid();
        emit('config-changed');
      }
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && kind === 'material' && searchInput.value.trim()) {
        state.config.variants.iconName = searchInput.value.trim().toLowerCase().replace(/\s+/g, '_');
        renderGrid(searchInput.value);
        emit('config-changed');
      }
    });

    renderGrid('');
    this.el.variantsContainer.appendChild(wrap);
  }

  _renderDpadArmIconPicker() {
    const defaultArmIcons = {
      up: { kind: 'material', value: 'keyboard_arrow_up', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      right: { kind: 'material', value: 'keyboard_arrow_right', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      down: { kind: 'material', value: 'keyboard_arrow_down', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      left: { kind: 'material', value: 'keyboard_arrow_left', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
    };
    if (!state.config.variants.armIcons || typeof state.config.variants.armIcons !== 'object') {
      state.config.variants.armIcons = structuredClone(defaultArmIcons);
    }
    for (const dir of ['up', 'right', 'down', 'left']) {
      if (!state.config.variants.armIcons[dir]) {
        state.config.variants.armIcons[dir] = { ...defaultArmIcons[dir] };
      }
    }
    if (!['up', 'right', 'down', 'left'].includes(this._activeDpadArm)) {
      this._activeDpadArm = 'up';
    }
    const activeDir = this._activeDpadArm;

    const dirSeg = document.createElement('div');
    dirSeg.className = 'segmented';
    dirSeg.setAttribute('role', 'radiogroup');
    dirSeg.setAttribute('aria-label', 'Select D-Pad arm direction');
    dirSeg.style.width = '100%';
    dirSeg.style.display = 'grid';
    dirSeg.style.gridTemplateColumns = 'repeat(4, 1fr)';

    const dirs = [
      { id: 'up', label: '↑ Up' },
      { id: 'right', label: '→ Right' },
      { id: 'down', label: '↓ Down' },
      { id: 'left', label: '← Left' },
    ];
    for (const d of dirs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(activeDir === d.id));
      b.className = `seg-btn ${activeDir === d.id ? 'active' : ''}`;
      b.textContent = d.label;
      b.addEventListener('click', () => {
        if (this._activeDpadArm === d.id) return;
        this._activeDpadArm = d.id;
        this.renderConfigurator();
      });
      dirSeg.appendChild(b);
    }

    this._renderCapIconPicker('Arm Icons', {
      store: state.config.variants.armIcons[activeDir],
      keys: {
        kind: 'kind',
        value: 'value',
        style: 'style',
        colorSlot: 'colorSlot',
        font: 'font',
      },
      headerExtra: dirSeg,
      defaultMaterial: defaultArmIcons[activeDir].value,
    });
  }

  _renderCapIconPicker(titleLabel = 'Cap Icon', opts = {}) {
    const store = opts.store || state.config.variants;
    const keys = opts.keys || {
      kind: 'capIconKind',
      value: 'capIconValue',
      style: 'capIconStyle',
      colorSlot: 'capIconColorSlot',
      font: 'capIconFont',
    };
    const defaultMat = opts.defaultMaterial || (titleLabel.includes('Knob') ? 'volume_up' : 'bolt');

    const MATERIAL_QUICK =
      state.glyphs?.material?.length > 0
        ? state.glyphs.material
        : ['bolt', 'play_arrow', 'pause', 'volume_up', 'mic', 'settings', 'favorite', 'star'];
    const EMOJI_QUICK =
      state.glyphs?.emojis?.length > 0
        ? state.glyphs.emojis
        : [['⚡', 'bolt'], ['🎮', 'game'], ['🎵', 'music'], ['🔥', 'fire'], ['⭐', 'star']];

    const kind = store[keys.kind] || 'none';
    const style = store[keys.style] || 'etch';

    const wrap = document.createElement('div');
    wrap.className = 'icon-picker-wrap';
    wrap.style.marginTop = '6px';

    const header = document.createElement('div');
    header.className = 'param-row';
    header.innerHTML = `<label>${titleLabel}</label>`;
    wrap.appendChild(header);

    if (opts.headerExtra) {
      wrap.appendChild(opts.headerExtra);
    }

    const seg = document.createElement('div');
    seg.className = 'segmented';
    seg.style.width = '100%';
    seg.style.display = 'grid';
    seg.style.gridTemplateColumns = '0.8fr 1fr 1fr 0.9fr';
    for (const opt of [
      { value: 'none', label: 'None' },
      { value: 'material', label: 'Icon' },
      { value: 'emoji', label: 'Emoji' },
      { value: 'text', label: 'Text' },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `seg-btn ${kind === opt.value ? 'active' : ''}`;
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        if ((store[keys.kind] || 'none') === opt.value) return;
        store[keys.kind] = opt.value;
        if (opt.value === 'material') {
          store[keys.value] = defaultMat;
        } else if (opt.value === 'emoji') {
          store[keys.value] = '⚡';
        } else if (opt.value === 'text') {
          store[keys.value] = 'Text';
        }
        this.renderConfigurator();
        emit('config-changed');
      });
      seg.appendChild(b);
    }
    wrap.appendChild(seg);

    if (kind === 'material' || kind === 'emoji' || kind === 'text') {
      // Etch vs Extrude toggle
      const styleSeg = document.createElement('div');
      styleSeg.className = 'segmented';
      styleSeg.style.width = '100%';
      styleSeg.style.display = 'grid';
      styleSeg.style.gridTemplateColumns = '1fr 1fr';
      for (const opt of [
        { value: 'etch', label: 'Etch (Carve)' },
        { value: 'extrude', label: 'Extrude (Raised)' },
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `seg-btn ${style === opt.value ? 'active' : ''}`;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          if ((store[keys.style] || 'etch') === opt.value) return;
          store[keys.style] = opt.value;
          this.renderConfigurator();
          emit('config-changed');
        });
        styleSeg.appendChild(b);
      }
      wrap.appendChild(styleSeg);

      // Individual Icon Filament Color Picker
      const colorRow = document.createElement('div');
      colorRow.className = 'param-row';
      const colorLbl = document.createElement('label');
      colorLbl.textContent = 'Icon Color';
      const swatches = document.createElement('div');
      swatches.className = 'color-slot-picker';
      const activeIconSlot = Number(store[keys.colorSlot] ?? 1);
      for (const f of state.filaments) {
        const sw = document.createElement('button');
        sw.type = 'button';
        sw.className = `color-dot ${f.slot === activeIconSlot ? 'active' : ''}`;
        sw.style.background = f.color;
        sw.title = `Slot ${f.slot}: ${f.name}`;
        sw.addEventListener('click', () => {
          store[keys.colorSlot] = f.slot;
          swatches.querySelectorAll('.color-dot').forEach((n) => n.classList.remove('active'));
          sw.classList.add('active');
          emit('config-changed');
        });
        swatches.appendChild(sw);
      }
      colorRow.append(colorLbl, swatches);
      wrap.appendChild(colorRow);

      const searchRow = document.createElement('div');
      searchRow.className = 'icon-picker-search';
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.placeholder =
        kind === 'material'
          ? 'Search 300+ Material Icons or type any name...'
          : kind === 'emoji'
          ? 'Search 200+ Emojis (e.g. cat, fire) or paste...'
          : 'Type custom text...';
      if (kind === 'text') {
        if (store[keys.value] === undefined) {
          store[keys.value] = 'Text';
        }
        searchInput.value = store[keys.value];
      }
      searchRow.appendChild(searchInput);
      const clearCapSearch = document.createElement('button');
      clearCapSearch.type = 'button';
      clearCapSearch.className = `search-clear-btn ${searchInput.value ? '' : 'hidden'}`;
      clearCapSearch.title = 'Clear';
      clearCapSearch.innerHTML = '<span class="ms">close</span>';
      clearCapSearch.addEventListener('click', () => {
        searchInput.value = '';
        clearCapSearch.classList.add('hidden');
        searchInput.dispatchEvent(new Event('input'));
        searchInput.focus();
      });
      searchInput.addEventListener('input', () => {
        clearCapSearch.classList.toggle('hidden', !searchInput.value);
      });
      searchRow.appendChild(clearCapSearch);
      wrap.appendChild(searchRow);

      let capTextPreviewEl = null;
      const updateCapTextPreview = () => {
        if (!capTextPreviewEl) return;
        const font = store[keys.font] || 'Roboto Flex';
        const val = store[keys.value] ?? 'Text';
        capTextPreviewEl.style.fontFamily = `"${font}", sans-serif`;
        capTextPreviewEl.textContent = val.trim().length > 0 ? val : 'Text';
        capTextPreviewEl.classList.toggle('empty', val.trim().length === 0);
      };

      // Font selector dropdown + live font preview when Text mode is active
      if (kind === 'text') {
        const fontRow = document.createElement('div');
        fontRow.className = 'param-row';
        const fontLbl = document.createElement('label');
        fontLbl.textContent = 'Font';
        const fontSel = document.createElement('select');
        const fonts = [
          { value: 'Roboto Flex', label: 'Roboto Flex (Clean Sans)' },
          { value: 'Space Grotesk', label: 'Space Grotesk (Hardware)' },
          { value: 'Roboto Mono', label: 'Roboto Mono (Tech Mono)' },
          { value: 'Orbitron', label: 'Orbitron (Sci-Fi)' },
          { value: 'Press Start 2P', label: 'Press Start 2P (Pixel)' },
          { value: 'Playfair Display', label: 'Playfair Display (Serif)' },
        ];
        const activeFont = store[keys.font] || 'Roboto Flex';
        for (const f of fonts) {
          const o = document.createElement('option');
          o.value = f.value;
          o.textContent = f.label;
          o.selected = f.value === activeFont;
          fontSel.appendChild(o);
        }
        fontSel.addEventListener('change', async () => {
          store[keys.font] = fontSel.value;
          if (document.fonts && document.fonts.load) {
            await document.fonts.load(`800 58px "${fontSel.value}"`).catch(() => {});
          }
          updateCapTextPreview();
          emit('config-changed');
        });
        fontRow.append(fontLbl, fontSel);
        wrap.appendChild(fontRow);

        capTextPreviewEl = document.createElement('div');
        capTextPreviewEl.className = 'text-font-preview';
        wrap.appendChild(capTextPreviewEl);
        updateCapTextPreview();
      }

      const grid = kind === 'text' ? null : document.createElement('div');
      if (grid) {
        grid.className = 'icon-picker-grid';
        wrap.appendChild(grid);
      }

      const renderGrid = (q = '') => {
        if (!grid) {
          updateCapTextPreview();
          return;
        }
        grid.innerHTML = '';
        const query = q.trim().toLowerCase();
        const activeVal =
          store[keys.value] ||
          (kind === 'text' ? 'Text' : kind === 'emoji' ? '⚡' : defaultMat);
        if (kind === 'material') {
          const matches = query ? MATERIAL_QUICK.filter((n) => n.includes(query)) : MATERIAL_QUICK;
          const list = query && !matches.includes(query) ? [query, ...matches] : matches;
          for (const name of list.slice(0, 120)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `icon-pick-cell ${name === activeVal ? 'active' : ''}`;
            btn.title = name;
            btn.innerHTML = `<span class="ms">${name}</span>`;
            btn.addEventListener('click', () => {
              store[keys.value] = name;
              renderGrid(searchInput.value);
              emit('config-changed');
            });
            grid.appendChild(btn);
          }
        } else if (kind === 'emoji') {
          const matches = query
            ? EMOJI_QUICK.filter(([em, kw]) => em.includes(query) || kw.includes(query))
            : EMOJI_QUICK;
          const isDirectEmoji = query && /[^\x00-\x7F]/.test(query);
          const list =
            isDirectEmoji && !matches.some(([em]) => em === query)
              ? [[query, 'custom'], ...matches]
              : matches;
          for (const [em, kw] of list.slice(0, 120)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `icon-pick-cell emoji-cell ${em === activeVal ? 'active' : ''}`;
            btn.title = `${em} ${kw}`;
            btn.textContent = em;
            btn.addEventListener('click', () => {
              store[keys.value] = em;
              renderGrid(searchInput.value);
              emit('config-changed');
            });
            grid.appendChild(btn);
          }
        }
      };

      searchInput.addEventListener('input', () => {
        if (kind === 'material') {
          renderGrid(searchInput.value);
        } else if (kind === 'emoji') {
          const raw = searchInput.value.trim();
          renderGrid(raw);
          if (!raw || /[^\x00-\x7F]/.test(raw)) {
            store[keys.value] = raw;
            emit('config-changed');
          }
        } else {
          store[keys.value] = searchInput.value;
          renderGrid();
          emit('config-changed');
        }
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && kind === 'material' && searchInput.value.trim()) {
          store[keys.value] = searchInput.value.trim().toLowerCase().replace(/\s+/g, '_');
          renderGrid(searchInput.value);
          emit('config-changed');
        }
      });

      renderGrid('');
    }

    this.el.variantsContainer.appendChild(wrap);
  }

  _renderHostConfigurator() {
    const isDraft = Boolean(state.draftHost);
    const h = state.draftHost || state.host;
    const onHostEdit = () => {
      if (isDraft) {
        emit('config-changed');
      } else {
        this.syncHostToolbar();
        emit('host-changed');
      }
    };

    const meta = {
      square: { title: 'Square Plate / Box', desc: 'Rectangular parametric grid plate or hollow box enclosure with mirrored bottom plate.' },
      circle: { title: 'Circle Plate / Box', desc: 'Circular disc plate or cylindrical hollow enclosure with mirrored bottom plate.' },
      cube: { title: 'Cube Host', desc: '6-face cubic hardware housing for multi-sided input devices.' },
      sphere: { title: 'Sphere Dome', desc: 'Half-sphere dome or full spherical surface-normal hardware host.' },
      gamepad: { title: 'Gamepad Case', desc: 'Original-size retro controller housing (SNES, NES, PSX, N64) with flat or ergonomic bottom.' },
    }[h.shape] || { title: 'Host Base', desc: 'Parametric host surface.' };

    this.el.configTitle.textContent = isDraft ? `${meta.title} (Preview)` : meta.title;
    this.el.configDesc.textContent = meta.desc;

    // Hide component-only placement grid; show "Apply Host to Scene" when previewing a different Host!
    this.el.placementGrid.classList.add('hidden');
    this.el.btnUpdateSelected.classList.add('hidden');
    this.el.btnAddToDesign.classList.toggle('hidden', !isDraft);
    if (isDraft) {
      this.el.btnAddToDesign.innerHTML = '<span class="ms">check_circle</span> Apply Host to Scene';
    }

    // Variants section -> Enclosure / Box Mode & Auto-Scaling Connection Mechanism
    this.el.variantsSection.classList.remove('hidden');
    this.el.variantsContainer.innerHTML = '';

    const addCheckbox = (labelText, checked, onChange) => {
      const row = document.createElement('label');
      row.className = 'param-row param-switch-row';
      const lbl = document.createElement('span');
      lbl.className = 'param-switch-label';
      lbl.textContent = labelText;
      const switchWrap = document.createElement('span');
      switchWrap.className = 'm3-switch';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = checked;
      chk.addEventListener('change', () => onChange(chk.checked));
      const track = document.createElement('span');
      track.className = 'm3-switch-track';
      track.innerHTML = '<span class="m3-switch-thumb"><span class="ms">check</span></span>';
      switchWrap.append(chk, track);
      row.append(lbl, switchWrap);
      this.el.variantsContainer.appendChild(row);
    };

    // Gamepad Case: Original-Size Retro Controller Shape & Bottom Contour selector
    if (h.shape === 'gamepad') {
      const gpRow = document.createElement('div');
      gpRow.className = 'param-row';
      const gpLbl = document.createElement('label');
      gpLbl.textContent = 'Controller';
      const gpSel = document.createElement('select');
      const gpOpts = [
        { value: 'snes', label: 'SNES (144×62 mm)', depth: 18 },
        { value: 'nes', label: 'NES (123×53 mm)', depth: 18 },
        { value: 'psx', label: 'PSX (155×95 mm)', depth: 22 },
        { value: 'n64', label: 'N64 (160×150 mm)', depth: 22 },
        { value: 'gameboy', label: 'Game Boy (90×148 mm)', depth: 24 },
      ];
      for (const opt of gpOpts) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        o.selected = (h.gamepadStyle || 'snes') === opt.value;
        gpSel.appendChild(o);
      }
      gpSel.addEventListener('change', () => {
        h.gamepadStyle = gpSel.value;
        const hit = gpOpts.find((o) => o.value === gpSel.value);
        if (hit) h.depth = hit.depth;
        this._renderHostConfigurator();
        onHostEdit();
      });
      gpRow.append(gpLbl, gpSel);
      this.el.variantsContainer.appendChild(gpRow);

      const botRow = document.createElement('div');
      botRow.className = 'param-row conn-toggle-row';
      const botLbl = document.createElement('label');
      botLbl.textContent = 'Bottom Shape';
      const botSeg = document.createElement('div');
      botSeg.className = 'segmented';
      botSeg.style.width = '100%';
      botSeg.style.display = 'grid';
      botSeg.style.gridTemplateColumns = '1fr 1fr';
      const activeBot = h.gamepadBottom || 'flat';
      for (const opt of [
        { value: 'flat', label: 'Flat' },
        { value: 'ergonomic', label: 'Ergonomic' },
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `seg-btn ${activeBot === opt.value ? 'active' : ''}`;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          if ((h.gamepadBottom || 'flat') === opt.value) return;
          h.gamepadBottom = opt.value;
          if (opt.value === 'ergonomic') h.gridfinityBase = false;
          this._renderHostConfigurator();
          onHostEdit();
        });
        botSeg.appendChild(b);
      }
      botRow.append(botLbl, botSeg);
      this.el.variantsContainer.appendChild(botRow);
    }

    addCheckbox('Enclosure / Box Mode', h.boxMode, (val) => {
      h.boxMode = val;
      this._renderHostConfigurator();
      onHostEdit();
    });

    if (h.boxMode) {
      addCheckbox('Show Matching Bottom Part', h.showBottomPlate, (val) => {
        h.showBottomPlate = val;
        onHostEdit();
      });

      // High Walls Placement Toggle (Top Shell vs Bottom Tub) for Square, Circle & Cube
      if (h.shape !== 'sphere') {
        const wallRow = document.createElement('div');
        wallRow.className = 'param-row conn-toggle-row';
        const wallLbl = document.createElement('label');
        wallLbl.textContent = 'High Walls On';
        const wallSeg = document.createElement('div');
        wallSeg.className = 'segmented';
        wallSeg.style.width = '100%';
        wallSeg.style.display = 'grid';
        wallSeg.style.gridTemplateColumns = '1fr 1fr';
        const activeWalls = h.wallsOn || 'bottom';
        for (const opt of [
          { value: 'bottom', label: 'Bottom Tub' },
          { value: 'top', label: 'Top Shell' },
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `seg-btn ${activeWalls === opt.value ? 'active' : ''}`;
          b.textContent = opt.label;
          b.addEventListener('click', () => {
            if ((h.wallsOn || 'bottom') === opt.value) return;
            h.wallsOn = opt.value;
            this._renderHostConfigurator();
            onHostEdit();
          });
          wallSeg.appendChild(b);
        }
        wallRow.append(wallLbl, wallSeg);
        this.el.variantsContainer.appendChild(wallRow);
      } else {
        const lipRow = document.createElement('div');
        lipRow.className = 'param-row conn-toggle-row';
        const lipLbl = document.createElement('label');
        lipLbl.textContent = 'Alignment Lip On';
        const lipSeg = document.createElement('div');
        lipSeg.className = 'segmented';
        lipSeg.style.width = '100%';
        lipSeg.style.display = 'grid';
        lipSeg.style.gridTemplateColumns = '1fr 1fr';
        const activeLip = h.sphereLipOn || 'bottom';
        for (const opt of [
          { value: 'bottom', label: 'Bottom Part' },
          { value: 'top', label: 'Top Dome' },
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `seg-btn ${activeLip === opt.value ? 'active' : ''}`;
          b.textContent = opt.label;
          b.addEventListener('click', () => {
            if ((h.sphereLipOn || 'bottom') === opt.value) return;
            h.sphereLipOn = opt.value;
            this._renderHostConfigurator();
            onHostEdit();
          });
          lipSeg.appendChild(b);
        }
        lipRow.append(lipLbl, lipSeg);
        this.el.variantsContainer.appendChild(lipRow);
      }

      // M3 Segmented Toggle: Magnets | Screws | Lip
      const connRow = document.createElement('div');
      connRow.className = 'param-row conn-toggle-row';
      const connLbl = document.createElement('label');
      connLbl.textContent = 'Closure';
      const seg = document.createElement('div');
      seg.className = 'segmented conn-segmented';
      const connOpts = [
        { value: 'magnets', label: 'Magnets', icon: 'adjust' },
        { value: 'screws', label: 'Screws', icon: 'build_circle' },
        { value: 'lip', label: 'Lip', icon: 'layers' },
      ];
      const activeConn = h.connectorType || 'magnets';
      for (const opt of connOpts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `seg-btn ${activeConn === opt.value ? 'active' : ''}`;
        b.innerHTML = `<span class="ms">${opt.icon}</span> ${opt.label}`;
        b.addEventListener('click', () => {
          if (h.connectorType === opt.value) return;
          h.connectorType = opt.value;
          this._renderHostConfigurator();
          onHostEdit();
        });
        seg.appendChild(b);
      }
      connRow.append(connLbl, seg);
      this.el.variantsContainer.appendChild(connRow);

      if (activeConn === 'magnets') {
        const magRow = document.createElement('div');
        magRow.className = 'param-row';
        const magLbl = document.createElement('label');
        magLbl.textContent = 'Magnet Size';
        const magSel = document.createElement('select');
        const magOpts = [
          { value: '3x2', label: '3×2 mm (Micro)' },
          { value: '4x2', label: '4×2 mm (Mini)' },
          { value: '5x2', label: '5×2 mm (Compact)' },
          { value: '6x2', label: '6×2 mm (Gridfinity Std)' },
          { value: '6x3', label: '6×3 mm (Enclosure Std)' },
          { value: '8x3', label: '8×3 mm (Heavy Duty)' },
          { value: '10x3', label: '10×3 mm (Large)' },
        ];
        for (const opt of magOpts) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          o.selected = (h.magnetPreset || '6x3') === opt.value;
          magSel.appendChild(o);
        }
        magSel.addEventListener('change', () => {
          h.magnetPreset = magSel.value;
          onHostEdit();
        });
        magRow.append(magLbl, magSel);
        this.el.variantsContainer.appendChild(magRow);

        addCheckbox('Embedded (Print-Over)', Boolean(h.magnetEmbed), (val) => {
          h.magnetEmbed = val;
          onHostEdit();
        });
      } else if (activeConn === 'screws') {
        const scrRow = document.createElement('div');
        scrRow.className = 'param-row';
        const scrLbl = document.createElement('label');
        scrLbl.textContent = 'Screw Size';
        const scrSel = document.createElement('select');
        const scrOpts = [
          { value: 'm2', label: 'M2 (Compact / Micro)' },
          { value: 'm2_5', label: 'M2.5 (PCB / Pi Std)' },
          { value: 'm3', label: 'M3 (Enclosure Std)' },
          { value: 'm4', label: 'M4 (Heavy Duty)' },
        ];
        for (const opt of scrOpts) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          o.selected = (h.screwPreset || 'm3') === opt.value;
          scrSel.appendChild(o);
        }
        const scrDefaults = {
          m2: { headDia: 4.2, headDepth: 2.0 },
          m2_5: { headDia: 5.0, headDepth: 2.4 },
          m3: { headDia: 6.0, headDepth: 2.8 },
          m4: { headDia: 7.6, headDepth: 3.6 },
        };
        scrSel.addEventListener('change', () => {
          h.screwPreset = scrSel.value;
          const d = scrDefaults[scrSel.value] || scrDefaults.m3;
          h.screwHeadDia = d.headDia;
          h.screwHeadDepth = d.headDepth;
          this._renderHostConfigurator();
          onHostEdit();
        });
        scrRow.append(scrLbl, scrSel);
        this.el.variantsContainer.appendChild(scrRow);

        // Outer Screw-Head Counterbore Bool toggle (dimensions live in Card 2: Dimensions & Fit)
        const cbOn = h.screwCounterbore ?? true;
        addCheckbox('Screw Head Counterbore', cbOn, (val) => {
          h.screwCounterbore = val;
          this._renderHostConfigurator();
          onHostEdit();
        });
      }
    }

    // Native Gridfinity Base on the Host underside (Square, Circle, Cube, cut-off Sphere Dome, or Flat Gamepad)
    const canGridfinity =
      (h.shape !== 'sphere' || (h.sphereHeightPct ?? 50) < 99.5) &&
      (h.shape !== 'gamepad' || (h.gamepadBottom || 'flat') === 'flat');
    if (canGridfinity) {
      addCheckbox('Gridfinity Base', Boolean(h.gridfinityBase), (val) => {
        h.gridfinityBase = val;
        this._renderHostConfigurator();
        onHostEdit();
      });

      if (h.gridfinityBase) {
        const gfRow = document.createElement('div');
        gfRow.className = 'param-row conn-toggle-row';
        const gfLbl = document.createElement('label');
        gfLbl.textContent = 'Gridfinity Holes';
        const gfSeg = document.createElement('div');
        gfSeg.className = 'segmented';
        gfSeg.style.width = '100%';
        gfSeg.style.display = 'grid';
        gfSeg.style.gridTemplateColumns = '1fr 1fr 1fr';
        const activeGfHoles = h.gridfinityHoles || 'magnets';
        for (const opt of [
          { value: 'magnets', label: '6×2 Mag' },
          { value: 'magnets_m3', label: 'Mag + M3' },
          { value: 'none', label: 'Solid' },
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `seg-btn ${activeGfHoles === opt.value ? 'active' : ''}`;
          b.textContent = opt.label;
          b.addEventListener('click', () => {
            if ((h.gridfinityHoles || 'magnets') === opt.value) return;
            h.gridfinityHoles = opt.value;
            this._renderHostConfigurator();
            onHostEdit();
          });
          gfSeg.appendChild(b);
        }
        gfRow.append(gfLbl, gfSeg);
        this.el.variantsContainer.appendChild(gfRow);

        addCheckbox('Partial Cells', h.gridfinityPartial ?? true, (val) => {
          h.gridfinityPartial = val;
          onHostEdit();
        });
      }
    }

    // Quick Action on active Host: "+ Add Magnet (Bool)" with matching Host magnet size
    if (!isDraft) {
      const addMagBtn = document.createElement('button');
      addMagBtn.type = 'button';
      addMagBtn.className = 'btn btn-tonal full-width';
      addMagBtn.style.marginTop = '4px';
      const activeMag = (h.magnetPreset || '6x3').replace('x', '×');
      addMagBtn.innerHTML = `<span class="ms">adjust</span> Add Magnet Cutout (${activeMag} mm Bool)`;
      addMagBtn.addEventListener('click', () => {
        state.draftHost = null;
        state.selectedInstanceId = null;
        resetConfigForComponent('magnet_pocket');
        state.config.variants.preset = h.magnetPreset || '6x3';
        state.config.variants.flushBool = true;
        state.placingMode = true;
        this.renderLibrary();
        this.renderConfigurator();
        this.renderPlacementBanner();
        emit('selection-changed', null);
        emit('config-changed');
        emit('placing-changed');
        this.showToast(`Click any Host surface to cut a ${activeMag} mm magnet pocket`);
      });
      this.el.variantsContainer.appendChild(addMagBtn);

      // Sphere-only unique action: Mirror all Top Dome elements symmetrically onto the Bottom Hemisphere
      if (h.shape === 'sphere') {
        const mirrorBtn = document.createElement('button');
        mirrorBtn.type = 'button';
        mirrorBtn.className = 'btn btn-tonal full-width';
        mirrorBtn.style.marginTop = '4px';
        mirrorBtn.title = 'Clone all Top Dome elements symmetrically across the equator onto the Bottom Hemisphere';
        mirrorBtn.innerHTML = `<span class="ms">flip</span> Mirror Top → Bottom`;
        mirrorBtn.addEventListener('click', () => {
          const pct = Math.max(25, Math.min(100, h.sphereHeightPct ?? 50));
          if (pct <= 50.5) {
            this.showToast('Set Bottom Cut below 50% (e.g. 0% Full Sphere or 25% 3/4 Orb) to mirror onto the bottom hemisphere');
            return;
          }
          const u = state.tokens.unitMm;
          const gap = state.tokens.gapMm;
          const margin = state.tokens.marginMm;
          const diaU = h.diameterU ?? 5;
          const radius = (diaU * u + Math.max(0, diaU - 1) * gap) / 2 + margin;
          const flatY = radius - (pct / 100) * (2 * radius);

          const topElems = state.instances.filter(
            (i) => (i.target || 'host') === 'host' && Array.isArray(i.position) && i.position[1] >= -0.5
          );
          if (topElems.length === 0) {
            this.showToast('No elements on the Top Dome to mirror yet');
            return;
          }

          // Remove previously mirrored clones so re-clicking stays clean without stacking duplicates
          state.instances = state.instances.filter((i) => !i.mirroredFrom);
          const existingBottom = state.instances.filter((i) => i.target === 'bottom');

          let added = 0;
          let skippedCut = 0;
          for (const inst of topElems) {
            const [px, py, pz] = inst.position;
            const [nx, ny, nz] = inst.normal || [0, 1, 0];
            const my = -py;
            // Skip elements whose mirrored point falls below the bottom flat cut
            if (my < flatY + 1.0) {
              skippedCut++;
              continue;
            }
            // Avoid stacking on top of an already-placed bottom element at the same spot
            const dup = existingBottom.some(
              (b) =>
                Array.isArray(b.position) &&
                Math.hypot(b.position[0] - px, b.position[1] - my, b.position[2] - pz) < 1.5
            );
            if (dup) continue;

            state.instances.push({
              ...structuredClone(inst),
              id: genInstanceId(),
              mirroredFrom: inst.id,
              target: 'bottom',
              position: [px, my, pz],
              normal: [nx, -ny, nz],
            });
            added++;
          }

          emit('scene-changed', { rebuildHost: true });
          if (added === 0 && skippedCut > 0) {
            this.showToast('All mirrored positions fall below the current Bottom Cut — lower Bottom Cut (%)');
          } else {
            const extra = skippedCut > 0 ? ` (${skippedCut} skipped below bottom cut)` : '';
            this.showToast(`Mirrored ${added} ${added === 1 ? 'element' : 'elements'} to Bottom Hemisphere${extra}`);
          }
        });
        this.el.variantsContainer.appendChild(mirrorBtn);
      }
    }

    // Parameters section -> Live Host Geometry M3 Sliders
    this.el.paramsSection.classList.remove('hidden');
    this.el.paramsContainer.innerHTML = '';
    const addNumber = (labelText, value, { min, max, step }, onChange) => {
      const row = this._createM3SliderRow(labelText, value, { min, max, step }, (v) => {
        onChange(v);
        onHostEdit();
      });
      this.el.paramsContainer.appendChild(row);
    };

    if (h.shape === 'square' || h.shape === 'cube') {
      addNumber('Columns (U)', h.cols, { min: 1, max: 24, step: 1 }, (v) => (h.cols = v));
      addNumber('Rows (U)', h.rows, { min: 1, max: 24, step: 1 }, (v) => (h.rows = v));
      if (h.shape === 'cube') {
        addNumber('Height (U)', h.heightU ?? 3, { min: 1, max: 24, step: 1 }, (v) => (h.heightU = v));
      }
    } else if (h.shape === 'gamepad') {
      if ((h.gamepadStyle || 'snes') === 'gameboy') {
        addNumber('Scale X (%)', h.gamepadScaleX ?? h.gamepadScale ?? 100, { min: 50, max: 160, step: 2 }, (v) => (h.gamepadScaleX = v));
        addNumber('Scale Y (%)', h.gamepadScaleY ?? h.gamepadScale ?? 100, { min: 50, max: 160, step: 2 }, (v) => (h.gamepadScaleY = v));
      } else {
        addNumber('Scale (%)', h.gamepadScale ?? 100, { min: 60, max: 130, step: 5 }, (v) => (h.gamepadScale = v));
      }
    } else {
      addNumber('Diameter (U)', h.diameterU ?? 5, { min: 1, max: 24, step: 1 }, (v) => (h.diameterU = v));
    }

    if (h.shape === 'square' || h.shape === 'circle' || h.shape === 'gamepad') {
      addNumber('Thickness (mm)', h.thickness, { min: 1.5, max: 30, step: 0.5 }, (v) => (h.thickness = v));
    }
    if (h.shape === 'square') {
      addNumber('Radius (mm)', h.cornerRadius ?? 3.5, { min: 0.5, max: 40, step: 0.5 }, (v) => (h.cornerRadius = v));
    }
    if (h.shape === 'sphere') {
      const cutPct = Math.round(100 - (h.sphereHeightPct ?? 50));
      addNumber(
        'Bottom Cut (%)',
        cutPct,
        { min: 0, max: 75, step: 5 },
        (v) => (h.sphereHeightPct = Math.max(25, Math.min(100, 100 - v)))
      );
    }
    if (h.boxMode) {
      if (h.shape === 'square' || h.shape === 'circle' || h.shape === 'gamepad') {
        addNumber('Depth (mm)', h.depth, { min: 6, max: 160, step: 1 }, (v) => (h.depth = v));
      }
      addNumber('Wall (mm)', h.wall, { min: 1.2, max: 12, step: 0.2 }, (v) => (h.wall = v));
      addNumber('Clearance (mm)', h.lidClearance ?? 0.45, { min: 0.1, max: 2.0, step: 0.05 }, (v) => (h.lidClearance = v));
      if ((h.connectorType || 'magnets') !== 'lip') {
        if (h.shape === 'circle' || h.shape === 'sphere') {
          addNumber('Boss Angle (°)', h.bossAngleDeg ?? 45, { min: 0, max: 90, step: 5 }, (v) => (h.bossAngleDeg = v));
          addNumber('Boss Inset (mm)', h.bossInsetMm ?? 0, { min: 0, max: 20, step: 0.5 }, (v) => (h.bossInsetMm = v));
        } else {
          addNumber('Boss Spread (mm)', h.bossShiftX ?? 0, { min: -30, max: 25, step: 1 }, (v) => (h.bossShiftX = v));
          addNumber('Boss Shift Y (mm)', h.bossShiftY ?? 0, { min: -20, max: 20, step: 1 }, (v) => (h.bossShiftY = v));
        }
      }
      if ((h.connectorType || 'magnets') === 'screws' && (h.screwCounterbore ?? true)) {
        const scrDefaults = {
          m2: { headDia: 4.2, headDepth: 2.0 },
          m2_5: { headDia: 5.0, headDepth: 2.4 },
          m3: { headDia: 6.0, headDepth: 2.8 },
          m4: { headDia: 7.6, headDepth: 3.6 },
        };
        const def = scrDefaults[h.screwPreset || 'm3'] || scrDefaults.m3;
        addNumber('Head Dia (mm)', h.screwHeadDia ?? def.headDia, { min: 2.5, max: 14, step: 0.2 }, (v) => (h.screwHeadDia = v));
        addNumber('Head Depth (mm)', h.screwHeadDepth ?? def.headDepth, { min: 0.6, max: 10, step: 0.2 }, (v) => (h.screwHeadDepth = v));
      }
    }

    this.renderColorSlotPicker();
    this.syncCodeView();
  }

  /**
   * Populate the Live Code View with the active component's or host's live code.
   * Skips overwriting if the user is actively typing inside the code editor (unless forced).
   */
  syncCodeView(force = false) {
    if (!this.el.codeEditor) return;
    if (!force && document.activeElement === this.el.codeEditor) return;

    this.el.codeError.classList.add('hidden');
    this.el.codeError.textContent = '';

    if (isHostComponentId(state.activeComponentId)) {
      const targetHost = state.draftHost || state.host;
      const hostCode = `// Live Host / Base Configuration (edit & press ⌘/Ctrl+Enter or Run)
const host = ${JSON.stringify(targetHost, null, 2)};
const tokens = ${JSON.stringify(
        {
          unitMm: state.tokens.unitMm,
          gapMm: state.tokens.gapMm,
          marginMm: state.tokens.marginMm,
        },
        null,
        2
      )};
return { host, tokens };`;
      this.el.codeEditor.value = hostCode;
      this.el.codeStatus.textContent = 'Live Host';
      this.el.codeStatus.className = 'code-status-pill';
      return;
    }

    const code = generateLiveComponentCode(state.activeComponentId, state.config, state.tokens);
    this.el.codeEditor.value = code;
    const isCustom = hasCustomBuilderOverride(state.activeComponentId);
    this.el.codeStatus.textContent = isCustom ? 'Custom' : 'Synced';
    this.el.codeStatus.className = `code-status-pill ${isCustom ? 'custom' : ''}`;
  }

  _runCodeEditor(silent = false) {
    const code = this.el.codeEditor.value;
    this.el.codeError.classList.add('hidden');
    this.el.codeError.textContent = '';

    try {
      if (isHostComponentId(state.activeComponentId)) {
        const res = new Function(code)();
        const targetHost = state.draftHost || state.host;
        if (res && res.host && typeof res.host === 'object') {
          Object.assign(targetHost, res.host);
        }
        if (res && res.tokens && typeof res.tokens === 'object') {
          Object.assign(state.tokens, res.tokens);
          if (this.el.tokenUnit) this.el.tokenUnit.value = state.tokens.unitMm;
          this.el.tokenGap.value = state.tokens.gapMm;
          this.el.tokenMargin.value = state.tokens.marginMm;
        }
        if (state.draftHost) {
          emit('config-changed');
        } else {
          this.syncHostToolbar();
          emit('host-changed');
        }
        this.el.codeStatus.textContent = 'Live';
        this.el.codeStatus.className = 'code-status-pill custom';
        if (!silent) this.showToast('Applied edited Host config');
        return;
      }

      // If the user also tweaked `const cfg = { ... };` at the top, sync those values back to state.config
      const cfgMatch = code.match(/const\s+cfg\s*=\s*(\{[\s\S]*?\n\});/);
      if (cfgMatch) {
        try {
          const parsedCfg = JSON.parse(cfgMatch[1]);
          if (parsedCfg.params) Object.assign(state.config.params, parsedCfg.params);
          if (parsedCfg.variants) Object.assign(state.config.variants, parsedCfg.variants);
          if (typeof parsedCfg.skirtDepth === 'number') state.config.skirtDepth = parsedCfg.skirtDepth;
          if (typeof parsedCfg.colorSlot === 'number') state.config.colorSlot = parsedCfg.colorSlot;
          if (typeof parsedCfg.capColorSlot === 'number') state.config.capColorSlot = parsedCfg.capColorSlot;
          if (typeof parsedCfg.rotation === 'number') state.config.rotation = parsedCfg.rotation;
          if (typeof parsedCfg.tilt === 'number') state.config.tilt = parsedCfg.tilt;
          if (typeof parsedCfg.zOffset === 'number') state.config.zOffset = parsedCfg.zOffset;
        } catch {
          // Non-JSON JS expressions in cfg are fine; builder still executes
        }
      }

      applyCustomComponentCode(state.activeComponentId, code);
      this.el.codeStatus.textContent = 'Custom';
      this.el.codeStatus.className = 'code-status-pill custom';
      emit('config-changed');
      emit('scene-changed', { rebuildHost: true });
      if (!silent) this.showToast('Updated component geometry from code');
    } catch (err) {
      this.el.codeStatus.textContent = 'Error';
      this.el.codeStatus.className = 'code-status-pill error';
      this.el.codeError.textContent = err.message || String(err);
      this.el.codeError.classList.remove('hidden');
    }
  }

  renderColorSlotPicker() {
    const isHost = isHostComponentId(state.activeComponentId);
    const def = isHost ? null : getComponentDef(state.activeComponentId);
    const targetHost = state.draftHost || state.host;
    const activeSlot = Number(isHost ? targetHost.colorSlot : state.config.colorSlot);

    this.el.configColorSlots.innerHTML = '';
    for (const f of state.filaments) {
      const dot = document.createElement('button');
      dot.className = `color-dot ${activeSlot === f.slot ? 'active' : ''}`;
      dot.style.background = f.color;
      dot.title = `Slot ${f.slot}: ${f.name}`;
      dot.addEventListener('click', () => {
        if (isHost) {
          targetHost.colorSlot = f.slot;
          this.renderColorSlotPicker();
          if (state.draftHost) emit('config-changed');
          else emit('host-changed');
        } else {
          state.config.colorSlot = f.slot;
          this.renderColorSlotPicker();
          emit('config-changed');
        }
      });
      this.el.configColorSlots.appendChild(dot);
    }

    // Cap / Knob / Diffuser Filament Color Picker (shown for cap-bearing components)
    const showCapColor = !isHost && Boolean(def?.hasCapColor) && state.config.mode !== 'bool';
    if (this.el.capColorRow) {
      this.el.capColorRow.classList.toggle('hidden', !showCapColor);
    }
    if (showCapColor && this.el.configCapColorSlots) {
      const activeCapSlot = Number(state.config.capColorSlot ?? def.defaultCapColorSlot ?? 2);
      this.el.configCapColorSlots.innerHTML = '';
      for (const f of state.filaments) {
        const dot = document.createElement('button');
        dot.className = `color-dot ${activeCapSlot === f.slot ? 'active' : ''}`;
        dot.style.background = f.color;
        dot.title = `Cap Slot ${f.slot}: ${f.name}`;
        dot.addEventListener('click', () => {
          state.config.capColorSlot = f.slot;
          this.renderColorSlotPicker();
          emit('config-changed');
        });
        this.el.configCapColorSlots.appendChild(dot);
      }
    }

    // Separate Cover / Header Bezel Filament Color Picker (e.g. Gamepad D-Pad Cover)
    const showCoverColor = !isHost && Boolean(def?.hasCoverColor) && state.config.mode !== 'bool';
    if (this.el.coverColorRow) {
      this.el.coverColorRow.classList.toggle('hidden', !showCoverColor);
    }
    if (showCoverColor && this.el.configCoverColorSlots) {
      const activeCoverSlot = Number(
        state.config.variants?.coverColorSlot ?? def.defaultCoverColorSlot ?? state.config.colorSlot ?? 1
      );
      this.el.configCoverColorSlots.innerHTML = '';
      for (const f of state.filaments) {
        const dot = document.createElement('button');
        dot.className = `color-dot ${activeCoverSlot === f.slot ? 'active' : ''}`;
        dot.style.background = f.color;
        dot.title = `Cover Slot ${f.slot}: ${f.name}`;
        dot.addEventListener('click', () => {
          state.config.variants.coverColorSlot = f.slot;
          this.renderColorSlotPicker();
          emit('config-changed');
        });
        this.el.configCoverColorSlots.appendChild(dot);
      }
    }
  }

  syncHostToolbar() {
    const h = state.host;
    const labels = {
      square: 'Square',
      circle: 'Circle',
      cube: 'Cube',
      sphere: 'Sphere',
    };
    const sizeText =
      h.shape === 'cube'
        ? `${h.cols}×${h.rows}×${h.heightU ?? 3}U`
        : h.shape === 'square'
        ? `${h.cols}×${h.rows}U`
        : `Ø${h.diameterU ?? 5}U`;
    const boxText = h.boxMode ? ' · Box' : '';
    const summary = `${labels[h.shape] || h.shape} · ${sizeText}${boxText}`;
    if (this.el.hostActiveLabel) {
      this.el.hostActiveLabel.textContent = summary;
    } else if (this.el.hostActiveBadge) {
      this.el.hostActiveBadge.textContent = summary;
    }
  }

  renderPlacementBanner() {
    const def = getComponentDef(state.activeComponentId);
    this.el.placementName.textContent = def ? def.name : 'Component';
    this.el.placementBanner.classList.toggle('hidden', !state.placingMode);
    if (isHostComponentId(state.activeComponentId) && state.draftHost) {
      this.el.btnAddToDesign.innerHTML = '<span class="ms">check_circle</span> Apply Host to Scene';
      return;
    }
    this.el.btnAddToDesign.innerHTML = state.placingMode
      ? '<span class="ms">add_location_alt</span> Click Surface to Place...'
      : '<span class="ms">add</span> Add to Design';
  }

  renderSceneOutliner() {
    const list = this.el.sceneList;
    list.innerHTML = '';
    const activeCount = state.instances.filter((i) => i.target !== 'unused').length;
    const unusedCount = state.instances.length - activeCount;
    const total = state.instances.length;
    this.el.sceneCount.textContent = String(activeCount);
    this.el.sceneStats.textContent =
      unusedCount > 0 ? `${activeCount} placed · ${unusedCount} unused` : `${activeCount} parts`;

    const h = state.host;
    const shapeLabel =
      { square: 'Square', circle: 'Circle', cube: 'Cube', sphere: 'Sphere' }[h.shape] || h.shape;
    const hostColor = getFilamentColor(h.colorSlot);
    const isInspectingHost = isHostComponentId(state.activeComponentId);

    const openHostConfig = () => {
      state.activeComponentId = `host_${h.shape}`;
      state.selectedInstanceId = null;
      state.placingMode = false;
      this.renderLibrary();
      this.renderConfigurator();
      this.renderPlacementBanner();
      emit('config-changed');
      emit('selection-changed', null);
    };

    const buildChildRow = (inst) => {
      const def = getComponentDef(inst.componentId);
      const catClass = def?.category ? `cat-${def.category}` : '';
      const iconName = COMP_ICONS[inst.componentId] || 'extension';
      const isUnused = inst.target === 'unused';
      const item = document.createElement('div');
      item.className = `scene-item ${catClass} ${inst.id === state.selectedInstanceId ? 'selected' : ''}`;
      item.draggable = true;
      item.title = 'Drag onto Top Shell, Bottom Part, or Not Used';

      item.addEventListener('dragstart', (e) => {
        state.draggingSceneInstanceId = inst.id;
        e.dataTransfer.setData('text/plain', inst.id);
        e.dataTransfer.effectAllowed = 'move';
        item.classList.add('is-dragging');
      });
      item.addEventListener('dragend', () => {
        state.draggingSceneInstanceId = null;
        item.classList.remove('is-dragging');
        list.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
        emit('placing-changed');
      });

      const grip = document.createElement('span');
      grip.className = 'ms scene-drag-grip';
      grip.textContent = 'drag_indicator';

      const avatar = document.createElement('span');
      avatar.className = 'scene-node-avatar';
      const dotColor = getFilamentColor(inst.config.colorSlot);
      avatar.innerHTML = `<span class="ms">${iconName}</span><span class="scene-node-dot" style="background:${dotColor}"></span>`;

      const info = document.createElement('div');
      info.className = 'scene-item-info';
      info.innerHTML = `
        <div class="scene-item-name">${def ? def.name : inst.componentId}</div>
        <div class="scene-item-pos">${isUnused ? 'Stored · drag to place' : `${inst.position[0].toFixed(1)}, ${inst.position[2].toFixed(1)} mm`}</div>
      `;

      const delBtn = document.createElement('button');
      delBtn.className = 'scene-item-del';
      delBtn.title = 'Delete element';
      delBtn.innerHTML = '<span class="ms">close</span>';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = state.instances.findIndex((i) => i.id === inst.id);
        if (idx !== -1) {
          state.instances.splice(idx, 1);
          if (state.selectedInstanceId === inst.id) {
            state.selectedInstanceId = null;
          }
          emit('scene-changed', { rebuildHost: true });
        }
      });

      item.append(grip, avatar, info, delBtn);
      item.addEventListener('click', () => {
        state.selectedInstanceId = inst.id;
        emit('selection-changed', inst.id);
      });
      return item;
    };

    const bindDropZone = (groupEl, dropTarget) => {
      groupEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        groupEl.classList.add('drop-target');
      });
      groupEl.addEventListener('dragleave', (e) => {
        if (!groupEl.contains(e.relatedTarget)) {
          groupEl.classList.remove('drop-target');
        }
      });
      groupEl.addEventListener('drop', (e) => {
        e.preventDefault();
        groupEl.classList.remove('drop-target');
        const instId = e.dataTransfer.getData('text/plain');
        if (instId) {
          emit('move-instance-target', { instId, target: dropTarget });
        }
      });
    };

    const buildHostSection = ({
      groupKey,
      dropTarget,
      title,
      subtitle,
      icon,
      visible,
      onToggleVisible,
      onClearAll = null,
      children,
      focusPart,
      isUnusedGroup = false,
    }) => {
      const group = document.createElement('div');
      const isEmptyUnused = isUnusedGroup && children.length === 0;
      group.className = `scene-host-group ${isUnusedGroup ? 'unused-group' : ''} ${isEmptyUnused ? 'is-empty-unused' : ''}`;
      bindDropZone(group, dropTarget);

      const isCollapsed = this._collapsedSceneGroups.has(groupKey);
      const isActiveRow = !isUnusedGroup && isInspectingHost && this._focusedHostPart === focusPart;
      const isSolo = children.length === 0 || isCollapsed;

      const row = document.createElement('div');
      row.className = `scene-host-row ${isUnusedGroup ? '' : 'cat-hosts'} ${isSolo ? 'is-solo' : ''} ${isActiveRow ? 'active-host' : ''} ${visible ? '' : 'dimmed'}`;
      row.title = isUnusedGroup
        ? 'Drop elements here to store them without deleting'
        : `Click to focus & configure ${title} (or drop parts here)`;

      const avatar = document.createElement('span');
      avatar.className = 'scene-node-avatar';
      avatar.innerHTML = isUnusedGroup
        ? `<span class="ms">${icon}</span>`
        : `<span class="ms">${icon}</span><span class="scene-node-dot" style="background:${hostColor}"></span>`;

      const info = document.createElement('div');
      info.className = 'scene-item-info';
      const countTxt = children.length > 0 ? ` · ${children.length}` : '';
      info.innerHTML = `
        <div class="scene-item-name">${title}</div>
        <div class="scene-item-pos">${subtitle}${countTxt}${visible ? '' : ' · Hidden'}</div>
      `;

      const trailing = document.createElement('div');
      trailing.className = 'scene-row-trailing';

      if (onToggleVisible) {
        const visBtn = document.createElement('button');
        visBtn.className = `scene-vis-btn ${visible ? '' : 'is-hidden'}`;
        visBtn.title = visible ? `Hide ${title}` : `Show ${title}`;
        visBtn.innerHTML = `<span class="ms">${visible ? 'visibility' : 'visibility_off'}</span>`;
        visBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          onToggleVisible();
        });
        trailing.appendChild(visBtn);
      }

      if (onClearAll && children.length > 0) {
        const clearBtn = document.createElement('button');
        clearBtn.className = 'scene-vis-btn scene-clear-btn';
        clearBtn.title = `Clear all ${children.length} unused parts`;
        clearBtn.innerHTML = '<span class="ms">delete_sweep</span>';
        clearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          onClearAll();
        });
        trailing.appendChild(clearBtn);
      }

      if (children.length > 0) {
        const chevBtn = document.createElement('button');
        chevBtn.className = 'scene-chevron-btn';
        chevBtn.title = isCollapsed ? 'Expand parts' : 'Collapse parts';
        chevBtn.innerHTML = `<span class="ms">${isCollapsed ? 'chevron_right' : 'expand_more'}</span>`;
        chevBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._collapsedSceneGroups.has(groupKey)) {
            this._collapsedSceneGroups.delete(groupKey);
          } else {
            this._collapsedSceneGroups.add(groupKey);
          }
          this.renderSceneOutliner();
        });
        trailing.appendChild(chevBtn);
      }

      row.append(avatar, info, trailing);

      if (!isUnusedGroup) {
        row.addEventListener('click', () => {
          this._focusedHostPart = focusPart;
          openHostConfig();
          emit('focus-host-part', focusPart);
        });
      }
      group.appendChild(row);

      if (children.length > 0) {
        const childWrap = document.createElement('div');
        childWrap.className = `scene-host-children ${isCollapsed ? 'collapsed' : ''}`;
        for (const inst of children) {
          childWrap.appendChild(buildChildRow(inst));
        }
        group.appendChild(childWrap);
      }

      return group;
    };

    // 1. Host Part: Top Shell / Upper Housing (or Flat Plate)
    const showTop = h.showTopShell !== false;
    const deckelTitle = h.boxMode ? `Top Shell` : `Host Plate`;
    const deckelSub =
      h.shape === 'cube'
        ? `${h.cols}×${h.rows}×${h.heightU ?? 3}U`
        : h.shape === 'square'
        ? `${h.cols}×${h.rows}U · ${h.boxMode ? `${h.depth}mm` : `${h.thickness}mm`}`
        : `Ø${h.diameterU ?? 5}U · ${h.boxMode ? `${h.depth}mm` : `${h.thickness}mm`}`;
    const deckelChildren = state.instances.filter((i) => (i.target || 'host') === 'host');

    list.appendChild(
      buildHostSection({
        groupKey: 'top',
        dropTarget: 'host',
        title: `${deckelTitle} · ${shapeLabel}`,
        subtitle: deckelSub,
        icon:
          h.shape === 'sphere'
            ? 'public'
            : h.shape === 'cube'
            ? 'deployed_code'
            : h.shape === 'gamepad'
            ? 'sports_esports'
            : 'crop_square',
        visible: showTop,
        onToggleVisible: () => {
          h.showTopShell = !showTop;
          emit('host-changed');
          this.renderSceneOutliner();
        },
        children: deckelChildren,
        focusPart: 'host',
      })
    );

    // 2. Host Part: Matching Bottom Part when Box Mode is active
    if (h.boxMode) {
      const screwLabel = { m2: 'M2', m2_5: 'M2.5', m3: 'M3', m4: 'M4' }[h.screwPreset || 'm3'] || 'M3';
      const connLabel =
        h.connectorType === 'screws'
          ? `${screwLabel} Screws`
          : h.connectorType === 'lip'
          ? 'Friction Lip'
          : `Magnets · ${(h.magnetPreset || '6x3').replace('x', '×')} mm`;
      const bottomChildren = state.instances.filter((i) => i.target === 'bottom');

      list.appendChild(
        buildHostSection({
          groupKey: 'bottom',
          dropTarget: 'bottom',
          title: `Bottom Part · ${shapeLabel}`,
          subtitle: connLabel,
          icon: 'layers',
          visible: h.showBottomPlate,
          onToggleVisible: () => {
            h.showBottomPlate = !h.showBottomPlate;
            this.syncHostToolbar();
            if (isInspectingHost) this._renderHostConfigurator();
            emit('host-changed');
            this.renderSceneOutliner();
          },
          children: bottomChildren,
          focusPart: 'bottom',
        })
      );
    }

    // 3. Staging Folder: Not Used (holds stashed or host-switched elements safely)
    const unusedChildren = state.instances.filter((i) => i.target === 'unused');
    list.appendChild(
      buildHostSection({
        groupKey: 'unused',
        dropTarget: 'unused',
        title: 'Not Used',
        subtitle: unusedChildren.length > 0 ? 'Drag onto host to reuse' : 'Empty container',
        icon: 'inventory_2',
        visible: true,
        onToggleVisible: null,
        onClearAll: () => {
          const count = unusedChildren.length;
          if (count === 0) return;
          const removedIds = new Set(unusedChildren.map((i) => i.id));
          state.instances = state.instances.filter((i) => i.target !== 'unused');
          if (state.selectedInstanceId && removedIds.has(state.selectedInstanceId)) {
            state.selectedInstanceId = null;
          }
          emit('scene-changed', { rebuildHost: false });
          this.showToast(`Cleared ${count} unused ${count === 1 ? 'part' : 'parts'}`);
        },
        children: unusedChildren,
        focusPart: null,
        isUnusedGroup: true,
      })
    );

    if (total === 0) {
      const hint = document.createElement('div');
      hint.className = 'scene-list-empty';
      hint.innerHTML =
        'No parts placed yet.<br/>Select a component and click <strong>+ Add to Design</strong>.';
      list.appendChild(hint);
    }

    this.el.selectedActions.classList.toggle('hidden', !state.selectedInstanceId);
    this.el.btnUpdateSelected.classList.toggle(
      'hidden',
      !state.selectedInstanceId || isInspectingHost
    );
  }

  _bindStaticControls() {
    // Design Tokens
    const bindToken = (input, key) => {
      if (!input) return;
      input.addEventListener('change', () => {
        const v = parseFloat(input.value);
        if (!Number.isNaN(v) && v >= 0) {
          const oldPitch = state.tokens.unitMm + Math.max(0, state.tokens.gapMm ?? 0);
          state.tokens[key] = v;
          const newPitch = state.tokens.unitMm + Math.max(0, state.tokens.gapMm ?? 0);
          // Proportionally re-space placed horizontal elements when Gap or 1U changes!
          if ((key === 'gapMm' || key === 'unitMm') && oldPitch > 0 && Math.abs(newPitch - oldPitch) > 1e-4) {
            const ratio = newPitch / oldPitch;
            for (const inst of state.instances) {
              if (inst.target === 'unused') continue;
              if (Math.abs(inst.normal?.[1] ?? 1) > 0.7) {
                inst.position[0] *= ratio;
                inst.position[2] *= ratio;
              }
            }
          }
          emit('tokens-changed');
        }
      });
    };
    bindToken(this.el.tokenUnit, 'unitMm');
    bindToken(this.el.tokenGap, 'gapMm');
    bindToken(this.el.tokenMargin, 'marginMm');

    // Snap selector (1, 1/2, 1/4, 1/8)
    this.el.snapSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tokens.snapFraction = parseFloat(btn.dataset.snap);
        this.el.snapSelector.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        emit('grid-changed');
      });
    });

    // Library search + M3 trailing clear button
    const clearLibSearchBtn = document.getElementById('btn-clear-library-search');
    const syncLibClearBtn = () => {
      if (clearLibSearchBtn) {
        clearLibSearchBtn.classList.toggle('hidden', !this.el.librarySearch.value);
      }
    };
    this.el.librarySearch.addEventListener('input', () => {
      syncLibClearBtn();
      this.renderLibrary();
    });
    if (clearLibSearchBtn) {
      clearLibSearchBtn.addEventListener('click', () => {
        this.el.librarySearch.value = '';
        syncLibClearBtn();
        this.renderLibrary();
        this.el.librarySearch.focus();
      });
    }

    // Placement params
    const bindCfg = (input, key) => {
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        if (!Number.isNaN(v)) {
          state.config[key] = v;
          emit('config-changed');
        }
      });
    };
    bindCfg(this.el.paramRotation, 'rotation');
    bindCfg(this.el.paramTilt, 'tilt');
    bindCfg(this.el.paramZoffset, 'zOffset');
    bindCfg(this.el.paramSkirt, 'skirtDepth');

    // Add to Design (for components) OR Apply Host to Scene (moves existing parts safely to Not Used!)
    this.el.btnAddToDesign.addEventListener('click', () => {
      if (isHostComponentId(state.activeComponentId) && state.draftHost) {
        let movedCount = 0;
        for (const inst of state.instances) {
          if (inst.target !== 'unused') {
            inst.target = 'unused';
            movedCount++;
          }
        }
        state.selectedInstanceId = null;
        Object.assign(state.host, state.draftHost);
        state.draftHost = null;
        state.placingMode = false;
        this._collapsedSceneGroups.delete('unused');
        this.renderLibrary();
        this.renderConfigurator();
        this.syncHostToolbar();
        this.renderPlacementBanner();
        this.renderSceneOutliner();
        emit('host-changed', { newHost: true });
        this.showToast(
          movedCount > 0
            ? `Applied ${state.host.shape.toUpperCase()} Host · ${movedCount} parts moved to Not Used`
            : `Applied ${state.host.shape.toUpperCase()} Host to scene`
        );
        return;
      }

      state.placingMode = !state.placingMode;
      this.renderPlacementBanner();
      emit('placing-changed');
    });

    this.el.btnCancelPlace.addEventListener('click', () => {
      state.placingMode = false;
      this.renderPlacementBanner();
      emit('placing-changed');
    });

    // Deselect currently edited instance (edits now sync live automatically!)
    this.el.btnUpdateSelected.addEventListener('click', () => {
      state.selectedInstanceId = null;
      emit('selection-changed', null);
    });

    // Design Mode vs Print Bed (Export View) switch
    this.el.viewModeSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.dataset.view;
        this.el.viewModeSelector.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const isExport = state.viewMode === 'export';
        document.querySelectorAll('.design-only').forEach((n) => n.classList.toggle('hidden', isExport));
        document.querySelectorAll('.export-only').forEach((n) => n.classList.toggle('hidden', !isExport));
        if (isExport) {
          state.placingMode = false;
          this.renderPlacementBanner();
        }
        emit('view-mode-changed');
      });
    });

    this.el.printFlipDeckel.addEventListener('change', () => {
      state.printOptions.flipDeckel = this.el.printFlipDeckel.checked;
      emit('print-options-changed');
    });

    this.el.printFlipBottom.addEventListener('change', () => {
      state.printOptions.flipBottom = this.el.printFlipBottom.checked;
      emit('print-options-changed');
    });

    // Clicking the Host summary pill opens the current Host's Detail Page
    if (this.el.hostActiveBadge) {
      this.el.hostActiveBadge.addEventListener('click', () => {
        state.draftHost = null;
        state.selectedInstanceId = null;
        state.activeComponentId = `host_${state.host.shape}`;
        state.placingMode = false;
        this.setDetailPanelOpen(true);
        this.renderLibrary();
        this.renderConfigurator();
        this.renderPlacementBanner();
        this.renderSceneOutliner();
        emit('selection-changed', null);
        emit('config-changed');
      });
    }

    if (this.el.renderModeSelector) {
      this.el.renderModeSelector.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextMode = btn.dataset.render || 'simple';
          if (state.renderMode === nextMode) return;
          state.renderMode = nextMode;
          this.el.renderModeSelector
            .querySelectorAll('.seg-btn')
            .forEach((b) => b.classList.toggle('active', b === btn));
          emit('render-mode-changed');
        });
      });
    }

    this.el.btnToggleGrid.addEventListener('click', () => {
      state.showGrid = !state.showGrid;
      this.el.btnToggleGrid.classList.toggle('active', state.showGrid);
      if (this.el.btnToggleGridMm) {
        this.el.btnToggleGridMm.classList.toggle('active', state.showGrid && state.showGridMm);
      }
      emit('grid-changed');
    });

    if (this.el.btnToggleGridMm) {
      this.el.btnToggleGridMm.addEventListener('click', () => {
        state.showGridMm = !state.showGridMm;
        this.el.btnToggleGridMm.classList.toggle('active', state.showGrid && state.showGridMm);
        emit('grid-changed');
      });
    }

    if (this.el.btnMeasureTool) {
      this.el.btnMeasureTool.addEventListener('click', () => {
        state.measureMode = !state.measureMode;
        if (state.measureMode && state.placingMode) {
          state.placingMode = false;
          this.renderPlacementBanner();
          emit('placing-changed');
        }
        this.el.btnMeasureTool.classList.toggle('active', state.measureMode);
        emit('measure-changed');
        if (state.measureMode) {
          this.showToast('Ruler Tool: Click 2 points (snaps to corners, edges & grid) · Esc to exit');
        }
      });
    }

    if (this.el.toggleHideCaps) {
      this.el.toggleHideCaps.addEventListener('change', () => {
        state.hideCaps = this.el.toggleHideCaps.checked;
        emit('caps-toggled');
      });
    }

    // Selected instance nudge/rotate/duplicate/delete
    this.el.selectedActions.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [axis, dirStr] = btn.dataset.nudge.split(',');
        const dir = parseFloat(dirStr);
        this._nudgeSelected(axis, dir);
      });
    });

    this.el.btnDuplicateSelected.addEventListener('click', () => {
      const inst = state.instances.find((i) => i.id === state.selectedInstanceId);
      if (!inst) return;
      const step = state.tokens.unitMm * state.tokens.snapFraction;
      const copy = {
        id: genInstanceId(),
        componentId: inst.componentId,
        target: inst.target || 'host',
        position: [inst.position[0] + step, inst.position[1], inst.position[2]],
        normal: [...inst.normal],
        config: structuredClone(inst.config),
      };
      state.instances.push(copy);
      state.selectedInstanceId = copy.id;
      emit('scene-changed', { rebuildHost: true });
    });

    this.el.btnDeleteSelected.addEventListener('click', () => this.deleteSelected());

    // M3 Detail Tab Bar (Configure | Live Code)
    if (this.el.detailTabs) {
      this.el.detailTabs.querySelectorAll('.m3-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
          this.activeDetailTab = tab.dataset.tab;
          this.el.detailTabs.querySelectorAll('.m3-tab').forEach((t) => t.classList.remove('active'));
          tab.classList.add('active');
          const showCode = this.activeDetailTab === 'code';
          this.el.configForm.classList.toggle('hidden', showCode);
          this.el.codeSection.classList.toggle('hidden', !showCode);
          if (showCode) this.syncCodeView(true);
        });
      });
    }

    // Live Editable Code View actions (auto-runs live 350ms after typing + instant Run / ⌘+Enter)
    let codeDebounce = null;
    this.el.codeEditor.addEventListener('input', () => {
      clearTimeout(codeDebounce);
      codeDebounce = setTimeout(() => this._runCodeEditor(true), 350);
    });
    this.el.btnCodeRun.addEventListener('click', () => {
      clearTimeout(codeDebounce);
      this._runCodeEditor(false);
    });
    this.el.btnCodeReset.addEventListener('click', () => {
      if (!isHostComponentId(state.activeComponentId)) {
        clearCustomBuilderOverride(state.activeComponentId);
        emit('config-changed');
        emit('scene-changed', { rebuildHost: true });
      }
      this.syncCodeView(true);
      this.showToast('Restored default builder code');
    });
    this.el.codeEditor.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        this._runCodeEditor();
      }
    });
  }

  _nudgeSelected(axis, dir) {
    const inst = state.instances.find((i) => i.id === state.selectedInstanceId);
    if (!inst) return;
    const step = state.tokens.unitMm * state.tokens.snapFraction;
    if (axis === 'x') inst.position[0] += dir * step;
    if (axis === 'y') inst.position[2] += dir * step;
    if (axis === 'rot') inst.config.rotation = (inst.config.rotation + dir) % 360;
    emit('scene-changed', { rebuildHost: true });
  }

  deleteSelected() {
    if (!state.selectedInstanceId) return;
    const idx = state.instances.findIndex((i) => i.id === state.selectedInstanceId);
    if (idx === -1) return;
    state.instances.splice(idx, 1);
    state.selectedInstanceId = null;
    emit('scene-changed', { rebuildHost: true });
  }

  setDetailPanelOpen(open) {
    if (!this.el.workbench) return;
    this.el.workbench.classList.toggle('detail-closed', !open);
    if (this.el.btnOpenDetail) {
      this.el.btnOpenDetail.classList.toggle('hidden', open);
    }
  }

  setSceneGraphOpen(open) {
    if (!this.el.workbench) return;
    this.el.workbench.classList.toggle('scene-closed', !open);
    if (this.el.btnOpenSceneGraph) {
      this.el.btnOpenSceneGraph.classList.toggle('hidden', open);
    }
  }

  _bindWorkbenchLayout() {
    if (this.el.btnCloseDetail) {
      this.el.btnCloseDetail.addEventListener('click', () => this.setDetailPanelOpen(false));
    }
    if (this.el.btnOpenDetail) {
      this.el.btnOpenDetail.addEventListener('click', () => this.setDetailPanelOpen(true));
    }
    if (this.el.btnCloseSceneGraph) {
      this.el.btnCloseSceneGraph.addEventListener('click', () => this.setSceneGraphOpen(false));
    }
    if (this.el.btnOpenSceneGraph) {
      this.el.btnOpenSceneGraph.addEventListener('click', () => this.setSceneGraphOpen(true));
    }

    const setupResizer = (handleEl, cssVar, minW, maxW, getWidthFromEvent) => {
      if (!handleEl || !this.el.workbench) return;
      handleEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        handleEl.classList.add('dragging');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const onMove = (ev) => {
          const w = Math.max(minW, Math.min(maxW, Math.round(getWidthFromEvent(ev))));
          this.el.workbench.style.setProperty(cssVar, `${w}px`);
        };
        const onUp = () => {
          handleEl.classList.remove('dragging');
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    };

    setupResizer(this.el.resizerLeft, '--left-w', 160, 640, (e) => e.clientX - 84);
    setupResizer(this.el.resizerCenter, '--center-w', 280, 560, (e) => {
      const leftW = parseFloat(getComputedStyle(this.el.workbench).getPropertyValue('--left-w')) || 258;
      return e.clientX - 84 - leftW - 8;
    });
    setupResizer(this.el.resizerRight, '--right-w', 200, 460, (e) => window.innerWidth - e.clientX - 10);
  }

  promptExportName(defaultName = 'casey-design', opts = {}) {
    return new Promise((resolve) => {
      const modal = document.getElementById('export-name-modal');
      const titleEl = document.getElementById('export-name-title');
      const descEl = modal?.querySelector('p');
      const suffixEl = modal?.querySelector('.m3-field-suffix');
      const input = document.getElementById('export-project-name');
      const okBtn = document.getElementById('export-name-ok');
      const cancelBtn = document.getElementById('export-name-cancel');
      if (!modal || !input || !okBtn || !cancelBtn) {
        resolve(defaultName);
        return;
      }

      if (titleEl) titleEl.textContent = opts.title || 'Export Parts .ZIP';
      if (descEl) {
        descEl.textContent =
          opts.desc || 'Enter a project name for your exported STL archive, or click OK to use the default.';
      }
      if (suffixEl) {
        suffixEl.textContent = opts.suffix !== undefined ? opts.suffix : '.zip';
        suffixEl.style.display = suffixEl.textContent ? '' : 'none';
      }
      okBtn.textContent = opts.okLabel || 'OK, Export';

      input.value = defaultName;
      modal.classList.remove('hidden');
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });

      const cleanup = (result) => {
        modal.classList.add('hidden');
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onBackdrop);
        input.removeEventListener('keydown', onKey);
        resolve(result);
      };
      const sanitize = (raw) => {
        const clean = String(raw || '')
          .trim()
          .replace(/\.zip$/i, '')
          .replace(/[^a-z0-9._\-\s]+/gi, '-')
          .replace(/^-+|-+$/g, '');
        return clean || defaultName;
      };
      const onOk = () => cleanup(sanitize(input.value));
      const onCancel = () => cleanup(null);
      const onBackdrop = (e) => {
        if (e.target === modal) cleanup(null);
      };
      const onKey = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onOk();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      };

      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
      input.addEventListener('keydown', onKey);
    });
  }

  renderMarkdown(md) {
    const esc = (s) =>
      String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (s) =>
      esc(s)
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');

    const lines = String(md || '').split(/\r?\n/);
    const out = [];
    let inCode = false;
    let codeBuf = [];
    let inList = false;
    let quoteBuf = [];

    const closeList = () => {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    };

    const flushQuote = () => {
      if (quoteBuf.length === 0) return;
      const first = quoteBuf[0];
      const alertMatch = first.match(/^\[!(CAUTION|WARNING|IMPORTANT|TIP|NOTE)\]$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase();
        const label = alertMatch[1].toUpperCase();
        const bodyHtml = quoteBuf
          .slice(1)
          .filter(Boolean)
          .map((l) => `<p>${inline(l)}</p>`)
          .join('');
        out.push(
          `<div class="md-alert md-alert-${kind}"><div class="md-alert-title"><span class="ms">warning</span>${label}</div>${bodyHtml}</div>`
        );
      } else {
        out.push(`<blockquote>${quoteBuf.map((l) => `<p>${inline(l)}</p>`).join('')}</blockquote>`);
      }
      quoteBuf = [];
    };

    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        closeList();
        flushQuote();
        if (inCode) {
          out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
          codeBuf = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) {
        codeBuf.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (trimmed.startsWith('>')) {
        closeList();
        quoteBuf.push(trimmed.replace(/^>\s?/, ''));
        continue;
      }
      flushQuote();
      if (!trimmed) {
        closeList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        closeList();
        out.push('<hr />');
        continue;
      }
      const hMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (hMatch) {
        closeList();
        const lvl = hMatch[1].length;
        out.push(`<h${lvl}>${inline(hMatch[2])}</h${lvl}>`);
        continue;
      }
      const liMatch = trimmed.match(/^[-*]\s+(.*)$/);
      if (liMatch) {
        if (!inList) {
          out.push('<ul>');
          inList = true;
        }
        out.push(`<li>${inline(liMatch[1])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${inline(trimmed)}</p>`);
    }
    closeList();
    flushQuote();
    return out.join('\n');
  }

  openWelcomeModal(readmeText, { version = 'v1.0', dontShowChecked = false, onClose = null } = {}) {
    const modal = document.getElementById('welcome-modal');
    const body = document.getElementById('welcome-md-body');
    const verPill = document.getElementById('welcome-ver-pill');
    const okBtn = document.getElementById('welcome-modal-ok');
    const closeBtn = document.getElementById('welcome-modal-close');
    const dontShow = document.getElementById('welcome-dont-show');
    if (!modal || !body) return;

    if (verPill) verPill.textContent = version;
    if (dontShow) dontShow.checked = Boolean(dontShowChecked);
    body.innerHTML = this.renderMarkdown(readmeText);
    body.scrollTop = 0;

    const finish = () => {
      modal.classList.add('hidden');
      okBtn?.removeEventListener('click', finish);
      closeBtn?.removeEventListener('click', finish);
      modal.removeEventListener('click', onBackdrop);
      if (typeof onClose === 'function') onClose(Boolean(dontShow?.checked));
    };
    const onBackdrop = (e) => {
      if (e.target === modal) finish();
    };

    okBtn?.addEventListener('click', finish);
    closeBtn?.addEventListener('click', finish);
    modal.addEventListener('click', onBackdrop);
    modal.classList.remove('hidden');
  }

  openSavedProjectsModal(projects, { onLoad, onRename, onDelete, onExportAll, onImportJson, onRenderAll }) {
    const modal = document.getElementById('projects-modal');
    const listEl = document.getElementById('saved-projects-list');
    const closeBtn = document.getElementById('projects-modal-close');
    const exportBtn = document.getElementById('btn-export-projects');
    const renderAllBtn = document.getElementById('btn-render-all-projects');
    const importBtn = document.getElementById('btn-import-projects');
    const importInput = document.getElementById('input-import-projects');
    if (!modal || !listEl || !closeBtn) return;

    const handleExport = () => {
      if (typeof onExportAll === 'function') onExportAll();
    };
    const handleRenderAll = () => {
      close();
      if (typeof onRenderAll === 'function') onRenderAll();
    };
    const handleImportClick = () => {
      if (importInput) {
        importInput.value = '';
        importInput.click();
      }
    };
    const handleImportFile = async (e) => {
      const file = e.target.files?.[0];
      if (!file || typeof onImportJson !== 'function') return;
      try {
        const text = await file.text();
        const updated = await onImportJson(text, file.name);
        if (updated) render(updated);
      } catch (err) {
        this.showToast(`Import failed: ${err.message || 'Invalid JSON'}`);
      }
    };

    const close = () => {
      modal.classList.add('hidden');
      closeBtn.removeEventListener('click', close);
      modal.removeEventListener('click', onBackdrop);
      exportBtn?.removeEventListener('click', handleExport);
      renderAllBtn?.removeEventListener('click', handleRenderAll);
      importBtn?.removeEventListener('click', handleImportClick);
      importInput?.removeEventListener('change', handleImportFile);
    };
    const onBackdrop = (e) => {
      if (e.target === modal) close();
    };

    const render = (items) => {
      listEl.innerHTML = '';
      if (exportBtn) exportBtn.disabled = !items || items.length === 0;
      if (renderAllBtn) renderAllBtn.disabled = !items || items.length === 0;
      if (!items || items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'saved-projects-empty';
        empty.textContent = 'No saved projects yet. Click Save in the top bar or Import .JSON below.';
        listEl.appendChild(empty);
        return;
      }

      for (const proj of items) {
        const row = document.createElement('div');
        row.className = 'saved-project-row';
        const h = proj.host || {};

        const thumb = document.createElement('div');
        thumb.className = 'saved-project-thumb';
        if (proj.thumbnail) {
          const img = document.createElement('img');
          img.src = proj.thumbnail;
          img.alt = `${proj.name} preview`;
          thumb.appendChild(img);
        } else {
          const shapeIcon =
            h.shape === 'sphere'
              ? 'public'
              : h.shape === 'cube'
              ? 'deployed_code'
              : h.shape === 'circle'
              ? 'circle'
              : 'crop_square';
          const dots = (Array.isArray(proj.filaments) ? proj.filaments : [])
            .slice(0, 4)
            .map((f) => `<span style="background:${f?.color || '#888'}"></span>`)
            .join('');
          thumb.classList.add('is-fallback');
          thumb.innerHTML = `<span class="ms">${shapeIcon}</span><div class="thumb-dots">${dots}</div>`;
        }

        const info = document.createElement('div');
        info.className = 'saved-project-info';
        const count = Array.isArray(proj.instances) ? proj.instances.length : 0;
        const when = proj.savedAt ? new Date(proj.savedAt).toLocaleString() : '';
        info.innerHTML = `
          <div class="saved-project-name">${proj.name}</div>
          <div class="saved-project-meta">${String(h.shape || 'square').toUpperCase()} · ${count} parts${when ? ` · ${when}` : ''}</div>
        `;
        const actions = document.createElement('div');
        actions.style.display = 'flex';
        actions.style.gap = '2px';

        if (typeof onRename === 'function') {
          const renBtn = document.createElement('button');
          renBtn.className = 'icon-btn';
          renBtn.title = 'Rename saved project';
          renBtn.innerHTML = '<span class="ms">edit</span>';
          renBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const updated = await onRename(proj.name);
            if (updated) render(updated);
          });
          actions.appendChild(renBtn);
        }

        const delBtn = document.createElement('button');
        delBtn.className = 'icon-btn danger';
        delBtn.title = 'Delete saved project';
        delBtn.innerHTML = '<span class="ms">delete</span>';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const updated = onDelete(proj.name);
          render(updated);
        });
        actions.appendChild(delBtn);

        row.append(thumb, info, actions);
        row.addEventListener('click', () => {
          onLoad(proj);
          close();
        });
        listEl.appendChild(row);
      }
    };

    render(projects);
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', onBackdrop);
    exportBtn?.addEventListener('click', handleExport);
    renderAllBtn?.addEventListener('click', handleRenderAll);
    importBtn?.addEventListener('click', handleImportClick);
    importInput?.addEventListener('change', handleImportFile);
    modal.classList.remove('hidden');
  }

  showExportProgress(title = 'Exporting Parts .ZIP') {
    const modal = document.getElementById('export-progress-modal');
    if (!modal) return;
    const card = modal.querySelector('.export-progress-card');
    const iconWrap = document.getElementById('export-progress-icon');
    const titleEl = document.getElementById('export-progress-title');
    if (card) card.classList.remove('is-done');
    if (iconWrap) {
      iconWrap.classList.remove('done');
      iconWrap.innerHTML = '<span class="ms">folder_zip</span>';
    }
    if (titleEl) titleEl.textContent = title;
    this.updateExportProgress({ percent: 0, label: 'Preparing build plate…', detail: '' });
    modal.classList.remove('hidden');
  }

  updateExportProgress({ percent = 0, label = '', detail = '' } = {}) {
    const modal = document.getElementById('export-progress-modal');
    if (!modal) return;
    const p = Math.max(0, Math.min(100, Math.round(percent)));
    const fill = document.getElementById('export-progress-fill');
    const pctEl = document.getElementById('export-progress-pct');
    const stepEl = document.getElementById('export-progress-step');
    const detailEl = document.getElementById('export-progress-detail');
    const barWrap = document.getElementById('export-progress-bar-wrap');
    const card = modal.querySelector('.export-progress-card');
    const iconWrap = document.getElementById('export-progress-icon');

    if (fill) fill.style.width = `${p}%`;
    if (pctEl) pctEl.textContent = `${p}%`;
    if (stepEl && label) stepEl.textContent = label;
    if (detailEl) detailEl.textContent = detail || 'Manifold watertight STL pipeline';
    if (barWrap) barWrap.setAttribute('aria-valuenow', String(p));

    if (p >= 100) {
      if (card) card.classList.add('is-done');
      if (iconWrap) {
        iconWrap.classList.add('done');
        iconWrap.innerHTML = '<span class="ms">check_circle</span>';
      }
    }
  }

  hideExportProgress() {
    const modal = document.getElementById('export-progress-modal');
    if (modal) modal.classList.add('hidden');
  }
}
