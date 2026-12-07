import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

/**
 * Immersive viewing (V2 change 4): one tap on the video hides every overlay
 * in the viewer, including the floating navigation bar; the next tap brings
 * them back. Playback and music are not affected.
 */
interface OverlayState {
  overlaysHidden: boolean;
  toggleOverlays: () => void;
  showOverlays: () => void;
}

const OverlayContext = createContext<OverlayState>({
  overlaysHidden: false,
  toggleOverlays: () => {},
  showOverlays: () => {},
});

export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlaysHidden, setHidden] = useState(false);
  const toggleOverlays = useCallback(() => setHidden((h) => !h), []);
  const showOverlays = useCallback(() => setHidden(false), []);
  const value = useMemo(
    () => ({ overlaysHidden, toggleOverlays, showOverlays }),
    [overlaysHidden, toggleOverlays, showOverlays],
  );
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

export function useOverlays() {
  return useContext(OverlayContext);
}
