// เส้นกระสุน รอยกระสุน สะเก็ด และปลอกกระสุน: จองไว้ครบตั้งแต่ต้นแล้ววนใช้ ไม่สร้างใหม่ตอนยิง
import '@babylonjs/core/Meshes/instancedMesh';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Impact } from '@game/shared/messages.ts';
import { surfaces } from '@game/shared/surfaces.ts';

interface Piece {
  mesh: InstancedMesh;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  floor: number;
}

export function createEffects(scene: Scene, high: boolean) {
  const glow = (name: string, color: Color3) => {
    const m = new StandardMaterial(name, scene);
    m.emissiveColor = color;
    m.disableLighting = true;
    return m;
  };
  function pool(source: Mesh, count: number) {
    source.isVisible = false;
    source.isPickable = false;
    const list = Array.from({ length: count }, (_, i): Piece => {
      const mesh = source.createInstance(`${source.name}${i}`);
      mesh.setEnabled(false);
      mesh.isPickable = false;
      return { mesh, life: 0, vx: 0, vy: 0, vz: 0, floor: 0 };
    });
    let next = 0;
    return {
      list,
      take(life: number): Piece {
        const p = list[next];
        next = (next + 1) % count;
        p.life = life;
        p.mesh.setEnabled(true);
        return p;
      },
    };
  }

  const tracerBox = CreateBox('tracer', { size: 1 }, scene);
  tracerBox.material = glow('tracer', new Color3(1, 0.85, 0.5));
  const tracers = pool(tracerBox, 24);

  const hole = CreateDisc('hole', { radius: 0.045, tessellation: 8, sideOrientation: 2 }, scene);
  const holeLook = glow('hole', new Color3(0.01, 0.01, 0.012));
  holeLook.zOffset = -2; // ไม่กะพริบกับผนัง
  hole.material = holeLook;
  const holes = pool(hole, high ? 96 : 32);

  const chip = CreateBox('chip', { size: 1 }, scene);
  const chipLook = new StandardMaterial('chip', scene);
  chipLook.specularColor = Color3.Black();
  chipLook.emissiveColor = new Color3(0.1, 0.1, 0.1);
  chip.material = chipLook;
  chip.registerInstancedBuffer('color', 4);
  chip.instancedBuffers.color = new Color4(1, 1, 1, 1);
  const chips = pool(chip, high ? 72 : 24);
  for (const c of chips.list) c.mesh.instancedBuffers.color = new Color4(1, 1, 1, 1);

  const shell = CreateCylinder('casing', { diameter: 0.011, height: 0.026, tessellation: 8 }, scene);
  const brass = new StandardMaterial('brass', scene);
  brass.diffuseColor = new Color3(0.8, 0.6, 0.25);
  brass.emissiveColor = new Color3(0.03, 0.02, 0.008);
  shell.material = brass;
  const casings = pool(shell, 16);

  const spread = () => Math.random() - 0.5;
  const target = new Vector3();

  function fall(list: Piece[], dt: number, gravity: number, onLand?: (p: Piece) => void) {
    for (const p of list) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy -= gravity * dt;
      const at = p.mesh.position;
      at.x += p.vx * dt;
      at.y += p.vy * dt;
      at.z += p.vz * dt;
      if (at.y > p.floor) {
        p.mesh.rotation.x += dt * 14;
        continue;
      }
      at.y = p.floor;
      if (p.vy < -0.6) onLand?.(p);
      p.vy = p.vy < -0.6 ? -p.vy * 0.3 : 0;
      p.vx *= 0.4;
      p.vz *= 0.4;
    }
  }

  return {
    tracer(x: number, y: number, z: number, end: readonly number[]) {
      target.set(end[0], end[1], end[2]);
      const length = Math.hypot(end[0] - x, end[1] - y, end[2] - z);
      if (length < 2) return;
      const { mesh } = tracers.take(0.06);
      mesh.position.set((x + end[0]) / 2, (y + end[1]) / 2, (z + end[2]) / 2);
      mesh.scaling.set(0.007, 0.007, length);
      mesh.lookAt(target);
    },
    impact({ at, normal, surface }: Impact) {
      if (surface !== 'flesh') {
        const { mesh } = holes.take(25);
        mesh.position.set(at[0] + normal[0] * 0.006, at[1] + normal[1] * 0.006, at[2] + normal[2] * 0.006);
        target.set(at[0] - normal[0], at[1] - normal[1], at[2] - normal[2]);
        mesh.lookAt(target);
      }
      const [r, g, b] = surfaces[surface].color;
      for (let i = 0; i < (high ? 6 : 3); i++) {
        const p = chips.take(0.3 + Math.random() * 0.25);
        p.mesh.position.set(at[0], at[1], at[2]);
        const size = 0.012 + Math.random() * 0.025;
        p.mesh.scaling.set(size, size, size);
        p.mesh.instancedBuffers.color.set(r, g, b, 1);
        p.vx = normal[0] * 2 + spread() * 2.4;
        p.vy = normal[1] * 2 + Math.random() * 1.8;
        p.vz = normal[2] * 2 + spread() * 2.4;
        p.floor = 0.01;
      }
    },
    /** ปลอกกระเด็นไปทางขวาของคนยิง */
    casing(x: number, y: number, z: number, yaw: number, floor: number) {
      const p = casings.take(3);
      p.mesh.position.set(x, y, z);
      const out = 1.4 + Math.random() * 0.8;
      p.vx = Math.cos(yaw) * out + spread() * 0.4;
      p.vy = 1.6 + Math.random() * 0.6;
      p.vz = -Math.sin(yaw) * out + spread() * 0.4;
      p.floor = floor + 0.01;
      p.mesh.rotation.y = yaw + spread();
    },
    update(dt: number) {
      for (const p of tracers.list) if (p.life > 0 && (p.life -= dt) <= 0) p.mesh.setEnabled(false);
      for (const p of holes.list) if (p.life > 0 && (p.life -= dt) <= 0) p.mesh.setEnabled(false);
      fall(chips.list, dt, 12);
      fall(casings.list, dt, 9.8);
    },
  };
}
