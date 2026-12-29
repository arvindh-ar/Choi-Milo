import React, { useEffect, useState } from 'react';
import { Shield, Upload } from 'lucide-react';
import type {
  ModerationDecisionType,
  ReportCategory,
  ReportStatus,
} from '../../shared/types.ts';
import {
  api,
  type DemoPersonaSummary,
  type ModeratorReportItem,
  type SelfUser,
  type UserReportItem,
} from '../lib/api.ts';
import {
  appealReportFs,
  isFirestoreActive,
  submitReportFs,
  subscribeToMyReportsFs,
} from '../lib/firestoreService.ts';
import { compressImageToDataUrl, MEDIA_LIMIT_HINT } from '../lib/mediaCompress.ts';
import { NightFloralFooter, OutlineHeart, RedCardIllustration } from './Illustrations.tsx';

interface SafetyPanelProps {
  user: SelfUser;
  demoPersonas: DemoPersonaSummary[];
  onSwitchDemo: (userId: string) => void;
  onNotice: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function SafetyPanel({ user, demoPersonas, onSwitchDemo, onNotice }: SafetyPanelProps) {
  const [myReports, setMyReports] = useState<UserReportItem[]>([]);
  const [modReports, setModReports] = useState<ModeratorReportItem[]>([]);
  const [tab, setTab] = useState<'policy' | 'report' | 'mine' | 'moderation'>('policy');

  const [reportedUserId, setReportedUserId] = useState(
    demoPersonas.find((p) => p.role === 'user' && p.id !== user.id)?.id || ''
  );
  const [category, setCategory] = useState<ReportCategory>('harassment');
  const [description, setDescription] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [evidenceDataUrl, setEvidenceDataUrl] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  const [appealDrafts, setAppealDrafts] = useState<Record<string, string>>({});

  const [decisionMap, setDecisionMap] = useState<
    Record<
      string,
      {
        status: ReportStatus;
        decision: ModerationDecisionType;
        rationale: string;
        evidenceReviewed: boolean;
      }
    >
  >({});

  const loadMine = async () => {
    try {
      const res = await api.getMyReports();
      setMyReports(res.reports);
    } catch {
      // handled silently
    }
  };

  const loadModQueue = async () => {
    if (user.role !== 'moderator') return;
    try {
      const res = await api.getModerationReports();
      setModReports(res.reports);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not load moderation queue.', 'error');
    }
  };

  const useFs = isFirestoreActive(user);

  useEffect(() => {
    if (useFs) {
      const unsub = subscribeToMyReportsFs((liveReports) => setMyReports(liveReports));
      return () => unsub();
    }
    loadMine();
    if (user.role === 'moderator') {
      loadModQueue();
      setTab('moderation');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, user.role, useFs]);

  const handleEvidenceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await compressImageToDataUrl(file);
      setEvidenceDataUrl(url);
    } catch {
      onNotice('Could not read the selected image.', 'error');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (useFs) {
        await submitReportFs({
          reportedUserId,
          category,
          description,
          evidenceNote,
        });
      } else {
        await api.submitReport({
          reportedUserId,
          category,
          description,
          evidenceNote,
          evidenceDataUrl,
        });
        await loadMine();
      }
      setDescription('');
      setEvidenceNote('');
      setEvidenceDataUrl(undefined);
      setTab('mine');
      onNotice('Report submitted privately for human review.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAppeal = async (reportId: string) => {
    const text = (appealDrafts[reportId] || '').trim();
    try {
      if (useFs) {
        await appealReportFs(reportId, text);
      } else {
        await api.appealReport(reportId, text);
        await loadMine();
      }
      onNotice('Appeal submitted.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not submit appeal.', 'error');
    }
  };

  const handleModDecision = async (reportId: string) => {
    const draft = decisionMap[reportId] || {
      status: 'under_review' as ReportStatus,
      decision: 'none' as ModerationDecisionType,
      rationale: '',
      evidenceReviewed: false,
    };
    try {
      await api.submitModerationDecision(reportId, draft);
      await loadModQueue();
      onNotice('Moderation decision recorded.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not save moderation decision.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-5xl xl:max-w-6xl space-y-5 sm:space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl font-medium sm:text-4xl">Trust, Reporting &amp; Red Card Policy</h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
            Private safety reporting, evidence review, appeals, and clear human-moderation standards.
          </p>
        </div>

        <div className="no-scrollbar flex max-w-full overflow-x-auto gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs shrink-0">
          {(
            [
              { id: 'policy', label: 'Red Card policy' },
              { id: 'report', label: 'File report' },
              { id: 'mine', label: `My reports (${myReports.length})` },
              { id: 'moderation', label: 'Moderation desk' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-full px-3.5 py-2 font-medium whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'bg-[#4E372D] text-[#FBF1E6]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Exact replica of Phone 9 (Red Card) */}
      {tab === 'policy' && (
        <div className="grid gap-6 lg:grid-cols-12 items-stretch">
          <div className="night-card relative flex flex-col justify-between overflow-hidden rounded-[2rem] text-center lg:col-span-5">
            <div className="relative z-10 px-7 pt-9 pb-4 space-y-4">
              <RedCardIllustration size={108} className="mx-auto" />
              <div className="space-y-2">
                <h2 className="font-serif text-4xl font-medium text-[#F5E5D6]">Red Card</h2>
                <p className="mx-auto max-w-xs text-sm leading-relaxed text-[#DAC4B2]">
                  Reserved strictly for verified repeated harmful behaviour — harassment, threats, impersonation, or unwanted contact.
                </p>
                <p className="pt-1 text-xs text-[#C5AC96]">
                  Let’s keep Choi Milo a safe and kind space for everyone.{' '}
                  <OutlineHeart className="h-3.5 w-3.5 -translate-y-0.5 text-[#C88C83]" />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('report')}
                className="inline-flex items-center justify-center rounded-full border border-[#DAC4B2]/45 bg-transparent px-6 py-2 text-xs font-medium text-[#F5E5D6] hover:bg-white/10 cursor-pointer"
              >
                File a private report
              </button>
            </div>
            <div className="relative h-24 w-full overflow-hidden">
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-[#342520] to-transparent" />
              <NightFloralFooter variant="red-card" className="h-full" />
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:col-span-7">
            <div className="paper-card flex-1 rounded-[2rem] p-6 sm:p-7 space-y-3">
              <h3 className="font-serif text-2xl font-medium">What is never penalized</h3>
              <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                <li>· Passing on or rejecting any match from Letters or The Gallery.</li>
                <li>· Ending a conversation or relationship at any point.</li>
                <li>· Not feeling attracted after a mutual photo reveal.</li>
                <li>· Withdrawing mutual photo-reveal interest before reveal.</li>
              </ul>
            </div>

            <div className="paper-card flex-1 rounded-[2rem] p-6 sm:p-7 space-y-3">
              <h3 className="font-serif text-2xl font-medium">How human reviews work</h3>
              <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                <li>· Pattern signals (such as repeated immediate post-reveal exits) only flag context for human review—never proof of wrongdoing.</li>
                <li>· Consequences follow verified evidence: private warning, restriction, temporary suspension, or permanent suspension.</li>
                <li>· Every decision can be appealed privately with additional context.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {tab === 'report' && (
        <form onSubmit={handleSubmitReport} className="paper-card rounded-[2rem] p-6 sm:p-8 space-y-4 max-w-2xl">
          <h2 className="font-serif text-2xl font-medium">Submit a private safety report</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Report histories are strictly private and never exposed to other members.
          </p>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--text-secondary)]">Account to report</span>
            <select
              value={reportedUserId}
              onChange={(e) => setReportedUserId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
            >
              {demoPersonas
                .filter((p) => p.role === 'user' && p.id !== user.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} ({p.locationCity})
                  </option>
                ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--text-secondary)]">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
            >
              <option value="harassment">Harassment</option>
              <option value="threats">Threats</option>
              <option value="impersonation">Impersonation</option>
              <option value="deceptive_behaviour">Deceptive behaviour</option>
              <option value="unwanted_contact">Unwanted contact</option>
              <option value="repeated_misuse">Repeated platform misuse</option>
              <option value="other">Other inappropriate behaviour</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--text-secondary)]">Details &amp; context (minimum 10 characters)</span>
            <textarea
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what occurred so a human reviewer understands the full context…"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
            />
          </label>

          <div className="stationery-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div className="text-xs">
              <p className="font-medium">Screenshot attachment (optional)</p>
              <p className="text-[var(--text-muted)]">{MEDIA_LIMIT_HINT.photo} Visible only to moderators.</p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-medium">
              <Upload className="h-3.5 w-3.5" />
              <span>{evidenceDataUrl ? 'Attached' : 'Attach image'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleEvidenceFile} />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--text-secondary)]">Evidence note (optional)</span>
            <input
              value={evidenceNote}
              onChange={(e) => setEvidenceNote(e.target.value)}
              placeholder="Timestamps, message excerpts, or context"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-full bg-[#A96B63] px-6 py-2.5 text-sm font-medium text-[#FCF4EC] disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Submitting…' : 'Submit private report'}
          </button>
        </form>
      )}

      {tab === 'mine' && (
        <div className="space-y-4">
          {myReports.length === 0 ? (
            <div className="paper-card rounded-[2rem] p-10 text-center text-sm text-[var(--text-secondary)]">
              You have no submitted reports or private notices.
            </div>
          ) : (
            myReports.map((rep) => (
              <div key={rep.id} className="paper-card rounded-3xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-serif text-lg font-medium">
                    {rep.category.replace(/_/g, ' ')} · {rep.reportedDisplayName}
                  </p>
                  <span className="text-xs font-medium capitalize text-[#A96B63]">
                    Status: {rep.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{rep.description}</p>
                {rep.appealText && (
                  <p className="stationery-inset rounded-xl px-3 py-2 text-xs text-[var(--text-secondary)]">
                    Appeal submitted: “{rep.appealText}”
                  </p>
                )}
                {rep.status !== 'appealed' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      value={appealDrafts[rep.id] || ''}
                      onChange={(e) =>
                        setAppealDrafts((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      placeholder="Write an appeal or additional context…"
                      className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAppeal(rep.id)}
                      className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium cursor-pointer"
                    >
                      Submit appeal
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'moderation' && (
        <div className="space-y-4">
          {user.role !== 'moderator' ? (
            <div className="paper-card rounded-[2rem] p-8 space-y-4 text-center">
              <Shield className="mx-auto h-8 w-8 text-[#A96B63]" />
              <h2 className="font-serif text-2xl font-medium">Human moderation desk</h2>
              <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
                Private report queues are restricted to moderators. To test reviewing submitted reports and recording Red Card decisions in this demo, switch to the Club Steward (Mod Demo) persona.
              </p>
              <button
                type="button"
                onClick={() => onSwitchDemo('demo-moderator')}
                className="rounded-full bg-[#4E372D] px-6 py-2.5 text-xs font-medium text-[#FBF1E6] cursor-pointer"
              >
                Switch to Club Steward (Mod Demo)
              </button>
            </div>
          ) : modReports.length === 0 ? (
            <div className="paper-card rounded-[2rem] p-10 text-center text-sm text-[var(--text-secondary)]">
              No reports in the moderation queue yet. Switch to a member persona to submit one.
            </div>
          ) : (
            modReports.map((rep) => {
              const draft = decisionMap[rep.id] || {
                status: rep.status,
                decision: 'none' as ModerationDecisionType,
                rationale: '',
                evidenceReviewed: false,
              };
              return (
                <article key={rep.id} className="paper-card rounded-[2rem] p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Reporter: {rep.reporterName} · Reported: {rep.reportedName} (status: {rep.reportedModerationStatus})
                      </p>
                      <h3 className="mt-1 font-serif text-xl font-medium capitalize">
                        {rep.category.replace(/_/g, ' ')}
                      </h3>
                    </div>
                    <span className="text-xs font-medium capitalize text-[#A96B63]">
                      {rep.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-[var(--text-primary)]">{rep.description}</p>

                  {rep.patternFlagNote && (
                    <p className="rounded-xl border border-[#A96B63]/35 bg-[#A96B63]/10 px-3.5 py-2 text-xs text-[var(--text-secondary)]">
                      {rep.patternFlagNote}
                    </p>
                  )}

                  {rep.appealText && (
                    <p className="stationery-inset rounded-xl px-3.5 py-2 text-xs">
                      Appeal: “{rep.appealText}”
                    </p>
                  )}

                  <div className="grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
                    <label className="block space-y-1 text-xs">
                      <span className="text-[var(--text-secondary)]">Report status</span>
                      <select
                        value={draft.status}
                        onChange={(e) =>
                          setDecisionMap((p) => ({
                            ...p,
                            [rep.id]: { ...draft, status: e.target.value as ReportStatus },
                          }))
                        }
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs"
                      >
                        <option value="submitted">Submitted</option>
                        <option value="under_review">Under review</option>
                        <option value="action_taken">Action taken</option>
                        <option value="rejected">Rejected</option>
                        <option value="appealed">Appealed</option>
                      </select>
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="text-[var(--text-secondary)]">Consequence</span>
                      <select
                        value={draft.decision}
                        onChange={(e) =>
                          setDecisionMap((p) => ({
                            ...p,
                            [rep.id]: { ...draft, decision: e.target.value as ModerationDecisionType },
                          }))
                        }
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs"
                      >
                        <option value="none">No action</option>
                        <option value="private_warning">Private warning</option>
                        <option value="account_restriction">Account restriction</option>
                        <option value="temp_suspension">Temporary suspension</option>
                        <option value="perm_suspension">Permanent suspension</option>
                        <option value="red_card">Red Card (severe verified misconduct)</option>
                      </select>
                    </label>
                    <input
                      value={draft.rationale}
                      onChange={(e) =>
                        setDecisionMap((p) => ({
                          ...p,
                          [rep.id]: { ...draft, rationale: e.target.value },
                        }))
                      }
                      placeholder="Document evidence-based rationale (8+ chars)…"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs sm:col-span-2"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.evidenceReviewed}
                        onChange={(e) =>
                          setDecisionMap((p) => ({
                            ...p,
                            [rep.id]: { ...draft, evidenceReviewed: e.target.checked },
                          }))
                        }
                        className="accent-[#A96B63]"
                      />
                      <span>I reviewed the evidence &amp; context (required before issuing consequences)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleModDecision(rep.id)}
                      className="rounded-full bg-[#4E372D] px-5 py-2 text-xs font-medium text-[#FBF1E6] cursor-pointer"
                    >
                      Save decision
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
