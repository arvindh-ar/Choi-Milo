/**
 * Synthesizes gentle, warm, musical WAV voice-sample placeholders for demo personas
 * so every demo audio player plays real audio with accurate duration and waveform peaks.
 * Demo recordings are clearly labelled as demo audio samples in the UI.
 */
export function synthesizeDemoWav(options: {
  seed: number;
  durationSec: number;
  baseFreqHz: number;
}): { buffer: Buffer; waveformPeaks: number[]; durationSec: number; rmsLevel: number; silenceRatio: number } {
  const sampleRate = 16000;
  const totalSamples = Math.floor(sampleRate * options.durationSec);
  const dataSize = totalSamples * 2; // 16-bit mono PCM
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF/WAVE header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const notes = [1, 1.125, 1.25, 1.333, 1.5, 1.25, 1.125, 1];
  let sumSq = 0;
  let quietCount = 0;

  // Deterministic pseudo-random phrasing envelope
  let s = (options.seed * 9301 + 49297) % 233280;
  const nextRand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const phraseCount = 4 + (options.seed % 3);
  const phraseLen = totalSamples / phraseCount;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const phraseIdx = Math.floor(i / phraseLen);
    const phrasePos = (i % phraseLen) / phraseLen;

    // Gentle pause at end of each phrase
    const isPause = phrasePos > 0.82 && phraseIdx < phraseCount - 1;
    const env = isPause
      ? 0.015
      : Math.sin(Math.min(1, phrasePos / 0.82) * Math.PI) *
        (0.55 + 0.45 * Math.sin(2 * Math.PI * (2.6 + (options.seed % 2) * 0.4) * t));

    const note = notes[(phraseIdx + options.seed) % notes.length];
    const vibrato = 1 + 0.008 * Math.sin(2 * Math.PI * 5.2 * t);
    const freq = options.baseFreqHz * note * vibrato;

    // Warm electric-piano/music-box timbre
    const raw =
      0.55 * Math.sin(2 * Math.PI * freq * t) +
      0.22 * Math.sin(2 * Math.PI * freq * 2 * t) +
      0.08 * Math.sin(2 * Math.PI * freq * 3 * t) +
      0.02 * (nextRand() - 0.5);

    const sample = Math.max(-0.9, Math.min(0.9, raw * env * 0.35));
    const int16 = Math.round(sample * 32767);
    buffer.writeInt16LE(int16, 44 + i * 2);

    sumSq += sample * sample;
    if (Math.abs(sample) < 0.02) quietCount++;
  }

  const barCount = 36;
  const step = Math.floor(totalSamples / barCount);
  const waveformPeaks: number[] = [];
  for (let b = 0; b < barCount; b++) {
    let maxAmp = 0;
    const start = b * step;
    const end = Math.min(totalSamples, start + step);
    for (let j = start; j < end; j += 8) {
      const amp = Math.abs(buffer.readInt16LE(44 + j * 2)) / 32767;
      if (amp > maxAmp) maxAmp = amp;
    }
    waveformPeaks.push(Math.round(Math.min(1, maxAmp * 2.8) * 100) / 100);
  }

  const rmsLevel = Math.round(Math.sqrt(sumSq / totalSamples) * 1000) / 1000;
  const silenceRatio = Math.round((quietCount / totalSamples) * 100) / 100;

  return {
    buffer,
    waveformPeaks,
    durationSec: options.durationSec,
    rmsLevel,
    silenceRatio,
  };
}

/** Measures basic acoustic features from a standard 16-bit PCM WAV buffer if supplied. */
export function measureWavBuffer(buffer: Buffer): {
  durationSec: number;
  rmsLevel: number;
  silenceRatio: number;
  waveformPeaks: number[];
} | null {
  if (buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  const channels = buffer.readUInt16LE(22) || 1;
  const sampleRate = buffer.readUInt32LE(24) || 16000;
  const bitsPerSample = buffer.readUInt16LE(34) || 16;
  if (bitsPerSample !== 16) return null;

  const dataOffset = 44;
  const sampleCount = Math.floor((buffer.length - dataOffset) / (2 * channels));
  if (sampleCount <= 0) return null;

  let sumSq = 0;
  let quietCount = 0;
  const barCount = 36;
  const step = Math.max(1, Math.floor(sampleCount / barCount));
  const peaks: number[] = [];

  for (let b = 0; b < barCount; b++) {
    let maxAmp = 0;
    const start = b * step;
    const end = Math.min(sampleCount, start + step);
    for (let i = start; i < end; i++) {
      const bytePos = dataOffset + i * 2 * channels;
      if (bytePos + 1 >= buffer.length) break;
      const amp = Math.abs(buffer.readInt16LE(bytePos)) / 32768;
      if (amp > maxAmp) maxAmp = amp;
      sumSq += amp * amp;
      if (amp < 0.02) quietCount++;
    }
    peaks.push(Math.round(Math.min(1, maxAmp * 1.4) * 100) / 100);
  }

  return {
    durationSec: Math.round((sampleCount / sampleRate) * 10) / 10,
    rmsLevel: Math.round(Math.sqrt(sumSq / sampleCount) * 1000) / 1000,
    silenceRatio: Math.round((quietCount / sampleCount) * 100) / 100,
    waveformPeaks: peaks,
  };
}
