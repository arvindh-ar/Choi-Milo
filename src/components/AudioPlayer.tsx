"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2 } from "lucide-react";

interface AudioPlayerProps {
  audioDataUrl?: string | null;
  sampleSpeechText?: string;
  durationSec: number;
  label?: string;
  onComplete?: () => void;
  onReplay?: () => void;
}

const WAVE_HEIGHTS = [
  38, 65, 90, 52, 78, 95, 44, 70, 88, 60, 48, 82, 92, 55, 74, 86, 40, 68, 90, 50,
  76, 62, 84, 46,
];

export default function AudioPlayer({
  audioDataUrl,
  sampleSpeechText,
  durationSec,
  label,
  onComplete,
  onReplay,
}: AudioPlayerProps) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hasCompletedOnce, setHasCompletedOnce] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPlayback = () => {
    setPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, []);

  const handleTogglePlay = () => {
    if (playing) {
      stopPlayback();
      return;
    }

    if (hasCompletedOnce && onReplay) {
      onReplay();
    }

    setPlaying(true);

    // 1. Real recorded audio blob
    if (audioDataUrl) {
      if (!audioRef.current) {
        audioRef.current = new Audio(audioDataUrl);
        audioRef.current.onended = () => {
          setPlaying(false);
          setProgress(100);
          setHasCompletedOnce(true);
          onComplete?.();
        };
        audioRef.current.ontimeupdate = () => {
          if (audioRef.current && audioRef.current.duration) {
            setProgress(
              Math.min(
                100,
                (audioRef.current.currentTime / audioRef.current.duration) * 100
              )
            );
          }
        };
      }
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {
        setPlaying(false);
      });
      return;
    }

    // 2. Seeded demo profile: Web Speech API + simulated progress
    setProgress(0);
    const totalMs = Math.max(4000, Math.min(durationSec * 1000, 14000));
    const startTime = Date.now();

    if (
      sampleSpeechText &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(sampleSpeechText);
      utterance.rate = 1.02;
      utterance.onend = () => {
        stopPlayback();
        setProgress(100);
        setHasCompletedOnce(true);
        onComplete?.();
      };
      window.speechSynthesis.speak(utterance);
    }

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(100, (elapsed / totalMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        stopPlayback();
        setHasCompletedOnce(true);
        onComplete?.();
      }
    }, 120);
  };

  const handleRestart = () => {
    stopPlayback();
    setProgress(0);
    setTimeout(() => handleTogglePlay(), 40);
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur-sm">
      {label && (
        <div className="mb-2 flex items-center justify-between text-xs text-violet-200/80">
          <span className="flex items-center gap-1.5 font-medium">
            <Volume2 className="h-3.5 w-3.5 text-violet-400" />
            {label}
          </span>
          <span className="tabular-nums text-white/50">{durationSec}s</span>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleTogglePlay}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25 transition hover:scale-105 active:scale-95"
          aria-label={playing ? "Pause voice clip" : "Play voice clip"}
        >
          {playing ? (
            <Pause className="h-5 w-5 fill-current" />
          ) : (
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          )}
        </button>

        {/* Waveform */}
        <div className="flex flex-1 items-center gap-1 overflow-hidden py-1">
          {WAVE_HEIGHTS.map((h, idx) => {
            const barPct = ((idx + 1) / WAVE_HEIGHTS.length) * 100;
            const active = barPct <= progress;
            return (
              <div
                key={idx}
                className={`w-1.5 flex-1 rounded-full transition-colors ${
                  active
                    ? "bg-gradient-to-t from-violet-400 to-fuchsia-400"
                    : "bg-white/15"
                } ${playing ? "animate-wave-bar" : ""}`}
                style={{
                  height: `${Math.max(10, Math.round((h / 100) * 32))}px`,
                  animationDelay: `${idx * 45}ms`,
                }}
              />
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleRestart}
          className="rounded-lg p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
          title="Replay clip"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
