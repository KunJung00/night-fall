import en from './en.json';
import th from './th.json';

const tables = { th, en } as const;
export type Lang = keyof typeof tables;
export type Key = keyof typeof th;

let lang: Lang = localStorage.getItem('lang') === 'en' ? 'en' : 'th';

export const getLang = () => lang;

export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem('lang', next);
  document.documentElement.lang = next;
}

export function t(key: Key, values: Record<string, string | number> = {}): string {
  return (tables[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
}
