import type { CSSProperties } from 'react';

export type Background = { kind: 'none' } | { kind: 'preset'; value: string } | { kind: 'image'; value: string };

export interface Preset {
  id: string;
  label: string;
  css: string;
}

/** Calm, readable chat backgrounds. No purple anywhere. */
export const PRESETS: Preset[] = [
  { id: 'paper', label: 'Kağıt', css: 'linear-gradient(160deg,#ffffff 0%,#f6f7f9 100%)' },
  { id: 'sky', label: 'Gökyüzü', css: 'linear-gradient(160deg,#eff6ff 0%,#dbeafe 100%)' },
  { id: 'mint', label: 'Nane', css: 'linear-gradient(160deg,#ecfdf5 0%,#d1fae5 100%)' },
  { id: 'sand', label: 'Kum', css: 'linear-gradient(160deg,#fffbeb 0%,#fef3c7 100%)' },
  { id: 'slate', label: 'Gri', css: 'linear-gradient(160deg,#f8fafc 0%,#e2e8f0 100%)' },
  { id: 'rose', label: 'Gül', css: 'linear-gradient(160deg,#fff1f2 0%,#ffe4e6 100%)' },
  { id: 'midnight', label: 'Gece', css: 'linear-gradient(160deg,#0f172a 0%,#1e293b 100%)' },
];

export function parseBackground(raw?: string | null): Background {
  if (!raw) return { kind: 'none' };
  try {
    const parsed = JSON.parse(raw) as Background;
    if (parsed && (parsed.kind === 'preset' || parsed.kind === 'image') && typeof parsed.value === 'string') {
      return parsed;
    }
  } catch {
    /* legacy/plain value */
  }
  return { kind: 'none' };
}

export function serializeBackground(bg: Background): string {
  return bg.kind === 'none' ? '' : JSON.stringify(bg);
}

/** Inline style for the chat surface behind the messages. */
export function backgroundStyle(bg: Background, dark: boolean): CSSProperties | undefined {
  if (bg.kind === 'preset') {
    const preset = PRESETS.find((item) => item.id === bg.value);
    if (preset) return { backgroundImage: preset.css };
  }
  if (bg.kind === 'image') {
    const veil = dark ? 'rgba(15,23,42,0.78)' : 'rgba(255,255,255,0.76)';
    return {
      backgroundImage: `linear-gradient(${veil}, ${veil}), url("${bg.value.replace(/"/g, '%22')}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      backgroundAttachment: 'scroll',
    };
  }
  return undefined;
}

export function backgroundLabel(bg: Background): string {
  if (bg.kind === 'preset') return PRESETS.find((item) => item.id === bg.value)?.label || bg.value;
  if (bg.kind === 'image') return 'Fotoğraf';
  return 'Varsayılan';
}
