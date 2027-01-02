/**
 * Casey Explore Mode — Procedural Multi-Design Generator
 * Generates a grid of genuinely unique, 8-neighbor-distinct Casey hardware
 * assemblies (Square, Circle, Sphere 4-cutoffs, Multi-face Cube, Gamepad)
 * that can be hovered and clicked directly in Studio view to start editing.
 */

import * as THREE from 'three';
import { applyBooleanSubtractions } from './csg-engine.js';
import {
  buildBottomPlateGeometry,
  buildHostGeometry,
  getHostDimensions,
  normalToQuaternion,
} from './host-engine.js';
import { buildComponentParts } from './component-factory.js';
import { genInstanceId, getFilamentColor, state } from './state.js';

export const EXPLORE_PALETTES = [
  ['#f4efe6', '#ff5722', '#202426', '#ffd166'], // Field
  ['#ecc726', '#d8e4d8', '#7c2e4d', '#2b3231'], // Casey Classic
  ['#e2e6e1', '#b41f5c', '#2e3438', '#566168'], // DMG Retro
  ['#ff7a59', '#fff4e6', '#1e4d5c', '#23292b'], // Coral & Teal
  ['#2f66f5', '#f7f9fc', '#ffcf33', '#1c2230'], // Bauhaus Cobalt
  ['#8ab17d', '#f4f1ea', '#e76f51', '#264653'], // Matcha & Clay
  ['#b8a1f7', '#fcfbf7', '#f7c948', '#2c2738'], // Lavender & Butter
  ['#2ec4b6', '#ffffff', '#ff4d6d', '#1d2428'], // Mint & Berry
  ['#25292b', '#c6f135', '#f0f4f1', '#ff6b35'], // Acid & Obsidian
  ['#f7b2ad', '#fff8f0', '#3d5a80', '#293241'], // Peach & Indigo
  ['#ffd166', '#118ab2', '#ef476f', '#073b4c'], // Retro CMYK
  ['#eae4dc', '#00a896', '#f25f5c', '#2c302e'], // Rams Teal
];

