import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { SampleVideo } from '@/constants/sampleVideos';
import { DestinationCard } from './DestinationCard';
import { groupDestinations } from '@/lib/destinations';

interface Props {
  videos: SampleVideo[];
  isMobile: boolean;
  contentWidth: number;
  onDestinationPress: (label: string) => void;
}

export function GlobalSection({ videos, isMobile, contentWidth, onDestinationPress }: Props) {
  const destinations = useMemo(() => groupDestinations(videos), [videos]);

  const COLS = isMobile ? 2 : 5;
  const GAP = 10;
  const PADDING = 14;
  const cardWidth = (contentWidth - PADDING * 2 - GAP * (COLS - 1)) / COLS;

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Feather name="globe" size={18} color="#fff" />
        <Text style={styles.title}>Global Destinations</Text>
      </View>
      <Text style={styles.subtitle}>
        Explore Eye-POV experiences from around the world.{'\n'}Choose a destination and start exploring.
      </Text>

      {destinations.length > 0 ? (
        <View style={[styles.grid, { paddingHorizontal: PADDING, gap: GAP }]}>
          {destinations.map((d) => (
            <DestinationCard
              key={`${d.city}|${d.country}`}
              city={d.city || d.country || 'Unknown'}
              country={d.city ? d.country : ''}
              count={d.count}
              width={cardWidth}
              onPress={() => onDestinationPress(d.query)}
            />
          ))}
        </View>
      ) : (
        <Text style={styles.emptyText}>No destinations available yet.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 20, paddingBottom: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, marginBottom: 6 },
  title: { color: '#fff', fontSize: 18, fontFamily: 'Inter_700Bold' },
  subtitle: { color: 'rgba(255,255,255,0.55)', fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 18, paddingHorizontal: 14, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  emptyText: { color: 'rgba(255,255,255,0.35)', fontSize: 13, fontFamily: 'Inter_400Regular', paddingHorizontal: 14 },
});