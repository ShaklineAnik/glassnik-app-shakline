import React from 'react';
import { useRouter } from 'expo-router';
import { GlobalSection } from '@/components/GlobalSection';
import { DiscoveryPage } from '@/components/DiscoveryPage';
import { useFeedVideos } from '@/lib/feedVideos';
import { openFeed } from '@/lib/feedFilter';

export default function GlobalScreen() {
  const router = useRouter();
  const { videos } = useFeedVideos();
  return (
    <DiscoveryPage>
      {(width) => (
        <GlobalSection
          videos={videos}
          isMobile={width < 768}
          contentWidth={width}
          onDestinationPress={(label) => openFeed(router, { type: 'location', value: label, label })}
        />
      )}
    </DiscoveryPage>
  );
}
