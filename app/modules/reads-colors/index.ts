// The phone's Material You palette (Android 12+), or null on older phones and
// anywhere the native module isn't built in (e.g. tests).
import { requireOptionalNativeModule } from 'expo';

/** Keys like "accent1_600" or "neutral2_100" → "#RRGGBB". */
export type SystemPalette = Record<string, string>;

const native = requireOptionalNativeModule<{ getPalette(): SystemPalette | null }>('ReadsColors');

export function getSystemPalette(): SystemPalette | null {
  try {
    return native?.getPalette() ?? null;
  } catch {
    return null;
  }
}
