import type { Room } from '../net/connection.ts';
import { combat, flashlight, items as itemCfg, match as rules, movement, net, voice as voiceCfg } from '@game/shared/config.ts';
import { lookDirection, rayPlayer, rayWorld } from '@game/shared/combat.ts';
import { map } from '@game/shared/map.ts';
import { ClientMessage, type DeathMessage, type ItemEntry, type ServerMessages } from '@game/shared/messages.ts';
import { FIXED_DT, stepMovement, type Input, type MoveState } from '@game/shared/movement.ts';
import { decodeSnapshot, type OtherSnapshot, type Snapshot } from '@game/shared/snapshot.ts';
import { on } from '../net/connection.ts';
import { sample } from '../net/interpolation.ts';
import { createControls } from '../player/controls.ts';
import { createTouch } from '../player/touch.ts';
import { play, setEar, startAmbience, unlockAudio } from '../audio/engine.ts';
import { ignoreLoudFor, micEvents, micLevel, micOn } from '../audio/mic.ts';
import { createVoice } from '../audio/voice.ts';
import { showScare } from '../horror/jumpscare.ts';
import { isTouch } from '../settings.ts';
import { createHud } from '../ui/hud.ts';
import { toast } from '../ui/overlay.ts';
import { t } from '../i18n/index.ts';
import { createWorld } from './world.ts';

export interface GameActions {
  /** เปิดเมนูพัก เกมยังเดินต่อ ปิดด้วย resume() */
  pause(volumes: Map<number, number>, alive: boolean): void;
  /** ผู้เล่นตาย แสดงหน้าตายแล้วเรียก spectate() ถ้าจะดูต่อ */
  died(death: DeathMessage | undefined): void;
  toRooms(): void;
}

