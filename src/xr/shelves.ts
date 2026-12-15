// The library room's shelves (geometry in room/shelfLayout.ts): floating
// white boards with a cyan light line, cover cards on them (one instanced
// mesh, all covers in one atlas texture), a thin frame behind each card that
// lights up on hover, the bay label, a title label and the preview clip
// (preview.ts) over the hovered card, and
// the "hero": the picked cover lifting off its shelf and floating in front
// of you while the console shows its details.
//
// The group's origin is at eye height (rig-local), so every height is
// relative to the eyes.
import * as THREE from "three";
import {
  BAYS,
  CARD_H,
  CARD_W,
  CELL_H,
  CELL_W,
  SHELF_R,
  allSlots,
  bay,
  centredShift,
  bayArc,
  capacity,
  cellRect,
  cellUv,
  coverCrop,
  onCircle,
  type BayId,
  type Slot,
} from "../room/shelfLayout.ts";
import { formatDuration, stars, type SceneSummary } from "../stash/scenes.ts";
import { CoverAtlas } from "./atlas.ts";
import { PreviewPlayer } from "./preview.ts";
import { CLINICAL, type RoomColors, type XRPalette } from "../theme/palette.ts";

const TINT_NORMAL = new THREE.Color(1, 1, 1);
const TINT_DIM = new THREE.Color(0.78, 0.8, 0.82);
const HERO_W = 0.72;
const HERO_YAW = (30 * Math.PI) / 180;
const HERO_DIST = 1.45;
const HERO_DY = 0.04;
const FLY_S = 0.45;

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function textTexture(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, tex };
}

const FONT = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

export interface CardHit {
  slot: Slot;
  scene: SceneSummary;
  distance: number;
  point: THREE.Vector3;
}

