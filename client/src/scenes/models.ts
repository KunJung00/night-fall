// โมเดลทั้งหมดประกอบจากรูปทรงพื้นฐาน ใช้ instance ร่วมกันเพื่อให้ draw call ต่ำ
import '@babylonjs/core/Meshes/instancedMesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

type MakeMaterial = (name: string, color: Color3) => StandardMaterial;
type Vec = [number, number, number];

export function createModels(scene: Scene, material: MakeMaterial) {
  const jacket = material('jacket', new Color3(0.16, 0.18, 0.21));
  const trousers = material('trousers', new Color3(0.2, 0.19, 0.18));
  const face = material('face', new Color3(0.62, 0.5, 0.42));
  const metal = material('metal', new Color3(0.2, 0.21, 0.23));
  metal.emissiveColor = new Color3(0.018, 0.02, 0.024); // เห็นปืนตัวเองได้แม้ปิดไฟ
  const wood = material('stock', new Color3(0.36, 0.23, 0.13));
  const pale = material('pale', new Color3(0.36, 0.33, 0.31));
  const dark = material('void', new Color3(0.02, 0.01, 0.01));
  const cloth = material('medcloth', new Color3(0.78, 0.76, 0.7));
  cloth.emissiveColor = new Color3(0.05, 0.05, 0.045);
  const green = material('medmark', new Color3(0.15, 0.6, 0.3));
  green.emissiveColor = new Color3(0.02, 0.16, 0.06);

  // ต้นแบบซ่อนไว้ ของจริงเป็น instance
  const source = <T extends Mesh>(mesh: T, m: StandardMaterial): T => {
    mesh.material = m;
    mesh.isVisible = false;
    return mesh;
  };
  const cube = (m: StandardMaterial) => source(CreateBox(`cube-${m.name}`, { size: 1 }, scene), m);
  const limb = (m: StandardMaterial) => source(CreateCylinder(`limb-${m.name}`, { height: 1, diameterTop: 1, diameterBottom: 0.7, tessellation: 10 }, scene), m);
  const ball = (m: StandardMaterial) => source(CreateSphere(`ball-${m.name}`, { diameter: 1, segments: 10 }, scene), m);
  const parts = {
    torso: source(CreateCylinder('torso', { height: 1, diameterTop: 1, diameterBottom: 0.78, tessellation: 12 }, scene), jacket),
    sleeve: limb(jacket),
    leg: limb(trousers),
    head: ball(face),
    hood: ball(jacket),
    metal: cube(metal),
    wood: cube(wood),
    bone: limb(pale),
    skull: ball(pale),
    hole: ball(dark),
    cloth: cube(cloth),
    green: cube(green),
  };

  let serial = 0;
  function put(part: Mesh, parent: TransformNode, at: Vec, size: Vec, turn: Vec = [0, 0, 0]): AbstractMesh {
    const i = part.createInstance(`${part.name}-${serial++}`);
    i.parent = parent;
    i.position.set(...at);
    i.scaling.set(...size);
    i.rotation.set(...turn);
    return i;
  }
  function joint(parent: TransformNode, at: Vec): TransformNode {
    const j = new TransformNode(`joint-${serial++}`, scene);
    j.parent = parent;
    j.position.set(...at);
    return j;
  }

  function pistol(parent: TransformNode): TransformNode {
    const g = joint(parent, [0, 0, 0]);
    put(parts.metal, g, [0, 0.03, 0.06], [0.035, 0.045, 0.21]);
    put(parts.wood, g, [0, -0.04, -0.02], [0.032, 0.11, 0.045], [0.2, 0, 0]);
    put(parts.metal, g, [0, -0.005, 0.045], [0.012, 0.03, 0.05]);
    return g;
  }
  function rifle(parent: TransformNode): TransformNode {
    const g = joint(parent, [0, 0, 0]);
    put(parts.metal, g, [0, 0.02, 0.08], [0.045, 0.07, 0.34]);
    put(parts.metal, g, [0, 0.03, 0.42], [0.02, 0.02, 0.38]);
    put(parts.wood, g, [0, 0.01, 0.3], [0.05, 0.05, 0.2]);
    put(parts.wood, g, [0, -0.02, -0.2], [0.04, 0.1, 0.24], [0.12, 0, 0]);
    put(parts.metal, g, [0, -0.09, 0.1], [0.03, 0.16, 0.06], [-0.2, 0, 0]);
    put(parts.wood, g, [0, -0.07, -0.05], [0.03, 0.1, 0.04], [0.3, 0, 0]);
    return g;
  }

  function person() {
    const root = joint(null as unknown as TransformNode, [0, 0, 0]);
    put(parts.torso, root, [0, 1.13, 0], [0.46, 0.6, 0.28]);
    put(parts.head, root, [0, 1.55, 0.05], [0.2, 0.26, 0.22]);
    put(parts.hood, root, [0, 1.58, -0.02], [0.26, 0.28, 0.26]);
    const legs = [-0.1, 0.1].map((x) => {
      const hip = joint(root, [x, 0.84, 0]);
      put(parts.leg, hip, [0, -0.4, 0], [0.17, 0.82, 0.17]);
      put(parts.metal, hip, [0, -0.79, 0.05], [0.11, 0.09, 0.26]);
      return hip;
    });
    // แขนสองข้างยื่นจับปืน หมุนขึ้นลงตามทิศที่มอง
    const arms = joint(root, [0, 1.36, 0]);
    put(parts.sleeve, arms, [0.17, -0.09, 0.22], [0.11, 0.5, 0.11], [-1.25, -0.3, 0]);
    put(parts.sleeve, arms, [-0.13, -0.09, 0.24], [0.11, 0.54, 0.11], [-1.25, 0.45, 0]);
    const hands = joint(arms, [0.05, 0.0, 0.44]);
    const guns = { pistol: pistol(hands), rifle: rifle(hands) };
    let phase = 0;
    return {
      root,
      update(speed: number, dt: number, pitch: number, hasRifle: boolean) {
        phase += speed * dt * 2.6;
        const swing = Math.min(0.75, speed * 0.17);
        legs[0].rotation.x = Math.sin(phase) * swing;
        legs[1].rotation.x = -Math.sin(phase) * swing;
        arms.rotation.x = pitch;
        guns.pistol.setEnabled(!hasRifle);
        guns.rifle.setEnabled(hasRifle);
      },
    };
  }

  /** "ผู้ฟัง": สูง 2.4 ม. ผอม ไม่มีตา คอเอียง แขนยาวเกือบถึงพื้น */
  function listener() {
    const root = joint(null as unknown as TransformNode, [0, 0, 0]);
    const legs = [-0.11, 0.11].map((x) => {
      const hip = joint(root, [x, 1.15, 0]);
      put(parts.bone, hip, [0, -0.3, 0.03], [0.11, 0.62, 0.11], [-0.12, 0, 0]);
      put(parts.bone, hip, [0, -0.86, 0.02], [0.08, 0.6, 0.08], [0.1, 0, 0]);
      return hip;
    });
    const spine = joint(root, [0, 1.12, 0]);
    put(parts.bone, spine, [0, 0.4, 0], [0.38, 0.8, 0.2]);
    for (let i = 0; i < 4; i++) put(parts.hole, spine, [0, 0.35 + i * 0.1, 0.075], [0.25 - i * 0.01, 0.022, 0.05]);
    const arms = [-1, 1].map((side) => {
      const shoulder = joint(spine, [side * 0.2, 0.74, 0]);
      put(parts.bone, shoulder, [side * 0.05, -0.32, 0], [0.08, 0.68, 0.08], [0, 0, side * 0.12]);
      put(parts.bone, shoulder, [side * 0.08, -0.93, 0.06], [0.06, 0.62, 0.06], [-0.18, 0, 0]);
      for (let f = -1; f <= 1; f++) put(parts.bone, shoulder, [side * 0.08 + f * 0.03, -1.32, 0.13], [0.02, 0.26, 0.02], [-0.25, 0, f * 0.15]);
      return shoulder;
    });
    const neck = joint(spine, [0, 0.8, 0]);
    put(parts.bone, neck, [0, 0.09, 0], [0.09, 0.24, 0.09]);
    const head = joint(neck, [0, 0.2, 0]);
    put(parts.skull, head, [0, 0.13, 0.02], [0.21, 0.34, 0.24]);
    put(parts.hole, head, [0, 0.03, 0.11], [0.1, 0.13, 0.08]);
    put(parts.hole, head, [0.105, 0.14, 0], [0.03, 0.12, 0.09]); // รูหูใหญ่ผิดปกติ
    put(parts.hole, head, [-0.105, 0.14, 0], [0.03, 0.12, 0.09]);
    let phase = 0;
    let time = 0;
    return {
      root,
      update(speed: number, dt: number, chasing: boolean) {
        time += dt;
        phase += speed * dt * 1.9;
        const swing = Math.min(0.7, speed * 0.16);
        legs[0].rotation.x = Math.sin(phase) * swing;
        legs[1].rotation.x = -Math.sin(phase) * swing;
        spine.rotation.x = chasing ? 0.42 : 0.1 + Math.sin(time * 1.3) * 0.03;
        arms.forEach((a, i) => (a.rotation.x = chasing ? -1.5 + Math.sin(time * 9 + i * 2) * 0.12 : Math.sin(phase + i * Math.PI) * 0.18));
        // หยุดนิ่งแล้วเอียงคอเงี่ยหูฟัง
        const tilt = speed < 0.2 ? 0.95 : 0.5;
        neck.rotation.z += (tilt - neck.rotation.z) * Math.min(1, dt * 5);
        neck.rotation.y = speed < 0.2 ? Math.sin(time * 2.2) * 0.5 : 0;
      },
    };
  }

  function item(kind: 'rifle' | 'med'): TransformNode {
    const root = joint(null as unknown as TransformNode, [0, 0, 0]);
    if (kind === 'rifle') {
      const g = rifle(root);
      g.position.y = 0.05;
      g.rotation.z = Math.PI / 2;
    } else {
      put(parts.cloth, root, [0, 0.1, 0], [0.34, 0.2, 0.22]);
      put(parts.green, root, [0, 0.202, 0], [0.16, 0.012, 0.05]);
      put(parts.green, root, [0, 0.202, 0], [0.05, 0.012, 0.16]);
    }
    return root;
  }

  return { person, listener, item, pistol, rifle, joint };
}
