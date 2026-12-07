import React from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { GLASSNIK_TURQUOISE } from '@/lib/feedFilter';
import {
  POLICY_LINES,
  POLICY_TITLES,
  POLICY_URLS,
  PolicySlug,
  isPolicySlug,
} from '@/lib/policies';

// In-app policy page (Privacy Policy, Recording & Privacy Policy, Terms of
// Service). Black background, white text, headings and a back arrow.
// The email address opens the mail app; links to the other policy pages
// open the in-app page instead of the website.

const LINK_PATTERN =
  /(info@glassnik\.com|https:\/\/www\.glassnik\.com\/(?:privacy-policy|recording-privacy|terms-of-service))/;

function slugForUrl(url: string): PolicySlug | null {
  const match = (Object.keys(POLICY_URLS) as PolicySlug[]).find((k) => POLICY_URLS[k] === url);
  return match ?? null;
}

export default function PolicyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug: PolicySlug = isPolicySlug(params.slug) ? params.slug : 'privacy';
  const lines = POLICY_LINES[slug];

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/settings' as any);
  }

  function renderInline(text: string) {
    const parts = text.split(LINK_PATTERN);
    return parts.map((part, i) => {
      if (i % 2 === 0) return part;
      if (part === 'info@glassnik.com') {
        return (
          <Text key={i} style={styles.link} onPress={() => Linking.openURL('mailto:info@glassnik.com')}>
            {part}
          </Text>
        );
      }
      const target = slugForUrl(part);
      return (
        <Text
          key={i}
          style={styles.link}
          onPress={() => target && router.push(`/policy/${target}` as any)}
        >
          {part}
        </Text>
      );
    });
  }

  const topPad = Platform.OS === 'web' ? 8 : insets.top + 8;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: topPad }]}>
        <Pressable onPress={goBack} hitSlop={12} style={styles.backBtn}>
          <Feather name="arrow-left" size={22} color="#fff" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {POLICY_TITLES[slug]}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
      >
        {lines.map((line, i) => {
          if (line.startsWith('# ')) {
            return <Text key={i} style={styles.title}>{line.slice(2)}</Text>;
          }
          if (line.startsWith('_ ')) {
            return <Text key={i} style={styles.date}>{line.slice(2)}</Text>;
          }
          if (line.startsWith('## ')) {
            return <Text key={i} style={styles.h2}>{line.slice(3)}</Text>;
          }
          if (line.startsWith('### ')) {
            return <Text key={i} style={styles.h3}>{line.slice(4)}</Text>;
          }
          if (line.startsWith('- ')) {
            return (
              <View key={i} style={styles.bulletRow}>
                <Text style={styles.bulletDot}>{'•'}</Text>
                <Text style={styles.bulletText}>{renderInline(line.slice(2))}</Text>
              </View>
            );
          }
          return <Text key={i} style={styles.p}>{renderInline(line)}</Text>;
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  backBtn: { width: 40, alignItems: 'flex-start' },
  headerTitle: { flex: 1, textAlign: 'center', color: '#fff', fontSize: 17, fontFamily: 'Inter_700Bold' },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20 },

  title: { color: '#fff', fontSize: 24, lineHeight: 30, fontFamily: 'Inter_700Bold', marginBottom: 6 },
  date: { color: 'rgba(255,255,255,0.55)', fontSize: 13, fontFamily: 'Inter_400Regular', marginBottom: 8 },
  h2: { color: '#fff', fontSize: 18, lineHeight: 24, fontFamily: 'Inter_700Bold', marginTop: 26, marginBottom: 8 },
  h3: { color: '#fff', fontSize: 15.5, lineHeight: 22, fontFamily: 'Inter_600SemiBold', marginTop: 16, marginBottom: 6 },
  p: { color: 'rgba(255,255,255,0.88)', fontSize: 14.5, lineHeight: 22, fontFamily: 'Inter_400Regular', marginBottom: 10 },

  bulletRow: { flexDirection: 'row', paddingLeft: 4, marginBottom: 6 },
  bulletDot: { color: 'rgba(255,255,255,0.88)', fontSize: 14.5, lineHeight: 22, width: 16 },
  bulletText: { flex: 1, color: 'rgba(255,255,255,0.88)', fontSize: 14.5, lineHeight: 22, fontFamily: 'Inter_400Regular' },

  link: { color: GLASSNIK_TURQUOISE, textDecorationLine: 'underline' },
});
