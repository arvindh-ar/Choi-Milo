import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Headphones,
  Heart,
  Info,
  Layers,
  Lock,
  Mail,
  Mic,
  RotateCcw,
  Shield,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DiscoveryRecommendation,
  DiscoverySource,
  MatchSummaryView,
  VoiceCompatibilityInsight,
} from '../../shared/types.ts';
import { api, type SelfUser } from '../lib/api.ts';
import { SyncedCaption, VoiceSafetyBadge, VoiceVibeBars } from './VoiceMeta.tsx';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  fetchDiscoveryPage,
  fetchFullProfileDetails,
  isFirestoreActive,
  recordSwipeAndMaybeMatch,
  resetFirestorePasses,
} from '../lib/firestoreService.ts';
import { AudioPlayer } from './AudioPlayer.tsx';
import {
  BotanicalDivider,
  DiscoveryKittyArt,
  OutlineHeart,
  VintageAvatar,
} from './Illustrations.tsx';

interface DiscoverViewProps {
  user: SelfUser;
  mode: DiscoverySource;
  onModeChange: (m: DiscoverySource) => void;
  onMatchCreated: (match: MatchSummaryView) => void;
  onSavedChanged: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function DiscoverView({
  user,
  mode,
  onModeChange,
  onMatchCreated,
  onSavedChanged,
  onNotice,
}: DiscoverViewProps) {
  const [items, setItems] = useState<DiscoveryRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailProfile, setDetailProfile] = useState<DiscoveryRecommendation | null>(null);
  const [expandedScores, setExpandedScores] = useState<Record<string, boolean>>({});
  const [actingId, setActingId] = useState<string | null>(null);
  const cursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const [audioProgress, setAudioProgress] = useState<Record<string, number>>({});
  const [voiceInsights, setVoiceInsights] = useState<Record<string, VoiceCompatibilityInsight>>({});
  const [loadingInsightId, setLoadingInsightId] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [handsFreeStatus, setHandsFreeStatus] = useState<string>('');
  const [autoPlaySeq, setAutoPlaySeq] = useState(0);
  const [voiceCmdActive, setVoiceCmdActive] = useState(false);
  const handsFreeAudioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const useFs = isFirestoreActive(user);

