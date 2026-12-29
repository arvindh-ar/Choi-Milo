import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Headphones, Mic, Pause, Play, Plus, Sparkles, Square, Trash2, Wand2, X } from 'lucide-react';
import type { ProfileQuestion, VoiceMeasuredFeatures, VoiceRecording, VoiceTag } from '../../shared/types.ts';
import { RECORDING_PROMPTS, SPOKEN_ONBOARDING_PROMPTS } from '../../shared/types.ts';
import { api, ApiError, type SelfUser } from '../lib/api.ts';
import {
  isFirestoreActive,
  removeVoiceClipMetadata,
  syncPublicProfile,
  syncVoiceClipMetadata,
} from '../lib/firestoreService.ts';
import { blobToDataUrl, formatDuration, measureAudioBlob } from '../lib/audio.ts';
import { MAX_AUDIO_SECONDS, MAX_MEDIA_BYTES } from '../../shared/types.ts';
import { AudioPlayer } from './AudioPlayer.tsx';
import { VoiceSafetyBadge, VoiceVibeBars } from './VoiceMeta.tsx';
import { BotanicalCorner } from './Illustrations.tsx';

interface VoiceStudioViewProps {
  user: SelfUser;
  recordings: VoiceRecording[];
  questions: ProfileQuestion[];
  sarvamConfigured: boolean;
  onRecordingsChange: (recs: VoiceRecording[]) => void;
  onUserChange?: (u: SelfUser) => void;
  onNotice: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

const MIN_SECONDS = 10;
const MAX_SECONDS = MAX_AUDIO_SECONDS;

export function VoiceStudioView({
  user,
  recordings,
  questions,
  sarvamConfigured,
  onRecordingsChange,
  onUserChange,
  onNotice,
}: VoiceStudioViewProps) {
  const [kind, setKind] = useState<'intro' | 'question-answer'>('intro');
  const [selectedPrompt, setSelectedPrompt] = useState<string>('The way to my heart is...');
  const [accompanyingText, setAccompanyingText] = useState('');

  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused' | 'preview'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>([
    0.16, 0.28, 0.18, 0.42, 0.65, 0.34, 0.85, 0.56, 0.28, 0.72, 0.92, 0.48,
    0.32, 0.78, 0.62, 0.4, 0.82, 0.54, 0.24, 0.46, 0.68, 0.36, 0.22, 0.16,
  ]);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [measured, setMeasured] = useState<VoiceMeasuredFeatures | undefined>();
  const [saving, setSaving] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [newTagText, setNewTagText] = useState<Record<string, string>>({});
  const [transcriptHints, setTranscriptHints] = useState<Record<string, string>>({});

  // Spoken Onboarding (3 short voice prompts -> Sarvam STT + 105B drafted profile)
  const [spokenAnswers, setSpokenAnswers] = useState<Record<string, string>>({});
  const [spokenRecPromptId, setSpokenRecPromptId] = useState<string | null>(null);
  const [spokenTranscribingId, setSpokenTranscribingId] = useState<string | null>(null);
  const [draftingProfile, setDraftingProfile] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [profileDraft, setProfileDraft] = useState<{
    bio: string;
    interests: string[];
    communicationTags: string[];
    sampleQuestion: string;
    sampleAnswer: string;
    model: string;
  } | null>(null);
  const spokenRecorderRef = useRef<MediaRecorder | null>(null);
  const spokenStreamRef = useRef<MediaStream | null>(null);
  const spokenChunksRef = useRef<Blob[]>([]);
  const spokenAutoStopRef = useRef<number | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const elapsedRef = useRef(0);

  const stopTracksAndTimers = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    if (spokenAutoStopRef.current) window.clearInterval(spokenAutoStopRef.current);
    spokenAutoStopRef.current = null;
    timerRef.current = null;
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    analyserRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopTracksAndTimers();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startLiveVisualizer = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteTimeDomainData(data);
      const bars = 24;
      const step = Math.floor(data.length / bars);
      const next: number[] = [];
      for (let i = 0; i < bars; i++) {
        let max = 0;
        for (let j = 0; j < step; j++) {
          const val = Math.abs((data[i * step + j] - 128) / 128);
          if (val > max) max = val;
        }
        next.push(Math.max(0.1, Math.min(1, max * 3.4)));
      }
      setLiveLevels(next);
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);
  };

  const handleStart = async () => {
    setMicError(null);
    setAnalysisError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;

      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24_000 }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        setPreviewBlob(blob);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(blob));
        const m = await measureAudioBlob(blob, elapsedRef.current);
        setMeasured(m);
        setRecState('preview');
        stopTracksAndTimers();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      elapsedRef.current = 0;
      setElapsedSec(0);
      setRecState('recording');
      startLiveVisualizer();

      timerRef.current = window.setInterval(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          elapsedRef.current += 1;
          setElapsedSec(elapsedRef.current);
          if (elapsedRef.current >= MAX_SECONDS) {
            mediaRecorderRef.current.stop();
          }
        }
      }, 1000);
    } catch {
      setMicError('Microphone access was blocked or unavailable. Please allow microphone permissions to record.');
    }
  };

  const handlePauseResume = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      setRecState('paused');
    } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      setRecState('recording');
    }
  };

  const handleStop = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleDiscard = () => {
    stopTracksAndTimers();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewBlob(null);
    setMeasured(undefined);
    setElapsedSec(0);
    elapsedRef.current = 0;
    setRecState('idle');
  };

  const handleSave = async () => {
    if (!previewBlob) return;
    if (previewBlob.size > MAX_MEDIA_BYTES) {
      // Some browsers (e.g. Safari) ignore the low-bitrate setting; tell the user
      // exactly what to do instead of letting the server reject with a 400.
      onNotice(
        `This recording is ${Math.round(previewBlob.size / 1024)} KB — uploads must stay under ${Math.round(
          MAX_MEDIA_BYTES / 1024
        )} KB. Delete and re-record a shorter take (keep it around 30 seconds on this browser).`,
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      const dataUrl = await blobToDataUrl(previewBlob);
      const matchedQ = questions.find((q) => q.text === selectedPrompt);
      const res = await api.uploadRecording({
        dataUrl,
        kind,
        promptId: matchedQ?.id,
        promptText: selectedPrompt,
        accompanyingText,
        measured,
      });
      const nextRecs = [res.recording, ...recordings];
      onRecordingsChange(nextRecs);
      if (isFirestoreActive(user)) {
        syncVoiceClipMetadata(res.recording).catch(() => undefined);
        syncPublicProfile(user, nextRecs).catch(() => undefined);
      }
      handleDiscard();
      setAccompanyingText('');
      onNotice('Recording verified and analyzed with Sarvam AI.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not save recording.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyze = async (recId: string) => {
    setAnalyzingId(recId);
    setAnalysisError(null);
    try {
      const hint = transcriptHints[recId]?.trim();
      const res = await api.analyzeRecording(recId, hint);
      const nextRecs = recordings.map((r) => (r.id === recId ? res.recording : r));
      onRecordingsChange(nextRecs);
      if (isFirestoreActive(user)) {
        syncVoiceClipMetadata(res.recording).catch(() => undefined);
        syncPublicProfile(user, nextRecs).catch(() => undefined);
      }
      onNotice(
        `Analysis complete${res.sourceModel ? ` (${res.sourceModel})` : ''}. Review or edit your descriptive tags below.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Voice analysis failed.';
      setAnalysisError(msg);
      onNotice(msg, 'error');
    } finally {
      setAnalyzingId(null);
    }
  };

  const updateRecTags = async (rec: VoiceRecording, nextTags: VoiceTag[]) => {
    try {
      const res = await api.updateRecording(rec.id, { tags: nextTags });
      const nextRecs = recordings.map((r) => (r.id === rec.id ? res.recording : r));
      onRecordingsChange(nextRecs);
      if (isFirestoreActive(user)) {
        syncVoiceClipMetadata(res.recording).catch(() => undefined);
        syncPublicProfile(user, nextRecs).catch(() => undefined);
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not update tags.', 'error');
    }
  };

  const handleDeleteRec = async (id: string) => {
    try {
      await api.deleteRecording(id);
      const nextRecs = recordings.filter((r) => r.id !== id);
      onRecordingsChange(nextRecs);
      if (isFirestoreActive(user)) {
        removeVoiceClipMetadata(id).catch(() => undefined);
        syncPublicProfile(user, nextRecs).catch(() => undefined);
      }
      onNotice('Recording deleted.', 'info');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not delete recording.', 'error');
    }
  };

  const handleToggleSpokenPromptRecord = async (promptId: string) => {
    if (spokenRecPromptId === promptId) {
      spokenRecorderRef.current?.stop();
      return;
    }
    if (spokenRecPromptId) {
      onNotice('Finish the active prompt recording first.', 'info');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      spokenStreamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24_000 }) : new MediaRecorder(stream);
      spokenChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) spokenChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        if (spokenAutoStopRef.current) window.clearInterval(spokenAutoStopRef.current);
        spokenAutoStopRef.current = null;
        const finalType = rec.mimeType || 'audio/webm';
        const blob = new Blob(spokenChunksRef.current, { type: finalType });
        spokenStreamRef.current?.getTracks().forEach((t) => t.stop());
        spokenStreamRef.current = null;
        spokenRecorderRef.current = null;
        setSpokenRecPromptId(null);
        if (blob.size === 0) return;
        if (blob.size > MAX_MEDIA_BYTES) {
          onNotice(
            `This prompt recording is ${Math.round(blob.size / 1024)} KB — keep voice clips under ${Math.round(
              MAX_MEDIA_BYTES / 1024
            )} KB. Record a shorter take and try again.`,
            'error'
          );
          return;
        }

        setSpokenTranscribingId(promptId);
        try {
          const dataUrl = await blobToDataUrl(blob);
          const measured = await measureAudioBlob(blob, 10);
          const res = await api.sendVoiceLetter({ dataUrl, measured });
          if (res.transcript) {
            setSpokenAnswers((prev) => ({ ...prev, [promptId]: res.transcript }));
          }
          onRecordingsChange([res.recording, ...recordings]);
          onNotice('Voice prompt transcribed with Sarvam Saaras.', 'success');
        } catch (err) {
          onNotice(
            err instanceof Error
              ? err.message
              : 'Sarvam STT unavailable. You can still type your spoken summary below.',
            'error'
          );
        } finally {
          setSpokenTranscribingId(null);
        }
      };
      spokenRecorderRef.current = rec;
      rec.start(200);
      setSpokenRecPromptId(promptId);
      // Auto-stop at the Sarvam STT limit so prompt recordings never fail upload.
      const spokenStartedAt = Date.now();
      spokenAutoStopRef.current = window.setInterval(() => {
        if ((Date.now() - spokenStartedAt) / 1000 >= MAX_AUDIO_SECONDS) {
          rec.stop();
        }
      }, 1000);
    } catch {
      onNotice('Microphone permission is required for spoken onboarding.', 'error');
    }
  };

  const handleDraftProfileFromVoice = async () => {
    const entries = SPOKEN_ONBOARDING_PROMPTS.map((p) => ({
      prompt: p.title,
      text: (spokenAnswers[p.id] || '').trim(),
    })).filter((e) => e.text.length > 0);
    if (entries.length === 0) {
      onNotice('Record or enter at least one spoken prompt answer first.', 'error');
      return;
    }
    setDraftingProfile(true);
    try {
      const draft = await api.draftProfileFromVoice({
        transcripts: entries,
        languages: user.languages,
      });
      setProfileDraft(draft);
      onNotice('Profile drafted straight from your spoken answers with Sarvam 105B.', 'success');
    } catch (err) {
      onNotice(
        err instanceof Error ? err.message : 'Sarvam 105B profile drafting unavailable.',
        'error'
      );
    } finally {
      setDraftingProfile(false);
    }
  };

  const handleSaveDraftToProfile = async () => {
    if (!profileDraft) return;
    setSavingDraft(true);
    try {
      const mergedInterests = Array.from(new Set([...profileDraft.interests, ...user.interests])).slice(0, 10);
      const mergedPrefs = Array.from(
        new Set([...profileDraft.communicationTags, ...user.preferences.communicationPreferences])
      ).slice(0, 6);
      const res = await api.updateProfile({
        bio: profileDraft.bio,
        interests: mergedInterests,
        preferences: {
          ...user.preferences,
          communicationPreferences: mergedPrefs,
        },
      });
      if (profileDraft.sampleQuestion && profileDraft.sampleAnswer) {
        await api
          .saveAnswer({
            questionText: profileDraft.sampleQuestion,
            writtenAnswer: profileDraft.sampleAnswer,
            visibleInDiscovery: true,
          })
          .catch(() => undefined);
      }
      onUserChange?.(res.user);
      if (isFirestoreActive(res.user)) {
        syncPublicProfile(res.user, recordings).catch(() => undefined);
      }
      onNotice('Voice-drafted bio, interests, style badges, and Q&A saved to your profile.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not save drafted profile.', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl xl:max-w-6xl space-y-6 sm:space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl font-medium sm:text-4xl">Your Voice Identity</h1>
          <p className="mt-1 max-w-xl text-xs sm:text-sm text-[var(--text-secondary)]">
            <Headphones className="mr-1.5 inline h-3.5 w-3.5 text-[#A96B63]" />
            Let’s hear you! Record a 10–{MAX_AUDIO_SECONDS}-second intro or answer a few thoughtful prompts. Audio is compressed automatically (up to {Math.round(MAX_MEDIA_BYTES / 1024)} KB).
          </p>
        </div>
        <div className="shrink-0 text-xs text-[var(--text-muted)]">
          Sarvam AI (required):{' '}
          <span className={sarvamConfigured ? 'font-medium text-[var(--accent-sage)]' : 'font-medium text-[var(--accent-rose)]'}>
            {sarvamConfigured ? 'Active on server' : 'Setup required (SARVAM_API_KEY missing)'}
          </span>
        </div>
      </div>

      {!sarvamConfigured && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[#A96B63]/45 bg-[#A96B63]/10 p-4 text-xs sm:text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A96B63]" />
          <div>
            <p className="font-medium">Sarvam AI is mandatory on Choi Milo</p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Every voice recording must be transcribed by Sarvam Saaras v3, moderated by Sarvam Prism, and tagged by Sarvam 105B. Add <code className="font-mono">SARVAM_API_KEY</code> in server environment secrets before saving recordings.
            </p>
          </div>
        </div>
      )}

      {/* Recorder Card — Exact replica of Phone 3 */}
      <section className="paper-card relative overflow-hidden rounded-[2rem] p-5 sm:p-8 lg:p-10">
        <div className="relative z-10 grid gap-7 lg:grid-cols-12 items-center">
          {/* Prompt & Context Column */}
          <div className="min-w-0 space-y-4 lg:col-span-5">
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Recording type</p>
              <div className="inline-flex max-w-full flex-wrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-well)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setKind('intro');
                    setSelectedPrompt('The way to my heart is...');
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    kind === 'intro'
                      ? 'bg-[#4E372D] text-[#FBF1E6]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Primary intro
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKind('question-answer');
                    setSelectedPrompt(RECORDING_PROMPTS[0]?.title || questions[0]?.text || 'The way to my heart is...');
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    kind === 'question-answer'
                      ? 'bg-[#4E372D] text-[#FBF1E6]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Question prompt
                </button>
              </div>
            </div>

            {kind === 'question-answer' && (
              <div className="space-y-1.5">
                <label className="block space-y-1.5 text-sm">
                  <span className="text-xs text-[var(--text-secondary)]">Select a prompt</span>
                  <select
                    value={selectedPrompt}
                    onChange={(e) => setSelectedPrompt(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                  >
                    <optgroup label="Conversation prompts">
                      {RECORDING_PROMPTS.map((p) => (
                        <option key={p.id} value={p.title}>
                          {p.title}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Profile questions">
                      {questions.map((q) => (
                        <option key={q.id} value={q.text}>
                          {q.text}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                {(() => {
                  const matchedHint = RECORDING_PROMPTS.find((p) => p.title === selectedPrompt)?.hint;
                  return matchedHint ? (
                    <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{matchedHint}</p>
                  ) : null;
                })()}
              </div>
            )}

            <label className="block space-y-1.5 text-sm">
              <span className="text-xs text-[var(--text-secondary)]">Accompanying note (optional)</span>
              <textarea
                rows={3}
                value={accompanyingText}
                onChange={(e) => setAccompanyingText(e.target.value)}
                placeholder="Add a brief line to pair with your voice card…"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
              />
            </label>
          </div>

          {/* Centered Recessed Recording Well matching Phone 3 */}
          <div className="stationery-inset flex min-w-0 flex-col items-center justify-center rounded-[2rem] px-5 py-8 sm:px-8 sm:py-10 text-center lg:col-span-7">
            <p className="max-w-md font-serif text-xl sm:text-2xl font-medium text-[var(--text-primary)]">
              {selectedPrompt}
            </p>

            <div className="my-7 flex h-16 w-full max-w-sm items-center justify-center gap-1 sm:gap-1.5">
              {liveLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  style={{ height: `${Math.round(lvl * 100)}%` }}
                  className={`w-[3px] rounded-full transition-all duration-100 ${
                    recState === 'recording'
                      ? 'bg-[#A96B63]'
                      : recState === 'paused'
                        ? 'bg-[#6C7058]'
                        : 'bg-[#6F5346]/45 dark:bg-[#DAC4B2]/45'
                  }`}
                />
              ))}
            </div>

            <div className="font-mono text-xl tabular-nums text-[var(--text-secondary)]">
              {formatDuration(elapsedSec)}
              {recState !== 'idle' && (
                <span className="ml-1.5 text-xs text-[var(--text-muted)]">/ 1:00 max</span>
              )}
            </div>
            {recState !== 'idle' && elapsedSec < MIN_SECONDS && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Recommended minimum: {MIN_SECONDS}s ({MIN_SECONDS - elapsedSec}s more)
              </p>
            )}

            {micError && (
              <p className="mt-3 max-w-sm rounded-xl bg-[#A96B63]/14 px-3 py-2 text-xs text-[var(--text-primary)]">
                {micError}
              </p>
            )}

            {recState === 'idle' && (
              <button
                type="button"
                onClick={handleStart}
                className="mt-6 flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#684637] text-[#FBF1E6] shadow-[0_12px_26px_-10px_rgba(78,55,45,0.55)] ring-8 ring-[#684637]/12 transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                aria-label="Start recording"
              >
                <Mic className="h-7 w-7" />
              </button>
            )}

            {(recState === 'recording' || recState === 'paused') && (
              <div className="mt-6 flex items-center gap-4">
                <button
                  type="button"
                  onClick={handlePauseResume}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] cursor-pointer"
                  aria-label={recState === 'paused' ? 'Resume recording' : 'Pause recording'}
                >
                  {recState === 'paused' ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[#A96B63] text-[#FCF4EC] shadow-md cursor-pointer"
                  aria-label="Stop recording"
                >
                  <Square className="h-5 w-5 fill-current" />
                </button>
              </div>
            )}

            {recState === 'preview' && previewUrl && (
              <div className="mt-6 w-full max-w-md space-y-4">
                <AudioPlayer src={previewUrl} peaks={measured?.waveformPeaks} durationSec={measured?.durationSec || elapsedSec} />
                {measured && (
                  <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
                    <span>Duration: {measured.durationSec.toFixed(1)}s</span>
                    <span>·</span>
                    <span>
                      Size: {previewBlob ? Math.round(previewBlob.size / 1024) : 0} / {Math.round(MAX_MEDIA_BYTES / 1024)} KB
                    </span>
                    <span>·</span>
                    <span>Loudness: {(measured.rmsLevel * 100).toFixed(1)}%</span>
                    <span>·</span>
                    <span>Silence: {Math.round(measured.silenceRatio * 100)}%</span>
                  </div>
                )}
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className="rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs font-medium cursor-pointer"
                  >
                    Delete &amp; re-record
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="flex items-center gap-1.5 rounded-full bg-[#684637] px-5 py-2 text-xs font-medium text-[#FBF1E6] disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{saving ? 'Analyzing with Sarvam…' : 'Verify & save'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Exact botanical flowers anchored along the bottom of Phone 3 */}
        <BotanicalCorner
          variant="voice"
          className="absolute inset-x-0 bottom-0 mx-auto h-14 w-auto opacity-70"
        />
      </section>

      {analysisError && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[#A96B63]/45 bg-[#A96B63]/10 p-4 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A96B63]" />
          <div>
            <p className="font-medium">Sarvam AI analysis unavailable</p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{analysisError}</p>
          </div>
        </div>
      )}

      {/* Spoken Onboarding: 3 Voice Prompts -> Sarvam STT + 105B Voice-Drafted Profile */}
      <section className="paper-card rounded-[2rem] p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-serif text-2xl font-medium">
              <Wand2 className="h-5 w-5 text-[#A96B63]" />
              <span>Spoken Onboarding — Draft Your Profile by Voice</span>
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
              Answer up to 3 quick voice prompts instead of typing a bio. Sarvam Saaras v3 transcribes your answers and Sarvam 105B drafts your bio, interests, communication badges, and a discovery Q&amp;A.
            </p>
          </div>
          <button
            type="button"
            disabled={draftingProfile}
            onClick={handleDraftProfileFromVoice}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#684637] px-5 py-2.5 text-xs font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{draftingProfile ? 'Drafting with Sarvam…' : 'Draft profile from voice'}</span>
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {SPOKEN_ONBOARDING_PROMPTS.map((p, idx) => {
            const isRec = spokenRecPromptId === p.id;
            const isTrans = spokenTranscribingId === p.id;
            return (
              <div key={p.id} className="stationery-inset rounded-2xl p-4 flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">Prompt {idx + 1}/3</span>
                  <button
                    type="button"
                    disabled={isTrans}
                    onClick={() => handleToggleSpokenPromptRecord(p.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                      isRec
                        ? 'bg-[#A96B63] text-[#FCF4EC]'
                        : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    }`}
                  >
                    {isRec ? <Square className="h-2.5 w-2.5 fill-current" /> : <Mic className="h-3 w-3 text-[#A96B63]" />}
                    <span>{isTrans ? 'Transcribing…' : isRec ? 'Stop' : 'Speak'}</span>
                  </button>
                </div>
                <p className="font-serif text-sm font-medium text-[var(--text-primary)]">{p.title}</p>
                <textarea
                  rows={3}
                  value={spokenAnswers[p.id] || ''}
                  onChange={(e) => setSpokenAnswers((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  placeholder={p.hint}
                  className="w-full flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs leading-relaxed"
                />
              </div>
            );
          })}
        </div>

        {profileDraft && (
          <div className="rounded-3xl border border-[#8B8E76]/45 bg-[#8B8E76]/10 p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Editable draft from {profileDraft.model}</span>
              </p>
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraftToProfile}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#6C7058] px-4 py-1.5 text-xs font-medium text-[#FCF4EC] disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{savingDraft ? 'Saving…' : 'Save Draft to Profile'}</span>
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">Drafted bio</span>
              <textarea
                rows={2}
                value={profileDraft.bio}
                onChange={(e) => setProfileDraft((d) => (d ? { ...d, bio: e.target.value } : d))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">Suggested interests</p>
                <div className="flex flex-wrap gap-1.5">
                  {profileDraft.interests.map((item) => (
                    <span key={item} className="rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px]">
                      {item}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">Communication style badges</p>
                <div className="flex flex-wrap gap-1.5">
                  {profileDraft.communicationTags.map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-[#8B8E76]/45 bg-[#8B8E76]/15 px-2.5 py-1 text-[11px] text-[#5A5F47] dark:text-[#D5D9C3]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {profileDraft.sampleAnswer && (
              <div className="rounded-2xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
                <p className="text-[11px] text-[var(--text-muted)]">Sample discovery Q&amp;A: {profileDraft.sampleQuestion}</p>
                <p className="mt-0.5 font-serif italic text-[var(--text-primary)]">“{profileDraft.sampleAnswer}”</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Saved Recordings */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-serif text-2xl font-medium">Saved voice recordings</h2>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">{recordings.length} saved</span>
        </div>

        {recordings.length === 0 ? (
          <div className="paper-card rounded-3xl p-8 text-center text-sm text-[var(--text-secondary)]">
            No recordings yet. Capture a short introduction above so pen-pals can hear your voice.
          </div>
        ) : (
          <div className="grid gap-4">
            {recordings.map((rec) => (
              <article key={rec.id} className="paper-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {rec.kind === 'intro' ? 'Primary voice intro' : 'Question recording'}
                      {rec.isDemoSample && ' · Demo audio sample'}
                      {rec.detectedLanguage && ` · Language: ${rec.detectedLanguage}`}
                      {rec.speakingRateWpm ? ` · ~${rec.speakingRateWpm} WPM` : ''}
                    </p>
                    <h3 className="mt-1 font-serif text-lg font-medium">{rec.promptText}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {!rec.isDemoSample && (
                      <button
                        type="button"
                        disabled={analyzingId === rec.id}
                        onClick={() => handleAnalyze(rec.id)}
                        className="flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-surface-muted)] disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#A96B63]" />
                        <span>{analyzingId === rec.id ? 'Analyzing…' : 'Analyze with Sarvam'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteRec(rec.id)}
                      aria-label="Delete recording"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[#A96B63]/15 hover:text-[#A96B63] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <VoiceSafetyBadge safety={rec.safety} />
                  {rec.detectedLanguage && (
                    <span className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                      {rec.detectedLanguage}
                    </span>
                  )}
                </div>

                <AudioPlayer
                  src={rec.audioUrl}
                  sampleSpeechText={rec.sampleSpeechText || rec.transcript}
                  peaks={rec.measured?.waveformPeaks}
                  durationSec={rec.measured?.durationSec}
                />

                {rec.vibeScores && <VoiceVibeBars scores={rec.vibeScores} />}

                {rec.accompanyingText && (
                  <p className="text-sm italic text-[var(--text-secondary)]">“{rec.accompanyingText}”</p>
                )}

                <div className="flex flex-col gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 p-3 sm:flex-row sm:items-center">
                  <input
                    value={transcriptHints[rec.id] || ''}
                    onChange={(e) =>
                      setTranscriptHints((prev) => ({ ...prev, [rec.id]: e.target.value }))
                    }
                    placeholder="Optional transcript hint for Sarvam 105B / Prism analysis…"
                    className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                  {rec.sourceModel && (
                    <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                      {rec.sourceModel}
                    </span>
                  )}
                </div>

                <div className="grid gap-4 border-t border-[var(--border-subtle)] pt-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      Measured audio &amp; speech properties
                    </p>
                    {rec.measured ? (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] tabular-nums">
                        Duration {rec.measured.durationSec.toFixed(1)}s · RMS loudness {(rec.measured.rmsLevel * 100).toFixed(1)}% · Silence ratio {Math.round(rec.measured.silenceRatio * 100)}% ({rec.measured.source === 'measured-pcm' ? 'calculated from audio PCM' : 'browser estimate'})
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">No acoustic metrics stored for this clip.</p>
                    )}
                    {rec.speechMetrics && (
                      <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] capitalize">
                        Pace: <span className="font-medium text-[var(--text-primary)]">{rec.speechMetrics.speakingPace}</span>
                        {' · '}Variation: <span className="font-medium text-[var(--text-primary)]">{rec.speechMetrics.pitchVariation}</span>
                        {' · '}Energy: <span className="font-medium text-[var(--text-primary)]">{rec.speechMetrics.vocalEnergy}</span>
                      </p>
                    )}
                    {rec.transcript && (
                      <div className="mt-3">
                        <p className="text-xs font-medium text-[var(--text-primary)]">
                          Transcript {rec.analysisSource === 'demo-sample' ? '(demo sample text)' : '(Sarvam Saaras STT)'}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{rec.transcript}</p>
                      </div>
                    )}
                    {rec.feedbackList && rec.feedbackList.length > 0 ? (
                      <ul className="mt-2.5 space-y-1 text-xs text-[var(--accent-sage)]">
                        {rec.feedbackList.map((note, idx) => (
                          <li key={idx}>• {note}</li>
                        ))}
                      </ul>
                    ) : (
                      rec.feedback && (
                        <p className="mt-2 text-xs text-[var(--accent-sage)]">{rec.feedback}</p>
                      )
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      Communication-style tags (editable)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Descriptive cues only — never personality, trustworthiness, or attractiveness judgements.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {rec.tags.map((tag) => (
                        <div
                          key={tag.id}
                          title={tag.confidenceNote}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
                            tag.enabled
                              ? 'border-[#5E473B] bg-[#5E473B] text-[#FBF1E6]'
                              : 'border-[var(--border-subtle)] text-[var(--text-muted)] line-through'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateRecTags(
                                rec,
                                rec.tags.map((t) => (t.id === tag.id ? { ...t, enabled: !t.enabled } : t))
                              )
                            }
                            title="Toggle visibility"
                            className="cursor-pointer"
                          >
                            {tag.label}
                            {typeof tag.confidence === 'number' && (
                              <span className="ml-1 opacity-75 tabular-nums">
                                {Math.round(tag.confidence * 100)}%
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove tag ${tag.label}`}
                            onClick={() => updateRecTags(rec, rec.tags.filter((t) => t.id !== tag.id))}
                            className="opacity-70 hover:opacity-100 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <form
                      className="mt-2.5 flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const label = (newTagText[rec.id] || '').trim();
                        if (!label) return;
                        updateRecTags(rec, [
                          ...rec.tags,
                          {
                            id: `tag-${Date.now()}`,
                            label,
                            origin: 'user-edited',
                            enabled: true,
                          },
                        ]);
                        setNewTagText((prev) => ({ ...prev, [rec.id]: '' }));
                      }}
                    >
                      <input
                        value={newTagText[rec.id] || ''}
                        onChange={(e) => setNewTagText((prev) => ({ ...prev, [rec.id]: e.target.value }))}
                        placeholder="Add custom tag…"
                        className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-full bg-[#4E372D] px-3 py-1 text-xs text-[#FBF1E6] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add</span>
                      </button>
                    </form>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {!user.aiVoiceConsent && (
        <p className="text-xs text-[var(--text-muted)]">
          Note: AI voice-processing consent is currently disabled in your Profile. Recording still works normally; turn on consent in Profile before clicking Analyze with Sarvam.
        </p>
      )}
    </div>
  );
}
