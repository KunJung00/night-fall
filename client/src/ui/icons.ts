// ไอคอนเส้น 24×24 วาดเอง ใช้สีตามข้อความรอบข้าง
const PATHS = {
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.200v3M2.800 12h3M18.200 12h3M5.500 5.500l2.100 2.100M16.400 16.400l2.100 2.100M5.500 18.500l2.100-2.100M16.400 7.600l2.100-2.100"/><circle cx="12" cy="12" r="6.400"/>',
  book: '<path d="M4 5c3-1 6-.6 8 1 2-1.600 5-2 8-1v13c-3-1-6-.6-8 1-2-1.600-5-2-8-1zM12 6v13"/>',
  exit: '<path d="M14 4H5v16h9M10 12h11M17.500 8l4 4-4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-4 3-6.500 6.500-6.500s6.500 2.500 6.500 6.500M16 5a3.500 3.500 0 010 6.500M17.500 14c2.500.7 4 3 4 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.500 21c0-4.500 3.500-7 7.500-7s7.500 2.500 7.500 7"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  key: '<circle cx="8" cy="15" r="4.500"/><path d="M11.200 11.800L20 3M16.500 6.500l3 3"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="9" y="9" width="11" height="11"/><path d="M15 9V4H4v11h5"/>',
  check: '<path d="M4 12.500l5.500 5.500L20 6.500"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  crown: '<path d="M3 18.500h18M4 15.500L3 6l5 4 4-6.500L16 10l5-4-1 9.500z" fill="currentColor"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0013 0M12 18v3.500"/>',
  micOff: '<path d="M9 6a3 3 0 016 0v5M9 10v1a3 3 0 004.500 2.600M5.500 11.500a6.500 6.500 0 0010.500 5M12 18v3.500M3.500 3.500l17 17"/>',
  speaker: '<path d="M4 9.500v5h4l5 4.500V5L8 9.500zM16.500 9a4 4 0 010 6M19 6.500a8 8 0 010 11"/>',
  screen: '<rect x="3" y="4" width="18" height="12.500"/><path d="M8.500 20.500h7M12 16.500v4"/>',
  pad: '<rect x="2.500" y="6" width="19" height="12"/><path d="M6 9.500h.01M9.500 9.500h.01M13 9.500h.01M16.500 9.500h.01M7 14.500h10"/>',
  eye: '<path d="M2 12c3-5 6.500-7 10-7s7 2 10 7c-3 5-6.500 7-10 7s-7-2-10-7z"/><circle cx="12" cy="12" r="3"/>',
  retry: '<path d="M20 12a8 8 0 11-2.500-5.800M20 3v5h-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500h.01"/>',
  warn: '<path d="M12 3.500L22 20.500H2zM12 10v5M12 17.500h.01"/>',
  signal: '<path d="M4 20v-4M9.500 20v-8M15 20V8M20.500 20V4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  heart: '<path d="M12 2.500c3.500 5 6.500 8 6.500 12a6.500 6.500 0 01-13 0c0-4 3-7 6.500-12z" fill="currentColor" stroke="none"/>',
  run: '<circle cx="15.500" cy="4" r="1.800" fill="currentColor"/><path d="M5 10.500l4-3 4 1-3 5 4 2.500-1 5.500M10 13.500l-1.500 4H4M13 8.500l2.500 3h3.500"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.500V12l3.500 2"/>',
  flashlight: '<path d="M3.500 9.500h9l4-3h4v11h-4l-4-3h-9zM8 12h2"/>',
  med: '<rect x="3" y="7" width="18" height="13"/><path d="M9 7V4h6v3M12 10.500v6M9 13.500h6"/>',
  pistol: '<path d="M2.500 6.500h19v4.500h-9l-1.500 3H8.500L7 20H2.500l2-9h-2z" fill="currentColor" stroke="none"/>',
  rifle: '<path d="M1 9h3l1-1.500h9V9h9v1.800h-7V13h-2.500l1 5h-2.800l-1.200-5H9l-1.500 3.500H5L6 13l-5 2.500z" fill="currentColor" stroke="none"/>',
  smg: '<path d="M2 8h15V6.500h2V8h3v2h-6v1.500h-3l.500 8.500h-3L10 11.500H8L7 16H4.500l.800-4.500H2z" fill="currentColor" stroke="none"/>',
  reload: '<path d="M4 12a8 8 0 108-8H7.500M10.500 1L7 4l3.500 3M12 9v3.500h3"/>',
  crosshair: '<circle cx="12" cy="12" r="6.500"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>',
  crouch: '<path d="M5 6l7 6 7-6M5 13l7 6 7-6"/>',
  jump: '<path d="M5 18l7-6 7 6M5 11l7-6 7 6"/>',
  hand: '<path d="M7 12V6.500a1.500 1.500 0 013 0V11V4.500a1.500 1.500 0 013 0V11V5.500a1.500 1.500 0 013 0V12V8.500a1.500 1.500 0 013 0V15c0 4-2.500 6.500-6 6.500-3 0-4.500-1-6-3.500L4 13.500c1-1.500 2.200-1.200 3 0z"/>',
  rotate: '<rect x="7" y="2.500" width="10" height="16"/><path d="M3 15c0 4 3 6.500 7 6.500M7.500 19l2.500 2.500L7.500 24"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name]; // ค่าคงที่ในไฟล์นี้เท่านั้น
  return svg;
}
