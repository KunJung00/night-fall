import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { flashlight, movement } from '@game/shared/config.ts';
import { map } from '@game/shared/map.ts';
import { lookDirection } from '@game/shared/combat.ts';
import type { ItemEntry } from '@game/shared/messages.ts';
import type { ListenerSnapshot, OtherSnapshot } from '@game/shared/snapshot.ts';
import { settings } from '../settings.ts';
import { createModels } from './models.ts';

const COLORS: Record<string, Color3> = {
  fence: new Color3(0.2, 0.18, 0.16),
  house: new Color3(0.42, 0.34, 0.28),
  shed: new Color3(0.34, 0.3, 0.24),
  crate: new Color3(0.45, 0.36, 0.2),
  tree: new Color3(0.16, 0.2, 0.14),
};

/** พื้นผิววาดด้วยโค้ด จึงไม่มีไฟล์ภาพให้โหลด */
function paint(scene: Scene, name: string, repeat: number, draw: (c: CanvasRenderingContext2D, size: number) => void) {
  const size = 512;
  const texture = new DynamicTexture(name, size, scene, true);
  const c = texture.getContext() as CanvasRenderingContext2D;
  c.fillStyle = '#777';
  c.fillRect(0, 0, size, size);
  draw(c, size);
  texture.update();
  texture.uScale = texture.vScale = repeat;
  return texture;
}

