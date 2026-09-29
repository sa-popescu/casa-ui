import { useCallback, useEffect, useState, type RefObject } from 'react';

// Vendor-prefixed fullscreen, still the only kind in older Safari and on iPhone.
type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

function fullscreenElement() {
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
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
  const canPictureInPicture = Boolean(doc && 'pictureInPictureEnabled' in doc && doc.pictureInPictureEnabled);

  useEffect(() => {
    const frame = frameRef.current;
    const video = videoRef.current;
    const onFullscreenChange = () => setIsFullscreen(Boolean(frame) && fullscreenElement() === frame);
    const onEnterPip = () => setIsPictureInPicture(true);
    const onLeavePip = () => setIsPictureInPicture(false);
    const onVolumeChange = () => setIsMuted(Boolean(video?.muted));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    video?.addEventListener('enterpictureinpicture', onEnterPip);
    video?.addEventListener('leavepictureinpicture', onLeavePip);
    video?.addEventListener('volumechange', onVolumeChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      video?.removeEventListener('enterpictureinpicture', onEnterPip);
      video?.removeEventListener('leavepictureinpicture', onLeavePip);
      video?.removeEventListener('volumechange', onVolumeChange);
      if (frame && fullscreenElement() === frame) {
        void Promise.resolve(document.exitFullscreen?.()).catch(() => undefined);
      }
      if (video && document.pictureInPictureElement === video) {
        void document.exitPictureInPicture().catch(() => undefined);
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
      video?.webkitEnterFullscreen?.();
    }
  }, [frameRef, videoRef]);

  const togglePictureInPicture = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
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
