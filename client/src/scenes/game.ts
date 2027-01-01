import type { Room } from '../net/connection.ts';
import { combat, flashlight, items as itemCfg, match as rules, movement, net, voice as voiceCfg } from '@game/shared/config.ts';
import { lookDirection, rayPlayer, rayWorld } from '@game/shared/combat.ts';
import { map } from '@game/shared/map.ts';
import { ClientMessage, type DeathMessage, type ItemEntry, type ServerMessages, type WeaponSlot } from '@game/shared/messages.ts';
import { Button, FIXED_DT, sprinted, stepMovement, surfaceUnder, type Input, type MoveState } from '@game/shared/movement.ts';
import { decodeSnapshot, type OtherSnapshot, type Snapshot } from '@game/shared/snapshot.ts';
import { modBit, modIds, spreadOf, statsOf, weapons, type ModId } from '@game/shared/weapons.ts';
import { on } from '../net/connection.ts';
import { sample } from '../net/interpolation.ts';
import { createControls } from '../player/controls.ts';
import { Gun } from '../player/gun.ts';
import { createTouch } from '../player/touch.ts';
import { play, playCasing, playImpact, playShot, playStep, setEar, startAmbience, unlockAudio } from '../audio/engine.ts';
import { ignoreLoudFor, micEvents, micLevel, micOn } from '../audio/mic.ts';
import { createSpeech } from '../audio/speech.ts';
import { createVoice } from '../audio/voice.ts';
import { showScare } from '../horror/jumpscare.ts';
import { isTouch } from '../settings.ts';
import { createHud } from '../ui/hud.ts';
import { toast } from '../ui/overlay.ts';
import { t } from '../i18n/index.ts';
import { createWorld, HIP_FOV } from './world.ts';

