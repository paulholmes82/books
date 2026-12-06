// A book cover, or a tinted card with the title when there's no picture
// (or the picture won't load).
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../lib/theme';

export function Cover({ url, title, width, large, style }: { url: string | null; title: string; width: number; large?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors } = useAppTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width, height: Math.round(width * 1.5), borderRadius: width > 80 ? 12 : 6 };
  if (url && failed !== url) {
    return (
      <View style={[box, styles.clip, { backgroundColor: colors.surfaceVariant }, style]}>
        <Image source={{ uri: large ? url.replace('-M.jpg', '-L.jpg') : url }} style={StyleSheet.absoluteFill}
          contentFit="cover" transition={150} recyclingKey={url} onError={() => setFailed(url)} accessibilityIgnoresInvertColors />
      </View>
    );
  }
  return (
    <View style={[box, styles.clip, styles.blank, { backgroundColor: colors.secondaryContainer }, style]}>
      <Text numberOfLines={4} style={{ color: colors.onSecondaryContainer, fontSize: Math.max(8, width / 9), textAlign: 'center' }}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  blank: { alignItems: 'center', justifyContent: 'center', padding: 6 },
});
