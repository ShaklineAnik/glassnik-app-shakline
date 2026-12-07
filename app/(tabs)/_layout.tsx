import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { UploadGuardProvider } from '@/context/UploadGuardContext';
import { FloatingNav } from '@/components/FloatingNav';
import { OverlayProvider } from '@/context/OverlayContext';

/**
 * Five main pages (V2 change 8): Home (the full-screen viewer), Trending,
 * Nearby, Global and Profile, reached from the floating bottom bar.
 * Explore, Upload and Activity stay as routes (Upload opens from Profile)
 * but are not in the bar.
 *
 * The Tabs bar itself is never rendered: keeping a hidden Tabs bar mounted
 * crashed Android release builds when the focused tab changed (Fabric
 * addViewAt: "The specified child already has a parent"). The floating bar
 * is drawn on top of the screens instead.
 */
export default function TabLayout() {
  return (
    <UploadGuardProvider>
      <OverlayProvider>
      <View style={styles.root}>
        {/* backBehavior "history": the phone's Back button returns to the page
            the user came from (e.g. Profile -> viewer -> Back -> Profile)
            instead of closing the app. */}
        <Tabs tabBar={() => null} backBehavior="history" screenOptions={{ headerShown: false }}>
          <Tabs.Screen name="index" options={{ title: 'Home' }} />
          <Tabs.Screen name="trending" options={{ title: 'Trending' }} />
          <Tabs.Screen name="nearby" options={{ title: 'Nearby' }} />
          <Tabs.Screen name="global" options={{ title: 'Global' }} />
          <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
          <Tabs.Screen name="explore" options={{ title: 'Explore' }} />
          <Tabs.Screen name="upload" options={{ title: 'Upload' }} />
          <Tabs.Screen name="notifications" options={{ title: 'Activity' }} />
        </Tabs>
        <FloatingNav />
      </View>
      </OverlayProvider>
    </UploadGuardProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
});
