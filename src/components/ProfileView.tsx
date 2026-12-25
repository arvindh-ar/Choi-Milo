"use client";

import React, { useState } from "react";
import { Check, Lock, ShieldCheck } from "lucide-react";
import { AVATARS, LANGUAGES } from "@/lib/constants";
import { Gender, UserProfile } from "@/lib/types";

interface ProfileViewProps {
  user: UserProfile;
  onUpdated: () => void;
}

const GENDERS: Gender[] = ["woman", "man", "non-binary"];

export default function ProfileView({ user, onUpdated }: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [age, setAge] = useState(user.age);
  const [location, setLocation] = useState(user.location);
  const [bio, setBio] = useState(user.bio || "");
  const [avatarId, setAvatarId] = useState(user.avatarId);
  const [languages, setLanguages] = useState<string[]>(user.languages);
  const [preferredGenders, setPreferredGenders] = useState<Gender[]>(
    user.preferredGenders
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  const toggleLanguage = (lang: string) => {
    setLanguages((prev) =>
      prev.includes(lang)
        ? prev.length > 1
          ? prev.filter((l) => l !== lang)
          : prev
        : [...prev, lang]
    );
  };

  const togglePrefGender = (g: Gender) => {
    setPreferredGenders((prev) =>
      prev.includes(g)
        ? prev.length > 1
          ? prev.filter((x) => x !== g)
          : prev
        : [...prev, g]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(false);
    try {
      await fetch(`/api/users/${user.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          age,
          location,
          bio,
          avatarId,
          languages,
          preferredGenders,
        }),
      });
      setSavedMsg(true);
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="mx-auto max-w-2xl space-y-6 rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-md"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Profile & Preferences
          </h2>
          <p className="text-xs text-white/55">
            Customize your avatar, languages, and dating preferences.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs text-emerald-200">
          <ShieldCheck className="h-3.5 w-3.5" />
          18+ Verified
        </span>
      </div>

      {/* Avatar Picker */}
      <div>
        <label className="mb-2 block text-xs font-medium text-white/60">
          Public Avatar (replaces photo during discovery)
        </label>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {AVATARS.map((av) => (
            <button
              key={av.id}
              type="button"
              onClick={() => setAvatarId(av.id)}
              className={`flex flex-col items-center rounded-2xl border p-3 transition ${
                avatarId === av.id
                  ? "border-violet-400 bg-violet-500/20"
                  : "border-white/10 bg-black/30 hover:bg-white/5"
              }`}
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${av.gradient} text-xl`}
              >
                {av.emoji}
              </span>
              <span className="mt-1.5 text-[10px] text-white/70">
                {av.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-white/60">
            Display Name
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-400"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-white/60">Age (18+)</label>
          <input
            type="number"
            min={18}
            max={99}
            value={age}
            onChange={(e) => setAge(Number(e.target.value))}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-400"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-white/60">City</label>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-400"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs text-white/60">Short Bio</label>
        <textarea
          rows={2}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-400"
        />
      </div>

      {/* Multi-language selection */}
      <div>
        <label className="mb-2 block text-xs font-medium text-white/60">
          Languages You Speak & Prefer
        </label>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((lang) => {
            const active = languages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => toggleLanguage(lang)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "border-violet-400/50 bg-violet-500/20 text-violet-100"
                    : "border-white/10 bg-black/30 text-white/50 hover:text-white"
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>
      </div>

      {/* Gender Preferences */}
      <div>
        <label className="mb-2 block text-xs font-medium text-white/60">
          Interested In
        </label>
        <div className="flex flex-wrap gap-2">
          {GENDERS.map((g) => {
            const active = preferredGenders.includes(g);
            return (
              <button
                key={g}
                type="button"
                onClick={() => togglePrefGender(g)}
                className={`rounded-xl border px-4 py-1.5 text-xs font-medium capitalize transition ${
                  active
                    ? "border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-100"
                    : "border-white/10 bg-black/30 text-white/50"
                }`}
              >
                {g}
              </button>
            );
          })}
        </div>
      </div>

      {/* Private Photo Preview */}
      <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-4">
        <img
          src={user.privatePhotoUrl}
          alt="Your private photo"
          className="h-16 w-14 rounded-xl object-cover"
        />
        <div className="text-xs text-white/65">
          <p className="flex items-center gap-1.5 font-semibold text-white">
            <Lock className="h-3.5 w-3.5 text-violet-300" />
            Your Private Photo
          </p>
          <p className="mt-0.5">
            Stored privately and never exposed in Discovery APIs. Only revealed
            when both you and a match tap &ldquo;I&apos;d like to meet you.&rdquo;
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        {savedMsg ? (
          <span className="flex items-center gap-1 text-xs text-emerald-300">
            <Check className="h-4 w-4" /> Profile saved
          </span>
        ) : (
          <span />
        )}
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-violet-100 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Changes"}
        </button>
      </div>
    </form>
  );
}
