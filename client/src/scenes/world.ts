import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Rendering/depthRendererSceneComponent';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { flashlight, movement } from '@game/shared/config.ts';
import { lookDirection } from '@game/shared/combat.ts';
import type { ItemEntry } from '@game/shared/messages.ts';
import type { ListenerSnapshot, OtherSnapshot } from '@game/shared/snapshot.ts';
import type { WeaponId } from '@game/shared/weapons.ts';
import { settings } from '../settings.ts';
import { createEffects } from './effects.ts';
import { createModels } from './models.ts';
import { createLook, createScenery, MOON } from './scenery.ts';

export const HIP_FOV = 1.2;
const CORPSE_SEC = 8;

export function createWorld(canvas: HTMLCanvasElement) {
  const high = settings.quality === 'high';
  const realLights = high ? flashlight.realLightsOthers : 1;
  const engine = new Engine(canvas, high);
  let resolution = 0;
  let shrink = high ? 1 : 1.35;
  const applyResolution = () => {
    if (resolution === settings.resolution) return;
    resolution = settings.resolution;
    engine.setHardwareScalingLevel(shrink / resolution);
  };
  applyResolution();
  // เผื่อ 3% ไม่ให้จอ 60 Hz ที่จังหวะคลาดเล็กน้อยโดนข้ามเฟรม ปรับได้ระหว่างเล่น
  let fps = -1;
  const limitFps = () => {
    if (fps === settings.fps) return;
    fps = settings.fps;
    engine.maxFPS = fps > 0 ? fps * 1.03 : undefined;
  };
  limitFps();
  const scene = new Scene(engine);
  scene.detachControl(); // ควบคุมเองทั้งหมด ไม่ให้เอนจินรับเมาส์หรือยิงเส้นหาวัตถุ
  const night = new Color3(0.012, 0.018, 0.03);
  scene.clearColor = new Color4(night.r, night.g, night.b, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = night;
  scene.fogStart = 8;
  scene.fogEnd = flashlight.fogEnd;

  const camera = new FreeCamera('camera', new Vector3(0, movement.eyeHeight, 0), scene);
  camera.inputs.clear(); // ควบคุมกล้องเอง
  camera.minZ = 0.05;
  camera.fov = HIP_FOV;

  // แสงฟ้าจาง ๆ ทั่วฉาก + แสงจันทร์มีเงา: พอเห็นเค้าโครงทาง (F4) เงาจันทร์มีทั้งสองคุณภาพ คนลดภาพจึงไม่เห็นในเงามืดดีกว่า
  const sky = new HemisphericLight('sky', new Vector3(0.1, 1, 0.1), scene);
  sky.intensity = 0.5;
  sky.diffuse = new Color3(0.5, 0.62, 0.92);
  sky.groundColor = new Color3(0.1, 0.12, 0.16);
  sky.specular = Color3.Black();
  const moon = new DirectionalLight('moon', new Vector3(-MOON[0], -MOON[1], -MOON[2]), scene);
  moon.position.set(MOON[0] * 90, MOON[1] * 90, MOON[2] * 90);
  moon.intensity = 0.7;
  moon.diffuse = new Color3(0.6, 0.72, 1);
  moon.specular = new Color3(0.35, 0.42, 0.6);

  const look = createLook(scene, 4 + realLights);
  const { solid } = createScenery(scene, look, night, high);

  // ฉากไม่ขยับ จึงวาดเงาจันทร์ครั้งเดียวตอนเริ่ม
  const moonShadow = new ShadowGenerator(high ? 4096 : 2048, moon);
  if (high) moonShadow.usePercentageCloserFiltering = true;
  moonShadow.bias = 0.0012;
  moonShadow.normalBias = 0.03;
  moonShadow.getShadowMap()!.renderList = [...solid];
  moonShadow.getShadowMap()!.refreshRate = 0;
  scene.executeWhenReady(() => moonShadow.getShadowMap()?.resetRefreshCounter());

  const TORCH = 4.8;
  const torch = (name: string) => {
    const light = new SpotLight(name, Vector3.Zero(), new Vector3(0, 0, 1), (flashlight.angleDeg * Math.PI) / 180, 4, scene);
    light.range = flashlight.range;
    light.intensity = 0; // เปิดค้างที่ 0: ถ้าปิดดวงไฟ ทุกวัสดุต้องคอมไพล์ shader ใหม่ ภาพจะสะดุดตอนกดไฟฉาย
    light.diffuse = new Color3(1, 0.96, 0.88);
    light.specular = new Color3(0.3, 0.29, 0.26);
    return light;
  };
  const ownTorch = torch('own');
  const otherTorches = Array.from({ length: realLights }, (_, i) => torch(`other${i}`));

  // ลายแสงของไฟฉายจริง: จุดสว่างกลาง วงแหวนจาง ขอบนุ่ม
  const lens = new DynamicTexture('lens', 256, scene, true);
  {
    const c = lens.getContext() as CanvasRenderingContext2D;
    c.fillStyle = '#000';
    c.fillRect(0, 0, 256, 256);
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 126);
    for (const [at, v] of [[0, 255], [0.22, 240], [0.4, 190], [0.52, 160], [0.58, 172], [0.66, 146], [0.82, 112], [0.92, 62], [1, 0]]) g.addColorStop(at, `rgb(${v},${v},${v})`);
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    lens.update();
    lens.wrapU = lens.wrapV = 0;
  }
  for (const light of [ownTorch, ...otherTorches]) light.projectionTexture = lens;

  // เงาไฟฉาย: ของตัวเองและของคนที่ใกล้ที่สุด (คุณภาพสูงเท่านั้น)
  const casters: AbstractMesh[] = [...solid];
  let nearestId = -1;
  const torchShadow = (light: SpotLight, skipOwner: boolean) => {
    const s = new ShadowGenerator(1024, light);
    s.usePercentageCloserFiltering = true;
    s.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    s.bias = 0.0006;
    s.normalBias = 0.012;
    light.shadowMinZ = 0.12;
    light.shadowMaxZ = flashlight.range;
    const sheet = s.getShadowMap()!;
    sheet.renderList = casters;
    const away = new Vector3();
    const list: AbstractMesh[] = [];
    // วาดเฉพาะของที่อยู่ในระยะและไม่อยู่หลังไฟ
    sheet.getCustomRenderList = () => {
      list.length = 0;
      if (light.intensity === 0) return list;
      for (const m of casters) {
        if (!m.isEnabled() || (skipOwner && m.metadata === nearestId)) continue;
        const { centerWorld, radiusWorld } = m.getBoundingInfo().boundingSphere;
        centerWorld.subtractToRef(light.position, away);
        if (away.length() - radiusWorld > flashlight.range || Vector3.Dot(away, light.direction) < -radiusWorld) continue;
        list.push(m);
      }
      return list;
    };
  };
  if (high) {
    torchShadow(ownTorch, false);
    torchShadow(otherTorches[0], true);
  }

  // ลำแสงในหมอก: กรวยซ้อนสามชั้น จางออกตามระยะ ขอบจึงนุ่ม
  const beam = new StandardMaterial('beam', scene);
  beam.emissiveColor = new Color3(1, 0.93, 0.78);
  beam.disableLighting = true;
  beam.backFaceCulling = false;
  beam.alpha = 0.999;
  beam.alphaMode = 1; // บวกแสง
  beam.fogEnabled = false;
  const bulb = new StandardMaterial('bulb', scene);
  bulb.emissiveColor = new Color3(1, 0.96, 0.86);
  bulb.disableLighting = true;

  const models = createModels(scene, look, high);
  const avatars = new Map<number, ReturnType<typeof createAvatar>>();
  function createAvatar(id: number) {
    const body = models.person(id);
    const root = new TransformNode(`p${id}`, scene);
    body.root.parent = root;
    // ลำแสงปลอม: เห็นตำแหน่งไฟครบทุกคนแม้ไม่มีแสงจริง (SPEC ข้อ 7)
    const length = 6;
    const diameter = 2 * length * Math.tan((flashlight.angleDeg * Math.PI) / 360);
    const cone = new TransformNode(`cone${id}`, scene);
    cone.parent = root;
    for (const k of [1, 0.68, 0.38]) {
      const c = CreateCylinder('beam', { height: length, diameterTop: 0.05, diameterBottom: diameter * k, cap: 0, tessellation: high ? 28 : 14, subdivisions: high ? 8 : 5 }, scene);
      const p = c.getVerticesData('position')!;
      c.setVerticesData('color', Array.from({ length: (p.length / 3) * 4 }, (_, i) => (i % 4 < 3 ? 1 : 0.075 * Math.max(0, p[((i - 3) / 4) * 3 + 1] / length + 0.5) ** 1.7)));
      c.hasVertexAlpha = true;
      c.material = beam;
      c.parent = cone;
      c.isPickable = false;
    }
    const lamp = CreateCylinder('bulb', { height: 0.02, diameter: 0.055, tessellation: 12 }, scene);
    lamp.material = bulb;
    lamp.parent = cone;
    lamp.position.y = length / 2;
    if (high) {
      for (const m of body.root.getChildMeshes()) {
        m.metadata = id;
        casters.push(m);
      }
    }
    return { root, body, cone, length, speed: 0, fallen: 0, flinch: 0 };
  }

  // แสงวาบปากกระบอกปืน เปิดค้างไว้ที่ความเข้ม 0 เพื่อไม่ให้ต้องคอมไพล์ shader ใหม่กลางเกม
  const flash = new PointLight('flash', Vector3.Zero(), scene);
  flash.diffuse = new Color3(1, 0.75, 0.4);
  flash.range = 14;
  flash.intensity = 0;
  const burst = new DynamicTexture('burst', 128, scene, true);
  {
    const c = burst.getContext() as CanvasRenderingContext2D;
    c.fillStyle = '#000';
    c.fillRect(0, 0, 128, 128);
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      c.setTransform(1, 0, 0, 1, 64, 64);
      c.rotate((i / 9) * Math.PI * 2);
      c.scale(1, 0.16 + (i % 3) * 0.05);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 40 + ((i * 7) % 4) * 7);
      g.addColorStop(0, 'rgba(255,235,190,.75)');
      g.addColorStop(0.4, 'rgba(255,160,60,.4)');
      g.addColorStop(1, 'rgba(120,40,0,0)');
      c.fillStyle = g;
      c.fillRect(-64, -400, 128, 800);
    }
    burst.update();
  }
  const flare = CreatePlane('flare', { size: 0.42 }, scene);
  const flareLook = new StandardMaterial('flare', scene);
  flareLook.emissiveTexture = burst;
  flareLook.disableLighting = true;
  flareLook.alpha = 0.999;
  flareLook.alphaMode = 1;
  flareLook.fogEnabled = false;
  flare.material = flareLook;
  flare.billboardMode = 7;
  flare.isPickable = false;
  flare.setEnabled(false);
  function muzzleFlash(x: number, y: number, z: number) {
    flash.position.set(x, y, z);
    flash.intensity = 2.2;
    flare.position.set(x, y, z);
    flare.rotation.z = Math.random() * 6.28;
    flare.scaling.setAll(0.7 + Math.random() * 0.5);
    flare.setEnabled(true);
  }

  // ปืนมุมมองที่หนึ่ง
  const hand = models.joint(camera as unknown as TransformNode, [0.2, -0.2, 0.56]);
  const held = models.viewmodel(hand);
  held.guns.rifle.root.position.z = 0.14;
  held.guns.smg.root.position.z = 0.06;
  ownTorch.excludedMeshes = models.sources().filter((m) => m.name.startsWith('own-')); // ไฟอยู่ชิดปืน ไม่กันไว้ปืนจะขาวจ้า
  let recoil = 0;
  let bob = 0;
  /** room = ระยะว่างข้างหน้า ชิดผนังแล้วดึงปืนเข้าตัว */
  function drawHand(gun: { weapon: WeaponId; suppressed: boolean; busy: boolean; aim: number; speed: number; room: number } | null, dt: number) {
    hand.setEnabled(!!gun);
    if (!gun) return;
    held.show(gun.weapon, gun.suppressed);
    recoil *= Math.exp(-dt * 14);
    bob += gun.speed * dt * 2.4;
    const hip = 1 - gun.aim;
    const sway = Math.min(1, gun.speed / 4) * 0.012 * (0.25 + 0.75 * hip);
    hand.position.x = 0.2 * hip + Math.sin(bob) * sway;
    const height = gun.busy ? -0.4 : -0.095 - 0.105 * hip;
    hand.position.y += (height + Math.abs(Math.cos(bob)) * sway - hand.position.y) * (1 - Math.exp(-dt * 16));
    const tuck = Math.max(0, 0.9 - gun.room) * 0.45;
    hand.position.z = 0.56 + 0.2 * gun.aim - tuck - recoil * 0.07;
    hand.rotation.x = tuck * 0.9 - recoil * (0.05 + 0.11 * hip);
  }

  const beast = models.listener();
  if (high) casters.push(...beast.root.getChildMeshes());
  beast.root.setEnabled(false);
  const last = { x: 0, z: 0 };
  function drawListener(l: ListenerSnapshot | null, dt: number) {
    beast.root.setEnabled(!!l);
    if (!l) return;
    beast.root.position.set(l.x, l.y, l.z);
    beast.root.rotation.y = l.yaw;
    const speed = Math.min(6, Math.hypot(l.x - last.x, l.z - last.z) / Math.max(dt, 1e-3));
    Object.assign(last, { x: l.x, z: l.z });
    beast.update(l.moving ? speed : 0, dt, l.chasing);
  }

  const items = new Map<number, TransformNode>();
  function drawItems(list: ItemEntry[]) {
    const keep = new Set(list.map((i) => i.id));
    for (const [id, node] of items) {
      if (keep.has(id)) continue;
      node.dispose();
      items.delete(id);
    }
    for (const i of list) {
      if (items.has(i.id)) continue;
      const node = models.item(i.kind);
      node.position.set(i.x, i.y, i.z);
      node.rotation.y = i.id * 1.7;
      items.set(i.id, node);
    }
  }

  /** วาดผู้เล่นอื่น และให้แสงจริงกับไฟฉายที่ใกล้ที่สุด */
  function drawOthers(others: OtherSnapshot[], hiddenId: number | null, dt: number) {
    const seen = new Set<number>();
    const lit: { p: OtherSnapshot; distance: number }[] = [];
    for (const p of others) {
      if (p.id === hiddenId) continue;
      let a = avatars.get(p.id);
      if (!p.alive) {
        // ล้มลงตรงที่ตาย แล้วหายไปเอง
        if (!a || !a.root.isEnabled() || a.fallen > CORPSE_SEC) continue;
        seen.add(p.id);
        a.fallen += dt;
        a.cone.setEnabled(false);
        a.body.root.rotation.x = -(Math.PI / 2) * Math.min(1, a.fallen * a.fallen * 5);
        a.body.root.position.y = 0.16 * Math.min(1, a.fallen * 2);
        continue;
      }
      seen.add(p.id);
      if (!a) avatars.set(p.id, (a = createAvatar(p.id)));
      a.root.setEnabled(true);
      const speed = Math.min(6, Math.hypot(p.x - a.root.position.x, p.z - a.root.position.z) / Math.max(dt, 1e-3));
      a.speed += (speed - a.speed) * (1 - Math.exp(-dt * 10));
      a.flinch *= Math.exp(-dt * 10);
      a.root.position.set(p.x, p.y, p.z);
      a.body.root.rotation.set(-a.flinch * 0.22, p.yaw, 0);
      a.body.update(a.speed, dt, p.pitch, p.weapon, p.crouching);
      a.cone.setEnabled(p.flashlight);
      if (p.flashlight) {
        const dir = lookDirection(p.yaw, p.pitch);
        const eye = p.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
        a.cone.position.set((dir.x * a.length) / 2, eye - 0.2 + (dir.y * a.length) / 2, (dir.z * a.length) / 2);
        a.cone.rotation.set(p.pitch - Math.PI / 2, p.yaw, 0);
        lit.push({ p, distance: Vector3.DistanceSquared(camera.position, a.root.position) });
      }
    }
    for (const [id, a] of avatars) if (!seen.has(id)) a.root.setEnabled(false);

    lit.sort((x, y) => x.distance - y.distance);
    nearestId = lit[0]?.p.id ?? -1;
    otherTorches.forEach((light, i) => {
      const entry = lit[i];
      light.intensity = entry ? TORCH : 0;
      if (!entry) return;
      const { p } = entry;
      const dir = lookDirection(p.yaw, p.pitch);
      light.position = light.position.set(p.x + dir.x * 0.5, p.y + (p.crouching ? movement.crouchEyeHeight : movement.eyeHeight) - 0.2, p.z + dir.z * 0.5);
      light.direction = light.direction.set(dir.x, dir.y, dir.z);
    });
  }

  const marker = new StandardMaterial('marker', scene);
  marker.emissiveColor = new Color3(1, 0.1, 0.1);
  marker.disableLighting = true;
  marker.fogEnabled = false;
  marker.alpha = 0.7;

  /** เปิดเผยตำแหน่ง: เสาแดงมองทะลุกำแพง (SPEC 3.9) */
  function showReveal(positions: { x: number; y: number; z: number }[], durationSec: number) {
    const pillars = positions.map((p) => {
      const m = CreateBox('reveal', { width: 0.3, depth: 0.3, height: 8 }, scene);
      m.material = marker;
      m.renderingGroupId = 1;
      m.position.set(p.x, p.y + 4, p.z);
      return m;
    });
    setTimeout(() => pillars.forEach((m) => m.dispose()), durationSec * 1000);
  }

  function setView(x: number, y: number, z: number, yaw: number, pitch: number, torchOn: boolean, fov = HIP_FOV) {
    camera.fov = fov;
    camera.position.set(x, y, z);
    camera.rotation.set(pitch, yaw, 0);
    ownTorch.intensity = torchOn ? TORCH : 0;
    const dir = lookDirection(yaw, pitch);
    // เยื้องขวาเท่าที่ถือจริง เงาจึงโผล่ข้างวัตถุให้เห็นมิติ
    // ต้องกำหนดค่ากลับ ไม่อย่างนั้นลายแสงและเงาไม่ขยับตาม
    ownTorch.position = ownTorch.position.set(x + Math.cos(yaw) * 0.16, y - 0.18, z - Math.sin(yaw) * 0.16);
    ownTorch.direction = ownTorch.direction.set(dir.x, dir.y, dir.z);
  }

  for (const m of models.sources()) m.receiveShadows = true;
  const effects = createEffects(scene, high);

  // ค่ารับแสงต่างกันเพื่อให้ความสว่างที่เห็นจริงเท่ากันทั้งสองคุณภาพ (หมอกและขอบมืดของโหมดสูงกินแสงไป) ส่วนแสงฟุ้ง เม็ดฟิล์ม และขอบมืดมีเฉพาะคุณภาพสูง
  const tone = scene.imageProcessingConfiguration;
  tone.toneMappingEnabled = true;
  tone.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  tone.exposure = high ? 3.3 : 2.05;
  tone.contrast = 1.08;
  // เครื่องไม่ไหวแล้วลดภาพทีละขั้นเอง ตามเฟรมเรตจริง ไม่แตะค่าที่ผู้เล่นตั้ง
  const relief: (() => void)[] = [];
  if (high) {
    const film = new DefaultRenderingPipeline('film', true, scene, [camera]);
    film.samples = 4;
    film.bloomEnabled = true;
    film.bloomThreshold = 0.62;
    film.bloomWeight = 0.4;
    film.bloomKernel = 56;
    film.bloomScale = 0.5;
    film.grainEnabled = true;
    film.grain.intensity = 7;
    film.grain.animated = true;
    tone.vignetteEnabled = true;
    tone.vignetteWeight = 1.1;
    tone.vignetteColor = new Color4(0, 0, 0, 0);
    relief.push(
      () => {
        film.samples = 1;
        film.fxaaEnabled = true;
        film.bloomEnabled = false;
      },
      () => {
        shrink = 1.35;
        resolution = 0;
      },
      () => (otherTorches[0].shadowEnabled = false),
      () => (ownTorch.shadowEnabled = false),
    );
  }
  let frames = 0;
  let spent = -4000; // ไม่นับช่วงเริ่ม ที่ยังคอมไพล์ shader
  function watchSpeed() {
    const ms = engine.getDeltaTime();
    if (relief.length === 0 || ms > 250) return; // สลับแท็บ ไม่ใช่เครื่องช้า
    spent += ms;
    if (spent <= 0 || ++frames < 120) return;
    const target = settings.fps > 0 ? 1000 / settings.fps : 0;
    if (spent / frames > Math.max(23, target * 1.25)) {
      relief.shift()!();
      spent = -1500;
    } else spent = 0;
    frames = 0;
  }
  const muzzleAt = new Vector3();

  const resize = () => engine.resize();
  addEventListener('resize', resize);

  scene.onBeforeRenderObservable.add(limitFps);
  scene.onBeforeRenderObservable.add(watchSpeed);
  scene.onBeforeRenderObservable.add(applyResolution);
  scene.onBeforeRenderObservable.add(() => {
    flash.intensity *= Math.exp(-engine.getDeltaTime() / 28);
    if (flash.intensity < 0.7) flare.setEnabled(false);
  });

  return {
    effects,
    /** ปากกระบอกปืนในมือ: เส้นกระสุนเริ่มที่นี่แม้กระสุนจริงออกจากกลางจอ */
    ownMuzzle(weapon: WeaponId) {
      const can = held.muzzle(weapon);
      can.computeWorldMatrix(true);
      return muzzleAt.copyFrom(can.getAbsolutePosition());
    },
    flinch(id: number) {
      const a = avatars.get(id);
      if (a) a.flinch = 1;
    },
    drawHand,
    drawListener,
    drawItems,
    muzzleFlash,
    kick: () => (recoil = 1),
    engine,
    scene,
    setView,
    drawOthers,
    showReveal,
    dispose() {
      removeEventListener('resize', resize);
      engine.dispose();
    },
  };
}
