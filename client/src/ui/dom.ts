type Child = Node | string | false | undefined;

/** สร้าง element โดยใส่ข้อความเป็น text node เสมอ (ชื่อผู้เล่นมาจากคนอื่น) */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter((c): c is Node | string => !!c));
  return element;
}
