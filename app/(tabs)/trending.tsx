import React from 'react';
import { useRouter } from 'expo-router';
import { TrendingSection } from '@/components/TrendingSection';
import { DiscoveryPage } from '@/components/DiscoveryPage';
import { useFeedVideos } from '@/lib/feedVideos';
import { openFeed } from '@/lib/feedFilter';
import { VideoGridCell } from './explore';

export default function TrendingScreen() {
  const router = useRouter();
  const { videos } = useFeedVideos();
  return (
    <DiscoveryPage>
      {(width) => {
        const isMobile = width < 768;
        const cols = isMobile ? 2 : 3;
        const gap = 6;
        const padding = isMobile ? 14 : 20;
        const cellWidth = (width - padding * 2 - gap * (cols - 1)) / cols;
        const cellHeight = cellWidth * (16 / 9);
        return (
          <TrendingSection
            videos={videos}
            isMobile={isMobile}
            contentWidth={width}
            cellWidth={cellWidth}
            cellHeight={cellHeight}
            renderVideoCard={(v) => <VideoGridCell video={v} width={cellWidth} height={cellHeight} isMobile={isMobile} />}
            onDestinationPress={(label) => openFeed(router, { type: 'location', value: label, label })}
          />
        );
      }}
    </DiscoveryPage>
  );
}
