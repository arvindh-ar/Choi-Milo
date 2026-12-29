import React, { useEffect, useState } from 'react';
import {
  Compass,
  Home,
  LogOut,
  Mail,
  Mic,
  Moon,
  Settings,
  Shield,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import type {
  DiscoverySource,
  MatchSummaryView,
  ProfileAnswer,
  ProfileQuestion,
  PublicProfile,
  VoiceRecording,
} from '../shared/types.ts';
import {
  api,
  setMemorySessionToken,
  setUnauthorizedHandler,
  type DemoPersonaSummary,
  type SelfUser,
} from './lib/api.ts';
import { DiscoverView } from './components/DiscoverView.tsx';
import { HomeView } from './components/HomeView.tsx';
import { VintageAvatar } from './components/Illustrations.tsx';
import { LettersView } from './components/LettersView.tsx';
import { MatchModal } from './components/MatchModal.tsx';
import { OnboardingView } from './components/OnboardingView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { SafetyPanel } from './components/SafetyPanel.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { VoiceStudioView } from './components/VoiceStudioView.tsx';
import { auth, signOut as firebaseSignOut, testConnection } from './lib/firebase.ts';
import {
  fetchSavedProfiles,
  isFirestoreActive,
  setPresenceStatus,
  subscribeToMatches,
  syncPublicProfile,
} from './lib/firestoreService.ts';

type NavTab = 'home' | 'discover' | 'letters' | 'voice' | 'profile' | 'settings' | 'safety';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('choi_milo_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [booting, setBooting] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [retryingPersonas, setRetryingPersonas] = useState(false);
  const [user, setUser] = useState<SelfUser | null>(null);
  const [demoPersonas, setDemoPersonas] = useState<DemoPersonaSummary[]>([]);
  const [questions, setQuestions] = useState<ProfileQuestion[]>([]);
  const [myRecordings, setMyRecordings] = useState<VoiceRecording[]>([]);
  const [myAnswers, setMyAnswers] = useState<ProfileAnswer[]>([]);
  const [sarvamConfigured, setSarvamConfigured] = useState(false);

  const [matches, setMatches] = useState<MatchSummaryView[]>([]);
  const [savedProfiles, setSavedProfiles] = useState<PublicProfile[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [discoveryMode, setDiscoveryMode] = useState<DiscoverySource>('letters');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [celebrationMatch, setCelebrationMatch] = useState<MatchSummaryView | null>(null);
  const [notice, setNotice] = useState<{ msg: string; tone: 'info' | 'error' | 'success' } | null>(null);
  const [resetOobCode, setResetOobCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('mode') === 'resetPassword' ? params.get('oobCode') : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('choi_milo_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode]);

  const showNotice = (msg: string, tone: 'info' | 'error' | 'success' = 'info') => {
    setNotice({ msg, tone });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  };

  const loadUserWorkspace = async () => {
    setRetryingPersonas(true);
    setBootstrapError(null);
    try {
      const boot = await api.bootstrap();
      setDemoPersonas(boot.demoPersonas);
      setQuestions(boot.profileQuestions);
      setMyRecordings(boot.myRecordings);
      setMyAnswers(boot.myAnswers);
      setSarvamConfigured(boot.sarvamConfigured);
      if (boot.sessionToken) {
        setMemorySessionToken(boot.sessionToken);
      } else if (!boot.user) {
        setMemorySessionToken(null);
      }
      // Never preserve a stale local user when the server has no valid session:
      // an expired/demo-free session must return to persona selection instead of
      // showing a shell whose protected API calls all fail with 401.
      setUser(boot.user);
      if (boot.user) {
        const [matchRes, savedRes] = await Promise.all([
          api.getMatches().catch(() => ({ matches: [] })),
          api.getSaved().catch(() => ({ profiles: [] })),
        ]);
        setMatches(matchRes.matches);
        setSavedProfiles(savedRes.profiles);
      } else {
        setMatches([]);
        setSavedProfiles([]);
      }
      if (!boot.demoPersonas?.length) {
        setBootstrapError('No demo personas were returned by the server.');
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not connect to Choi Milo server.';
      setBootstrapError(msg);
      showNotice(msg, 'error');
    } finally {
      setRetryingPersonas(false);
      setBooting(false);
    }
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      const msg = 'Your session ended. Choose a demo persona or sign in to continue.';
      setUser(null);
      setMatches([]);
      setSavedProfiles([]);
      setSelectedMatchId(null);
      setActiveTab('home');
      setNotice({ msg, tone: 'error' });
      window.setTimeout(() => {
        setNotice((curr) => (curr?.msg === msg ? null : curr));
      }, 4500);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    testConnection().catch(() => undefined);
    loadUserWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time Firestore subscriptions & lightweight presence for verified Firebase users
  useEffect(() => {
    if (!user || !isFirestoreActive(user)) return;

    syncPublicProfile(user, myRecordings, myAnswers).catch(() => undefined);
    fetchSavedProfiles()
      .then((profs) => setSavedProfiles(profs))
      .catch(() => undefined);

    const unsubMatches = subscribeToMatches(
      (liveMatches) => setMatches(liveMatches),
      () => undefined
    );

    setPresenceStatus(true).catch(() => undefined);
    const onVisibility = () => {
      setPresenceStatus(document.visibilityState === 'visible').catch(() => undefined);
    };
    const onUnload = () => {
      setPresenceStatus(false).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      unsubMatches();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.firebaseUid, user?.isDemo]);

  const handleAuthenticated = async (signedInUser: SelfUser) => {
    setUser(signedInUser);
    setSelectedMatchId(null);
    await loadUserWorkspace();
    setActiveTab(signedInUser.role === 'moderator' ? 'safety' : 'home');
  };

  const handleSwitchDemo = async (userId: string) => {
    try {
      const res = await api.loginDemo(userId);
      setSelectedMatchId(null);
      await handleAuthenticated(res.user);
      showNotice(`Switched to ${res.user.displayName} (Demo Mode).`, 'info');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not switch demo persona.', 'error');
    }
  };

  const handleLogout = async () => {
    if (user && isFirestoreActive(user)) {
      await setPresenceStatus(false).catch(() => undefined);
    }
    await Promise.all([
      firebaseSignOut(auth).catch(() => undefined),
      api.logout().catch(() => undefined),
    ]);
    setUser(null);
    setMatches([]);
    setSavedProfiles([]);
    setSelectedMatchId(null);
    setActiveTab('home');
  };

  const handleMatchCreated = (match: MatchSummaryView) => {
    setMatches((prev) => [match, ...prev.filter((m) => m.match.id !== match.match.id)]);
    setCelebrationMatch(match);
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-medium">Choi Milo</h1>
          <p className="text-sm text-[var(--text-secondary)]">Preparing your reading room…</p>
        </div>
      </div>
    );
  }

  if (!user || resetOobCode) {
    return (
      <OnboardingView
        demoPersonas={demoPersonas}
        demoPersonasError={bootstrapError}
        demoPersonasLoading={retryingPersonas}
        onRetryPersonas={loadUserWorkspace}
        darkMode={darkMode}
        initialResetOobCode={resetOobCode}
        onClearResetCode={() => {
          setResetOobCode(null);
          try {
            window.history.replaceState({}, document.title, window.location.pathname);
          } catch {
            // ignore history error
          }
        }}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
        onNotice={showNotice}
      />
    );
  }

  const navItems: { id: NavTab; label: string; mobileLabel: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', mobileLabel: 'Home', icon: <Home className="h-[18px] w-[18px]" /> },
    { id: 'discover', label: 'Discover', mobileLabel: 'Discover', icon: <Compass className="h-[18px] w-[18px]" /> },
    { id: 'letters', label: 'Letters', mobileLabel: 'Letters', icon: <Mail className="h-[18px] w-[18px]" /> },
    { id: 'voice', label: 'Voice Studio', mobileLabel: 'Voice', icon: <Mic className="h-[18px] w-[18px]" /> },
    { id: 'profile', label: 'Profile', mobileLabel: 'Profile', icon: <UserIcon className="h-[18px] w-[18px]" /> },
  ];

  // Only count locked matches where the current user still owes a question or answer.
  // This is a Q&A task badge, not an unread-message notification.
  const pendingExchangeActions = matches.filter(
    (m) =>
      !m.match.closedAt &&
      (m.exchangeStatus === 'waiting_your_question' || m.exchangeStatus === 'waiting_your_answer')
  ).length;

  return (
    <div className="min-h-[100dvh] md:flex">
      {/* Tablet Slim Rail (md) & Desktop Editorial Sidebar (lg+) */}
      <aside className="hidden md:flex md:w-[76px] lg:w-64 xl:w-72 md:shrink-0 md:flex-col md:justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] md:px-3 lg:px-5 py-6 sticky top-0 h-[100dvh]">
        <div className="space-y-8">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex w-full items-center justify-center lg:justify-start text-left cursor-pointer"
            aria-label="Choi Milo home"
          >
            <span className="font-serif text-xl italic font-semibold tracking-tight text-[var(--text-primary)] lg:hidden">
              CM
            </span>
            <span className="hidden font-serif text-3xl italic font-medium tracking-tight text-[var(--text-primary)] lg:inline">
              Choi Milo
            </span>
          </button>

          <nav aria-label="Primary navigation" className="space-y-1.5">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const lettersPending = item.id === 'letters' ? pendingExchangeActions : 0;
              const itemTitle =
                lettersPending > 0
                  ? `${item.label} — ${lettersPending} question exchange${lettersPending === 1 ? '' : 's'} waiting on you`
                  : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={itemTitle}
                  aria-label={itemTitle}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative flex w-full items-center justify-center lg:justify-between rounded-2xl px-2.5 lg:px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer min-h-[44px] ${
                    active
                      ? 'bg-[#4E372D] text-[#FBF1E6]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-well)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {item.icon}
                    <span className="hidden whitespace-nowrap lg:inline">{item.label}</span>
                  </span>
                  {lettersPending > 0 && (
                    <>
                      <span className="hidden font-mono text-[11px] tabular-nums opacity-85 lg:inline">
                        {lettersPending}
                      </span>
                      <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#A96B63] lg:hidden" />
                    </>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              title="Settings"
              aria-label="Settings"
              onClick={() => setActiveTab('settings')}
              className={`flex w-full items-center justify-center lg:justify-start gap-3 rounded-2xl px-2.5 lg:px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer min-h-[44px] ${
                activeTab === 'settings'
                  ? 'bg-[#4E372D] text-[#FBF1E6]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-well)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings className="h-[18px] w-[18px]" />
              <span className="hidden whitespace-nowrap lg:inline">Settings</span>
            </button>
            <button
              type="button"
              title="Safety"
              aria-label="Safety"
              onClick={() => setActiveTab('safety')}
              className={`flex w-full items-center justify-center lg:justify-start gap-3 rounded-2xl px-2.5 lg:px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer min-h-[44px] ${
                activeTab === 'safety'
                  ? 'bg-[#4E372D] text-[#FBF1E6]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-well)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Shield className="h-[18px] w-[18px]" />
              <span className="hidden whitespace-nowrap lg:inline">Safety</span>
            </button>
          </nav>
        </div>

        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
          {user.isDemo && (
            <label className="hidden space-y-1 lg:block">
              <span className="text-[11px] font-medium text-[#A96B63]">Demo Persona Switcher</span>
              <select
                value={user.id}
                onChange={(e) => handleSwitchDemo(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
              >
                {demoPersonas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} {p.role === 'moderator' ? '(Mod)' : `(${p.age})`}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            title={user.displayName}
            className="flex w-full items-center justify-center lg:justify-start gap-2.5 rounded-2xl bg-[var(--bg-canvas)]/70 p-2 lg:p-2.5 text-left cursor-pointer"
          >
            <VintageAvatar avatarId={user.avatarId} size={34} label={user.displayName} />
            <div className="hidden min-w-0 flex-1 lg:block">
              <p className="truncate text-xs font-medium">{user.displayName}</p>
              <p className="truncate text-[10px] text-[var(--text-muted)]">
                {user.isDemo ? 'Demo account' : 'Member account'}
              </p>
            </div>
          </button>

          <div className="flex flex-col items-center gap-2 lg:flex-row">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              title={darkMode ? 'Switch to Ivory mode' : 'Switch to Charcoal mode'}
              className="flex h-9 w-9 lg:w-auto lg:flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] lg:px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden lg:inline">{darkMode ? 'Ivory' : 'Charcoal'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[#A96B63]/15 hover:text-[#A96B63] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Header (and tablet demo switcher bar) */}
        <header className="safe-pt sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3 sm:px-6 backdrop-blur-xs lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="truncate font-serif text-lg sm:text-xl italic font-medium whitespace-nowrap md:hidden cursor-pointer"
          >
            Choi Milo
          </button>
          <span className="hidden truncate font-serif text-lg italic font-medium whitespace-nowrap md:inline">
            Choi Milo
          </span>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user.isDemo && (
              <select
                aria-label="Switch demo persona"
                value={user.id}
                onChange={(e) => handleSwitchDemo(e.target.value)}
                className="max-w-[116px] sm:max-w-[170px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] sm:text-xs"
              >
                {demoPersonas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} {p.role === 'moderator' ? '(Mod)' : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              aria-label="Settings"
              className={`flex h-9 w-9 items-center justify-center rounded-full md:hidden cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[#A96B63]/15 text-[#A96B63]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('safety')}
              aria-label="Safety and moderation"
              className={`flex h-9 w-9 items-center justify-center rounded-full md:hidden cursor-pointer ${
                activeTab === 'safety'
                  ? 'bg-[#A96B63]/15 text-[#A96B63]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Shield className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] md:hidden cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] md:hidden cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 px-3 py-4 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 md:px-8 md:py-8 md:pb-10 lg:px-10 xl:px-12">
          {notice && (
            <div
              role="status"
              className={`mx-auto mb-4 sm:mb-5 max-w-6xl rounded-2xl border px-4 py-3 text-xs font-medium ${
                notice.tone === 'error'
                  ? 'border-[#A96B63]/50 bg-[#A96B63]/12 text-[var(--text-primary)]'
                  : notice.tone === 'success'
                    ? 'border-[#6C7058]/50 bg-[#8B8E76]/16 text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {notice.msg}
            </div>
          )}

          {activeTab === 'home' && (
            <HomeView
              user={user}
              matches={matches}
              savedProfiles={savedProfiles}
              onGoDiscover={(m) => {
                setDiscoveryMode(m);
                setActiveTab('discover');
              }}
              onGoLetters={(matchId) => {
                if (matchId) setSelectedMatchId(matchId);
                setActiveTab('letters');
              }}
              onGoVoiceStudio={() => setActiveTab('voice')}
              onGoProfile={() => setActiveTab('profile')}
              onGoSafety={() => setActiveTab('safety')}
            />
          )}

          {activeTab === 'discover' && (
            <DiscoverView
              user={user}
              mode={discoveryMode}
              onModeChange={setDiscoveryMode}
              onMatchCreated={handleMatchCreated}
              onSavedChanged={async () => {
                if (isFirestoreActive(user)) {
                  const profs = await fetchSavedProfiles().catch(() => []);
                  setSavedProfiles(profs);
                } else {
                  const res = await api.getSaved().catch(() => ({ profiles: [] }));
                  setSavedProfiles(res.profiles);
                }
              }}
              onNotice={showNotice}
            />
          )}

          {activeTab === 'letters' && (
            <LettersView
              user={user}
              matches={matches}
              selectedMatchId={selectedMatchId}
              myRecordings={myRecordings}
              onSelectMatch={setSelectedMatchId}
              onMatchesChange={setMatches}
              onNotice={showNotice}
            />
          )}

          {activeTab === 'voice' && (
            <VoiceStudioView
              user={user}
              recordings={myRecordings}
              questions={questions}
              sarvamConfigured={sarvamConfigured}
              onRecordingsChange={setMyRecordings}
              onUserChange={setUser}
              onNotice={showNotice}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              user={user}
              answers={myAnswers}
              questions={questions}
              recordings={myRecordings}
              onUserChange={setUser}
              onAnswersChange={setMyAnswers}
              onQuestionsChange={setQuestions}
              onOpenSafety={() => setActiveTab('safety')}
              onNotice={showNotice}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((d) => !d)}
              onUserChange={setUser}
              onGoProfile={() => setActiveTab('profile')}
              onGoSafety={() => setActiveTab('safety')}
              onLogout={handleLogout}
              onNotice={showNotice}
            />
          )}

          {activeTab === 'safety' && (
            <SafetyPanel
              user={user}
              demoPersonas={demoPersonas}
              onSwitchDemo={handleSwitchDemo}
              onNotice={showNotice}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation with Safe Area */}
      <nav
        aria-label="Mobile navigation"
        className="safe-pb fixed right-0 bottom-0 left-0 z-40 grid grid-cols-5 items-center border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-xs md:hidden"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          const lettersPending = item.id === 'letters' ? pendingExchangeActions : 0;
          const itemTitle =
            lettersPending > 0
              ? `${item.mobileLabel} — ${lettersPending} question exchange${lettersPending === 1 ? '' : 's'} waiting on you`
              : item.mobileLabel;
          return (
            <button
              key={item.id}
              type="button"
              title={itemTitle}
              aria-label={itemTitle}
              onClick={() => setActiveTab(item.id)}
              className={`relative flex min-h-[58px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                active ? 'text-[#4E372D] dark:text-[#F3E3D4]' : 'text-[var(--text-muted)]'
              }`}
            >
              {item.icon}
              <span className="truncate max-w-full">{item.mobileLabel}</span>
              {lettersPending > 0 && (
                <span className="absolute top-2 right-[22%] h-2 w-2 rounded-full bg-[#A96B63]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Match Celebration Modal */}
      {celebrationMatch && (
        <MatchModal
          match={celebrationMatch}
          onClose={() => setCelebrationMatch(null)}
          onStartExchange={() => {
            setSelectedMatchId(celebrationMatch.match.id);
            setCelebrationMatch(null);
            setActiveTab('letters');
          }}
        />
      )}
    </div>
  );
}
