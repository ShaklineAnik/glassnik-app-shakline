import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';

/** White outline information icon, the same size and weight as the music icon. */
export function InfoIcon({ size = 28 }: { size?: number }) {
  const stroke = {
    stroke: '#fff',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9.5} {...stroke} />
      <Path d="M12 11 V16.5" {...stroke} />
      <Circle cx={12} cy={7.6} r={0.6} fill="#fff" stroke="#fff" strokeWidth={0.8} />
    </Svg>
  );
}

interface Props {
  /** Shown as "Recorded by @name"; null hides the name (e.g. no video yet). */
  creatorHandle: string | null;
  /** Opens the viewer filtered to this videographer; null when not available. */
  onRecordedByPress: (() => void) | null;
}

/**
 * Experience information menu (V2 change 8.8): a small dark, see-through
 * drop-down under the information icon. It does not repeat place, location
 * or category (those stay at the bottom). Website and maps are placeholders
 * for now.
 */
export function InfoMenu({ creatorHandle, onRecordedByPress }: Props) {
  return (
    <View style={styles.menu}>
      <Pressable
        style={styles.row}
        onPress={onRecordedByPress ?? undefined}
        disabled={!onRecordedByPress}
        accessibilityLabel={creatorHandle ? `Recorded by ${creatorHandle}` : 'Recorded by'}
      >
        <Feather name="user" size={20} color="#fff" style={styles.icon} />
        <View style={styles.texts}>
          <Text style={styles.small}>Recorded by</Text>
          <Text style={styles.title} numberOfLines={1}>{creatorHandle ?? '—'}</Text>
        </View>
        {onRecordedByPress ? <Feather name="chevron-right" size={18} color="rgba(255,255,255,0.8)" /> : null}
      </Pressable>

      <View style={styles.divider} />

      <View style={styles.row} accessibilityState={{ disabled: true }}>
        <Feather name="globe" size={20} color="rgba(255,255,255,0.55)" style={styles.icon} />
        <View style={styles.texts}>
          <Text style={[styles.title, styles.disabledText]}>Official Place Website</Text>
          <Text style={styles.soon}>Coming soon</Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.row} accessibilityState={{ disabled: true }}>
        <Feather name="map-pin" size={20} color="rgba(255,255,255,0.55)" style={styles.icon} />
        <View style={styles.texts}>
          <Text style={[styles.title, styles.disabledText]}>Locate on Maps</Text>
          <Text style={styles.soon}>Coming soon</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    width: 240,
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(20,20,20,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  icon: {
    marginRight: 12,
  },
  texts: {
    flex: 1,
  },
  small: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
  },
  title: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  disabledText: {
    color: 'rgba(255,255,255,0.7)',
  },
  soon: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    fontStyle: 'italic',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.15)',
    marginHorizontal: 14,
  },
});
