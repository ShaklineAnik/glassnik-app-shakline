import React from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FLOATING_NAV_SPACE } from '@/components/FloatingNav';

/**
 * Black, scrollable page for Trending, Nearby and Global: the existing
 * sections, without the old website header, banner or hamburger menu.
 */
export function DiscoveryPage({ children }: { children: (width: number) => React.ReactNode }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'web' ? 12 : insets.top + 8;
  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: top, paddingBottom: insets.bottom + FLOATING_NAV_SPACE + 16 }}
        showsVerticalScrollIndicator={false}
      >
        {children(width)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
});
