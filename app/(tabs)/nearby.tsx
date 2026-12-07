import React from 'react';
import { useRouter } from 'expo-router';
import { NearbySection } from '@/components/NearbySection';
import { DiscoveryPage } from '@/components/DiscoveryPage';
import { useFeedVideos } from '@/lib/feedVideos';
import { openFeed } from '@/lib/feedFilter';

export default function NearbyScreen() {
  const router = useRouter();
  const { videos } = useFeedVideos();
  return (
    <DiscoveryPage>
      {(width) => (
        <NearbySection
          videos={videos}
          isMobile={width < 768}
          contentWidth={width}
          onDestinationPress={(label) => openFeed(router, { type: 'location', value: label, label })}
        />
      )}
    </DiscoveryPage>
  );
}