export class Shelves {
  readonly group = new THREE.Group();
  private readonly atlas: CoverAtlas;
  private readonly slots = allSlots();
  private readonly scenes: (SceneSummary | null)[] = this.slots.map(() => null);
  private readonly appearAt: number[] = this.slots.map(() => 0);
  private readonly cards: THREE.InstancedMesh;
  private readonly frames: THREE.InstancedMesh;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly labels = new Map<BayId, { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string }>();
  private readonly hover: { mesh: THREE.Mesh; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private hovered = -1;
  private hoveredId: string | null = null;
  readonly preview = new PreviewPlayer();
  private readonly inFront = new THREE.Matrix4().makeTranslation(0, 0, 0.003);
  private readonly hero: { mesh: THREE.Mesh; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private heroSlot = -1;
  private heroState: "none" | "out" | "back" = "none";
  private heroT = 0;
  private heroAbort: AbortController | null = null;
  private now = 0;
  private readonly behind = new THREE.Matrix4().makeTranslation(0, 0, -0.004);
  private readonly tmp = { m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), e: new THREE.Euler() };

  /** the session's room colors */
  private readonly colors: RoomColors;
  private readonly accent: THREE.Color;
  private readonly frame: THREE.Color;

  constructor(maxAnisotropy: number, palette: XRPalette = CLINICAL) {
    this.colors = palette.room;
    this.accent = new THREE.Color(palette.room.accent);
    this.frame = new THREE.Color(palette.room.frame);
    this.atlas = new CoverAtlas(maxAnisotropy, palette.room.emptyCover);
    this.atlas.onCell = (cell) => {
      if (this.heroSlot >= 0 && this.slots[this.heroSlot]!.cell === cell) this.drawHeroFromAtlas();
    };

    // --- boards and light lines -----------------------------------------
    const boardMat = new THREE.MeshLambertMaterial({ color: this.colors.board, side: THREE.DoubleSide });
    const lineMat = new THREE.MeshBasicMaterial({ color: this.accent, toneMapped: false, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    this.disposables.push(boardMat, lineMat);
    for (const b of BAYS) {
      const arc = bayArc(b.id);
      for (const dy of b.rows) {
        const y = dy - CARD_H / 2 - 0.014;
        // a curved slab: a flat ring on top, its front lip a cylinder band facing you
        const boardGeo = new THREE.CylinderGeometry(SHELF_R - 0.11, SHELF_R - 0.11, 0.022, 64, 1, true, arc.min + Math.PI, arc.max - arc.min);
        const top = new THREE.RingGeometry(SHELF_R - 0.11, SHELF_R + 0.07, 64, 1, arc.min + Math.PI / 2, arc.max - arc.min);
        const topMesh = new THREE.Mesh(top, boardMat);
        topMesh.rotation.x = -Math.PI / 2;
        topMesh.position.y = y;
        const sideMesh = new THREE.Mesh(boardGeo, boardMat);
        sideMesh.position.y = y - 0.011;
        // the glowing front edge, just under the board's lip
        const glow = new THREE.RingGeometry(SHELF_R - 0.118, SHELF_R - 0.104, 64, 1, arc.min + Math.PI / 2, arc.max - arc.min);
        const glowMesh = new THREE.Mesh(glow, lineMat);
        glowMesh.rotation.x = -Math.PI / 2;
        glowMesh.position.y = y - 0.024;
        this.group.add(topMesh, sideMesh, glowMesh);
        this.disposables.push(boardGeo, top, glow);
      }
    }

    // --- cards ------------------------------------------------------------
    const n = this.slots.length;
    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const cellAttr = new Float32Array(n * 2);
    this.slots.forEach((s, i) => {
      const uv = cellUv(s.cell);
      cellAttr[i * 2] = uv.u;
      cellAttr[i * 2 + 1] = uv.v;
    });
    cardGeo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cellAttr, 2));
    const uv0 = cellUv(0);
    const cardMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.atlas.texture }, uCellSize: { value: new THREE.Vector2(uv0.w, uv0.h) } },
      vertexShader: `
        attribute vec2 aCell;
        uniform vec2 uCellSize;
        varying vec2 vUv;
        varying vec3 vTint;
        void main() {
          vUv = aCell + uv * uCellSize;
          #ifdef USE_INSTANCING_COLOR
            vTint = instanceColor;
          #else
            vTint = vec3(1.0);
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv;
        varying vec3 vTint;
        void main() {
          vec4 c = texture2D(map, vUv);
          gl_FragColor = vec4(c.rgb * vTint, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.cards = new THREE.InstancedMesh(cardGeo, cardMat, n);
    this.cards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.cards.setColorAt(i, TINT_NORMAL);
    this.cards.frustumCulled = false;
    const frameGeo = new THREE.PlaneGeometry(CARD_W + 0.018, CARD_H + 0.018);
    const frameMat = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
    this.frames = new THREE.InstancedMesh(frameGeo, frameMat, n);
    this.frames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.frames.setColorAt(i, this.frame);
    this.frames.frustumCulled = false;
    // InstancedMesh computes its bounds once, on the first raycast; cards start
    // scaled to 0 (nothing loaded yet), so that would miss them for good. The
    // shelves' real extent instead:
    for (const m of [this.cards, this.frames]) {
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), SHELF_R + 1);
      m.boundingBox = new THREE.Box3(new THREE.Vector3(-SHELF_R - 1, -2, -SHELF_R - 1), new THREE.Vector3(SHELF_R + 1, 2, SHELF_R + 1));
    }
    this.group.add(this.frames, this.cards);
    this.disposables.push(cardGeo, cardMat, frameGeo, frameMat);

    // --- labels -------------------------------------------------------------
    const labelMat = (tex: THREE.Texture) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    for (const b of BAYS) {
      const { ctx, tex } = textTexture(1024, 96);
      const geo = new THREE.PlaneGeometry(1.3, 1.3 * (96 / 1024));
      const mat = labelMat(tex);
      const mesh = new THREE.Mesh(geo, mat);
      const arc = bayArc(b.id);
      // the library's label goes over its first columns, near the front, where you look first
      const yaw = arc.centre;
      const p = onCircle(yaw, SHELF_R - 0.02);
      mesh.position.set(p.x, Math.max(...b.rows) + CARD_H / 2 + 0.09, p.z);
      mesh.rotation.y = yaw;
      this.group.add(mesh);
      this.disposables.push(geo, mat, tex);
      this.labels.set(b.id, { ctx, tex, text: "" });
      this.setLabel(b.id, b.label);
    }

    const hv = textTexture(1024, 128);
    const hoverGeo = new THREE.PlaneGeometry(0.9, 0.9 * (128 / 1024));
    const hoverMat = new THREE.MeshBasicMaterial({ map: hv.tex, transparent: true, depthTest: false });
    this.hover = { mesh: new THREE.Mesh(hoverGeo, hoverMat), ctx: hv.ctx, tex: hv.tex };
    this.hover.mesh.visible = false;
    this.hover.mesh.renderOrder = 5;
    this.group.add(this.hover.mesh);
    this.disposables.push(hoverGeo, hoverMat, hv.tex);

    const hr = textTexture(1024, 576);
    const heroGeo = new THREE.PlaneGeometry(HERO_W, (HERO_W * 9) / 16);
    const heroMat = new THREE.MeshBasicMaterial({ map: hr.tex, toneMapped: false });
    const heroMesh = new THREE.Mesh(heroGeo, heroMat);
    const heroFrame = new THREE.Mesh(
      new THREE.PlaneGeometry(HERO_W + 0.024, (HERO_W * 9) / 16 + 0.024),
      new THREE.MeshBasicMaterial({ color: this.accent, toneMapped: false }),
    );
    heroFrame.position.z = -0.004;
    heroMesh.add(heroFrame);
    heroMesh.visible = false;
    this.hero = { mesh: heroMesh, ctx: hr.ctx, tex: hr.tex };
    this.group.add(heroMesh);
    this.preview.mesh.matrixAutoUpdate = false;
    this.group.add(this.preview.mesh);
    this.disposables.push(heroGeo, heroMat, hr.tex, heroFrame.geometry, heroFrame.material as THREE.Material);

    this.layoutAll(0);
  }

  private setLabel(id: BayId, text: string): void {
    const l = this.labels.get(id)!;
    if (l.text === text) return;
    l.text = text;
    const { ctx } = l;
    ctx.clearRect(0, 0, 1024, 96);
    ctx.font = `600 44px ${FONT}`;
    ctx.fillStyle = this.colors.label;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // letter-spaced caps, the clinical signage look
    const spaced = text.split("").join(" ");
    ctx.fillText(spaced, 512, 50);
    ctx.fillStyle = this.colors.accent;
    ctx.fillRect(512 - 40, 86, 80, 4);
    l.tex.needsUpdate = true;
  }

  /** what a bay shows; null = still loading (cards stay as they are) */
  setBay(id: BayId, scenes: SceneSummary[] | null, label?: string): void {
    if (label !== undefined) this.setLabel(id, label);
    if (!scenes) return;
    // a short list stands in the middle of the wall, not at its left end
    const b = bay(id);
    const shift = centredShift(b.cols, Math.min(scenes.length, capacity(id)));
    this.slots.forEach((s, i) => {
      if (s.bay !== id) return;
      const k = s.index - shift;
      const scene = k >= 0 ? scenes[k] ?? null : null;
      const prev = this.scenes[i];
      if (prev?.id === scene?.id && prev?.screenshot === scene?.screenshot) return;
      this.scenes[i] = scene;
      this.atlas.set(s.cell, scene?.screenshot ?? null);
      // a wave along the shelf as a new page arrives
      this.appearAt[i] = this.now + (s.index % b.cols) * 0.018 + Math.floor(s.index / b.cols) * 0.04;
    });
  }

  /** the nearest card under the ray */
  raycast(raycaster: THREE.Raycaster): CardHit | null {
    const hit = raycaster.intersectObject(this.cards, false)[0];
    if (!hit || hit.instanceId === undefined) return null;
    const i = hit.instanceId;
    const scene = this.scenes[i];
    if (!scene || i === this.heroSlot) return null;
    return { slot: this.slots[i]!, scene, distance: hit.distance, point: hit.point };
  }

  setHovered(hit: CardHit | null): void {
    const i = hit ? this.slots.indexOf(hit.slot) : -1;
    const id = hit?.scene.id ?? null;
    if (i === this.hovered && id === this.hoveredId) return;
    this.hovered = i;
    this.hoveredId = id;
    this.preview.target(i >= 0 && hit ? i : null, hit?.scene.preview ?? null);
    if (i < 0 || !hit) {
      this.hover.mesh.visible = false;
      return;
    }
    const s = hit.slot;
    const { ctx, tex } = this.hover;
    ctx.clearRect(0, 0, 1024, 128);
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = this.colors.tagBg;
    ctx.beginPath();
    ctx.roundRect?.(4, 4, 1016, 120, 24);
    if (!ctx.roundRect) ctx.rect(4, 4, 1016, 120);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.colors.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = this.colors.tagText;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `600 46px ${FONT}`;
    const meta = [formatDuration(hit.scene.durationSec), stars(hit.scene.rating100)].filter(Boolean).join("  ");
    ctx.font = `36px ${FONT}`;
    const metaW = meta ? ctx.measureText(meta).width + 30 : 0;
    ctx.font = `600 46px ${FONT}`;
    let title = hit.scene.title;
    while (title.length > 1 && ctx.measureText(title).width > 960 - metaW) title = title.slice(0, -2) + "…";
    ctx.fillText(title, 32, 66);
    if (meta) {
      ctx.font = `36px ${FONT}`;
      ctx.fillStyle = this.colors.tagMeta;
      ctx.textAlign = "right";
      ctx.fillText(meta, 992, 66);
    }
    tex.needsUpdate = true;
    const p = onCircle(s.yaw, SHELF_R - 0.25);
    this.hover.mesh.position.set(p.x, s.dy + CARD_H / 2 + 0.09, p.z);
    this.hover.mesh.rotation.set(0, s.yaw, 0);
    this.hover.mesh.visible = true;
  }

  /** the cover flies off the shelf to you */
  pick(slot: Slot, scene: SceneSummary): void {
    const i = this.slots.indexOf(slot);
    if (i < 0) return;
    this.heroSlot = i;
    this.preview.target(null, null);
    this.hovered = -1;
    this.hoveredId = null;
    this.hover.mesh.visible = false;
    this.heroState = "out";
    this.heroT = 0;
    this.drawHeroFromAtlas();
    this.loadHeroFull(scene.screenshot);
    this.hero.mesh.visible = true;
  }

  /** the picked cover goes back to its place */
  release(): void {
    if (this.heroSlot < 0 || this.heroState === "back") return;
    this.heroState = "back";
    this.heroT = Math.min(this.heroT, 1);
  }

  pickedSceneId(): string | null {
    return this.heroSlot >= 0 && this.heroState !== "back" ? this.scenes[this.heroSlot]?.id ?? null : null;
  }

  private drawHeroFromAtlas(): void {
    if (this.heroSlot < 0) return;
    const r = cellRect(this.slots[this.heroSlot]!.cell);
    this.hero.ctx.drawImage(this.atlas.canvas, r.x, r.y, CELL_W, CELL_H, 0, 0, 1024, 576);
    this.hero.tex.needsUpdate = true;
  }

  private loadHeroFull(url: string | null): void {
    this.heroAbort?.abort();
    if (!url) return;
    const ac = new AbortController();
    this.heroAbort = ac;
    const slot = this.heroSlot;
    fetch(url, { credentials: "same-origin", signal: ac.signal })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b) => createImageBitmap(b))
      .then((bmp) => {
        if (ac.signal.aborted || slot !== this.heroSlot) return bmp.close();
        const c = coverCrop(bmp.width, bmp.height);
        this.hero.ctx.drawImage(bmp, c.sx, c.sy, c.sw, c.sh, 0, 0, 1024, 576);
        this.hero.tex.needsUpdate = true;
        bmp.close();
      })
      .catch(() => {
        // the atlas copy stays
      });
  }

  /** card i's resting transform (rig-local, relative to eye height) */
  private rest(i: number, out: THREE.Matrix4, scale: number): void {
    const s = this.slots[i]!;
    const p = onCircle(s.yaw, SHELF_R);
    this.tmp.p.set(p.x, s.dy, p.z);
    this.tmp.q.setFromEuler(this.tmp.e.set(0, s.yaw, 0));
    this.tmp.s.setScalar(scale);
    out.compose(this.tmp.p, this.tmp.q, this.tmp.s);
  }

  private layoutAll(_dt: number): void {
    const m = this.tmp.m;
    for (let i = 0; i < this.slots.length; i++) {
      let scale = 0;
      if (this.scenes[i] && i !== this.heroSlot) {
        const t = Math.min(1, Math.max(0, (this.now - this.appearAt[i]!) / 0.22));
        scale = t <= 0 ? 0 : (0.6 + 0.4 * easeInOut(t)) * (i === this.hovered ? 1.07 : 1);
      }
      this.rest(i, m, scale);
      this.cards.setMatrixAt(i, m);
      if (this.preview.showing() === i) this.preview.mesh.matrix.multiplyMatrices(m, this.inFront);
      // the frame sits a few mm behind the card
      m.multiply(this.behind);
      this.frames.setMatrixAt(i, m);
      this.frames.setColorAt(i, i === this.hovered ? this.accent : this.frame);
      this.cards.setColorAt(i, this.heroSlot >= 0 && i !== this.heroSlot ? TINT_DIM : TINT_NORMAL);
    }
    this.cards.instanceMatrix.needsUpdate = true;
    this.frames.instanceMatrix.needsUpdate = true;
    if (this.cards.instanceColor) this.cards.instanceColor.needsUpdate = true;
    if (this.frames.instanceColor) this.frames.instanceColor.needsUpdate = true;
  }

  private updateHero(dt: number): void {
    if (this.heroSlot < 0) return;
    this.heroT = Math.min(1, this.heroT + dt / FLY_S);
    const k = easeInOut(this.heroState === "out" ? this.heroT : 1 - this.heroT);
    const s = this.slots[this.heroSlot]!;
    const from = onCircle(s.yaw, SHELF_R - 0.01);
    // the hero floats at the same spot and size whatever the shelves' scale (AR pulls them closer)
    const g = this.group.scale.x || 1;
    const to = onCircle(HERO_YAW, HERO_DIST / g);
    const mesh = this.hero.mesh;
    mesh.position.set(from.x + (to.x - from.x) * k, s.dy + (HERO_DY / g - s.dy) * k + Math.sin(k * Math.PI) * 0.12, from.z + (to.z - from.z) * k);
    // shortest turn between the two yaws
    const dYaw = Math.atan2(Math.sin(HERO_YAW - s.yaw), Math.cos(HERO_YAW - s.yaw));
    mesh.rotation.set(0, s.yaw + dYaw * k, 0);
    mesh.scale.setScalar((CARD_W + (HERO_W / g - CARD_W) * k) / HERO_W);
    if (this.heroState === "back" && this.heroT >= 1) {
      this.heroState = "none";
      this.heroSlot = -1;
      this.heroAbort?.abort();
      mesh.visible = false;
    }
  }

  /** per frame; t in seconds */
  update(t: number, dt: number): void {
    this.now = t;
    this.updateHero(dt);
    this.layoutAll(dt);
    this.atlas.tick(t * 1000);
  }

  dispose(): void {
    this.heroAbort?.abort();
    this.atlas.dispose();
    this.preview.dispose();
    for (const d of this.disposables) d.dispose();
    this.cards.dispose();
    this.frames.dispose();
  }
}