/** ฉากระหว่างเล่น: ส่งการควบคุม คาดการณ์ตัวเอง และวาดสิ่งที่เซิร์ฟเวอร์บอก */
export function startGame(room: Room, myId: number, names: Map<number, string>, actions: GameActions) {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const world = createWorld(canvas);
  const volumes = new Map<number, number>(); // ความดังเสียงแชทรายคน
  let covered = false; // เมนูหรือหน้าตายบังอยู่
  let dead = false;
  let death: DeathMessage | undefined;
  const cover = (on: boolean) => {
    covered = on;
    controls.setPaused(on);
    hud.cover(on);
    touch?.cover(on);
  };
  const openMenu = () => {
    if (covered) return;
    cover(true);
    actions.pause(volumes, latest?.self.alive ?? true);
  };
  const cycle = (step: 1 | -1) => void (watching += step);
  const loudWarning = () => {
    toast(t('tooLoud'), 'warn');
    ignoreLoudFor(600);
  };
  const hud = createHud(document.querySelector<HTMLElement>('#hud')!, { menu: openMenu, cycle, toRooms: actions.toRooms });
  const stopAmbience = startAmbience();
  let items: ItemEntry[] = [];
  let seen: OtherSnapshot[] = [];
  const voice = createVoice((id) => seen.find((p) => p.id === id), volumes);
  micEvents.loud = () => {
    room.send(ClientMessage.loud);
    if (latest?.self.alive) loudWarning();
  };
  micEvents.frame = (bytes) => bytes.length <= voiceCfg.maxFrameBytes && room.connection.isOpen && room.sendBytes(ClientMessage.voice, bytes);

  const buffer: Snapshot[] = [];
  let latest: Snapshot | undefined;
  let predicted: MoveState | undefined;
  let previous: MoveState | undefined;
  let pending: Input[] = [];
  let seq = 0;
  let renderTick = 0;
  let debt = 0;
  let nextShotAt = 0;
  let watching = 0;

  const nearestItem = () => {
    if (!latest || !predicted) return null;
    const me = latest.self;
    const at = predicted;
    const usable = (i: ItemEntry) => (i.kind === 'med' ? !me.hasMed : !me.hasRifle || me.reserve < combat.weapons.rifle.reserve);
    const distance = (i: ItemEntry) => Math.hypot(i.x - at.x, i.y - at.y, i.z - at.z);
    return items.filter((i) => usable(i) && distance(i) <= itemCfg.pickupRadius).sort((a, b) => distance(a) - distance(b))[0] ?? null;
  };

  const handlers = {
    fire() {
      const me = latest?.self;
      if (!me?.alive) return;
      if (performance.now() < nextShotAt || me.reloading || me.healing) return;
      if (me.ammo === 0) {
        nextShotAt = performance.now() + 300;
        play('empty');
        return handlers.reload();
      }
      const weapon = me.rifle ? 'rifle' : 'pistol';
      nextShotAt = performance.now() + 60_000 / combat.weapons[weapon].rpm;
      const { yaw, pitch } = controls.look;
      room.send(ClientMessage.fire, { seq, renderTick: Math.round(renderTick), yaw, pitch });
      play(weapon, 0.8);
      ignoreLoudFor(250);
      world.kick();
      const dir = lookDirection(yaw, pitch);
      if (predicted) world.muzzleFlash(predicted.x + dir.x, predicted.y + movement.eyeHeight + dir.y, predicted.z + dir.z);
    },
    reload() {
      const me = latest?.self;
      if (!me?.alive || me.reloading || me.ammo === combat.weapons[me.rifle ? 'rifle' : 'pistol'].mag || (me.rifle && me.reserve === 0)) return;
      room.send(ClientMessage.reload);
      play('reload');
    },
    flashlight() {
      room.send(ClientMessage.flashlight);
      play('empty', 0.6);
    },
    pickup: () => nearestItem() && room.send(ClientMessage.pickup),
    heal: () => room.send(ClientMessage.heal),
    weapon: (name: 'pistol' | 'rifle') => room.send(ClientMessage.switchWeapon, name),
    menu: openMenu,
    cycle,
  };
  const controls = createControls(canvas, handlers);
  const touch = isTouch ? createTouch(controls, handlers) : undefined;

  on(room, 'items', (list) => {
    items = list;
    world.drawItems(list);
  });
  on(room, 'shot', (m) => {
    play(m.weapon, 1, { x: m.x, z: m.z, full: 4, silent: net.interestRadius });
    world.muzzleFlash(m.x, m.y + movement.eyeHeight, m.z);
  });
  on(room, 'jumpscare', (m) => {
    showScare(m.variant);
    play((['scare0', 'scare1', 'scare2'] as const)[m.variant % 3], 0.75);
    ignoreLoudFor(850);
  });
  on(room, 'voice', (bytes) => voice.receive(bytes));

  // เสียงฝีเท้าคำนวณจากระยะที่เดินจริง ย่อตัวแล้วเงียบ
  const strides = new Map<number, { x: number; z: number; walked: number }>();
  function footsteps(id: number, at: { x: number; y: number; z: number; crouching: boolean }, dt: number, own: boolean) {
    const s = strides.get(id);
    if (!s) return void strides.set(id, { x: at.x, z: at.z, walked: 0 });
    const moved = Math.hypot(at.x - s.x, at.z - s.z);
    Object.assign(s, { x: at.x, z: at.z });
    if (at.crouching || moved > 1) return;
    s.walked += moved;
    const sprinting = moved / Math.max(dt, 1e-3) > movement.walkSpeed * 1.2;
    if (s.walked < (sprinting ? 2.1 : 1.5)) return;
    s.walked = 0;
    if (own) play('step', sprinting ? 0.5 : 0.25);
    else play('step', sprinting ? 1 : 0.6, { x: at.x, z: at.z, full: 1, silent: sprinting ? 22 : 12 });
  }

  let breathAt = 0;
  let crackAt = 0;
  function listenerSounds(l: Snapshot['listener']) {
    if (!l) return;
    const now = performance.now();
    const at = { x: l.x, z: l.z, full: 2, silent: 26 };
    if (now > breathAt) {
      breathAt = now + (l.chasing ? 900 : 2300);
      play('breath', l.chasing ? 1.6 : 1.1, at);
    }
    if (l.moving && now > crackAt) {
      crackAt = now + (l.chasing ? 260 : 900) + Math.random() * 300;
      play('crack', 1, at);
    }
  }

  /** เป้าอยู่บนคนที่มองเห็นได้จริงเท่านั้น จึงไม่เผยคนที่ซ่อนในความมืด */
  function aimingAtVisible(me: MoveState, others: OtherSnapshot[], torch: boolean): boolean {
    const origin = { x: me.x, y: me.y + (me.crouching ? movement.crouchEyeHeight : movement.eyeHeight), z: me.z };
    const dir = lookDirection(controls.look.yaw, controls.look.pitch);
    const wall = rayWorld(origin, dir, map);
    return others.some((p) => {
      if (!p.alive) return false;
      const d = rayPlayer(origin, dir, p, p.crouching);
      return d < wall && (p.flashlight || (torch && d < flashlight.range));
    });
  }

  on(room, 'snapshot', (bytes: ServerMessages['snapshot']) => {
    const s = decodeSnapshot(bytes);
    // ไม่ใช้ไมค์: มาตรวัดเต็มแล้วเซิร์ฟเวอร์รีเซ็ตเป็น 0 = เรียกผู้ฟังแล้ว
    if (!micOn() && s.self.alive && latest && latest.self.noise > 60 && s.self.noise < 5) loudWarning();
    latest = s;
    buffer.push(s);
    if (buffer.length > net.snapshotRate) buffer.shift();
    // แก้ตามเซิร์ฟเวอร์ แล้วเล่นปุ่มที่เซิร์ฟเวอร์ยังไม่ได้รับซ้ำ
    pending = pending.filter((i) => i.seq > s.ack);
    predicted = pending.reduce<MoveState>((state, input) => stepMovement(state, input, map), s.self);
    previous ??= predicted;
    if (Math.abs(renderTick - s.tick) > net.tickRate) renderTick = s.tick;
    if (!s.self.alive && !dead) {
      dead = true;
      controls.setSpectating();
      cover(true);
      actions.died(death);
    }
  });
  on(room, 'hit', (m) => {
    if (m.shooter === myId) {
      hud.flashHit();
      play('hit');
    }
    if (m.target === myId) {
      hud.flashHurt();
      play('hurt');
    }
  });
  on(room, 'reveal', (m) => {
    world.showReveal(m.positions.filter((p) => p.id !== myId), m.durationSec);
    if (m.durationSec >= rules.revealSec) toast(t('revealed'), 'warn'); // ช่วงต่อเวลาส่งทุกวินาที ไม่ต้องเตือนซ้ำ
  });
  on(room, 'phase', (m) => m.phase === 'OVERTIME' && toast(t('overtimeWarn'), 'warn'));
  on(room, 'death', (m) => {
    if (m.target === myId) death = m;
    else toast(t(m.cause === 'left' ? 'playerLeft' : 'eliminated', { name: names.get(m.target) ?? '?' }), m.cause === 'left' ? 'warn' : 'info');
  });

  world.engine.runRenderLoop(() => {
    const dt = Math.min(world.engine.getDeltaTime() / 1000, 0.25);
    if (!latest || !predicted || !previous) return world.scene.render();
    const me = latest.self;

    debt += dt;
    while (debt >= FIXED_DT) {
      debt -= FIXED_DT;
      if (!me.alive) continue;
      const input: Input = { seq: ++seq, buttons: controls.buttons(), yaw: controls.look.yaw, pitch: controls.look.pitch };
      room.send(ClientMessage.input, input);
      pending.push(input);
      if (pending.length > net.tickRate * 2) pending.shift();
      previous = predicted;
      predicted = stepMovement(predicted, input, map);
    }

    // ดูผู้เล่นอื่นช้ากว่าเซิร์ฟเวอร์ 100 ms เพื่อความลื่น
    const target = latest.tick - (net.interpolationMs / 1000) * net.tickRate;
    renderTick += dt * net.tickRate;
    renderTick += (target - renderTick) * Math.min(1, dt * 2);
    const { others, listener } = sample(buffer, renderTick);
    seen = others;
    if (me.alive && me.rifle && controls.firing()) handlers.fire(); // ไรเฟิลยิงต่อเนื่อง

    let watched: (typeof others)[number] | undefined;
    if (me.alive) {
      const k = debt / FIXED_DT;
      const at = (axis: 'x' | 'y' | 'z') => previous![axis] + (predicted![axis] - previous![axis]) * k;
      const eye = predicted.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
      const here = { x: at('x'), y: at('y'), z: at('z'), crouching: predicted.crouching };
      world.setView(here.x, here.y + eye, here.z, controls.look.yaw, controls.look.pitch, me.flashlight);
      setEar(here.x, here.z, controls.look.yaw);
      footsteps(myId, here, dt, true);
      const speed = Math.hypot(predicted.x - previous.x, predicted.z - previous.z) / FIXED_DT;
      world.drawHand(true, me.rifle, me.reloading || me.healing, speed, dt);
      if (touch) controls.setAimScale(aimingAtVisible(predicted, others, me.flashlight) ? 0.5 : 1);
    } else {
      world.drawHand(false, false, false, 0, dt);
      // หลังตาย: มุมมองผู้รอดเท่านั้น (SPEC 3.10)
      const alive = others.filter((p) => p.alive);
      watched = alive[((watching % alive.length) + alive.length) % alive.length];
      if (watched) {
        const eye = watched.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
        world.setView(watched.x, watched.y + eye, watched.z, watched.yaw, watched.pitch, watched.flashlight);
        setEar(watched.x, watched.z, watched.yaw);
      }
    }
    for (const p of others) if (p.alive) footsteps(p.id, p, dt, p.id === watched?.id);
    world.drawOthers(others, watched?.id ?? null, dt);
    world.drawListener(listener, dt);
    listenerSounds(listener);
    const pick = nearestItem();
    touch?.update(latest, !!pick);
    hud.update(latest, { locked: controls.locked(), watching: watched && names.get(watched.id), mic: micOn() ? micLevel() : null, canPick: pick?.kind ?? null });
    world.scene.render();
  });

  // iOS หยุดเสียงเมื่อสลับแอป: ปลุกเมื่อแตะครั้งต่อไป
  addEventListener('pointerdown', unlockAudio);

  const dispose = () => {
    removeEventListener('pointerdown', unlockAudio);
    micEvents.loud = micEvents.frame = undefined;
    stopAmbience();
    voice.dispose();
    touch?.dispose();
    controls.dispose();
    hud.dispose();
    world.dispose();
  };
  return {
    dispose,
    resume() {
      cover(false);
      if (!isTouch && !dead) controls.lock();
    },
    spectate: () => cover(false),
  };
}