const FAMILIES = ['square', 'circle', 'gamepad', 'sphere', 'cube'];
const ICONS = [
  'play_arrow', 'pause', 'bolt', 'mic', 'volume_up', 'favorite', 'star',
  'music_note', 'settings', 'home', 'tune', 'skip_next', 'power_settings_new',
  'rocket_launch', 'headphones',
];
const FF_SHAPES = ['star', 'heart', 'hexagon', 'octagon', 'diamond', 'triangle', 'plus', 'circle', 'pill'];
const CAP_STYLES = ['dsa', 'cherry', 'dome', 'typewriter'];
const KNOB_STYLES = ['knurled', 'smooth'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;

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

export function createExploreDeviceSpec(family) {
  const pitch = state.tokens.unitMm + state.tokens.gapMm;

  if (family === 'gamepad') {
    const gpStyle = pick(['snes', 'nes', 'psx', 'gameboy', 'gameboy']);
    const gpBottom = pick(['flat', 'ergonomic']);
    const dpadStyle = pick(['cross', 'disc']);
    const ffShape = pick(['circle', 'pill', 'diamond', 'star', 'hexagon']);

    if (gpStyle === 'gameboy') {
      return {
        name: 'Game Boy DMG',
        host: { shape: 'gamepad', gamepadStyle: 'gameboy', gamepadBottom: gpBottom, depth: 24 },
        instances: [
          {
            componentId: 'tft_display', target: 'host', position: [0, 0, -34], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, variants: { model: 'st7735_18', showScreen: true }, params: { borderWidth: 2.0, bezelHeight: 0 } }),
          },
          {
            componentId: 'gamepad_dpad', target: 'host', position: [-23, 0, 22], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { dpadStyle: 'cross', armMarkings: 'arrows' }, params: { dpadSize: 22, armWidth: 7.5, capHeight: 3.5 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [15, 0, 26], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { btnShape: 'circle', capIconKind: 'text', capIconValue: 'B', capIconStyle: 'etch' }, params: { btnWidth: 11, btnDepth: 11, capHeight: 3.5 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [30, 0, 16], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { btnShape: 'circle', capIconKind: 'text', capIconValue: 'A', capIconStyle: 'etch' }, params: { btnWidth: 11, btnDepth: 11, capHeight: 3.5 } }),
          },
          ...[-9, 9].map((sx) => ({
            componentId: 'freeform_button', target: 'host', position: [sx, 0, 52], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 4, rotation: -25, variants: { btnShape: 'pill' }, params: { btnWidth: 11, btnDepth: 4.5, capHeight: 2.5 } }),
          })),
        ],
      };
    }

    if (gpStyle === 'snes') {
      return {
        name: 'SNES Gamepad',
        host: { shape: 'gamepad', gamepadStyle: 'snes', gamepadBottom: gpBottom, depth: 18 },
        instances: [
          {
            componentId: 'gamepad_dpad', target: 'host', position: [-41, 0, 0], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { dpadStyle, armMarkings: 'arrows' }, params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 } }),
          },
          {
            componentId: 'gamepad_dpad', target: 'host', position: [41, 0, 0], normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 1, capColorSlot: 2,
              variants: {
                dpadStyle: 'buttons_4', armMarkings: 'icons',
                armIcons: {
                  up: { kind: 'text', value: 'X', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
                  right: { kind: 'text', value: 'A', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
                  down: { kind: 'text', value: 'B', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
                  left: { kind: 'text', value: 'Y', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
                },
              },
              params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 },
            }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [-8, 0, 6], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 3, rotation: -22, variants: { btnShape: 'pill' }, params: { btnWidth: 11, btnDepth: 5.5, capHeight: 2.8 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [8, 0, 6], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 3, rotation: -22, variants: { btnShape: 'pill' }, params: { btnWidth: 11, btnDepth: 5.5, capHeight: 2.8 } }),
          },
          ...[-41, 41].map((sx) => ({
            componentId: 'shoulder_trigger', target: 'bottom', position: [sx, 8.6, -31], normal: [0, 0, -1],
            config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { triggerCount: pick(['1', '1', '2']), triggerStyle: 'curved' }, params: { triggerWidth: 24, triggerHeight: 5.5, triggerSpacing: 1.6, protrusion: 2.5, curveRadius: 31 } }),
          })),
        ],
      };
    }

    if (gpStyle === 'nes') {
      return {
        name: 'NES Retro Pad',
        host: { shape: 'gamepad', gamepadStyle: 'nes', gamepadBottom: gpBottom, depth: 18 },
        instances: [
          {
            componentId: 'gamepad_dpad', target: 'host', position: [-36, 0, 2], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { dpadStyle: 'cross', armMarkings: 'arrows' }, params: { dpadSize: 23, armWidth: 8, capHeight: 3.5 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [26, 0, 6], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: 'circle', capIconKind: 'text', capIconValue: 'B', capIconStyle: 'etch' }, params: { btnWidth: 12, btnDepth: 12, capHeight: 3.2 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [44, 0, 6], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: 'circle', capIconKind: 'text', capIconValue: 'A', capIconStyle: 'etch' }, params: { btnWidth: 12, btnDepth: 12, capHeight: 3.2 } }),
          },
          {
            componentId: 'freeform_button', target: 'host', position: [0, 0, 8], normal: [0, 1, 0],
            config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { btnShape: 'pill' }, params: { btnWidth: 12, btnDepth: 5.5, capHeight: 2.6 } }),
          },
        ],
      };
    }

    return {
      name: 'PSX Gamepad',
      host: { shape: 'gamepad', gamepadStyle: 'psx', gamepadBottom: gpBottom, depth: 22 },
      instances: [
        {
          componentId: 'gamepad_dpad', target: 'host', position: [-44, 0, -16], normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { dpadStyle, armMarkings: 'arrows' }, params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 } }),
        },
        {
          componentId: 'gamepad_dpad', target: 'host', position: [44, 0, -16], normal: [0, 1, 0],
          config: baseCfg({
            colorSlot: 1, capColorSlot: 2,
            variants: {
              dpadStyle: 'buttons_4', armMarkings: 'icons',
              armIcons: {
                up: { kind: 'material', value: 'change_history', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
                right: { kind: 'material', value: 'radio_button_unchecked', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
                down: { kind: 'material', value: 'close', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
                left: { kind: 'material', value: 'check_box_outline_blank', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
              },
            },
            params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 },
          }),
        },
        {
          componentId: 'freeform_button', target: 'host', position: [0, 0, -16], normal: [0, 1, 0],
          config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { btnShape: ffShape, capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 14, btnDepth: 14, capHeight: 3.0 } }),
        },
        ...[-44, 44].map((sx) => ({
          componentId: 'shoulder_trigger', target: 'bottom', position: [sx, 10.6, -44], normal: [0, 0, -1],
          config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { triggerCount: pick(['1', '2']), triggerStyle: 'curved' }, params: { triggerWidth: 22, triggerHeight: 5.5, triggerSpacing: 1.6, protrusion: 2.4, curveRadius: 28 } }),
        })),
      ],
    };
  }

  if (family === 'sphere') {
    const diaU = pick([4, 5, 5]);
    const domR = (diaU * state.tokens.unitMm + (diaU - 1) * state.tokens.gapMm) / 2 + state.tokens.marginMm;
    const cutKind = pick(['saucer', 'half', 'half', 'orb', 'full', 'full']);
    const sphereHeightPct =
      cutKind === 'saucer' ? pick([32, 35, 38]) : cutKind === 'half' ? 50 : cutKind === 'orb' ? pick([76, 80, 84]) : pick([95, 98, 100]);
    const crown = pick(['tft', 'knob', 'arcade', 'star', 'dpad', 'buttons_4', 'camera']);
    const ring1Count = cutKind === 'saucer' ? pick([4, 6]) : pick([5, 6, 8]);
    const insts = [];

    if (crown === 'tft') {
      insts.push({ componentId: 'tft_display', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, variants: { model: 'gc9a01_128', showScreen: true }, params: { bezelHeight: 0, borderWidth: 2.0 } }) });
    } else if (crown === 'knob') {
      insts.push({ componentId: 'rotary_encoder', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: pick(KNOB_STYLES), capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { knobDiameter: randInt(20, 26), knobHeight: randInt(13, 16) } }) });
    } else if (crown === 'arcade') {
      insts.push({ componentId: 'tactile_button', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { buttonSize: 'arcade_24', capShape: 'round' }, params: { capHeight: 5.5 } }) });
    } else if (crown === 'dpad') {
      insts.push({ componentId: 'gamepad_dpad', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { dpadStyle: pick(['cross', 'disc']), armMarkings: 'arrows' }, params: { dpadSize: 22, armWidth: 7.5, capHeight: 3.5 } }) });
    } else if (crown === 'buttons_4') {
      insts.push({
        componentId: 'gamepad_dpad', target: 'host', position: [0, domR, 0], normal: [0, 1, 0],
        config: baseCfg({
          colorSlot: 1, capColorSlot: 2,
          variants: {
            dpadStyle: 'buttons_4', armMarkings: 'icons',
            armIcons: {
              up: { kind: 'text', value: 'X', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
              right: { kind: 'text', value: 'A', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
              down: { kind: 'text', value: 'B', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
              left: { kind: 'text', value: 'Y', style: 'etch', colorSlot: 1, font: 'Space Grotesk' },
            },
          },
          params: { dpadSize: 22, armWidth: 7.5, capHeight: 3.5 },
        }),
      });
    } else if (crown === 'camera') {
      insts.push({ componentId: 'camera_module', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { lensRing: true }, params: { bezelHeight: 2.0 } }) });
    } else {
      insts.push({ componentId: 'freeform_button', target: 'host', position: [0, domR, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: pick(['star', 'heart', 'hexagon', 'diamond']), capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 18, btnDepth: 18, capHeight: 3.5 } }) });
    }

    const phi1 = cutKind === 'saucer' ? 0.46 : crown === 'tft' || crown === 'dpad' || crown === 'buttons_4' ? 0.72 : 0.60;
    const ringShape = pick(FF_SHAPES);
    for (let i = 0; i < ring1Count; i++) {
      const theta = (i / ring1Count) * Math.PI * 2;
      const nx = Math.sin(phi1) * Math.cos(theta);
      const ny = Math.cos(phi1);
      const nz = Math.sin(phi1) * Math.sin(theta);
      const modePick = i % 3;
      if (modePick === 1 && Math.random() < 0.45) {
        insts.push({
          componentId: 'freeform_button', target: 'host',
          position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
          config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { btnShape: ringShape, capIconKind: Math.random() < 0.4 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 11, btnDepth: 11, capHeight: 3.0 } }),
        });
      } else if (modePick === 2 && Math.random() < 0.5) {
        insts.push({
          componentId: 'led_bezel', target: 'host',
          position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
          config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { diffuser: 'dome' }, params: { ledDia: 5.2 } }),
        });
      } else {
        insts.push({
          componentId: 'tactile_button', target: 'host',
          position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
          config: baseCfg({ colorSlot: 1, capColorSlot: i % 2 === 0 ? 2 : 3, variants: { buttonSize: pick(['panel_12', 'tac_12x12', 'panel_16']), capShape: pick(['round', 'square']) }, params: { capHeight: 4.5 } }),
        });
      }
    }

    if (cutKind === 'orb' || cutKind === 'full') {
      const botCount = cutKind === 'full' ? pick([6, 8]) : pick([4, 6]);
      const phiBot = cutKind === 'full' ? pick([1.92, 2.08]) : 1.78;
      const botGameElem = cutKind === 'full' && Math.random() < 0.45;
      for (let i = 0; i < botCount; i++) {
        const theta = ((i + 0.5) / botCount) * Math.PI * 2;
        const nx = Math.sin(phiBot) * Math.cos(theta);
        const ny = Math.cos(phiBot);
        const nz = Math.sin(phiBot) * Math.sin(theta);
        if (botGameElem && i === 0) {
          insts.push({
            componentId: 'gamepad_dpad', target: 'bottom',
            position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
            config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { dpadStyle: pick(['cross', 'buttons_4']), armMarkings: 'arrows' }, params: { dpadSize: 20, armWidth: 7.0, capHeight: 3.2 } }),
          });
        } else if (i % 2 === 0) {
          insts.push({
            componentId: 'freeform_button', target: 'bottom',
            position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
            config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: pick(FF_SHAPES) }, params: { btnWidth: 11, btnDepth: 11, capHeight: 3.0 } }),
          });
        } else {
          insts.push({
            componentId: i % 3 === 0 ? 'led_bezel' : 'tactile_button', target: 'bottom',
            position: [nx * domR, ny * domR, nz * domR], normal: [nx, ny, nz],
            config: i % 3 === 0
              ? baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { diffuser: 'dome' }, params: { ledDia: 5.2 } })
              : baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { buttonSize: 'tac_12x12', capShape: 'round' }, params: { capHeight: 4.2 } }),
          });
        }
      }
    }

    const cutTitle = cutKind === 'saucer' ? 'Saucer Dome' : cutKind === 'orb' ? '3/4 Orb' : cutKind === 'full' ? 'Full Sphere' : 'Half Dome';
    return {
      name: `Ø${diaU}U ${cutTitle}`,
      host: { shape: 'sphere', diameterU: diaU, sphereHeightPct, depth: 20 },
      instances: insts,
    };
  }

  if (family === 'circle') {
    const diaU = pick([4, 5, 5]);
    const radius = (diaU * state.tokens.unitMm + (diaU - 1) * state.tokens.gapMm) / 2 + state.tokens.marginMm;
    const centerKind = pick(['knob', 'arcade', 'tft', 'dpad', 'freeform']);
    const ringN = diaU >= 5 ? pick([6, 8]) : 6;
    const ringR = Math.max(24, radius - 14);
    const capStyle = pick(CAP_STYLES);
    const insts = [];

    if (centerKind === 'knob') {
      insts.push({ componentId: 'rotary_encoder', target: 'host', position: [0, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: pick(KNOB_STYLES), capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { knobDiameter: randInt(22, 28), knobHeight: randInt(13, 17) } }) });
    } else if (centerKind === 'arcade') {
      insts.push({ componentId: 'tactile_button', target: 'host', position: [0, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { buttonSize: 'arcade_30', capShape: 'round' }, params: { capHeight: 5.5 } }) });
    } else if (centerKind === 'tft') {
      insts.push({ componentId: 'tft_display', target: 'host', position: [0, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, variants: { model: 'gc9a01_128', showScreen: true }, params: { bezelHeight: 0, borderWidth: 2.0 } }) });
    } else if (centerKind === 'dpad') {
      insts.push({ componentId: 'gamepad_dpad', target: 'host', position: [0, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { dpadStyle: pick(['cross', 'disc', 'buttons_4']), armMarkings: 'arrows' }, params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 } }) });
    } else {
      insts.push({ componentId: 'freeform_button', target: 'host', position: [0, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: pick(['star', 'heart', 'hexagon', 'diamond']), capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 20, btnDepth: 20, capHeight: 3.5 } }) });
    }

    const ringMode = pick(['mx', 'freeform', 'mixed', 'switches']);
    const ringFfShape = pick(FF_SHAPES);
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2;
      const pos = [Math.cos(a) * ringR, 0, Math.sin(a) * ringR];
      if (ringMode === 'mx' || (ringMode === 'mixed' && i % 2 === 0)) {
        insts.push({ componentId: 'mx_key', target: 'host', position: pos, normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: i % 2 === 0 ? 2 : 3, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: Math.random() < 0.5 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
      } else if (ringMode === 'switches' && i % 2 === 1) {
        insts.push({ componentId: 'switch_mount', target: 'host', position: pos, normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { switchType: pick(['toggle_6mm', 'slide_pcb']), showActuator: true }, params: { bezelHeight: 0 } }) });
      } else {
        insts.push({ componentId: 'freeform_button', target: 'host', position: pos, normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: i % 2 === 0 ? 3 : 2, variants: { btnShape: ringFfShape }, params: { btnWidth: 11, btnDepth: 11, capHeight: 3.0 } }) });
      }
    }
    return {
      name: `Ø${diaU}U Round Puck`,
      host: { shape: 'circle', diameterU: diaU, depth: randInt(15, 24) },
      instances: insts,
    };
  }

  if (family === 'cube') {
    const cols = 3;
    const rows = pick([2, 3]);
    const heightU = pick([2, 3]);
    const totalW = cols * state.tokens.unitMm + (cols - 1) * state.tokens.gapMm + state.tokens.marginMm * 2;
    const totalD = rows * state.tokens.unitMm + (rows - 1) * state.tokens.gapMm + state.tokens.marginMm * 2;
    const totalH = heightU * state.tokens.unitMm + (heightU - 1) * state.tokens.gapMm + state.tokens.marginMm * 2;
    const halfH = totalH / 2;
    const wallMidY = (2.4 + Math.max(7.4, totalH - 4.0)) / 2;
    const capStyle = pick(CAP_STYLES);
    const cubeTheme = pick(['mx_knob', 'freeform_grid', 'switches_keys']);
    const insts = [];
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const px = (c - (cols - 1) / 2) * pitch;
        const pz = (r - (rows - 1) / 2) * pitch;
        if (cubeTheme === 'mx_knob' && c === 1 && r === 0) {
          insts.push({ componentId: 'rotary_encoder', target: 'host', position: [px, halfH, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: pick(KNOB_STYLES) }, params: { knobDiameter: 16, knobHeight: 13 } }) });
        } else if (cubeTheme === 'freeform_grid') {
          insts.push({ componentId: 'freeform_button', target: 'host', position: [px, halfH, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: (c + r) % 2 === 0 ? 2 : 3, variants: { btnShape: pick(FF_SHAPES), capIconKind: Math.random() < 0.4 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 13, btnDepth: 13, capHeight: 3.2 } }) });
        } else if (cubeTheme === 'switches_keys' && r === 0) {
          insts.push({ componentId: 'switch_mount', target: 'host', position: [px, halfH, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { switchType: pick(['toggle_6mm', 'kcd1_rocker']), showActuator: true }, params: { bezelHeight: 0 } }) });
        } else {
          insts.push({ componentId: 'mx_key', target: 'host', position: [px, halfH, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: (c + r) % 2 === 0 ? 2 : 3, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: Math.random() < 0.5 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
        }
      }
    }
    const frontFace = pick(['oled', 'dpad', 'knob']);
    if (frontFace === 'oled') {
      insts.push({ componentId: 'oled_096', target: 'bottom', position: [0, wallMidY, totalD / 2], normal: [0, 0, 1], config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 0 } }) });
    } else if (frontFace === 'dpad') {
      insts.push({ componentId: 'gamepad_dpad', target: 'bottom', position: [0, wallMidY, totalD / 2], normal: [0, 0, 1], config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { dpadStyle: pick(['cross', 'disc']), armMarkings: 'arrows' }, params: { dpadSize: 22, armWidth: 7.5, capHeight: 3.5 } }) });
    } else {
      insts.push({ componentId: 'rotary_encoder', target: 'bottom', position: [0, wallMidY, totalD / 2], normal: [0, 0, 1], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: pick(KNOB_STYLES) }, params: { knobDiameter: 18, knobHeight: 12 } }) });
    }
    for (const sx of [-1, 1]) {
      insts.push({
        componentId: sx === 1 ? 'freeform_button' : 'led_bezel',
        target: 'bottom',
        position: [sx * (totalW / 2), wallMidY, 0],
        normal: [sx, 0, 0],
        config: sx === 1
          ? baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: pick(FF_SHAPES) }, params: { btnWidth: 13, btnDepth: 13, capHeight: 3.2 } })
          : baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { diffuser: 'dome' }, params: { ledDia: 5.2 } }),
      });
    }
    return {
      name: `${cols}×${rows}×${heightU}U Cube`,
      host: { shape: 'cube', cols, rows, heightU, depth: 20 },
      instances: insts,
    };
  }

  // Square Box: 7 distinct hardware archetypes
  const sqTheme = pick(['macropad', 'fader_deck', 'freeform_deck', 'slim_strip', 'tall_remote', 'chunky_synth', 'dpad_handheld']);
  const capStyle = pick(CAP_STYLES);
  const knobStyle = pick(KNOB_STYLES);

  if (sqTheme === 'slim_strip') {
    const cols = pick([5, 6]);
    const insts = [];
    for (let c = 0; c < cols; c++) {
      const px = (c - (cols - 1) / 2) * pitch;
      if (c === cols - 1) {
        insts.push({ componentId: 'rotary_encoder', target: 'host', position: [px, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: knobStyle }, params: { knobDiameter: 16, knobHeight: 13 } }) });
      } else {
        insts.push({ componentId: 'mx_key', target: 'host', position: [px, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: c % 2 === 0 ? 2 : 3, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
      }
    }
    return { name: `${cols}×1U Macro Strip`, host: { shape: 'square', cols, rows: 1, depth: randInt(14, 18), cornerRadius: randInt(8, 12) }, instances: insts };
  }

  if (sqTheme === 'tall_remote') {
    const rows = pick([4, 5]);
    const insts = [
      { componentId: 'oled_096', target: 'host', position: [0, 0, (-(rows - 1) / 2 + 0.25) * pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 0 } }) },
    ];
    for (let r = 1; r < rows; r++) {
      for (let c = 0; c < 2; c++) {
        const px = (c - 0.5) * pitch;
        const pz = (r - (rows - 1) / 2) * pitch;
        insts.push({
          componentId: r === 1 ? 'freeform_button' : 'mx_key', target: 'host', position: [px, 0, pz], normal: [0, 1, 0],
          config: r === 1
            ? baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { btnShape: pick(['circle', 'pill', 'hexagon']), capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { btnWidth: 13, btnDepth: 11, capHeight: 3.0 } })
            : baseCfg({ colorSlot: 1, capColorSlot: (c + r) % 2 === 0 ? 2 : 3, variants: { keycap: capStyle, hollowSkirt: true }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }),
        });
      }
    }
    return { name: `2×${rows}U Pocket Remote`, host: { shape: 'square', cols: 2, rows, depth: randInt(15, 20), cornerRadius: randInt(5, 9) }, instances: insts };
  }

  if (sqTheme === 'chunky_synth') {
    const cols = 4;
    const rows = 3;
    const insts = [
      { componentId: 'oled_096', target: 'host', position: [-pitch * 0.5, 0, -pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 0 } }) },
      { componentId: 'rotary_encoder', target: 'host', position: [pitch * 1.5, 0, -pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: knobStyle }, params: { knobDiameter: 18, knobHeight: 15 } }) },
    ];
    for (let c = 0; c < cols; c++) {
      const px = (c - 1.5) * pitch;
      insts.push({ componentId: 'rotary_encoder', target: 'host', position: [px, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: c % 2 === 0 ? 3 : 2, variants: { knob: knobStyle }, params: { knobDiameter: 15, knobHeight: 13 } }) });
      insts.push({ componentId: 'mx_key', target: 'host', position: [px, 0, pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
    }
    return { name: '4×3U Chunky Synth', host: { shape: 'square', cols, rows, depth: randInt(26, 32), cornerRadius: randInt(2, 5), gridfinityBase: Math.random() < 0.35 }, instances: insts };
  }

  if (sqTheme === 'fader_deck') {
    const cols = pick([4, 5]);
    const rows = 3;
    const faderCount = pick([2, 3]);
    const insts = [];
    for (let i = 0; i < faderCount; i++) {
      insts.push({ componentId: 'potentiometer', target: 'host', position: [(-(cols - 1) / 2 + i) * pitch, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: i % 2 === 0 ? 2 : 3, variants: { faderCap: 'concave' }, params: { travelMm: 45 } }) });
    }
    for (let c = faderCount; c < cols; c++) {
      const px = (-(cols - 1) / 2 + c) * pitch;
      insts.push({ componentId: 'rotary_encoder', target: 'host', position: [px, 0, -pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: knobStyle }, params: { knobDiameter: 16, knobHeight: 13 } }) });
      insts.push({ componentId: 'switch_mount', target: 'host', position: [px, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 3, variants: { switchType: pick(['toggle_6mm', 'slide_pcb']), showActuator: true }, params: { bezelHeight: 0 } }) });
      insts.push({ componentId: 'mx_key', target: 'host', position: [px, 0, pitch], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: 'material', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
    }
    return { name: `${cols}×3U Fader Mixer`, host: { shape: 'square', cols, rows, depth: randInt(17, 22), cornerRadius: randInt(2, 6) }, instances: insts };
  }

  if (sqTheme === 'freeform_deck') {
    const cols = pick([3, 4]);
    const rows = pick([2, 3]);
    const insts = [];
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const px = (c - (cols - 1) / 2) * pitch;
        const pz = (r - (rows - 1) / 2) * pitch;
        const s = pick(FF_SHAPES);
        insts.push({
          componentId: 'freeform_button', target: 'host', position: [px, 0, pz], normal: [0, 1, 0],
          config: baseCfg({
            colorSlot: 1, capColorSlot: (c + r) % 2 === 0 ? 2 : 3,
            variants: { btnShape: s, capIconKind: Math.random() < 0.55 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' },
            params: { btnWidth: s === 'pill' ? 15 : 13, btnDepth: s === 'pill' ? 9 : 13, capHeight: 3.2 },
          }),
        });
      }
    }
    return { name: `${cols}×${rows}U Freeform Pad`, host: { shape: 'square', cols, rows, depth: randInt(16, 20), cornerRadius: randInt(3, 7) }, instances: insts };
  }

  if (sqTheme === 'dpad_handheld') {
    const cols = 5;
    const rows = 3;
    const insts = [
      { componentId: 'gamepad_dpad', target: 'host', position: [-pitch * 1.4, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 4, variants: { dpadStyle: pick(['cross', 'disc']), armMarkings: 'arrows' }, params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 } }) },
      { componentId: 'oled_096', target: 'host', position: [0, 0, -pitch * 0.55], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, variants: { showScreen: true }, params: { bezelHeight: 0 } }) },
      { componentId: 'gamepad_dpad', target: 'host', position: [pitch * 1.4, 0, 0], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { dpadStyle: 'buttons_4', armMarkings: 'arrows' }, params: { dpadSize: 24, armWidth: 8, capHeight: 3.5 } }) },
    ];
    return { name: 'Pocket Console', host: { shape: 'square', cols, rows, depth: randInt(17, 21), cornerRadius: randInt(4, 8) }, instances: insts };
  }

  // Classic Macro Pad
  const cols = pick([3, 4, 5]);
  const rows = pick([2, 3]);
  const insts = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const px = (c - (cols - 1) / 2) * pitch;
      const pz = (r - (rows - 1) / 2) * pitch;
      if (r === 0 && c === cols - 1) {
        insts.push({ componentId: 'rotary_encoder', target: 'host', position: [px, 0, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: 2, variants: { knob: knobStyle }, params: { knobDiameter: 16, knobHeight: 13 } }) });
      } else {
        insts.push({ componentId: 'mx_key', target: 'host', position: [px, 0, pz], normal: [0, 1, 0], config: baseCfg({ colorSlot: 1, capColorSlot: (c + r) % 2 === 0 ? 2 : 3, variants: { keycap: capStyle, hollowSkirt: true, capIconKind: Math.random() < 0.5 ? 'material' : 'none', capIconValue: pick(ICONS), capIconStyle: 'etch' }, params: { keyWidthMm: 19.05, bezelHeight: 0 } }) });
      }
    }
  }
  return { name: `${cols}×${rows}U Macro Pad`, host: { shape: 'square', cols, rows, depth: randInt(16, 22), cornerRadius: randInt(2, 6) }, instances: insts };
}

