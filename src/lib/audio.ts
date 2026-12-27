import type { VoiceMeasuredFeatures } from '../../shared/types.ts';

export function formatDuration(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not convert file to data URL'));
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Computes genuine client-side acoustic metrics from a recorded audio Blob
 * via Web Audio decodeAudioData (duration, RMS loudness, silence ratio, 36 waveform peaks).
 */
export async function measureAudioBlob(blob: Blob, fallbackDurationSec: number): Promise<VoiceMeasuredFeatures> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = audioBuffer.getChannelData(0);
    const len = channel.length;

    let sumSq = 0;
    let quietCount = 0;
    const barCount = 36;
    const step = Math.max(1, Math.floor(len / barCount));
    const peaks: number[] = [];

    for (let b = 0; b < barCount; b++) {
      let maxAmp = 0;
      const start = b * step;
      const end = Math.min(len, start + step);
      for (let i = start; i < end; i++) {
        const amp = Math.abs(channel[i]);
        if (amp > maxAmp) maxAmp = amp;
        sumSq += amp * amp;
        if (amp < 0.015) quietCount++;
      }
      peaks.push(Math.round(Math.min(1, maxAmp * 1.45) * 100) / 100);
    }

    await ctx.close().catch(() => undefined);

    return {
      durationSec: Math.round(audioBuffer.duration * 10) / 10,
      rmsLevel: Math.round(Math.sqrt(sumSq / Math.max(1, len)) * 1000) / 1000,
      silenceRatio: Math.round((quietCount / Math.max(1, len)) * 100) / 100,
      waveformPeaks: peaks,
      source: 'measured-pcm',
    };
  } catch {
    return {
      durationSec: Math.max(1, Math.round(fallbackDurationSec * 10) / 10),
      rmsLevel: 0,
      silenceRatio: 0,
      waveformPeaks: Array.from({ length: 36 }, (_, i) =>
        Math.round((0.25 + 0.55 * Math.abs(Math.sin(i * 0.65))) * 100) / 100
      ),
      source: 'estimated-browser',
    };
  }
}