const SPRINT_OUT = Math.round(combat.sprintOutSec * net.tickRate); // กติกาเดียวกับเซิร์ฟเวอร์ (match.ts)
const isMod = (kind: string): kind is ModId => (modIds as readonly string[]).includes(kind);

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
  const speech = createSpeech(volumes);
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
  const gun = new Gun();
  let batch: Input[] = [];
  let sprintSeq = -Infinity;
  let sent: number[] = []; // seq ของนัดที่เซิร์ฟเวอร์ยังไม่นับ ใช้หักกระสุนล่วงหน้า
  let busyUntil = 0; // รอเซิร์ฟเวอร์ยืนยันรีโหลดหรือสลับปืน
  let lastPitch = 0;
  let eyeY: number | undefined; // ความสูงตาแบบนุ่ม: ขึ้นบันไดและย่อไม่กระตุก
  let watching = 0;

  const nearestItem = () => {
    if (!latest || !predicted) return null;
    const me = latest.self;
    const at = predicted;
    const usable = (i: ItemEntry) =>
      i.kind === 'med' ? !me.hasMed
      : isMod(i.kind) ? !(me.mods & modBit(i.kind))
      : i.kind !== me.primary || me.reserve < weapons[i.kind].reserve;
    const distance = (i: ItemEntry) => Math.hypot(i.x - at.x, i.y - at.y, i.z - at.z);
    return items.filter((i) => usable(i) && distance(i) <= itemCfg.pickupRadius).sort((a, b) => distance(a) - distance(b))[0] ?? null;
  };

  const flushInputs = () => {
    if (batch.length > 0) room.send(ClientMessage.input, batch);
    batch = [];
  };
  const ammoLeft = () => (latest ? latest.self.ammo - sent.length : 0);

  /** ยิงหนึ่งนัด: แสดงผลทันที ส่วนการโดนรอเซิร์ฟเวอร์ */
  function shoot(now: number) {
    const me = latest!.self;
    const stats = statsOf(me.weapon, me.mods);
    flushInputs(); // เซิร์ฟเวอร์ต้องเดินถึง seq นี้ก่อนคิดนัดนี้
    room.send(ClientMessage.fire, { seq, renderTick: Math.round(renderTick), yaw: controls.look.yaw + gun.yaw, pitch: aimPitch() });
    sent.push(seq);
    playShot(me.weapon, !stats.flash, null, stats.hearRadius);
    ignoreLoudFor(250);
    gun.shot(now, stats);
    world.kick();
    const muzzle = world.ownMuzzle(me.weapon);
    if (stats.flash) world.muzzleFlash(muzzle.x, muzzle.y, muzzle.z);
    world.effects.casing(muzzle.x, muzzle.y, muzzle.z, controls.look.yaw, predicted!.y);
    playCasing(surfaceUnder(predicted!, map));
  }
  const aimPitch = () => Math.max(-1.5, Math.min(1.5, controls.look.pitch + gun.pitch));

  const handlers = {
    fire() {
      const me = latest?.self;
      if (!me?.alive || me.healing) return;
      if (ammoLeft() > 0) return gun.press(performance.now());
      if (me.reloading || performance.now() < busyUntil) return;
      play('empty');
      handlers.reload();
    },
    reload() {
      const me = latest?.self;
      if (!me?.alive || me.reloading || performance.now() < busyUntil) return;
      if (ammoLeft() >= statsOf(me.weapon, me.mods).mag || (me.weapon === me.primary && me.reserve === 0)) return;
      room.send(ClientMessage.reload);
      busyUntil = performance.now() + 250;
      play('reload');
    },
    flashlight() {
      room.send(ClientMessage.flashlight);
      play('empty', 0.6);
    },
    pickup: () => nearestItem() && room.send(ClientMessage.pickup),
    heal: () => room.send(ClientMessage.heal),
    weapon: (slot: WeaponSlot) => room.send(ClientMessage.switchWeapon, slot),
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
    const own = m.id === myId;
    if (own && latest?.self.alive) {
      const muzzle = world.ownMuzzle(m.weapon);
      world.effects.tracer(muzzle.x, muzzle.y, muzzle.z, m.end);
    } else if (m.from) {
      const [x, y, z] = m.from;
      playShot(m.weapon, m.quiet, { x, y, z }, m.quiet ? statsOf(m.weapon, modBit('suppressor')).hearRadius : weapons[m.weapon].hearRadius);
      if (!m.quiet) {
        world.muzzleFlash(x, y, z);
        world.effects.tracer(x, y - 0.15, z, m.end);
      }
    }
    for (const i of m.impacts) {
      world.effects.impact(i);
      playImpact(i.surface, ...i.at);
    }
  });
  on(room, 'jumpscare', (m) => {
    showScare(m.variant);
    play((['scare0', 'scare1', 'scare2'] as const)[m.variant % 3], 0.75);
    ignoreLoudFor(850);
  });
  on(room, 'voice', (bytes) => voice.receive(bytes));
  let wasDawn: boolean | undefined;
  on(room, 'night', (m) => {
    hud.night(t(m.dawn ? 'night.dawnHud' : 'night.hud', { night: m.night, total: m.total }), !m.dawn);
    if (wasDawn === m.dawn) return; // กลับเข้าห้องหลังหลุด
    toast(m.dawn ? t(m.night === 1 ? 'night.prep' : 'night.dawn', { night: m.night - 1 }) : t('night.start', { night: m.night }), m.dawn ? 'ok' : 'warn');
    wasDawn = m.dawn;
  });
  on(room, 'speech', (m) => {
    const text = t(`bot.${m.line}.${m.variant as 0 | 1 | 2}`);
    const side = speech.say(m, text);
    if (side !== null) hud.subtitle(names.get(m.id) ?? '?', text, side, m.yell);
  });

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
    const surface = surfaceUnder(at, map);
    if (own) playStep(surface, sprinting ? 0.5 : 0.25);
    else playStep(surface, sprinting ? 1 : 0.6, { x: at.x, y: at.y + 0.3, z: at.z, full: 1, silent: sprinting ? 22 : 12 });
  }

  let breathAt = 0;
  let crackAt = 0;
  function listenerSounds(l: Snapshot['listener']) {
    if (!l) return;
    const now = performance.now();
    const at = { x: l.x, y: l.y + 2, z: l.z, full: 2, silent: 26 };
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
    const dir = lookDirection(controls.look.yaw + gun.yaw, aimPitch());
    const wall = rayWorld(origin, dir, map, net.interestRadius);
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
    if (latest && latest.self.weapon !== s.self.weapon) {
      gun.reset();
      gun.delay(performance.now(), weapons[s.self.weapon].equipSec * 1000);
      play('bolt', 0.6);
      sent = [];
      busyUntil = 0;
    }
    latest = s;
    sent = sent.filter((shot) => shot > s.ack);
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
    if (m.target !== myId) world.flinch(m.target);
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
    const now = performance.now();
    const stats = statsOf(me.weapon, me.mods);
    const trigger = controls.firing() && ammoLeft() > 0;
    // แรงดีดหักกับการลากเมาส์ลงของผู้เล่นก่อน
    controls.look.pitch -= gun.absorb(controls.look.pitch - lastPitch);
    lastPitch = controls.look.pitch;

    debt += dt;
    while (debt >= FIXED_DT) {
      debt -= FIXED_DT;
      if (!me.alive) continue;
      let buttons = controls.buttons();
      if (gun.wants(now, { trigger, stats })) buttons &= ~Button.sprint; // อยากยิง = หยุดวิ่งให้เอง
      const input: Input = { seq: ++seq, buttons, yaw: controls.look.yaw + gun.yaw, pitch: aimPitch() };
      batch.push(input);
      if (batch.length >= net.inputBatch) flushInputs();
      pending.push(input);
      if (pending.length > net.tickRate * 2) pending.shift();
      previous = predicted;
      predicted = stepMovement(predicted, input, map);
      if (sprinted(previous, predicted)) sprintSeq = seq;
    }

    // ดูผู้เล่นอื่นช้ากว่าเซิร์ฟเวอร์ 100 ms เพื่อความลื่น
    const target = latest.tick - (net.interpolationMs / 1000) * net.tickRate;
    renderTick += dt * net.tickRate;
    renderTick += (target - renderTick) * Math.min(1, dt * 2);
    const { others, listener } = sample(buffer, renderTick);
    seen = others;
    if (me.alive) {
      const busy = me.reloading || me.healing || now < busyUntil;
      const aiming = !busy && (controls.buttons() & Button.aim) !== 0;
      if (gun.update(dt, now, { stats, trigger, aiming, blocked: busy || ammoLeft() <= 0 || seq - sprintSeq < SPRINT_OUT })) shoot(now);
      if (controls.firing() && stats.auto && ammoLeft() <= 0 && !busy) handlers.reload(); // กดค้างจนหมดแม็ก
    }

    let gap = 0;
    let watched: (typeof others)[number] | undefined;
    if (me.alive) {
      const k = debt / FIXED_DT;
      const at = (axis: 'x' | 'y' | 'z') => previous![axis] + (predicted![axis] - previous![axis]) * k;
      const eye = predicted.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
      const here = { x: at('x'), y: at('y'), z: at('z'), crouching: predicted.crouching };
      // ลอยอยู่ให้ตาตามตัวทันที อยู่บนพื้นค่อยเกลี่ย
      const wantY = here.y + eye;
      eyeY = eyeY === undefined || predicted.vy !== 0 ? wantY : eyeY + (wantY - eyeY) * (1 - Math.exp(-dt * 20));
      const yaw = controls.look.yaw + gun.yaw;
      const pitch = aimPitch();
      const smooth = gun.aim * gun.aim * (3 - 2 * gun.aim);
      const fov = HIP_FOV + (stats.adsFov - HIP_FOV) * smooth;
      const zoom = Math.tan(fov / 2) / Math.tan(HIP_FOV / 2);
      setEar(here.x, eyeY, here.z, yaw);
      footsteps(myId, here, dt, true);
      const speed = Math.hypot(predicted.vx, predicted.vz);
      const room = rayWorld({ x: here.x, y: eyeY, z: here.z }, lookDirection(yaw, pitch), map, 1);
      world.setView(here.x, eyeY, here.z, yaw, pitch, me.flashlight, fov);
      world.drawHand({ weapon: me.weapon, suppressed: (me.mods & modBit('suppressor')) !== 0, busy: me.reloading || me.healing, aim: smooth, speed, room }, dt);
      const cone = spreadOf(stats, { aim: gun.aim, speed, airborne: predicted.vy !== 0, crouching: predicted.crouching, bloom: gun.bloom });
      gap = (Math.tan((cone * Math.PI) / 180) / Math.tan(fov / 2)) * (innerHeight / 2);
      controls.setAimScale(zoom * (touch && aimingAtVisible(predicted, others, me.flashlight) ? 0.5 : 1));
    } else {
      world.drawHand(null, dt);
      // หลังตาย: มุมมองผู้รอดเท่านั้น (SPEC 3.10)
      const alive = others.filter((p) => p.alive);
      watched = alive[((watching % alive.length) + alive.length) % alive.length];
      if (watched) {
        const eye = watched.crouching ? movement.crouchEyeHeight : movement.eyeHeight;
        world.setView(watched.x, watched.y + eye, watched.z, watched.yaw, watched.pitch, watched.flashlight);
        setEar(watched.x, watched.y + eye, watched.z, watched.yaw);
      }
    }
    for (const p of others) if (p.alive) footsteps(p.id, p, dt, p.id === watched?.id);
    world.drawOthers(others, watched?.id ?? null, dt);
    world.drawListener(listener, dt);
    listenerSounds(listener);
    world.effects.update(dt);
    const pick = nearestItem();
    touch?.update(latest, !!pick);
    hud.update(latest, { locked: controls.locked(), watching: watched && names.get(watched.id), mic: micOn() ? micLevel() : null, canPick: pick?.kind ?? null, gap, aim: gun.aim });
    world.scene.render();
  });

  // iOS หยุดเสียงเมื่อสลับแอป: ปลุกเมื่อแตะครั้งต่อไป
  addEventListener('pointerdown', unlockAudio);

  const dispose = () => {
    removeEventListener('pointerdown', unlockAudio);
    micEvents.loud = micEvents.frame = undefined;
    stopAmbience();
    voice.dispose();
    speech.dispose();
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