  const loadFeed = async (src: DiscoverySource) => {
    setLoading(true);
    setError(null);
    cursorRef.current = null;
    try {
      if (useFs) {
        const page = await fetchDiscoveryPage(user, src, { pageSize: 15, cursor: null });
        cursorRef.current = page.cursor;
        setHasMore(page.hasMore);
        setItems(page.items);
      } else {
        const res = await api.getDiscovery(src);
        setHasMore(false);
        setItems(res.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load discovery profiles.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    if (!useFs || !hasMore || loadingMore || !cursorRef.current) return;
    setLoadingMore(true);
    try {
      const page = await fetchDiscoveryPage(user, mode, { pageSize: 15, cursor: cursorRef.current });
      cursorRef.current = page.cursor;
      setHasMore(page.hasMore);
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...page.items.filter((x) => !seen.has(x.id))];
      });
    } catch {
      onNotice('Could not load additional profiles right now.', 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const openFullCard = async (profile: DiscoveryRecommendation) => {
    setDetailProfile(profile);
    if (useFs) {
      const details = await fetchFullProfileDetails(profile.id);
      if (details.voiceRecordings.length > 0 || details.answers.length > 0) {
        setDetailProfile((curr) =>
          curr && curr.id === profile.id
            ? {
                ...curr,
                voiceRecordings:
                  details.voiceRecordings.length > 0 ? details.voiceRecordings : curr.voiceRecordings,
                answers: details.answers.length > 0 ? details.answers : curr.answers,
              }
            : curr
        );
      }
    }
  };

  useEffect(() => {
    setDragX(0);
    setDragY(0);
    setIsDragging(false);
    loadFeed(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, useFs, user.id]);

  const handleAction = async (
    profile: DiscoveryRecommendation,
    action: 'like' | 'pass' | 'save',
    source: DiscoverySource
  ) => {
    if (actingId) return;
    setActingId(profile.id);
    try {
      const res = useFs
        ? await recordSwipeAndMaybeMatch(profile.id, action, source)
        : await api.discoveryAction(profile.id, action, source);
      if (action === 'save') {
        setItems((prev) =>
          prev.map((it) => (it.id === profile.id ? { ...it, isSaved: res.saved } : it))
        );
        onSavedChanged();
        onNotice(res.saved ? `Saved ${profile.displayName} for later.` : `Removed ${profile.displayName} from saved.`, 'info');
      } else {
        setItems((prev) => prev.filter((it) => it.id !== profile.id));
        if (detailProfile?.id === profile.id) setDetailProfile(null);
        if (res.matchCreated && res.match) {
          onMatchCreated(res.match);
        } else if (action === 'like') {
          onNotice(`Liked ${profile.displayName} via ${source === 'letters' ? 'The Letters' : 'The Gallery'}.`, 'success');
        } else {
          onNotice(`Passed on ${profile.displayName}.`, 'info');
        }
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setActingId(null);
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
    }
  };

  const handleResetPasses = async () => {
    try {
      if (useFs) {
        await resetFirestorePasses();
      } else {
        await api.resetPasses();
      }
      await loadFeed(mode);
      onNotice('Passed profiles restored for re-discovery.', 'info');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not reset passes.', 'error');
    }
  };

  const stopHandsFreeSpeech = () => {
    try {
      handsFreeAudioRef.current?.pause();
      handsFreeAudioRef.current = null;
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const announceAndAutoPlay = async (profile: DiscoveryRecommendation) => {
    stopHandsFreeSpeech();
    const introText = `Up next: ${profile.displayName}, ${profile.age}. ${profile.compatibility.score} percent match. ${profile.compatibility.sharedInterests.length ? `You both love ${profile.compatibility.sharedInterests.slice(0, 2).join(' and ')}.` : ''}`;
    setHandsFreeStatus(`Announcing ${profile.displayName}…`);
    try {
      const tts = await api.synthesizeSpeech(introText, user.languages[0] || 'English', {
        speaker: localStorage.getItem('choi_milo_bulbul_voice') || 'anushka',
        pace: Number(localStorage.getItem('choi_milo_bulbul_pace') || 1),
      });
      const el = new Audio(tts.audioDataUrl);
      handsFreeAudioRef.current = el;
      el.onended = () => {
        setHandsFreeStatus(`Playing ${profile.displayName}'s voice intro…`);
        setAutoPlaySeq((s) => s + 1);
      };
      el.onerror = () => {
        setHandsFreeStatus(`Playing ${profile.displayName}'s voice intro…`);
        setAutoPlaySeq((s) => s + 1);
      };
      await el.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(introText);
        u.onend = () => {
          setHandsFreeStatus(`Playing ${profile.displayName}'s voice intro…`);
          setAutoPlaySeq((s) => s + 1);
        };
        u.onerror = () => setAutoPlaySeq((s) => s + 1);
        window.speechSynthesis.speak(u);
      } else {
        setHandsFreeStatus(`Playing ${profile.displayName}'s voice intro…`);
        setAutoPlaySeq((s) => s + 1);
      }
    }
  };

  useEffect(() => {
    if (!handsFree) {
      stopHandsFreeSpeech();
      recognitionRef.current?.stop();
      setVoiceCmdActive(false);
      setHandsFreeStatus('');
      return;
    }
    const target = items[0];
    if (target) {
      announceAndAutoPlay(target);
    } else {
      setHandsFreeStatus('Reached end of voice stack.');
    }
    return () => stopHandsFreeSpeech();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handsFree, items[0]?.id]);

  const toggleVoiceCommands = () => {
    if (voiceCmdActive) {
      recognitionRef.current?.stop();
      setVoiceCmdActive(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      onNotice('Voice commands are not supported in this browser. Use the tap buttons instead.', 'info');
      return;
    }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-IN';
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1]?.[0]?.transcript?.toLowerCase() || '';
      const active = items[0];
      if (!active) return;
      if (last.includes('letter') || last.includes('like') || last.includes('yes')) {
        onNotice(`Voice command heard: "Send a letter" to ${active.displayName}`, 'info');
        handleAction(active, 'like', mode);
      } else if (last.includes('skip') || last.includes('next') || last.includes('pass')) {
        onNotice(`Voice command heard: "Skip" ${active.displayName}`, 'info');
        handleAction(active, 'pass', mode);
      }
    };
    rec.onend = () => setVoiceCmdActive(false);
    recognitionRef.current = rec;
    rec.start();
    setVoiceCmdActive(true);
    onNotice('Listening for "Send a letter" or "Skip".', 'info');
  };

  const handleCheckVoiceCompatibility = async (profile: DiscoveryRecommendation) => {
    if (loadingInsightId === profile.id) return;
    setLoadingInsightId(profile.id);
    try {
      const insight = await api.getVoiceCompatibility({
        targetUserId: profile.id,
        partnerName: profile.displayName,
        partnerTranscripts: profile.voiceRecordings.map((r) => r.transcript).filter(Boolean),
        partnerTags: profile.communicationTags,
        sharedInterests: profile.compatibility.sharedInterests,
      });
      setVoiceInsights((prev) => ({ ...prev, [profile.id]: insight }));
      onNotice(`Voice compatibility computed with Sarvam 105B (${insight.score}%).`, 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Voice compatibility requires SARVAM_API_KEY on the server.', 'error');
    } finally {
      setLoadingInsightId(null);
    }
  };

  const currentCard = items[0];
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, [role="slider"], audio')) return;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPosRef.current) return;
    setDragX(e.clientX - startPosRef.current.x);
    setDragY((e.clientY - startPosRef.current.y) * 0.25);
  };
  const onPointerUp = () => {
    if (!startPosRef.current || !currentCard) {
      setIsDragging(false);
      return;
    }
    const dx = dragX;
    startPosRef.current = null;
    setIsDragging(false);
    if (dx > 110) {
      handleAction(currentCard, 'like', 'gallery');
    } else if (dx < -110) {
      handleAction(currentCard, 'pass', 'gallery');
    } else {
      setDragX(0);
      setDragY(0);
    }
  };

  const dragRotate = Math.max(-12, Math.min(12, dragX / 18));

  return (
    <div className="mx-auto max-w-5xl xl:max-w-6xl space-y-5 sm:space-y-6">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-serif text-2xl font-medium sm:text-3xl lg:text-4xl">
            {mode === 'letters' ? 'The Letters' : 'The Gallery'}
          </h1>
          <p className="mt-1 max-w-xl text-xs sm:text-sm text-[var(--text-secondary)]">
            {mode === 'letters'
              ? 'Weighted compatibility recommendations with transparent explanations. Photos remain sealed.'
              : 'Swipe right to like, left to pass, or use the buttons below. Every like shares the same matching engine.'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:inline-flex shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => onModeChange('letters')}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'letters'
                ? 'bg-[#4E372D] text-[#FBF1E6]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span>The Letters</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('gallery')}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'gallery'
                ? 'bg-[#4E372D] text-[#FBF1E6]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span>The Gallery</span>
          </button>
        </div>
      </div>

      {/* Hands-Free Listening Mode Bar */}
      {!loading && !error && items.length > 0 && (
        <div className="paper-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${handsFree ? 'bg-[#A96B63] text-[#FCF4EC]' : 'bg-[var(--bg-well)] text-[#684637]'}`}>
              <Headphones className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Hands-Free Listening Mode
              </p>
              <p className="truncate text-[11px] text-[var(--text-secondary)]">
                {handsFree
                  ? handsFreeStatus || 'Auto-announcing voices with Sarvam Bulbul TTS…'
                  : 'Auto-play each voice intro with Bulbul TTS announcements & voice commands.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {handsFree && items[0] && (
              <>
                <button
                  type="button"
                  onClick={toggleVoiceCommands}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium cursor-pointer ${
                    voiceCmdActive
                      ? 'border-[#A96B63] bg-[#A96B63]/14 text-[#A96B63]'
                      : 'border-[var(--border-strong)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Mic className="h-3 w-3" />
                  <span>{voiceCmdActive ? 'Listening…' : 'Say command'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(items[0], 'pass', mode)}
                  className="rounded-full border border-[var(--border-strong)] px-3 py-1.5 text-[11px] font-medium cursor-pointer"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(items[0], 'like', mode)}
                  className="rounded-full bg-[#A96B63] px-3.5 py-1.5 text-[11px] font-medium text-[#FCF4EC] cursor-pointer"
                >
                  Send a Letter
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setHandsFree((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium cursor-pointer ${
                handsFree
                  ? 'bg-[#4E372D] text-[#FBF1E6]'
                  : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-well)]'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>{handsFree ? 'Stop' : 'Start listening'}</span>
            </button>
          </div>
        </div>
      )}

      {loading && (
        <div className="paper-card rounded-[2rem] p-12 text-center text-sm text-[var(--text-secondary)]">
          Opening correspondence cards…
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="paper-card rounded-[2rem] p-8 text-center text-sm text-[#A96B63]">
          {error}
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="paper-card rounded-[2rem] p-10 text-center space-y-4">
          <BotanicalDivider className="mx-auto text-[var(--text-muted)]" />
          <h2 className="font-serif text-2xl font-medium">You have reached the end of this stack</h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Every eligible profile matching your age and gender preferences has been seen or matched. You can restore passed profiles or adjust preferences in Profile.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="inline-flex items-center gap-2 rounded-full bg-[#684637] px-5 py-2.5 text-xs font-medium text-[#FBF1E6] disabled:opacity-50 cursor-pointer"
              >
                <span>{loadingMore ? 'Loading more…' : 'Load more voices'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleResetPasses}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-xs font-medium hover:bg-[var(--bg-surface-muted)] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restore passed profiles</span>
            </button>
          </div>
        </div>
      )}

      {/* MODE A: THE LETTERS (AI-Curated Compatibility List) */}
      {!loading && !error && items.length > 0 && mode === 'letters' && (
        <div className="space-y-5">
          {items.map((profile) => {
            const introRec = profile.voiceRecordings.find((r) => r.kind === 'intro') || profile.voiceRecordings[0];
            const showScore = Boolean(expandedScores[profile.id]);
            return (
              <article key={profile.id} className="paper-card rounded-[2rem] p-6 sm:p-7 space-y-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-4">
                    <VintageAvatar avatarId={profile.avatarId} size={64} label={profile.displayName} />
                    <div>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h2 className="font-serif text-2xl font-medium">
                          {profile.displayName}{' '}
                          <OutlineHeart className="h-4 w-4 -translate-y-0.5 text-[#A96B63]" />
                        </h2>
                        <span className="text-sm text-[var(--text-muted)] tabular-nums">{profile.age}</span>
                        {profile.locationCity && (
                          <span className="text-xs text-[var(--text-muted)]">· {profile.locationCity}</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {profile.languages.join(' · ')}
                        {profile.isDemo && ' · Demo profile'}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <Lock className="h-3 w-3" />
                        <span>Photo sealed until mutual consent</span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedScores((prev) => ({ ...prev, [profile.id]: !prev[profile.id] }))
                    }
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[#8B8E76]/45 bg-[#8B8E76]/14 px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] tabular-nums cursor-pointer"
                  >
                    <span>{profile.compatibility.score}% match</span>
                    {showScore ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="stationery-inset rounded-2xl p-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                  <p>{profile.compatibility.explanation}</p>
                  {showScore && (
                    <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs tabular-nums sm:grid-cols-5">
                      <div>
                        <span className="text-[var(--text-muted)]">Languages</span>
                        <p className="font-mono font-medium">{profile.compatibility.subscores.languages}</p>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">Interests</span>
                        <p className="font-mono font-medium">{profile.compatibility.subscores.interests}</p>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">Intentions</span>
                        <p className="font-mono font-medium">{profile.compatibility.subscores.intentions}</p>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">Style</span>
                        <p className="font-mono font-medium">{profile.compatibility.subscores.communication}</p>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">Voice signals</span>
                        <p className="font-mono font-medium">{profile.compatibility.subscores.engagement}</p>
                      </div>
                    </div>
                  )}
                </div>

                {introRec && (
                  <div className="stationery-inset space-y-3 rounded-2xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        {introRec.promptText}
                        {introRec.detectedLanguage && (
                          <span className="ml-2 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            {introRec.detectedLanguage}
                          </span>
                        )}
                      </p>
                      <VoiceSafetyBadge safety={introRec.safety} />
                    </div>
                    <AudioPlayer
                      src={introRec.audioUrl}
                      sampleSpeechText={introRec.sampleSpeechText || introRec.transcript}
                      peaks={introRec.measured?.waveformPeaks}
                      durationSec={introRec.measured?.durationSec}
                      autoPlayTrigger={handsFree && items[0]?.id === profile.id ? autoPlaySeq : 0}
                      onProgress={(t, d) =>
                        setAudioProgress((prev) => ({
                          ...prev,
                          [profile.id]: d > 0 ? Math.min(1, t / d) : 0,
                        }))
                      }
                      onPlayEvent={() => api.trackAudioEvent(profile.id, 'letters', 'audio_play')}
                      onCompleteEvent={() => {
                        api.trackAudioEvent(profile.id, 'letters', 'completed_listen');
                      }}
                    />
                    {introRec.transcript && (
                      <SyncedCaption
                        transcript={introRec.transcript}
                        progress={audioProgress[profile.id] || 0}
                      />
                    )}
                    <VoiceVibeBars scores={introRec.vibeScores} />
                  </div>
                )}

                {/* Sarvam 105B Voice Compatibility Insight */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#8B8E76]/30 bg-[#8B8E76]/10 px-4 py-2.5 text-xs">
                  {voiceInsights[profile.id] ? (
                    <div className="space-y-1">
                      <p className="font-medium text-[var(--text-primary)]">
                        Voice Compatibility: {voiceInsights[profile.id].score}% · Pacing {voiceInsights[profile.id].pacingMatch} · Energy {voiceInsights[profile.id].energyMatch}
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        “{voiceInsights[profile.id].reason}”
                      </p>
                    </div>
                  ) : (
                    <>
                      <span className="text-[var(--text-secondary)]">
                        Compare spoken pacing, warmth &amp; topics via Sarvam 105B.
                      </span>
                      <button
                        type="button"
                        disabled={loadingInsightId === profile.id}
                        onClick={() => handleCheckVoiceCompatibility(profile)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#684637] px-3.5 py-1.5 text-[11px] font-medium text-[#FBF1E6] disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{loadingInsightId === profile.id ? 'Checking…' : 'Voice Compatibility'}</span>
                      </button>
                    </>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{profile.bio}</p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                  <span>{profile.interests.join(' · ')}</span>
                  {profile.communicationTags.length > 0 && (
                    <span className="text-[#A96B63]">· {profile.communicationTags.join(' · ')}</span>
                  )}
                </div>

                {profile.answers.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {profile.answers.slice(0, 2).map((ans) => (
                      <div key={ans.id} className="stationery-inset rounded-2xl p-3.5">
                        <p className="font-serif text-sm font-medium">{ans.questionText}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{ans.writtenAnswer}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAction(profile, 'save', 'letters')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium cursor-pointer ${
                        profile.isSaved
                          ? 'border-[#A96B63] bg-[#A96B63]/14 text-[#A96B63]'
                          : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      <span>{profile.isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openFullCard(profile)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                    >
                      <Info className="h-3.5 w-3.5" />
                      <span>Full card</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={actingId === profile.id}
                      onClick={() => handleAction(profile, 'pass', 'letters')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Pass</span>
                    </button>
                    <button
                      type="button"
                      disabled={actingId === profile.id}
                      onClick={() => handleAction(profile, 'like', 'letters')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#A96B63] px-6 py-2.5 text-xs font-medium text-[#FCF4EC] hover:bg-[#91554D] cursor-pointer"
                    >
                      <Heart className="h-3.5 w-3.5 fill-current" />
                      <span>Like</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-well)] disabled:opacity-50 cursor-pointer"
              >
                <span>{loadingMore ? 'Loading more voices…' : 'Load more voices'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* MODE B: THE GALLERY — Exact replica of Phone 4 (MILO DISCOVERY card) */}
      {!loading && !error && currentCard && mode === 'gallery' && (
        <div className="mx-auto flex w-full max-w-[390px] sm:max-w-[420px] flex-col items-center space-y-5">
          <div className="relative w-full">
            {items.length > 1 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-3 -bottom-2 rounded-[2rem] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/70"
              />
            )}

            <div
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              style={{
                transform: `translate3d(${dragX}px, ${dragY}px, 0) rotate(${dragRotate}deg)`,
                transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                touchAction: 'pan-y',
              }}
              className="paper-card relative select-none overflow-hidden rounded-[2rem] border border-[var(--border-strong)]/45 cursor-grab active:cursor-grabbing"
            >
              {/* Drag Stamp Feedback */}
              {dragX > 45 && (
                <div className="pointer-events-none absolute top-5 left-5 z-20 -rotate-12 rounded-xl border-2 border-[#6C7058] bg-[var(--bg-surface)]/95 px-3.5 py-1 font-serif text-lg font-semibold text-[#6C7058]">
                  Like
                </div>
              )}
              {dragX < -45 && (
                <div className="pointer-events-none absolute top-5 right-5 z-20 rotate-12 rounded-xl border-2 border-[#A96B63] bg-[var(--bg-surface)]/95 px-3.5 py-1 font-serif text-lg font-semibold text-[#A96B63]">
                  Pass
                </div>
              )}

              {/* Illustrated Lantern Header (EXACT Phone 4 artwork!) */}
              <div className="relative h-56 w-full overflow-hidden bg-[#5D5647]">
                <DiscoveryKittyArt />
                <div className="absolute inset-0 bg-gradient-to-b from-[#352823]/15 via-transparent to-[#FBF1E6]/90 dark:to-[#352A25]/95" />
                <div className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full bg-[#FBF1E6]/95 px-3 py-1 text-[10px] font-semibold tracking-[0.08em] uppercase text-[#4E372D] shadow-xs">
                  <Shield className="h-3 w-3 text-[#A96B63]" />
                  <span>Milo Discovery</span>
                </div>
                {currentCard.avatarId !== 'kitty' && (
                  <div className="absolute right-4 bottom-3 rounded-full bg-[#FBF1E6]/85 p-1 shadow-sm">
                    <VintageAvatar avatarId={currentCard.avatarId} size={48} label={currentCard.displayName} />
                  </div>
                )}
              </div>

              {/* Embedded Audio Bar directly hugging the banner like Phone 4 */}
              <div className="relative z-10 -mt-5 px-5">
                {currentCard.voiceRecordings[0] && (
                  <div className="rounded-full bg-[var(--bg-surface)] p-1 shadow-sm">
                    <AudioPlayer
                      src={currentCard.voiceRecordings[0].audioUrl}
                      sampleSpeechText={
                        currentCard.voiceRecordings[0].sampleSpeechText ||
                        currentCard.voiceRecordings[0].transcript
                      }
                      peaks={currentCard.voiceRecordings[0].measured?.waveformPeaks}
                      durationSec={currentCard.voiceRecordings[0].measured?.durationSec}
                      compact
                      autoPlayTrigger={handsFree ? autoPlaySeq : 0}
                      onProgress={(t, d) =>
                        setAudioProgress((prev) => ({
                          ...prev,
                          [currentCard.id]: d > 0 ? Math.min(1, t / d) : 0,
                        }))
                      }
                      onPlayEvent={() => api.trackAudioEvent(currentCard.id, 'gallery', 'audio_play')}
                      onCompleteEvent={() => api.trackAudioEvent(currentCard.id, 'gallery', 'completed_listen')}
                    />
                  </div>
                )}
              </div>

              {/* Card Body — Voice-First hierarchy */}
              <div className="space-y-3 px-6 pt-4 pb-6 text-center">
                <div>
                  <h2 className="font-serif text-2xl font-medium">
                    {currentCard.displayName}{' '}
                    <OutlineHeart className="h-4 w-4 -translate-y-0.5 text-[#A96B63]" />
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                    {currentCard.age}
                    {currentCard.locationCity ? ` · ${currentCard.locationCity}` : ''}
                    {` · ${currentCard.languages.join(', ')}`}
                  </p>
                  {currentCard.voiceRecordings[0]?.safety && (
                    <div className="mt-1.5 flex justify-center">
                      <VoiceSafetyBadge safety={currentCard.voiceRecordings[0].safety} />
                    </div>
                  )}
                </div>

                {currentCard.voiceRecordings[0]?.transcript && (
                  <div className="stationery-inset rounded-2xl px-3.5 py-2.5 text-left">
                    <SyncedCaption
                      transcript={currentCard.voiceRecordings[0].transcript}
                      progress={audioProgress[currentCard.id] || 0}
                    />
                  </div>
                )}

                {currentCard.voiceRecordings[0]?.vibeScores && (
                  <div className="px-1 text-left">
                    <VoiceVibeBars scores={currentCard.voiceRecordings[0].vibeScores} />
                  </div>
                )}

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {currentCard.bio}
                </p>

                {currentCard.answers[0] && (
                  <div className="pt-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {currentCard.answers[0].questionText}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-[var(--text-primary)]">
                      {currentCard.answers[0].writtenAnswer}
                    </p>
                  </div>
                )}

                {currentCard.communicationTags.length > 0 && (
                  <p className="text-[11px] text-[#A96B63]">
                    {currentCard.communicationTags.slice(0, 3).join(' · ')}
                  </p>
                )}

                {currentCard.questionsToAsk.length > 0 && (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] text-[var(--text-muted)]">Their question to you</p>
                    <div className="stationery-inset rounded-2xl px-4 py-3">
                      <p className="font-serif text-sm italic text-[var(--text-primary)]">
                        “{currentCard.questionsToAsk[0]}”
                      </p>
                    </div>
                  </div>
                )}

                {/* Exact Phone 4 Pass & Like Circles inside card bottom */}
                <div className="flex items-center justify-center gap-4 pt-2">
                  <button
                    type="button"
                    aria-label="Pass profile"
                    disabled={Boolean(actingId)}
                    onClick={() => handleAction(currentCard, 'pass', 'gallery')}
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-[#A96B63]/35 bg-[#F2DCD2] dark:bg-[#493731] text-[#A96B63] transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                  >
                    <X className="h-5 w-5 stroke-[2.5]" />
                  </button>
                  <button
                    type="button"
                    aria-label="Save profile"
                    disabled={Boolean(actingId)}
                    onClick={() => handleAction(currentCard, 'save', 'gallery')}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border bg-[var(--bg-canvas)]/70 transition-transform hover:scale-105 cursor-pointer ${
                      currentCard.isSaved
                        ? 'border-[#A96B63] text-[#A96B63]'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Bookmark className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Open full profile card"
                    onClick={() => openFullCard(currentCard)}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)] transition-transform hover:scale-105 cursor-pointer"
                  >
                    <Info className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Like profile"
                    disabled={Boolean(actingId)}
                    onClick={() => handleAction(currentCard, 'like', 'gallery')}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-[#A96B63] text-[#FCF4EC] shadow-md transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                  >
                    <Heart className="h-5 w-5 fill-current" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {items.length} {items.length === 1 ? 'profile' : 'profiles'} remaining in stack · Photo sealed until mutual consent
          </p>
        </div>
      )}

      {/* Full Profile Detail Modal */}
      {detailProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1F1B]/72 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setDetailProfile(null)}
        >
          <div
            className="paper-card max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-[2rem] p-5 sm:p-8 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <VintageAvatar avatarId={detailProfile.avatarId} size={64} label={detailProfile.displayName} />
                <div>
                  <h2 className="font-serif text-2xl font-medium">
                    {detailProfile.displayName}, {detailProfile.age}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {detailProfile.locationCity ? `${detailProfile.locationCity} · ` : ''}
                    {detailProfile.languages.join(' · ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailProfile(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm leading-relaxed">{detailProfile.bio}</p>

            {detailProfile.voiceRecordings.map((rec) => (
              <div key={rec.id} className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  {rec.promptText} {rec.isDemoSample && '· Demo sample'}
                </p>
                <AudioPlayer
                  src={rec.audioUrl}
                  sampleSpeechText={rec.sampleSpeechText || rec.transcript}
                  peaks={rec.measured?.waveformPeaks}
                  durationSec={rec.measured?.durationSec}
                />
                {rec.transcript && (
                  <p className="text-xs italic text-[var(--text-muted)]">“{rec.transcript}”</p>
                )}
              </div>
            ))}

            <div className="space-y-3">
              {detailProfile.answers.map((a) => (
                <div key={a.id} className="stationery-inset rounded-2xl p-4">
                  <p className="font-serif text-base font-medium">{a.questionText}</p>
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">{a.writtenAnswer}</p>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleAction(detailProfile, 'pass', mode)}
                className="rounded-full border border-[var(--border-strong)] px-5 py-2 text-xs font-medium cursor-pointer"
              >
                Pass
              </button>
              <button
                type="button"
                onClick={() => handleAction(detailProfile, 'like', mode)}
                className="rounded-full bg-[#A96B63] px-6 py-2 text-xs font-medium text-[#FCF4EC] cursor-pointer"
              >
                Like
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
