"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Compass,
  HeartHandshake,
  Mic,
  RefreshCw,
  Sparkles,
  User,
} from "lucide-react";
import DiscoveryView from "@/components/DiscoveryView";
import MatchesView from "@/components/MatchesView";
import ProfileView from "@/components/ProfileView";
import VoiceRecorder from "@/components/VoiceRecorder";
import {
  DiscoveryProfile,
  MatchView,
  UserProfile,
  VoiceRecording,
} from "@/lib/types";

type TabId = "discover" | "matches" | "studio" | "profile";

interface PersonaSummary {
  id: string;
  displayName: string;
  age: number;
  location: string;
}

export default function HomePage() {
  const [personas, setPersonas] = useState<PersonaSummary[]>([]);
  const [activeUserId, setActiveUserId] = useState<string>("user_aarav");
  const [activeTab, setActiveTab] = useState<TabId>("discover");

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [myRecordings, setMyRecordings] = useState<VoiceRecording[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryProfile[]>([]);
  const [matches, setMatches] = useState<MatchView[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const loadAll = useCallback(async (userId: string) => {
    const [usersRes, meRes, discRes, matchRes] = await Promise.all([
      fetch("/api/users"),
      fetch(`/api/users/${userId}`),
      fetch(`/api/discovery?userId=${userId}`),
      fetch(`/api/matches?userId=${userId}`),
    ]);

    const usersJson = await usersRes.json();
    const meJson = await meRes.json();
    const discJson = await discRes.json();
    const matchJson = await matchRes.json();

    setPersonas(usersJson.users || []);
    setCurrentUser(meJson.user || null);
    setMyRecordings(meJson.recordings || []);
    setDiscovery(discJson.profiles || []);
    setMatches(matchJson.matches || []);
  }, []);

  useEffect(() => {
    loadAll(activeUserId);
  }, [activeUserId, loadAll]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleResetDemo = async () => {
    await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset" }),
    });
    await loadAll(activeUserId);
    showToast("Demo state reset to fresh profiles.");
  };

  return (
    <div className="min-h-screen pb-16">
      {/* Top Navigation & Demo Persona Switcher */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b0a10]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-white">
                Choi Milo
              </span>
              <span className="ml-2 hidden rounded-full border border-violet-400/30 bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-200 sm:inline-block">
                Hear Before You See
              </span>
            </div>
          </div>

          {/* Demo Persona Switcher */}
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-white/50 sm:inline">
              Demo Persona:
            </span>
            <select
              value={activeUserId}
              onChange={(e) => setActiveUserId(e.target.value)}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white outline-none focus:border-violet-400"
            >
              {personas.map((p) => (
                <option key={p.id} value={p.id} className="bg-slate-900">
                  {p.displayName} ({p.age}, {p.location})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/70 transition hover:bg-white/10 hover:text-white"
              title="Reset hackathon demo data"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Primary Tabs */}
        <div className="mx-auto flex max-w-5xl gap-1 px-4 pb-2.5">
          {[
            { id: "discover" as TabId, label: "Discover", icon: Compass },
            {
              id: "matches" as TabId,
              label: `Matches (${matches.length})`,
              icon: HeartHandshake,
            },
            { id: "studio" as TabId, label: "Voice Studio", icon: Mic },
            { id: "profile" as TabId, label: "Profile", icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-white text-slate-950 shadow-sm"
                    : "text-white/65 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl border border-violet-400/40 bg-slate-900/95 px-4 py-3 text-sm font-medium text-white shadow-2xl">
          <Sparkles className="h-4 w-4 text-fuchsia-400" />
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 pt-6">
        {activeTab === "discover" && (
          <DiscoveryView
            viewerId={activeUserId}
            profiles={discovery}
            onActionComplete={(matchedName) => {
              loadAll(activeUserId);
              if (matchedName) {
                showToast(
                  `It's a mutual match with ${matchedName}! Head to Matches to exchange questions.`
                );
              }
            }}
          />
        )}

        {activeTab === "matches" && (
          <MatchesView
            viewerId={activeUserId}
            matches={matches}
            onRefresh={() => loadAll(activeUserId)}
          />
        )}

        {activeTab === "studio" && (
          <VoiceRecorder
            userId={activeUserId}
            recordings={myRecordings}
            onRecordingAdded={() => loadAll(activeUserId)}
          />
        )}

        {activeTab === "profile" && currentUser && (
          <ProfileView
            key={currentUser.id}
            user={currentUser}
            onUpdated={() => loadAll(activeUserId)}
          />
        )}
      </main>
    </div>
  );
}