/**
 * Generate a 4×4 (16-device) array of non-repeating, 8-neighbor-distinct
 * Casey project snapshots ready for SceneManager.enterStudioGallery().
 */
export function generateExploreProjects(rows = 4, cols = 4) {
  const placedFam = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const placedPal = Array.from({ length: rows }, () => new Array(cols).fill(-1));

  const pickExcluding = (count, forbidden) => {
    const candidates = [];
    for (let i = 0; i < count; i++) if (!forbidden.has(i)) candidates.push(i);
    return candidates.length > 0 ? pick(candidates) : randInt(0, count - 1);
  };

  const projects = [];
  const defaultHost = {
    shape: 'square',
    cols: 4,
    rows: 3,
    heightU: 3,
    diameterU: 5,
    thickness: 4.0,
    cornerRadius: 4.0,
    boxMode: true,
    wallsOn: 'bottom',
    depth: 18,
    wall: 2.4,
    lidClearance: 0.45,
    connectorType: 'magnets',
    magnetPreset: '6x3',
    magnetEmbed: false,
    screwPreset: 'm3',
    bossShiftX: 0,
    bossShiftY: 0,
    bossAngleDeg: 45,
    bossInsetMm: 0,
    sphereHeightPct: 50,
    sphereLipOn: 'bottom',
    gamepadStyle: 'snes',
    gamepadBottom: 'flat',
    gamepadScale: 100,
    gridfinityBase: false,
    showTopShell: true,
    showBottomPlate: true,
    colorSlot: 1,
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const badFams = new Set();
      const badPals = new Set();
      for (const [dr, dc] of [[0, -1], [-1, 0], [-1, -1], [-1, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nc >= 0 && nc < cols) {
          if (placedFam[nr][nc] >= 0) badFams.add(placedFam[nr][nc]);
          if (placedPal[nr][nc] >= 0) badPals.add(placedPal[nr][nc]);
        }
      }
      const famIdx = pickExcluding(FAMILIES.length, badFams);
      const palIdx = pickExcluding(EXPLORE_PALETTES.length, badPals);
      placedFam[r][c] = famIdx;
      placedPal[r][c] = palIdx;

      const basePal = EXPLORE_PALETTES[palIdx];
      const pal = Math.random() < 0.5 ? basePal : [basePal[1], basePal[0], basePal[2], basePal[3]];
      const spec = createExploreDeviceSpec(FAMILIES[famIdx]);
      const slotNames = ['Slot 1', 'Slot 2', 'Slot 3', 'Slot 4'];
      const mergedHost = { ...defaultHost, ...spec.host };
      const allInstances = [...spec.instances];

      // Equip every Explore device with realistic interior electronics (USB port + MCU Tray + optional Battery Bay)
      if (mergedHost.boxMode) {
        const dims = getHostDimensions(mergedHost, state.tokens);
        const wall = mergedHost.wall ?? 2.4;
        const tubH = Math.max(8.4, (mergedHost.depth ?? 18) - (mergedHost.thickness ?? 4));
        const wallMidY = (2.4 + tubH) / 2;
        const maxBatH = Math.max(4, Math.min(8, tubH - 4.5));

        const addUsbPort = (rearZ, std = pick(['usb_c', 'usb_c', 'micro'])) => {
          allInstances.push({
            componentId: 'usb_port',
            target: 'bottom',
            position: [0, wallMidY, rearZ],
            normal: [0, 0, -1],
            config: baseCfg({
              colorSlot: 3,
              skirtDepth: 2.4,
              variants: { standard: std, cableBootClearance: true },
              params: { borderWidth: 1.8, bezelHeight: 0, cutDepth: 12 },
            }),
          });
        };

        const addMcuTray = (pos, board, alignWithWall = true) => {
          allInstances.push({
            componentId: 'mcu_mount',
            target: 'bottom',
            position: pos,
            normal: [0, 1, 0],
            config: baseCfg({
              rotation: alignWithWall ? 180 : 0,
              colorSlot: 4,
              skirtDepth: 1.5,
              variants: { board, alignWithWall, autoUsbCutout: false },
              params: { standoffHeight: 2.5 },
            }),
          });
        };

        let batPos = null;
        let batW = 30;
        let batL = 18;
        let holeWall = 'back';

        if (mergedHost.shape === 'sphere') {
          addMcuTray([0, 2.4, 0], pick(['xiao', 'esp32_c3_mini']), false);
        } else if (mergedHost.shape === 'gamepad') {
          const gp = mergedHost.gamepadStyle || 'snes';
          const gpUsbZ = { snes: -26, nes: -26.5, psx: -37, n64: -74, gameboy: -74 }[gp] ?? -26;
          const gpMcuZ = { snes: -12, nes: -13, psx: -23, n64: -56, gameboy: -56 }[gp] ?? -12;
          addUsbPort(gpUsbZ, 'usb_c');
          addMcuTray([0, 2.4, gpMcuZ], gp === 'gameboy' ? pick(['xiao', 'pro_micro']) : 'xiao', true);
          if (Math.random() < 0.65) {
            if (gp === 'snes' || gp === 'nes') {
              batPos = [0, 2.4, gp === 'snes' ? 10 : 9];
              batW = 32;
              batL = 16;
            } else if (gp === 'psx') {
              batPos = [0, 2.4, -2];
              batW = 36;
              batL = 18;
            } else if (gp === 'gameboy') {
              batPos = [0, 2.4, 16];
              batW = 38;
              batL = 30;
            } else {
              batPos = [0, 2.4, 10];
              batW = 22;
              batL = 34;
            }
          }
        } else if (mergedHost.shape === 'circle') {
          addUsbPort(-dims.radius);
          addMcuTray([0, 2.4, -(dims.radius - wall - 13.5)], pick(['xiao', 'esp32_c3_mini']), true);
          if (dims.radius >= 38 && Math.random() < 0.65) {
            batPos = [0, 2.4, Math.min(18, dims.radius * 0.28)];
            batW = 28;
            batL = 18;
          }
        } else if (mergedHost.shape === 'square' || mergedHost.shape === 'cube') {
          const innerW = dims.width - wall * 2;
          const innerD = dims.depth - wall * 2;
          const maxInnerZ = dims.depth / 2 - wall;
          const boardPool =
            innerD >= 56
              ? ['pro_micro', 'xiao', 'esp32_c3_mini', 'pico', 'esp32']
              : innerD >= 40
              ? ['pro_micro', 'xiao', 'esp32_c3_mini']
              : ['xiao', 'esp32_c3_mini'];
          const boardId = pick(boardPool);
          const trayHalfL =
            { pro_micro: 18.9, xiao: 12.7, esp32_c3_mini: 13.45, pico: 27.7, esp32: 27.9 }[boardId] || 13.5;

          addUsbPort(-dims.depth / 2);
          addMcuTray([0, 2.4, -(maxInnerZ - trayHalfL)], boardId, true);

          const freeFrontZ = innerD - trayHalfL * 2 - 6;
          if (Math.random() < 0.65) {
            if (innerW >= 78 && innerD >= 34) {
              batW = Math.min(26, Math.max(18, Math.floor((innerW - 36) / 2 - 6)));
              batL = Math.min(38, Math.max(20, Math.floor(innerD - 14)));
              batPos = [dims.width / 2 - wall - (batW + 4.6) / 2 - 2.0, 2.4, 0];
              holeWall = 'left';
            } else if (freeFrontZ >= 20) {
              batW = Math.min(40, Math.max(20, Math.floor(innerW - 14)));
              batL = Math.min(24, Math.max(14, Math.floor(freeFrontZ - 5)));
              batPos = [0, 2.4, maxInnerZ - (batL + 4.6) / 2 - 1.5];
              holeWall = 'back';
            }
          }
        }

        if (batPos) {
          allInstances.push({
            componentId: 'battery_compartment',
            target: 'bottom',
            position: batPos,
            normal: [0, 1, 0],
            config: baseCfg({
              colorSlot: 4,
              skirtDepth: 1.5,
              variants: {
                holeFront: holeWall === 'front',
                holeBack: holeWall === 'back',
                holeLeft: holeWall === 'left',
                holeRight: holeWall === 'right',
                holeStyle: pick(['slot', 'slot', 'hole']),
                previewBattery: true,
              },
              params: {
                batteryWidth: batW,
                batteryLength: batL,
                batteryHeight: maxBatH,
                clearance: 0.6,
                wallThickness: 2.0,
                holeWidth: 6.0,
                holeHeight: Math.min(5.0, maxBatH - 1.5),
                holeElevation: 50,
                holeFrontPos: 0,
                holeBackPos: 0,
                holeLeftPos: 0,
                holeRightPos: 0,
              },
            }),
          });
        }
      }

      projects.push({
        name: spec.name,
        host: mergedHost,
        tokens: structuredClone(state.tokens),
        filaments: [0, 1, 2, 3].map((i) => ({ slot: i + 1, name: slotNames[i], color: pal[i] || pal[0] })),
        instances: allInstances.map((inst) => ({
          ...inst,
          id: genInstanceId(),
          name: state.manifest?.components?.find((comp) => comp.id === inst.componentId)?.name || inst.componentId,
        })),
      });
    }
  }
  return projects;
}
