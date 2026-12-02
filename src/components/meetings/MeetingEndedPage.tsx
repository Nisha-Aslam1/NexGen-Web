import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { CheckCircle2, Home, RotateCcw, LayoutDashboard, Award, ExternalLink } from 'lucide-react';
import { EventCertificateModal } from '../shared/EventCertificateModal.tsx';
import { EventCertificate } from '../../types.ts';
import type { SelfAttendanceInfo } from './LiveMeetingRoom.tsx';

interface MeetingEndedProps {
  meeting?: any;
  meetingTitle?: string;
  roomSlug?: string;
  durationSeconds?: number;
  reason?: string;
  attendanceSummary?: SelfAttendanceInfo | null;
  onRejoin?: () => void;
}

function formatDuration(secs?: number): string {
  if (!secs || secs <= 0) return 'Under 1 min';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export const MeetingEndedPage: React.FC<MeetingEndedProps> = ({
  meeting,
  meetingTitle,
  roomSlug,
  durationSeconds,
  reason,
  attendanceSummary,
  onRejoin
}) => {
  const { currentUser, setActivePage, setAdminTab } = useApp();
  const [activeCertificate, setActiveCertificate] = useState<EventCertificate | null>(null);

  const handleBackToDashboard = () => {
    setAdminTab('meetings');
    setActivePage('admin');
  };

  const showAttendanceCard = Boolean(
    meeting?.linkWithEvent &&
      attendanceSummary &&
      (attendanceSummary.eventRegistrationCode || attendanceSummary.certificate || attendanceSummary.qualified)
  );
  const minMinutesRequired = Math.max(
    1,
    Math.round((attendanceSummary?.requiredSeconds ?? (meeting?.minAttendanceMinutes ?? 5) * 60) / 60)
  );

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 pb-[calc(1rem+env(safe-area-inset-bottom))] text-center">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/20">
          <CheckCircle2 className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-white">Meeting Ended</h2>
          {meetingTitle && <p className="text-slate-200 text-sm font-semibold">{meetingTitle}</p>}
          <p className="text-slate-400 text-xs">
            {reason || 'You have exited the video conference cleanly on NexGen Council.'}
          </p>
        </div>

        {(roomSlug || (durationSeconds !== undefined && durationSeconds > 0)) && (
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-2xl text-xs space-y-2">
            {roomSlug && (
              <div className="flex items-center justify-between text-slate-400">
                <span>Room Slug</span>
                <span className="font-mono text-slate-200">{roomSlug}</span>
              </div>
            )}
            {durationSeconds !== undefined && durationSeconds > 0 && (
              <div className="flex items-center justify-between text-slate-400">
                <span>Session Time</span>
                <span className="font-mono text-amber-300 tabular-nums">{formatDuration(durationSeconds)}</span>
              </div>
            )}
          </div>
        )}

        {showAttendanceCard && attendanceSummary && (
          <div
            className={`p-4 rounded-2xl border text-left text-xs space-y-3 ${
              attendanceSummary.certificate || attendanceSummary.qualified
                ? 'bg-emerald-950/35 border-emerald-500/35'
                : 'bg-amber-950/25 border-amber-500/30'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-white">
                <Award
                  className={`w-4 h-4 shrink-0 ${
                    attendanceSummary.certificate || attendanceSummary.qualified
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
                <span>
                  {attendanceSummary.certificate
                    ? 'Official E-Certificate Issued'
                    : attendanceSummary.qualified
                    ? 'Session Attendance Verified'
                    : 'Session Attendance Recorded'}
                </span>
              </div>
              {attendanceSummary.eventRegistrationCode && (
                <code className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-200 border border-slate-700">
                  {attendanceSummary.eventRegistrationCode}
                </code>
              )}
            </div>

            {attendanceSummary.certificate ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-emerald-200 leading-relaxed">
                  Your attendance for <strong>{attendanceSummary.linkedEventTitle || meeting?.linkedEventTitle}</strong> has been verified. Certificate ID:{' '}
                  <code className="font-mono font-bold text-amber-300">{attendanceSummary.certificate.certificateCode}</code>
                </p>
                <button
                  type="button"
                  onClick={() => setActiveCertificate(attendanceSummary.certificate!)}
                  className="w-full min-h-[42px] py-2.5 px-4 bg-[#D4AF37] hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <Award className="w-4 h-4" />
                  <span>View &amp; Download Official E-Certificate</span>
                </button>
              </div>
            ) : attendanceSummary.qualified ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-emerald-200 leading-relaxed">
                  You met the attendance requirement. Your Official E-Certificate will appear on the verification portal once finalized by the organizer.
                </p>
                {attendanceSummary.eventRegistrationCode && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('nexgen_track_prefill_code', attendanceSummary.eventRegistrationCode!);
                      } catch {}
                      setActivePage('track');
                    }}
                    className="w-full min-h-[40px] py-2 px-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-amber-300" />
                    <span>Track Pass &amp; E-Certificate Status</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-[11px] text-amber-200/90 leading-relaxed">
                  Tracked session time: <strong>{formatDuration(attendanceSummary.totalSeconds)}</strong>. Minimum{' '}
                  <strong>{minMinutesRequired} min</strong> verified attendance is required for automatic E-Certificate issuance.
                </p>
                {attendanceSummary.eventRegistrationCode && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('nexgen_track_prefill_code', attendanceSummary.eventRegistrationCode!);
                      } catch {}
                      setActivePage('track');
                    }}
                    className="w-full min-h-[40px] py-2 px-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-amber-300" />
                    <span>Check Pass Status on Portal</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="pt-2 flex flex-col gap-2.5">
          {currentUser && (
            <button
              type="button"
              onClick={handleBackToDashboard}
              className="w-full min-h-[44px] py-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Return to Meetings Dashboard</span>
            </button>
          )}

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            {onRejoin && (
              <button
                type="button"
                onClick={onRejoin}
                className="w-full min-h-[44px] py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Rejoin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="w-full min-h-[44px] py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>Website Home</span>
            </button>
          </div>
        </div>
      </div>

      {activeCertificate && (
        <EventCertificateModal
          certificate={activeCertificate}
          isAdmin={false}
          onClose={() => setActiveCertificate(null)}
        />
      )}
    </div>
  );
};
