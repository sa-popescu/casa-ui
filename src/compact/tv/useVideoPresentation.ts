import { useCallback, useEffect, useState, type RefObject } from 'react';

// Vendor-prefixed fullscreen, still the only kind in older Safari and on iPhone.
type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
// WebKit's own presentation modes: the only picture in picture some iOS web
// views (Home Assistant's app among them) offer.
type WebkitPresentationMode = 'inline' | 'picture-in-picture' | 'fullscreen';
type WebkitVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitSupportsPresentationMode?: (mode: WebkitPresentationMode) => boolean;
  webkitSetPresentationMode?: (mode: WebkitPresentationMode) => void;
  webkitPresentationMode?: WebkitPresentationMode;
};

function fullscreenElement() {
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function standardPictureInPicture(doc: Document | null) {
  return Boolean(doc && 'pictureInPictureEnabled' in doc && doc.pictureInPictureEnabled);
}

function webkitPictureInPicture(video: WebkitVideo | null) {
  return Boolean(
    video && typeof video.webkitSetPresentationMode === 'function' && video.webkitSupportsPresentationMode?.('picture-in-picture'),
  );
}

/**
 * Full screen, picture in picture and sound for the player. Each control is
 * offered only where the browser supports it: full screen is refused inside
 * an iframe that was not allowed it, and iPhone knows only the video's own.
 * Leaving the player leaves full screen and picture in picture with it.
 */
export function useVideoPresentation(
  frameRef: RefObject<HTMLElement | null>,
  videoRef: RefObject<HTMLVideoElement | null>,
) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPictureInPicture, setIsPictureInPicture] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const doc = typeof document === 'undefined' ? null : (document as WebkitDocument);
  const canFullscreen = Boolean(
    doc?.fullscreenEnabled ||
      doc?.webkitFullscreenEnabled ||
      (videoRef.current && typeof (videoRef.current as WebkitVideo).webkitEnterFullscreen === 'function'),
  );
  const canPictureInPicture =
    standardPictureInPicture(doc) || webkitPictureInPicture(videoRef.current as WebkitVideo | null);

  useEffect(() => {
    const frame = frameRef.current;
    const video = videoRef.current as WebkitVideo | null;
    const onFullscreenChange = () => setIsFullscreen(Boolean(frame) && fullscreenElement() === frame);
    const onEnterPip = () => setIsPictureInPicture(true);
    const onLeavePip = () => setIsPictureInPicture(false);
    const onPresentationMode = () => setIsPictureInPicture(video?.webkitPresentationMode === 'picture-in-picture');
    const onVolumeChange = () => setIsMuted(Boolean(video?.muted));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    video?.addEventListener('enterpictureinpicture', onEnterPip);
    video?.addEventListener('leavepictureinpicture', onLeavePip);
    video?.addEventListener('webkitpresentationmodechanged', onPresentationMode);
    video?.addEventListener('volumechange', onVolumeChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      video?.removeEventListener('enterpictureinpicture', onEnterPip);
      video?.removeEventListener('leavepictureinpicture', onLeavePip);
      video?.removeEventListener('webkitpresentationmodechanged', onPresentationMode);
      video?.removeEventListener('volumechange', onVolumeChange);
      if (frame && fullscreenElement() === frame) {
        void Promise.resolve(document.exitFullscreen?.()).catch(() => undefined);
      }
      if (video && document.pictureInPictureElement === video) {
        void document.exitPictureInPicture().catch(() => undefined);
      } else if (video?.webkitPresentationMode === 'picture-in-picture') {
        video.webkitSetPresentationMode?.('inline');
      }
    };
  }, [frameRef, videoRef]);

  const toggleFullscreen = useCallback(() => {
    const frame = frameRef.current as WebkitElement | null;
    const video = videoRef.current as WebkitVideo | null;
    const current = document as WebkitDocument;
    if (fullscreenElement()) {
      if (current.exitFullscreen) void current.exitFullscreen().catch(() => undefined);
      else current.webkitExitFullscreen?.();
      return;
    }
    if (frame?.requestFullscreen && current.fullscreenEnabled) {
      void frame.requestFullscreen().catch(() => undefined);
    } else if (frame?.webkitRequestFullscreen && current.webkitFullscreenEnabled) {
      frame.webkitRequestFullscreen();
    } else {
      // iPhone: the video's own full screen, with the system's controls. It
      // throws until the stream has told the video its size.
      try {
        video?.webkitEnterFullscreen?.();
      } catch {
        // Nothing to show full screen yet; the button works once it plays.
      }
    }
  }, [frameRef, videoRef]);

  const togglePictureInPicture = useCallback(() => {
    const video = videoRef.current as WebkitVideo | null;
    if (!video) return;
    if (!standardPictureInPicture(document) && webkitPictureInPicture(video)) {
      const inPicture = video.webkitPresentationMode === 'picture-in-picture';
      try {
        video.webkitSetPresentationMode?.(inPicture ? 'inline' : 'picture-in-picture');
      } catch {
        // Not before the stream plays.
      }
      return;
    }
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => undefined);
    } else {
      void video.requestPictureInPicture().catch(() => undefined);
    }
  }, [videoRef]);

  const toggleMuted = useCallback(() => {
    const video = videoRef.current;
    if (video) video.muted = !video.muted;
  }, [videoRef]);

  return {
    isFullscreen,
    isPictureInPicture,
    isMuted,
    canFullscreen,
    canPictureInPicture,
    toggleFullscreen,
    togglePictureInPicture,
    toggleMuted,
  };
}