export function createWorld(canvas: HTMLCanvasElement) {
  const high = settings.quality === 'high';
  const realLights = high ? flashlight.realLightsOthers : 1;
  const engine = new Engine(canvas, high);
  let resolution = 0;
  const applyResolution = () => {
    if (resolution === settings.resolution) return;
    resolution = settings.resolution;
    engine.setHardwareScalingLevel((high ? 1 : 1.35) / resolution);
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
  const night = new Color3(0.012, 0.018, 0.03);
  scene.clearColor = new Color4(night.r, night.g, night.b, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = night;
  scene.fogStart = 8;
  scene.fogEnd = flashlight.fogEnd;

  const camera = new FreeCamera('camera', new Vector3(0, movement.eyeHeight, 0), scene);
  camera.inputs.clear(); // ควบคุมกล้องเอง
  camera.minZ = 0.05;
  camera.fov = 1.2;

  // แสงจันทร์จาง ๆ: พอเห็นเค้าโครงทาง (F4)
  const moon = new HemisphericLight('moon', new Vector3(0.2, 1, 0.1), scene);
  moon.intensity = 0.42;
  moon.diffuse = new Color3(0.55, 0.65, 0.9);

  const material = (name: string, color: Color3) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = color;
    m.specularColor = Color3.Black();
    m.maxSimultaneousLights = 3 + realLights;
    return m;
  };

  const ground = CreateGround('ground', { width: map.size, height: map.size, subdivisions: 2 }, scene);
  const soil = material('ground', new Color3(0.42, 0.45, 0.36));
  soil.diffuseTexture = paint(scene, 'soil', 30, (c, size) => {
    for (let i = 0; i < 5000; i++) {
      const shade = 60 + Math.random() * 90;
      c.fillStyle = `rgba(${shade},${shade * (0.9 + Math.random() * 0.25)},${shade * 0.7},.55)`;
      c.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1 + Math.random() * 6);
    }
  });
  ground.material = soil;
  const planks = paint(scene, 'planks', 1, (c, size) => {
    for (let x = 0; x < 8; x++) {
      const w = size / 8;
      const shade = 130 + Math.random() * 80;
      c.fillStyle = `rgb(${shade},${shade * 0.95},${shade * 0.88})`;
      c.fillRect(x * w, 0, w - 2, size);
      for (let k = 0; k < 40; k++) {
        c.fillStyle = `rgba(20,14,10,${Math.random() * 0.35})`;
        c.fillRect(x * w + Math.random() * w, Math.random() * size, 1, 20 + Math.random() * 120);
      }
    }
  });

  // หนึ่ง draw call ต่อชนิดวัตถุ
  for (const [kind, color] of Object.entries(COLORS)) {
    const boxes = map.boxes.filter((b) => b.kind === kind);
    if (boxes.length === 0) continue;
    const tree = kind === 'tree';
    const mesh = tree ? CreateCylinder(kind, { height: 1, diameterTop: 0.55, diameterBottom: 1, tessellation: 8 }, scene) : CreateBox(kind, { size: 1 }, scene);
    const look = material(kind, tree ? color : color.scale(1.5));
    if (!tree) look.diffuseTexture = planks;
    mesh.material = look;
    const matrices = new Float32Array(boxes.length * 16);
    boxes.forEach((b, i) =>
      Matrix.Compose(new Vector3(b.w, b.h, b.d), Quaternion.Identity(), new Vector3(b.x, b.h / 2, b.z)).copyToArray(matrices, i * 16),
    );
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
  }

  // ใบไม้และหลังคาเป็นแค่ภาพ อยู่สูงกว่าหัวผู้เล่นทั้งหมด จึงไม่มีผลต่อการชนและการยิง
  const leaves = CreateCylinder('leaves', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: high ? 9 : 6 }, scene);
  leaves.material = material('leaves', new Color3(0.13, 0.2, 0.13));
  const crowns = map.boxes.filter((b) => b.kind === 'tree').flatMap((b, i) => {
    const wide = 2.6 + ((i * 37) % 13) / 10;
    return [0, 1, 2].map((k) =>
      Matrix.Compose(new Vector3(wide * (1 - k * 0.24), 2.6, wide * (1 - k * 0.24)), Quaternion.RotationAxis(Vector3.Up(), i + k), new Vector3(b.x, 3.5 + k * 1.3, b.z)),
    );
  });
  const crownData = new Float32Array(crowns.length * 16);
  crowns.forEach((m, i) => m.copyToArray(crownData, i * 16));
  leaves.thinInstanceSetBuffer('matrix', crownData, 16, true);

  const tiles = material('roof', new Color3(0.2, 0.15, 0.13));
  const roof = (x: number, z: number, w: number, d: number, y: number, rise: number) => {
    const slope = Math.atan2(rise, d / 2);
    for (const side of [-1, 1]) {
      const m = CreateBox('roof', { width: w, height: 0.12, depth: Math.hypot(d / 2, rise) + 0.3 }, scene);
      m.material = tiles;
      m.position.set(x, y + rise / 2, z + (side * d) / 4);
      m.rotation.x = side * slope;
    }
  };
  roof(0, 0, 17.4, 13.2, 3.05, 2.4);
  for (const b of map.boxes) if (b.kind === 'shed' && b.w > b.d) roof(b.x, b.z - 2.5, 6.6, 5.8, 2.65, 0.8);

  const torch = (name: string) => {
    const light = new SpotLight(name, Vector3.Zero(), new Vector3(0, 0, 1), (flashlight.angleDeg * Math.PI) / 180, 45, scene); // เลขยกกำลังสูง = ขอบแสงนุ่ม
    light.range = flashlight.range;
    light.intensity = 4.5;
    light.diffuse = new Color3(1, 0.95, 0.82);
    light.setEnabled(false);
    return light;
  };
  const ownTorch = torch('own');
  const otherTorches = Array.from({ length: realLights }, (_, i) => torch(`other${i}`));

  const beam = new StandardMaterial('beam', scene);
  beam.emissiveColor = new Color3(1, 0.93, 0.75);
  beam.disableLighting = true;
  beam.alpha = 0.06;
  beam.backFaceCulling = false;

  const models = createModels(scene, material);
  const avatars = new Map<number, ReturnType<typeof createAvatar>>();
  function createAvatar(id: number) {
    const body = models.person();
    const root = new TransformNode(`p${id}`, scene);
    body.root.parent = root;
    // ลำแสงปลอม: เห็นตำแหน่งไฟครบทุกคนแม้ไม่มีแสงจริง (SPEC ข้อ 7)
    const length = 6;
    const diameter = 2 * length * Math.tan((flashlight.angleDeg * Math.PI) / 360);
    const cone = CreateCylinder(`cone${id}`, { height: length, diameterTop: 0.08, diameterBottom: diameter, cap: 0 }, scene);
    cone.material = beam;
    cone.parent = root;
    return { root, body, cone, length, speed: 0 };
  }

  // แสงวาบปากกระบอกปืน เปิดค้างไว้ที่ความเข้ม 0 เพื่อไม่ให้ต้องคอมไพล์ shader ใหม่กลางเกม
  const flash = new PointLight('flash', Vector3.Zero(), scene);
  flash.diffuse = new Color3(1, 0.75, 0.4);
  flash.range = 14;
  flash.intensity = 0;
  function muzzleFlash(x: number, y: number, z: number) {
    flash.position.set(x, y, z);
    flash.intensity = 2.2;
  }

  // ปืนมุมมองที่หนึ่ง
  const hand = models.joint(camera as unknown as TransformNode, [0.2, -0.2, 0.56]);
  const held = { pistol: models.pistol(hand), rifle: models.rifle(hand) };
  held.rifle.position.z = 0.14;
  let recoil = 0;
  let bob = 0;
  function drawHand(visible: boolean, rifle: boolean, busy: boolean, speed: number, dt: number) {
    hand.setEnabled(visible);
    held.pistol.setEnabled(!rifle);
    held.rifle.setEnabled(rifle);
    recoil *= Math.exp(-dt * 14);
    bob += speed * dt * 2.4;
    const sway = Math.min(1, speed / 4) * 0.012;
    hand.position.x = 0.2 + Math.sin(bob) * sway;
    const drop = busy ? -0.4 : -0.2;
    hand.position.y += (drop + Math.abs(Math.cos(bob)) * sway - hand.position.y) * Math.min(1, dt * 12);
    hand.position.z = 0.56 - recoil * 0.07;
    hand.rotation.x = -recoil * 0.16;
  }

  const beast = models.listener();
  beast.root.setEnabled(false);
  const last = { x: 0, z: 0 };
  function drawListener(l: ListenerSnapshot | null, dt: number) {
    beast.root.setEnabled(!!l);
    if (!l) return;
    beast.root.position.set(l.x, 0, l.z);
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
      if (!p.alive || p.id === hiddenId) continue;
      seen.add(p.id);
      let a = avatars.get(p.id);
      if (!a) avatars.set(p.id, (a = createAvatar(p.id)));
      a.root.setEnabled(true);
      const speed = Math.min(6, Math.hypot(p.x - a.root.position.x, p.z - a.root.position.z) / Math.max(dt, 1e-3));
      a.speed += (speed - a.speed) * Math.min(1, dt * 10);
      a.root.position.set(p.x, p.y, p.z);
      a.body.root.rotation.y = p.yaw;
      a.body.root.scaling.y = p.crouching ? movement.crouchHeight / movement.height : 1;
      a.body.update(a.speed, dt, p.pitch, p.rifle);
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
    otherTorches.forEach((light, i) => {
      const entry = lit[i];
      light.setEnabled(!!entry);
      if (!entry) return;
      const { p } = entry;
      const dir = lookDirection(p.yaw, p.pitch);
      light.position.set(p.x + dir.x * 0.5, p.y + movement.eyeHeight - 0.2, p.z + dir.z * 0.5);
      light.direction.set(dir.x, dir.y, dir.z);
    });
  }

  const marker = new StandardMaterial('marker', scene);
  marker.emissiveColor = new Color3(1, 0.1, 0.1);
  marker.disableLighting = true;
  marker.fogEnabled = false;
  marker.alpha = 0.7;

  /** เปิดเผยตำแหน่ง: เสาแดงมองทะลุกำแพง (SPEC 3.9) */
  function showReveal(positions: { x: number; z: number }[], durationSec: number) {
    const pillars = positions.map((p) => {
      const m = CreateBox('reveal', { width: 0.3, depth: 0.3, height: 8 }, scene);
      m.material = marker;
      m.renderingGroupId = 1;
      m.position.set(p.x, 4, p.z);
      return m;
    });
    setTimeout(() => pillars.forEach((m) => m.dispose()), durationSec * 1000);
  }

  function setView(x: number, y: number, z: number, yaw: number, pitch: number, torchOn: boolean) {
    camera.position.set(x, y, z);
    camera.rotation.set(pitch, yaw, 0);
    ownTorch.setEnabled(torchOn);
    const dir = lookDirection(yaw, pitch);
    ownTorch.position.set(x, y - 0.15, z);
    ownTorch.direction.set(dir.x, dir.y, dir.z);
  }

  const resize = () => engine.resize();
  addEventListener('resize', resize);

  scene.onBeforeRenderObservable.add(limitFps);
  scene.onBeforeRenderObservable.add(applyResolution);
  scene.onBeforeRenderObservable.add(() => (flash.intensity *= Math.exp(-engine.getDeltaTime() / 28)));

  return {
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
