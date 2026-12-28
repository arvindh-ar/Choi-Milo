import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/audio.ts';

interface AudioPlayerProps {
  src: string;
  sampleSpeechText?: string;
  peaks?: number[];
  durationSec?: number;
  compact?: boolean;
  tone?: 'ivory' | 'sage';
  label?: string;
  playbackRate?: number;
  autoPlayTrigger?: number;
  onProgress?: (currentTime: number, totalDuration: number) => void;
  onPlayEvent?: () => void;
  onCompleteEvent?: () => void;
}

const DEFAULT_PEAKS = [
  0.22, 0.35, 0.58, 0.42, 0.78, 0.64, 0.38, 0.9, 0.72, 0.5, 0.44, 0.82,
  0.92, 0.61, 0.32, 0.48, 0.75, 0.55, 0.88, 0.68, 0.4, 0.62, 0.85, 0.52,
  0.34, 0.65, 0.79, 0.46, 0.71, 0.36, 0.54, 0.41, 0.28, 0.32, 0.22, 0.18,
];

export function AudioPlayer({
  src,
  sampleSpeechText,
  peaks,
  durationSec,
  compact = false,
  tone = 'ivory',
  label,
  playbackRate = 1,
  autoPlayTrigger,
  onProgress,
  onPlayEvent,
  onCompleteEvent,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsTimerRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec || 0);
  const [loadError, setLoadError] = useState(false);
  const firedPlayRef = useRef(false);
  const firedCompleteRef = useRef(false);

  const bars = peaks && peaks.length >= 12 ? peaks.slice(0, 38) : DEFAULT_PEAKS;

  const stopTts = () => {
    if (ttsTimerRef.current) {
      window.clearInterval(ttsTimerRef.current);
      ttsTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  useEffect(() => {
    stopTts();
    setIsPlaying(false);
    setCurrentTime(0);
    setLoadError(false);
    setTotalDuration(durationSec || 0);
    firedPlayRef.current = false;
    firedCompleteRef.current = false;
    return () => stopTts();
  }, [src, durationSec]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!autoPlayTrigger) return;
    const el = audioRef.current;
    if (!el || loadError || !src) {
      playTtsFallback();
      return;
    }
    el.currentTime = 0;
    el.playbackRate = playbackRate;
    el.play()
      .then(() => {
        setIsPlaying(true);
        if (!firedPlayRef.current) {
          firedPlayRef.current = true;
          onPlayEvent?.();
        }
      })
      .catch(() => {
        playTtsFallback();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlayTrigger]);

  const progress = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;

  const playTtsFallback = () => {
    if (!sampleSpeechText || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    stopTts();
    const fallbackDuration = Math.max(4, totalDuration || Math.min(14, Math.ceil(sampleSpeechText.split(/\s+/).length / 2.2)));
    setTotalDuration(fallbackDuration);
    setCurrentTime(0);
    setIsPlaying(true);
    if (!firedPlayRef.current) {
      firedPlayRef.current = true;
      onPlayEvent?.();
    }
    const startTime = Date.now();
    const utterance = new SpeechSynthesisUtterance(sampleSpeechText);
    utterance.rate = 1.02;
    utterance.onend = () => {
      stopTts();
      setIsPlaying(false);
      setCurrentTime(0);
      if (!firedCompleteRef.current) {
        firedCompleteRef.current = true;
        onCompleteEvent?.();
      }
    };
    utterance.onerror = () => {
      stopTts();
      setIsPlaying(false);
    };
    window.speechSynthesis.speak(utterance);
    ttsTimerRef.current = window.setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const clamped = Math.min(fallbackDuration, elapsed);
      setCurrentTime(clamped);
      onProgress?.(clamped, fallbackDuration);
      if (elapsed >= fallbackDuration) {
        stopTts();
        setIsPlaying(false);
        setCurrentTime(0);
        onProgress?.(0, fallbackDuration);
        if (!firedCompleteRef.current) {
          firedCompleteRef.current = true;
          onCompleteEvent?.();
        }
      }
    }, 150);
    return true;
  };

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (isPlaying) {
      el?.pause();
      stopTts();
      setIsPlaying(false);
      return;
    }
    if (loadError || !src) {
      if (!playTtsFallback()) {
        setLoadError(true);
      }
      return;
    }
    if (!el) return;
    try {
      await el.play();
      setIsPlaying(true);
      if (!firedPlayRef.current) {
        firedPlayRef.current = true;
        onPlayEvent?.();
      }
    } catch {
      if (!playTtsFallback()) {
        setLoadError(true);
      }
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el || !totalDuration || loadError) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * totalDuration;
    setCurrentTime(el.currentTime);
  };

  const surfaceClass =
    tone === 'sage'
      ? 'bg-black/6 border-[var(--border-subtle)] dark:bg-white/8'
      : 'bg-[var(--bg-well)]/90 border-[var(--border-subtle)]';

  const canUseTtsFallback = Boolean(
    sampleSpeechText && typeof window !== 'undefined' && 'speechSynthesis' in window
  );

  return (
    <div
      className={`flex w-full min-w-0 items-center gap-2.5 sm:gap-3 rounded-full border ${surfaceClass} ${
        compact ? 'px-2 py-1.5 sm:px-2.5 sm:py-1.5' : 'px-2.5 py-2 sm:px-3 sm:py-2'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalDuration(d);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          const d = e.currentTarget.duration || totalDuration;
          onProgress?.(t, Number.isFinite(d) ? d : 0);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          onProgress?.(0, totalDuration);
          if (!firedCompleteRef.current) {
            firedCompleteRef.current = true;
            onCompleteEvent?.();
          }
        }}
        onError={() => setLoadError(true)}
      />

      <button
        type="button"
        onClick={togglePlay}
        disabled={loadError && !canUseTtsFallback}
        aria-label={isPlaying ? 'Pause audio' : label || 'Play audio'}
        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-[#684637] text-[#FAF0E6] shadow-xs transition-transform hover:scale-[1.04] active:scale-[0.97] disabled:opacity-45 cursor-pointer"
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Play className="h-3.5 w-3.5 translate-x-0.5 fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          role="slider"
          aria-label="Audio playback progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDuration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleSeek}
          onKeyDown={(e) => {
            const el = audioRef.current;
            if (!el || !totalDuration || loadError) return;
            if (e.key === 'ArrowRight') {
              el.currentTime = Math.min(totalDuration, el.currentTime + 3);
            } else if (e.key === 'ArrowLeft') {
              el.currentTime = Math.max(0, el.currentTime - 3);
            }
          }}
          className="flex h-6 sm:h-7 cursor-pointer items-center gap-[2px]"
        >
          {bars.map((peak, idx) => {
            const barRatio = idx / bars.length;
            const active = barRatio <= progress && (isPlaying || currentTime > 0);
            const heightPct = Math.max(16, Math.round(peak * 94));
            return (
              <span
                key={idx}
                style={{ height: `${heightPct}%` }}
                className={`w-[2px] flex-1 max-w-[3px] rounded-full transition-colors ${
                  active
                    ? 'bg-[#A96B63]'
                    : 'bg-[#6F5346]/55 dark:bg-[#DAC4B2]/45'
                }`}
              />
            );
          })}
        </div>
        {loadError && !canUseTtsFallback && (
          <p className="mt-0.5 text-[11px] text-[var(--accent-rose)]">Audio unavailable to play.</p>
        )}
      </div>

      <span className="shrink-0 pr-1.5 font-mono text-[10px] sm:text-[11px] tabular-nums text-[var(--text-secondary)]">
        {currentTime > 0 || isPlaying
          ? `${formatDuration(currentTime)} / ${formatDuration(totalDuration)}`
          : formatDuration(totalDuration)}
      </span>
    </div>
  );
}
