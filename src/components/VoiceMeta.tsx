import React from 'react';
import { ShieldCheck, ShieldAlert, Clock } from 'lucide-react';
import type { VoiceSafetyInfo, VoiceVibeScores } from '../../shared/types.ts';

export function VoiceSafetyBadge({ safety }: { safety?: VoiceSafetyInfo }) {
  if (!safety) return null;
  const isFlagged = safety.status === 'flagged';
  const isVerified = safety.status === 'verified' || safety.status === 'demo';
  return (
    <span
      title={safety.note || `${safety.label} · Clarity: ${safety.clarity}`}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
        isFlagged
          ? 'bg-[#A96B63]/20 text-[#91554D] dark:text-[#F0C7C0]'
          : isVerified
            ? 'bg-[#8B8E76]/18 text-[#5A5F47] dark:text-[#D5D9C3]'
            : 'bg-[var(--bg-well)] text-[var(--text-muted)]'
      }`}
    >
      {isFlagged ? (
        <ShieldAlert className="h-2.5 w-2.5" />
      ) : isVerified ? (
        <ShieldCheck className="h-2.5 w-2.5" />
      ) : (
        <Clock className="h-2.5 w-2.5" />
      )}
      <span>{safety.label}</span>
    </span>
  );
}

export function VoiceVibeBars({ scores }: { scores?: VoiceVibeScores }) {
  if (!scores) return null;
  const rows = [
    { label: 'Warmth', value: scores.warmth, color: '#A96B63' },
    { label: 'Humor', value: scores.humor, color: '#8B8E76' },
    { label: 'Pacing', value: scores.pacing, color: '#684637' },
    { label: 'Energy', value: scores.energy, color: '#9C7B63' },
  ];
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10px]">
      {rows.map((r) => (
        <div key={r.label} className="space-y-0.5">
          <div className="flex items-center justify-between text-[var(--text-muted)] tabular-nums">
            <span>{r.label}</span>
            <span className="font-mono">{r.value}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, r.value))}%`, backgroundColor: r.color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Renders live synced caption highlighting based on current audio playback progress ratio (0..1).
 */
export function SyncedCaption({
  transcript,
  progress,
}: {
  transcript: string;
  progress: number;
}) {
  if (!transcript.trim()) return null;
  const words = transcript.trim().split(/\s+/);
  const activeIdx =
    progress > 0 ? Math.min(words.length - 1, Math.floor(progress * words.length)) : -1;

  return (
    <p className="font-serif text-xs sm:text-sm italic leading-relaxed text-[var(--text-secondary)]">
      “
      {words.map((w, i) => (
        <span
          key={`${i}-${w}`}
          className={
            activeIdx >= 0 && i <= activeIdx
              ? 'text-[var(--text-primary)] not-italic font-medium transition-colors'
              : 'opacity-70 transition-opacity'
          }
        >
          {w}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
      ”
    </p>
  );
}
