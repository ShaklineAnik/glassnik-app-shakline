import React from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';

// Public page (no sign-in needed) that explains how to delete a Glassnik
// account and what happens to the data. Google Play requires a web link like
// this for apps that let people create an account.
// Facts below match the backend's account deletion (user.service.ts:
// requestAccountDeletion / completeAccountDeletion).

const SUPPORT_EMAIL = 'info@glassnik.com';
const PRIVACY_URL = 'https://www.glassnik.com/privacy-policy';

const DELETED = [
  'Your account details: email address, username, display name and profile picture',
  'All Experiences (videos) you uploaded, including their thumbnails and the stored video files',
  'All comments you wrote',
  'Your sign-in sessions, block list, roles and any subscriptions',
];

const KEPT = [
  'Like counts on other people’s Experiences. A like is stored only as a number on the video, not linked to you.',
  'Reports you sent about content, without your name, so that moderation records stay complete.',
  'Copies in our database backups, until those backups are automatically deleted.',
];

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bulletRow}>
      <Text style={styles.bulletDot}>{'•'}</Text>
      <Text style={styles.body}>{text}</Text>
    </View>
  );
}

export default function DeleteAccountScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const topPad = Platform.OS === 'web' ? 8 : insets.top + 8;

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/' as any);
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: topPad }]}>
        <Pressable onPress={goBack} hitSlop={12} style={styles.backBtn} accessibilityLabel="Back">
          <Feather name="arrow-left" size={22} color="#fff" />
        </Pressable>
        <Text style={styles.headerTitle}>Delete account</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <Text style={styles.title}>Delete your Glassnik account</Text>
        <Text style={styles.body}>
          This page explains how to delete your account in the Glassnik app (developer: Glassnik)
          and what happens to your data.
        </Text>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>HOW TO DELETE YOUR ACCOUNT</Text>
          <Text style={styles.subTitle}>In the app</Text>
          <Text style={styles.body}>
            Open Glassnik, go to Profile, tap the Settings icon, tap Delete Account and confirm.
          </Text>
          <Text style={styles.subTitle}>On the web</Text>
          <Text style={styles.body}>
            Sign in at app.glassnik.com, go to Profile, open Settings, tap Delete Account and
            confirm.
          </Text>
          <Text style={styles.subTitle}>If you cannot sign in</Text>
          <Text style={styles.body}>
            Email {SUPPORT_EMAIL} from the email address on your account, with the subject
            {' "'}Delete my account{'"'}. We will delete the account and confirm by email.
          </Text>
          <Pressable
            onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Delete%20my%20account`)}
            style={({ pressed }) => [styles.mailBtn, { opacity: pressed ? 0.75 : 1 }]}
          >
            <Feather name="mail" size={15} color="#000" />
            <Text style={styles.mailBtnText}>Email {SUPPORT_EMAIL}</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>WHAT IS DELETED</Text>
          <Text style={styles.body}>
            Deletion starts as soon as you confirm and cannot be undone. You are signed out on all
            devices.
          </Text>
          {DELETED.map((t) => (
            <Bullet key={t} text={t} />
          ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>WHAT IS KEPT</Text>
          {KEPT.map((t) => (
            <Bullet key={t} text={t} />
          ))}
        </View>

        <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={8}>
          <Text style={styles.link}>Read the Glassnik Privacy Policy</Text>
        </Pressable>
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
  headerTitle: { color: '#fff', fontSize: 17, fontFamily: 'Inter_700Bold' },
  content: {
    paddingHorizontal: 16,
    paddingTop: 24,
    gap: 20,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  title: { color: '#fff', fontSize: 24, fontFamily: 'Inter_700Bold' },
  subTitle: { color: '#fff', fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  body: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 15,
    lineHeight: 22,
    fontFamily: 'Inter_400Regular',
    flexShrink: 1,
  },
  section: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 14,
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.09)',
    padding: 16,
    gap: 10,
  },
  sectionLabel: {
    color: 'rgba(255,255,255,0.35)',
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 1.2,
  },
  bulletRow: { flexDirection: 'row', gap: 8 },
  bulletDot: { color: 'rgba(255,255,255,0.75)', fontSize: 15, lineHeight: 22 },
  mailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 4,
  },
  mailBtnText: { color: '#000', fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  link: {
    color: '#5eead4',
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
});
