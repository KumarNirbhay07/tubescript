"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

interface YTPlayerInstance {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  cueVideoById: (videoId: string) => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    PLAYING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YouTubePlayerHandle {
  seekTo: (seconds: number) => void;
  getCurrentTime: () => number;
}

interface YouTubePlayerProps {
  videoId: string;
  onTimeUpdate?: (seconds: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();
      resolve();
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export const YouTubePlayer = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer({ videoId, onTimeUpdate }, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const isReadyRef = useRef(false);
    const activeVideoIdRef = useRef(videoId);
    const onTimeUpdateRef = useRef(onTimeUpdate);
    const pollIntervalRef = useRef<number | null>(null);

    useEffect(() => {
      onTimeUpdateRef.current = onTimeUpdate;
    }, [onTimeUpdate]);

    useImperativeHandle(ref, () => ({
      getCurrentTime: () => {
        const player = playerRef.current;
        if (player && isReadyRef.current) {
          try {
            const t = player.getCurrentTime();
            return typeof t === "number" && !Number.isNaN(t) ? t : 0;
          } catch {
            return 0;
          }
        }
        return 0;
      },
      seekTo: (seconds: number) => {
        const player = playerRef.current;
        if (player && isReadyRef.current) {
          player.seekTo(seconds, true);
          player.playVideo();
          onTimeUpdateRef.current?.(seconds);
          return;
        }

        // Fallback via postMessage if iframe exists before YT wrapper settles
        const iframe = mountRef.current?.querySelector("iframe");
        if (iframe?.contentWindow) {
          iframe.contentWindow.postMessage(
            JSON.stringify({
              event: "command",
              func: "seekTo",
              args: [seconds, true],
            }),
            "*"
          );
          iframe.contentWindow.postMessage(
            JSON.stringify({
              event: "command",
              func: "playVideo",
              args: [],
            }),
            "*"
          );
        }
      },
    }));

    useEffect(() => {
      let cancelled = false;

      const stopPolling = () => {
        if (pollIntervalRef.current !== null) {
          window.clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
      };

      const startPolling = () => {
        stopPolling();
        pollIntervalRef.current = window.setInterval(() => {
          const player = playerRef.current;
          if (!player || !isReadyRef.current) return;
          try {
            const current = player.getCurrentTime();
            if (typeof current === "number" && !Number.isNaN(current)) {
              onTimeUpdateRef.current?.(current);
            }
          } catch {
            // Ignore transient player state errors
          }
        }, 300);
      };

      loadYouTubeIframeApi().then(() => {
        if (cancelled || !mountRef.current || !window.YT?.Player) return;

        // Clear mount container before creating YT.Player
        mountRef.current.innerHTML = "";
        const target = document.createElement("div");
        target.className = "w-full h-full";
        mountRef.current.appendChild(target);

        isReadyRef.current = false;
        playerRef.current = new window.YT.Player(target, {
          videoId: activeVideoIdRef.current,
          width: "100%",
          height: "100%",
          playerVars: {
            enablejsapi: 1,
            modestbranding: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              isReadyRef.current = true;
              if (activeVideoIdRef.current) {
                // Ensure latest videoId is loaded if prop changed during init
                playerRef.current?.cueVideoById(activeVideoIdRef.current);
              }
            },
            onStateChange: (event) => {
              if (event.data === 1) {
                startPolling();
              } else {
                stopPolling();
              }
            },
          },
        });
      });

      return () => {
        cancelled = true;
        stopPolling();
        isReadyRef.current = false;
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore destroy errors
          }
          playerRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      activeVideoIdRef.current = videoId;
      if (playerRef.current && isReadyRef.current) {
        playerRef.current.cueVideoById(videoId);
      }
    }, [videoId]);

    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 shadow-sm dark:border-zinc-800/90">
        <div ref={mountRef} className="h-full w-full" />
      </div>
    );
  }
);
