import React from 'react';
import { ArrowRight, Bookmark, Layers, Mic, Shield } from 'lucide-react';
import type { DiscoverySource, MatchSummaryView, PublicProfile } from '../../shared/types.ts';
import type { SelfUser } from '../lib/api.ts';
import {
  BotanicalCorner,
  ChronicleSprig,
  MiloSticker,
  OutlineHeart,
  VintageAvatar,
  WaxSealEnvelope,
} from './Illustrations.tsx';

interface HomeViewProps {
  user: SelfUser;
  matches: MatchSummaryView[];
  savedProfiles: PublicProfile[];
  onGoDiscover: (mode: DiscoverySource) => void;
  onGoLetters: (matchId?: string) => void;
  onGoVoiceStudio: () => void;
  onGoProfile: () => void;
  onGoSafety: () => void;
}

export function HomeView({
  user,
  matches,
  savedProfiles,
  onGoDiscover,
  onGoLetters,
  onGoVoiceStudio,
  onGoProfile,
  onGoSafety,
}: HomeViewProps) {
  const waitingCount = matches.filter((m) => m.exchangeStatus !== 'unlocked' && !m.match.closedAt).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 sm:space-y-8">
      {/* Main Split: Choose your discovery path (mirroring Phone 2) + Cozy Desk Vignette */}
      <div className="grid gap-6 lg:grid-cols-12 items-stretch">
        <section className="paper-card relative flex flex-col justify-between overflow-hidden rounded-[2rem] p-6 sm:p-8 lg:col-span-8">
          <div className="relative z-10 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {user.isDemo ? 'Demo Correspondence Room' : 'Reading Room'} · Welcome back, {user.displayName}
                </p>
                <h1 className="font-serif text-3xl font-medium leading-tight sm:text-4xl">
                  Choose your discovery path{' '}
                  <OutlineHeart className="h-6 w-6 -translate-y-0.5 text-[#A96B63]" />
                </h1>
                <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  <span>Profile {user.profileCompletion}% complete</span>
                  <span aria-hidden="true">·</span>
                  <span>{matches.length} {matches.length === 1 ? 'match' : 'matches'}</span>
                  {waitingCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#A96B63]">{waitingCount} waiting on exchange</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{savedProfiles.length} saved</span>
                </p>
              </div>
              <MiloSticker kind="cat-book" size={62} className="hidden shrink-0 sm:block" />
            </div>

            {/* Twin discovery cards matching Phone 2 exact anatomy */}
            <div className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onGoDiscover('letters')}
                className="stationery-inset group flex flex-col justify-between rounded-3xl p-5 text-left transition-all hover:border-[#A96B63]/60 hover:bg-[var(--bg-surface-muted)]/60 cursor-pointer"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <WaxSealEnvelope size={72} framed={false} />
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-transform group-hover:translate-x-1">
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <h2 className="font-serif text-2xl font-medium">The Letters</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">AI Matches</p>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Thoughtful introductions, powered by transparent compatibility across languages, interests, and style.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onGoDiscover('gallery')}
                className="stationery-inset group flex flex-col justify-between rounded-3xl p-5 text-left transition-all hover:border-[#6C7058]/60 hover:bg-[var(--bg-surface-muted)]/60 cursor-pointer"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-[58px] w-[72px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[#E3DACB] dark:bg-[#493D35] text-[#4E372D] dark:text-[#F3E3D4]">
                      <Layers className="h-6 w-6" />
                    </div>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-transform group-hover:translate-x-1">
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <h2 className="font-serif text-2xl font-medium">The Gallery</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">Swipe &amp; Explore</p>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Discover more profiles at your own pace. Listen to voice intros before deciding.
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div className="relative z-10 mt-6 flex items-end justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
            <p className="font-serif text-sm italic text-[var(--text-secondary)]">
              Hear the person. Know the soul. Reveal the face.
            </p>
            <ChronicleSprig className="hidden sm:block" />
          </div>

          <BotanicalCorner
            variant="left"
            className="absolute -bottom-2 -left-2 h-24 w-auto opacity-55"
          />
        </section>

        {/* Bottom-right desk vignette from the Choi Milo design sheet ("Good things take time.") */}
        <aside className="paper-card hidden overflow-hidden rounded-[2rem] lg:col-span-4 lg:flex lg:flex-col">
          <img
            src="/assets/choi-milo/desk_vignette.png"
            alt="Storybook glass vase of blossoms, vintage books, kitty teacup, and note reading Good things take time"
            referrerPolicy="no-referrer"
            className="h-full max-h-[430px] w-full object-cover object-center"
          />
        </aside>
      </div>

      {/* Lower Row: Active Correspondence & Quick Actions */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="paper-card rounded-[2rem] p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-medium">Active correspondence</h2>
            <button
              type="button"
              onClick={() => onGoLetters()}
              className="text-xs font-medium text-[#A96B63] hover:underline cursor-pointer"
            >
              Open inbox
            </button>
          </div>
          {matches.length === 0 ? (
            <div className="mt-5 flex flex-col items-center gap-3 rounded-2xl bg-[var(--bg-well)]/70 p-6 text-center">
              <MiloSticker kind="sleeping-cat" size={64} />
              <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                No mutual matches yet. Switch between Demo Aanya and Demo Rohan (or like Rohan as Aanya) to open your first letter exchange.
              </p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-[var(--border-subtle)]">
              {matches.slice(0, 4).map((m) => (
                <button
                  key={m.match.id}
                  type="button"
                  onClick={() => onGoLetters(m.match.id)}
                  className="flex w-full items-center gap-3.5 py-3 text-left transition-colors hover:opacity-85 cursor-pointer"
                >
                  <VintageAvatar avatarId={m.partner.avatarId} size={48} label={m.partner.displayName} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-serif text-base font-medium">
                        {m.partner.displayName}, {m.partner.age}
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                        {m.match.closedAt
                          ? 'Ended'
                          : m.match.meetingInterest.photosRevealed
                            ? 'Photos revealed'
                            : m.exchangeStatus === 'unlocked'
                              ? 'Unlocked'
                              : 'Question exchange'}
                      </span>
                    </div>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {m.exchangeStatus === 'unlocked' && m.lastMessage?.text
                        ? m.lastMessage.text
                        : 'Mutual match created — exchange questions to unlock chat.'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3.5 lg:col-span-5">
          <button
            type="button"
            onClick={onGoVoiceStudio}
            className="paper-card flex w-full items-center gap-4 rounded-2xl p-4 text-left transition-colors hover:border-[#A96B63]/60 cursor-pointer"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#684637] text-[#FBF1E6]">
              <Mic className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-base font-medium">Your Voice Identity</p>
              <p className="text-xs text-[var(--text-secondary)]">Record your intro or answer prompts</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={onGoProfile}
            className="paper-card flex w-full items-center gap-4 rounded-2xl p-4 text-left transition-colors hover:border-[#A96B63]/60 cursor-pointer"
          >
            <VintageAvatar avatarId={user.avatarId} size={46} label={user.displayName} />
            <div className="min-w-0 flex-1">
              <p className="font-serif text-base font-medium">Edit profile &amp; Q&amp;A</p>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums">{user.profileCompletion}% complete · Photo locked</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={onGoSafety}
            className="paper-card flex w-full items-center gap-4 rounded-2xl p-4 text-left transition-colors hover:border-[#A96B63]/60 cursor-pointer"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#A96B63]/16 text-[#A96B63]">
              <Shield className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-base font-medium">Safety &amp; Red Card policy</p>
              <p className="text-xs text-[var(--text-secondary)]">Reports, appeals &amp; moderation desk</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          {savedProfiles.length > 0 && (
            <div className="paper-card rounded-2xl p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Bookmark className="h-3.5 w-3.5 text-[#A96B63]" />
                Saved for later ({savedProfiles.length})
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {savedProfiles.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onGoDiscover('gallery')}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-2.5 py-1 text-xs cursor-pointer"
                  >
                    <VintageAvatar avatarId={sp.avatarId} size={22} label={sp.displayName} />
                    <span>{sp.displayName}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
