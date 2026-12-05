// Material 3 colour roles from Android's Material You palette.
//
// Android 12+ makes five tonal palettes from the wallpaper (accent1-3,
// neutral1-2), each in shades 0 (white) to 1000 (black). A shade is
// (100 - M3 tone) × 10, so tone 40 is shade 600. The roles below follow the
// standard Material 3 scheme: e.g. light primary = accent1 tone 40, dark
// primary = accent1 tone 80.
//
// Plain TypeScript (no React Native), so it can be tested in Node.
import type { SystemPalette } from '../../modules/reads-colors';

export interface M3Colors {
  primary: string; onPrimary: string; primaryContainer: string; onPrimaryContainer: string;
  secondary: string; onSecondary: string; secondaryContainer: string; onSecondaryContainer: string;
  tertiary: string; onTertiary: string; tertiaryContainer: string; onTertiaryContainer: string;
  error: string; onError: string; errorContainer: string; onErrorContainer: string;
  background: string; onBackground: string; surface: string; onSurface: string;
  surfaceVariant: string; onSurfaceVariant: string; outline: string; outlineVariant: string;
  inverseSurface: string; inverseOnSurface: string; inversePrimary: string;
  shadow: string; scrim: string; backdrop: string;
  surfaceDisabled: string; onSurfaceDisabled: string;
  elevation: { level0: string; level1: string; level2: string; level3: string; level4: string; level5: string };
}

// Error colours aren't part of the wallpaper palette: Material's baseline ones.
const ERROR = {
  light: { error: '#B3261E', onError: '#FFFFFF', errorContainer: '#F9DEDC', onErrorContainer: '#410E0B' },
  dark: { error: '#F2B8B5', onError: '#601410', errorContainer: '#8C1D18', onErrorContainer: '#F9DEDC' },
};

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `hex` at `alpha` opacity, as an rgba() string. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** `top` laid over `base` at `alpha`, as a solid colour (Paper wants solid surfaces). */
export function blend(base: string, top: string, alpha: number): string {
  const a = rgb(base);
  const t = rgb(top);
  const mix = a.map((v, i) => Math.round(v * (1 - alpha) + t[i] * alpha));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

/** Material 3 colours from the phone's palette, or null if it's incomplete. */
export function schemeFromPalette(p: SystemPalette | null, dark: boolean): M3Colors | null {
  if (!p) return null;
  // tone → colour, for one of the five palettes
  const t = (group: string) => (tone: number) => p[`${group}_${(100 - tone) * 10}`];
  const a1 = t('accent1'), a2 = t('accent2'), a3 = t('accent3'), n1 = t('neutral1'), n2 = t('neutral2');

  const accents = (f: typeof a1, name: 'primary' | 'secondary' | 'tertiary') => {
    const cap = name[0].toUpperCase() + name.slice(1);
    return dark
      ? { [name]: f(80), [`on${cap}`]: f(20), [`${name}Container`]: f(30), [`on${cap}Container`]: f(90) }
      : { [name]: f(40), [`on${cap}`]: f(100), [`${name}Container`]: f(90), [`on${cap}Container`]: f(10) };
  };

  const surface = dark ? n1(10) : n1(99) ?? n1(100);
  const onSurface = dark ? n1(90) : n1(10);
  const primary = dark ? a1(80) : a1(40);
  const base = {
    ...accents(a1, 'primary'),
    ...accents(a2, 'secondary'),
    ...accents(a3, 'tertiary'),
    ...(dark ? ERROR.dark : ERROR.light),
    background: surface,
    onBackground: onSurface,
    surface,
    onSurface,
    surfaceVariant: dark ? n2(30) : n2(90),
    onSurfaceVariant: dark ? n2(80) : n2(30),
    outline: dark ? n2(60) : n2(50),
    outlineVariant: dark ? n2(30) : n2(80),
    inverseSurface: dark ? n1(90) : n1(20),
    inverseOnSurface: dark ? n1(20) : n1(95),
    inversePrimary: dark ? a1(40) : a1(80),
    shadow: '#000000',
    scrim: '#000000',
  } as Record<string, string | undefined>;

  if (Object.values(base).some((v) => !v) || !surface || !onSurface || !primary) return null;

  return {
    ...(base as Record<string, string>),
    backdrop: withAlpha(n2(20) ?? '#000000', 0.4),
    surfaceDisabled: withAlpha(onSurface, 0.12),
    onSurfaceDisabled: withAlpha(onSurface, 0.38),
    // Raised surfaces are tinted with the primary colour (Material 3 "tonal elevation").
    elevation: {
      level0: 'transparent',
      level1: blend(surface, primary, 0.05),
      level2: blend(surface, primary, 0.08),
      level3: blend(surface, primary, 0.11),
      level4: blend(surface, primary, 0.12),
      level5: blend(surface, primary, 0.14),
    },
  } as M3Colors;
}
