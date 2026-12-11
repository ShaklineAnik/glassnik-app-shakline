import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useUploadGuard } from '@/context/UploadGuardContext';
import { appAlert } from '@/lib/appAlert';
import { GLASSNIK_TURQUOISE, openFeed } from '@/lib/feedFilter';
import { useOverlays } from '@/context/OverlayContext';

/** Height of the bar plus its gap, for screens that must keep content above it. */
// Bar height 53 (15% lower than 62, Steve 10 Dec) + space below it.
export const FLOATING_NAV_SPACE = 75;

type NavKey = 'home' | 'trending' | 'nearby' | 'global' | 'profile';

const ITEMS: {
  key: NavKey;
  route: string;
  label: string;
  signedInOnly?: boolean;
}[] = [
  { key: 'home', route: '/', label: 'Home' },
  { key: 'trending', route: '/trending', label: 'Trending' },
  { key: 'nearby', route: '/nearby', label: 'Nearby' },
  { key: 'global', route: '/global', label: 'Global' },
  { key: 'profile', route: '/profile', label: 'Profile', signedInOnly: true },
];

/**
 * Outline icons drawn to match Steve's navigation mockup (7 Dec): rounded
 * strokes, house with a door, rising arrow, map pin with a dot, globe with
 * meridian and latitude lines, and a person with a half-round body.
 */
function NavIcon({ name, color, size = 28 }: { name: NavKey; color: string; size?: number }) {
  const stroke = {
    stroke: color,
    strokeWidth: 2.1,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'home' && (
        <Path d="M3.8 10.2 L12 3.6 L20.2 10.2 V20.4 H14.6 V15.2 H9.4 V20.4 H3.8 Z" {...stroke} />
      )}
      {name === 'trending' && (
        <>
          <Path d="M2.8 17.2 L9.2 10.8 L13.2 14.6 L20.6 7.2" {...stroke} />
          <Path d="M15 7 H20.8 V12.8" {...stroke} />
        </>
      )}
      {name === 'nearby' && (
        <>
          <Path d="M12 21.4 C12 21.4 5.2 14.6 5.2 9.6 A6.8 6.8 0 0 1 18.8 9.6 C18.8 14.6 12 21.4 12 21.4 Z" {...stroke} />
          <Circle cx={12} cy={9.6} r={2.1} {...stroke} />
        </>
      )}
      {name === 'global' && (
        <>
          <Circle cx={12} cy={12} r={8.9} {...stroke} />
          <Ellipse cx={12} cy={12} rx={3.9} ry={8.9} {...stroke} />
          <Path d="M3.1 12 H20.9 M4.6 7.4 H19.4 M4.6 16.6 H19.4" {...stroke} />
        </>
      )}
      {name === 'profile' && (
        <>
          <Circle cx={12} cy={7.6} r={3.9} {...stroke} />
          <Path d="M4.2 20.4 C4.2 15.9 7.7 13.6 12 13.6 C16.3 13.6 19.8 15.9 19.8 20.4 Z" {...stroke} />
        </>
      )}
    </Svg>
  );
}

function activeKey(pathname: string): NavKey | null {
  if (pathname === '/' || pathname === '/index') return 'home';
  const first = pathname.split('/').filter(Boolean)[0];
  return (['trending', 'nearby', 'global', 'profile'] as NavKey[]).find((k) => k === first) ?? null;
}

/**
 * Floating bottom navigation (V2 change 8 + Steve's 7 Dec update): icons
 * only, the active page in Glassnik turquoise. Home clears any viewer
 * filter. Profile only for signed-in users. Drawn over the tab screens
 * instead of as the Tabs bar: a mounted-but-hidden Tabs bar crashed
 * Android release builds before.
 */
export function FloatingNav({ hidden = false }: { hidden?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { isGuardActive, cancelUploadRef, intentionalLeaveRef } = useUploadGuard();
  const current = activeKey(pathname);
  // Hidden together with the viewer's overlays (immersive mode, change 4);
  // always shown on the other pages.
  const { overlaysHidden } = useOverlays();

  // Not on the Upload form (it has its own back arrow), so the bar never
  // covers the form fields.
  const onUpload = pathname.split('/').filter(Boolean)[0] === 'upload';

  if (hidden || onUpload || (overlaysHidden && current === 'home')) return null;

  function go(key: NavKey, route: string) {
    const navigate = () => {
      if (key === 'home') {
        // Home always returns to the unfiltered main feed.
        openFeed(router, null);
      } else {
        router.navigate(route as any);
      }
    };
    if (isGuardActive) {
      appAlert(
        'Upload in progress',
        'Leaving will pause your upload. Resume next time you visit this screen.',
        [
          { text: 'Stay', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              intentionalLeaveRef.current = true;
              cancelUploadRef.current?.();
              navigate();
            },
          },
        ],
      );
      return;
    }
    navigate();
  }

  const items = ITEMS.filter((i) => !i.signedInOnly || !!user);
  const bottom = (Platform.OS === 'web' ? 12 : insets.bottom + 8);

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <View style={styles.bar}>
        {items.map((item) => {
          const active = current === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => go(item.key, item.route)}
              style={styles.item}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
            >
              <View style={active ? styles.activeGlow : undefined}>
                <NavIcon name={item.key} color={active ? GLASSNIK_TURQUOISE : '#fff'} size={25} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 50,
  },
  bar: {
    width: '100%',
    maxWidth: 480,
    height: 53,
    borderRadius: 26.5,
    // Glass look: see-through dark tint with a light edge, so the video
    // stays visible behind the bar.
    backgroundColor: 'rgba(20,20,20,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
  },
  item: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeGlow: {
    shadowColor: GLASSNIK_TURQUOISE,
    shadowOpacity: 0.8,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
});
