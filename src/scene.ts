import type { LashLine } from './ripper/lashLine';
import * as THREE from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { Layer, LayerStack } from './layers';
import { buildDefaultHead, EYE_RADIUS, type DefaultHead } from './defaultHead';

/** Render layer for on-screen helpers (previews, highlights): shown live, left out of snapshots. */
export const HELPER_LAYER = 1;

/** Head lighting. brightness 1 = paint facing you shows as its own colour. */
export interface Lighting {
  brightness: number;
  /** 0 = flat, even light; 1 = all from the lamp, so the sides fall dark. */
  shadows: number;
  /** 0 = white light; 1 = strongly golden. */
  warmth: number;
}

/**
 * Renderer, camera, controls and the paintable head.
 *
 * Controls: RIGHT turns, MIDDLE moves, the wheel zooms towards the pointer.
 * LEFT paints on the head and moves the view elsewhere (see `drag`).
 */
export class HeadScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly material: THREE.Material;
  /** Wrapper that centres/scales whatever model is loaded. Raycast against this. */
  readonly head = new THREE.Group();

  private readonly container: HTMLElement;
  private readonly stack: LayerStack;

  constructor(container: HTMLElement, material: THREE.Material, stack: LayerStack) {
    this.container = container;
    this.material = material;
    this.stack = stack;
    // alpha: the CSS backdrop (soft cool grey) shows through behind the head.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 3x phones: same look, half the work
    container.appendChild(this.renderer.domElement);
    stack.uploadArea = (l, r) => this.uploadArea(l, r);

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    this.camera.position.set(0, 0.1, 4.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.2; // keep up with the hand when moving the view
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.12;
    this.controls.maxDistance = 12;
    this.controls.addEventListener('start', () => (this.flight = null)); // your hand beats a camera shortcut
    // Before the controls see a press or a wheel turn: pivot on what's in front of you.
    container.addEventListener('pointerdown', () => this.repivot(), true);
    container.addEventListener('wheel', () => this.repivot(), { capture: true, passive: true });
    this.camera.layers.enable(HELPER_LAYER);

    this.scene.add(this.fill);
    const key = this.key;
    key.position.set(1, 1.5, 3);
    this.camera.add(key); // light follows the camera so the painted side is always lit
    this.scene.add(this.camera);

    this.scene.add(this.head);
    this.setPlaceholder();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /** Update just one rectangle of a layer's texture on the GPU. */
  private uploadArea(l: Layer, r: { x: number; y: number; w: number; h: number }): boolean {
    const props = this.renderer.properties.get(l.texture) as { __webglTexture?: WebGLTexture; __version?: number };
    // Not on the GPU yet, or a full update is already due.
    if (!props.__webglTexture || props.__version !== l.texture.version) return false;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const state = this.renderer.state as unknown as { bindTexture(t: number, x: WebGLTexture): void; pixelStorei(k: number, v: number | boolean): void; activeTexture(): void };
    state.activeTexture();
    state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, l.texture.flipY);
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x, l.texture.flipY ? l.canvas.height - r.y - r.h : r.y, gl.RGBA, gl.UNSIGNED_BYTE, l.ctx.getImageData(r.x, r.y, r.w, r.h));
    gl.generateMipmap(gl.TEXTURE_2D);
    return true;
  }

  /** The Sim's left eye in the scene (its middle and half its width), or null if unknown. */
  eyeSpot(): { x: number; y: number; r: number } | null {
    if (!this.root) return null;
    this.root.updateMatrixWorld(true);
    if (this.isPlaceholder) {
      const eye = this.root.getObjectByName('Left eye');
      if (!eye) return null;
      const p = eye.getWorldPosition(new THREE.Vector3());
      return { x: p.x, y: p.y, r: EYE_RADIUS * eye.getWorldScale(new THREE.Vector3()).x };
    }
    const pts = this.lashLine?.left.map((q) => this.root!.localToWorld(new THREE.Vector3(...q.p)));
    if (!pts?.length) return null;
    const box = new THREE.Box3().setFromPoints(pts);
    const r = (box.max.x - box.min.x) / 2;
    // The lash line runs over the top of the eye, so the middle is a bit below it.
    return { x: Math.abs(box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2 - r * 0.25, r };
  }

  /** Close-up on both brows. */
  focusBrows(): void {
    const eye = this.eyeSpot();
    if (!eye) return this.focus('eyes');
    // On a phone, buttons sit over both edges of the view: leave room beside the brows.
    const wide = (eye.x + eye.r * 2) * 2 * (this.container.clientWidth < 500 ? 1.5 : 1);
    const seen = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect) / this.camera.zoom;
    this.flyTo(new THREE.Vector3(0, eye.y + eye.r * 1.1, 0.75), Math.max(0.9, wide / seen));
  }

  private readonly fill = new THREE.HemisphereLight('#ffffff', '#c4c4c4', 1);
  private readonly key = new THREE.DirectionalLight('#ffffff', 1);

  /**
   * Lights add up to `brightness` on skin facing the camera. A matte surface
   * reflects colour × light / π, hence the π; the other two numbers are how
   * much of each light reaches a surface facing the camera (sky/ground
   * average, and the lamp's angle).
   */
  setLighting({ brightness, shadows, warmth }: Lighting): void {
    const FILL_FRONT = 0.776, KEY_FRONT = 0.857;
    this.fill.intensity = (Math.PI * brightness * (1 - shadows)) / FILL_FRONT;
    this.key.intensity = (Math.PI * brightness * shadows) / KEY_FRONT;
    for (const l of [this.fill, this.key]) l.color.setRGB(1 + 0.2 * warmth, 1, 1 - 0.5 * warmth, THREE.LinearSRGBColorSpace);
    this.fill.groundColor.copy(this.fill.color).multiplyScalar(0.552);
  }

  /**
   * What a left-drag or one finger does. Set before each press.
   * Two fingers always zoom and move. A finger turns the head rather than
   * moving it, because touch has no right button to turn with.
   */
  set drag(does: 'paint' | 'move' | 'turn') {
    this.controls.mouseButtons.LEFT = does === 'paint' ? null : does === 'move' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    this.controls.touches.ONE = does === 'paint' ? null : THREE.TOUCH.ROTATE;
  }

  /**
   * WHY: orbit controls turn around, and zoom towards, one fixed point. That
   * ties you to the middle of the head however far you've moved. Sliding that
   * point along the line of sight to the skin you're looking at doesn't change
   * the picture, but the view now turns around that spot.
   */
  private repivot(): void {
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const ray = new THREE.Raycaster(this.camera.position, dir);
    const hit = ray.intersectObject(this.head, true).find((h) => h.object.visible);
    if (hit) this.controls.target.copy(hit.point);
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    // In tall, narrow viewports zoom out so the whole head still fits side to side.
    this.camera.zoom = Math.min(1, this.camera.aspect / 0.75);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Camera shortcuts, like Facecard's FACE / EYES / LIPS buttons. Painting
   * small details is much easier zoomed in, and one click beats fiddly
   * orbit + zoom. Positions assume the head is normalised by setModel
   * (height 2.2, face towards +z); retune once the real Sims head is loaded.
   */
  private flight: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  static readonly VIEWS = {
    face: { pos: [0, 0.05, 4.2], target: [0, 0, 0] },
    eyes: { pos: [0, 0.28, 2.3], target: [0, 0.28, 0.4] },
    lips: { pos: [0, -0.42, 2.3], target: [0, -0.42, 0.4] },
  } as const;

  /** Fly the camera to look straight at `target` (world space) from `distance` in front. */
  flyTo(target: THREE.Vector3, distance: number): void {
    this.flight = { pos: target.clone().add(new THREE.Vector3(0, 0.05, distance)), target: target.clone() };
  }

  focus(view: keyof typeof HeadScene.VIEWS): void {
    const v = HeadScene.VIEWS[view];
    this.flight = { pos: new THREE.Vector3(...v.pos), target: new THREE.Vector3(...v.target) };
  }

  /**
   * Render one off-screen frame from a camera preset (for CAS thumbnails):
   * transparent background, `width`×`height` RGBA, top row first. The live
   * camera is put back afterwards.
   */
  snapshot(width: number, height: number, view: keyof typeof HeadScene.VIEWS | { pos: readonly number[]; target: readonly number[] }): ImageData {
    const target = new THREE.WebGLRenderTarget(width, height, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const saved = { pos: this.camera.position.clone(), target: this.controls.target.clone(), aspect: this.camera.aspect, zoom: this.camera.zoom };
    const v = typeof view === 'string' ? HeadScene.VIEWS[view] : view;
    this.camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
    this.camera.lookAt(v.target[0], v.target[1], v.target[2]);
    this.camera.aspect = width / height;
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.camera.layers.disable(HELPER_LAYER);
    const clear = this.renderer.getClearAlpha();
    this.renderer.setClearAlpha(0);
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    const px = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, px);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearAlpha(clear);
    target.dispose();
    this.camera.layers.enable(HELPER_LAYER);
    this.camera.position.copy(saved.pos);
    this.controls.target.copy(saved.target);
    this.camera.aspect = saved.aspect;
    this.camera.zoom = saved.zoom;
    this.camera.updateProjectionMatrix();
    // WebGL rows run bottom-up.
    const out = new ImageData(width, height);
    for (let y = 0; y < height; y++) out.data.set(px.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
    return out;
  }

  render(): void {
    if (this.flight) {
      // Ease towards the preset each frame; stop once we're basically there.
      this.camera.position.lerp(this.flight.pos, 0.15);
      this.controls.target.lerp(this.flight.target, 0.15);
      if (this.camera.position.distanceTo(this.flight.pos) < 0.005) this.flight = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * True while showing the built-in head (defaultHead.ts). Its texture layout
   * isn't the game's, so exports painted on it won't line up on a Sim.
   */
  isPlaceholder = true;

  setPlaceholder(): void {
    this.builtIn = buildDefaultHead();
    this.setModel(this.builtIn.object, true);
    this.isPlaceholder = true;
    this.lashLine = this.builtIn.lashLine('female');
    this.useTint(true);
  }
  private builtIn: DefaultHead | null = null;

  /** Lash lines for exporting: the loaded Sim's own, or the chosen frame's for the built-in head. */
  exportLashLine(frame: 'female' | 'male'): LashLine | null {
    return this.isPlaceholder && this.builtIn ? this.builtIn.lashLine(frame) : this.lashLine;
  }

  /** The built-in head's lips and lash line are vertex colours; other heads bring a skin image. */
  private useTint(on: boolean): void {
    if (this.material.vertexColors === on) return;
    this.material.vertexColors = on;
    this.material.needsUpdate = true;
  }

  /** Meshes of the loaded model, for the "Sim parts" list (show/hide, pick the head). */
  parts: ModelPart[] = [];
  /** The part the camera frames and the head is normalised to (null = whole model). */
  focusPart: ModelPart | null = null;
  private root: THREE.Object3D | null = null;
  /** The loaded model (lash meshes attach here so they share its transform). */
  get model(): THREE.Object3D | null {
    return this.root;
  }
  /** Lash lines of the built-in head or an uploaded Sim ("<name>_lashline.json"); null for other meshes. */
  lashLine: LashLine | null = null;
  private flipped = false;

  /**
   * WHY flipY matters: OBJ and Collada UVs put v = 0 at the bottom of the
   * image, glTF puts it at the top. The texture's flipY must match the
   * format, and the painter reads it to turn a hit UV into a canvas pixel.
   */
  setModel(root: THREE.Object3D, flipY: boolean): void {
    this.head.clear();
    this.parts = [];
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
        if (o.userData.ownLook) return; // the built-in head's eyes
        // A search tree over the triangles: finding what's under the brush is far quicker, which phones need.
        o.geometry.boundsTree ??= new MeshBVH(o.geometry, { indirect: true });
        o.raycast = acceleratedRaycast;
        o.material = this.material;
        o.frustumCulled = false; // skinned SimRipper meshes can have stale bounds
        const name = o.name || o.parent?.name || `Part ${this.parts.length + 1}`;
        this.parts.push({ name, object: o });
      }
    });
    this.root = root;
    this.flipped = false;
    this.head.add(root);
    if (this.stack.flipY !== flipY) this.stack.flipY = flipY;
    this.focusPart = guessHead(this.parts);
    this.normalise();
  }

  /** Frame a different part (e.g. when the head guess was wrong). */
  setFocus(part: ModelPart | null): void {
    this.focusPart = part;
    this.normalise();
  }

  /** Turn the model 180° (for exports that face away from the camera). */
  flip(): void {
    this.flipped = !this.flipped;
    this.normalise();
  }

  get isFlipped(): boolean {
    return this.flipped;
  }

  /** Re-apply saved part visibility / head choice / turn (used for the starting head). */
  applySettings(s: { hidden: string[]; focus: string | null; flipped: boolean }): void {
    for (const p of this.parts) p.object.visible = !s.hidden.includes(p.name);
    if (s.focus) this.focusPart = this.parts.find((p) => p.name === s.focus) ?? this.focusPart;
    this.flipped = s.flipped;
    this.normalise();
  }

  /**
   * Scale and centre the model so the *head* is 2.2 units tall at the origin,
   * whatever else (body, hair) came with it. WHY: the camera presets, brush
   * ring and mirror all assume that space. Centring x on the head also puts a
   * symmetric face's mirror plane at world x = 0.
   */
  private normalise(): void {
    if (!this.root) return;
    this.root.rotation.y = this.flipped ? Math.PI : 0;
    this.head.position.set(0, 0, 0);
    this.head.scale.setScalar(1);
    this.head.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.focusPart?.object ?? this.root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = 2.2 / Math.max(size.y, size.x, 1e-6);
    this.head.scale.setScalar(s);
    this.head.position.copy(center).multiplyScalar(-s);
    this.head.updateMatrixWorld(true);
    this.focus('face');
  }

  /**
   * Load a model, optionally together with its texture. SimRipper writes a
   * mesh plus a composited skin PNG; picking both at once loads the PNG as the
   * base under the makeup, so you paint on your Sim's actual skin.
   */
  async loadFiles(files: File[]): Promise<void> {
    const model = files.find((f) => /\.(obj|dae|glb|gltf)$/i.test(f.name));
    // An uploaded Sim's eyebrows come as "<name>_brows.png": their own layer, not the skin.
    const brows = files.find((f) => /_brows\.png$/i.test(f.name));
    const lashFile = files.find((f) => /_lashline\.json$/i.test(f.name));
    const image = files.find((f) => f.type.startsWith('image/') && f !== brows);
    if (!model && !image) throw new Error('Pick a .obj, .dae, .glb or .gltf file (and optionally its skin texture).');
    if (model) {
      const name = model.name.toLowerCase();
      if (name.endsWith('.glb') || name.endsWith('.gltf')) {
        const gltf = await new GLTFLoader().parseAsync(await model.arrayBuffer(), '');
        this.setModel(gltf.scene, false);
      } else if (name.endsWith('.dae')) {
        // The .dae references texture files we can't reach from a single File, so
        // stop the loader requesting them (we replace the materials anyway).
        const manager = new THREE.LoadingManager();
        manager.setURLModifier(() => BLANK_PNG);
        const collada = new ColladaLoader(manager).parse(await model.text(), '');
        if (!collada) throw new Error('Could not read that .dae file.');
        this.setModel(collada.scene, true);
      } else {
        this.setModel(new OBJLoader().parse(await model.text()), true);
      }
      this.isPlaceholder = false;
      this.useTint(false);
    }
    if (image) this.stack.setBase(await createImageBitmap(image));
    // A new head without brows (e.g. a mesh file) mustn't keep the last Sim's brows.
    if (model || brows) this.stack.setBrows(brows ? await createImageBitmap(brows) : null);
    if (model) this.lashLine = lashFile ? (JSON.parse(await lashFile.text()) as LashLine) : null;
  }
}

export interface ModelPart {
  name: string;
  object: THREE.Object3D;
}

const BLANK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * Pick the head out of a multi-part export by name ("head"/"face"). SimRipper
 * can save head, hair, body and accessories as separate parts; if names don't
 * say, fall back to the whole model and let the user choose in the parts list.
 */
function guessHead(parts: ModelPart[]): ModelPart | null {
  if (parts.length <= 1) return null;
  return parts.find((p) => /head|face/i.test(p.name)) ?? null;
}
