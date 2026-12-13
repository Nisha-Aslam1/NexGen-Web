import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { getInMemoryAuthToken } from '../../lib/api.ts';
import { MeetingJoinPage } from './MeetingJoinPage.tsx';
import { MeetingWaitingRoomPage } from './MeetingWaitingRoomPage.tsx';
import { LiveMeetingRoom, SelfAttendanceInfo } from './LiveMeetingRoom.tsx';
import { MeetingEndedPage } from './MeetingEndedPage.tsx';

import { Lock, ArrowLeft, Shield } from 'lucide-react';

interface MeetingRoomWrapperProps {
  meetingCode?: string;
  isPrivatePortal?: boolean;
}

export const MeetingRoomWrapper: React.FC<MeetingRoomWrapperProps> = ({
  meetingCode: propCode,
  isPrivatePortal = false
}) => {
  const {
    selectedMeetingCode,
    currentUser,
    isLoadingAuth,
    authToken,
    setActivePage,
    setAdminTab
  } = useApp();
  const code = (propCode || selectedMeetingCode || '').trim();
  const isMissingRoomCode = isPrivatePortal || !code;

  const [step, setStep] = useState<'join' | 'waiting' | 'room' | 'ended'>('join');
  const [autoJoining, setAutoJoining] = useState<boolean>(false);
  const autoJoinAttemptedRef = useRef<string | null>(null);

  // Self-hosted Jitsi Session State
  const [meeting, setMeeting] = useState<any>(null);
  const [role, setRole] = useState<string>('participant');
  const [participantId, setParticipantId] = useState<string>('');
  const [identity, setIdentity] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string>('');
  const [meetingToken, setMeetingToken] = useState<string>('');

  const [jitsiDomain, setJitsiDomain] = useState<string>('meet.nexgencouncil.bond');
  const [jitsiRoomName, setJitsiRoomName] = useState<string>('');
  const [initialAudioMuted, setInitialAudioMuted] = useState<boolean | undefined>(undefined);
  const [initialVideoMuted, setInitialVideoMuted] = useState<boolean | undefined>(undefined);
  const [sessionDurationSeconds, setSessionDurationSeconds] = useState<number>(0);
  const [endReason, setEndReason] = useState<string | undefined>(undefined);
  const [endedAttendance, setEndedAttendance] = useState<SelfAttendanceInfo | null>(null);
  const [isWhiteboardOpen, setIsWhiteboardOpen] = useState<boolean>(false);
  const [whiteboardSplitMode, setWhiteboardSplitMode] = useState<'split' | 'full'>('split');

  // Redirect logged-in admins hitting /meetings to Admin Meetings Dashboard; never expose public list or demo room
  useEffect(() => {
    if (isLoadingAuth) return;
    if (isMissingRoomCode && currentUser) {
      setAdminTab('meetings');
      setActivePage('admin');
    }
  }, [isLoadingAuth, isMissingRoomCode, currentUser, setAdminTab, setActivePage]);

  // Automatically launch meeting when user/admin is already logged in on a direct room link
  useEffect(() => {
    if (isLoadingAuth || isMissingRoomCode || !code) return;
    if (step !== 'join') return;
    if (!currentUser) return;
    if (autoJoinAttemptedRef.current === code) return;

    autoJoinAttemptedRef.current = code;
    let cancelled = false;

    const autoJoinLoggedInUser = async () => {
      setAutoJoining(true);
      try {
        const token = authToken || getInMemoryAuthToken();
        const getHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
        if (token) getHeaders['Authorization'] = `Bearer ${token}`;

        // Check meeting schedule first so opening an early Scheduled meeting to check never auto-activates it
        const infoRes = await fetch(`/api/meetings/${encodeURIComponent(code)}`, {
          headers: getHeaders,
          credentials: 'include'
        });
        if (infoRes.ok) {
          const infoData = await infoRes.json();
          const mtg = infoData.meeting;
          if (mtg?.status === 'Scheduled' && mtg?.scheduledStart) {
            const startMs = new Date(mtg.scheduledStart).getTime();
            if (!Number.isNaN(startMs) && Date.now() < startMs - 5 * 60 * 1000) {
              if (!cancelled) setAutoJoining(false);
              return;
            }
          }
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            displayName: currentUser.name || currentUser.username,
            email: currentUser.email || ''
          })
        });

        const data = await res.json();
        if (cancelled) return;

        if (!res.ok) {
          // Fall back to pre-join card if room unavailable / ended / password needed
          setAutoJoining(false);
          return;
        }

        if (data.waitingRoom) {
          setMeeting(data.meeting);
          setParticipantId(data.participantId);
          setIdentity(data.identity);
          setDisplayName(data.displayName || currentUser.name);
          setUserEmail(data.email || currentUser.email || '');
          setMeetingToken(data.meetingToken || '');
          setStep('waiting');
        } else {
          setMeeting(data.meeting);
          setRole(data.role || 'host');
          setParticipantId(data.participantId || '');
          setIdentity(data.identity || currentUser.id);
          setDisplayName(data.displayName || currentUser.name);
          setUserEmail(data.email || currentUser.email || '');
          setMeetingToken(data.meetingToken || '');
          if (data.jitsiDomain) setJitsiDomain(data.jitsiDomain);
          if (data.jitsiRoomName) setJitsiRoomName(data.jitsiRoomName);
          setInitialAudioMuted(Boolean(data.startWithAudioMuted));
          setInitialVideoMuted(Boolean(data.startWithVideoMuted));
          setStep('room');
        }
      } catch {
        // Fallback to pre-join screen
      } finally {
        if (!cancelled) setAutoJoining(false);
      }
    };

    autoJoinLoggedInUser();
    return () => {
      cancelled = true;
    };
  }, [code, isMissingRoomCode, currentUser, isLoadingAuth, authToken, step]);

  const handleWaiting = (data: {
    meeting: any;
    participantId: string;
    identity: string;
    displayName: string;
    email?: string;
    meetingToken?: string;
    startWithAudioMuted?: boolean;
    startWithVideoMuted?: boolean;
  }) => {
    setMeeting(data.meeting);
    setParticipantId(data.participantId);
    setIdentity(data.identity);
    setDisplayName(data.displayName);
    if (data.email) setUserEmail(data.email);
    if (data.meetingToken !== undefined) setMeetingToken(data.meetingToken);
    if (data.startWithAudioMuted !== undefined) setInitialAudioMuted(data.startWithAudioMuted);
    if (data.startWithVideoMuted !== undefined) setInitialVideoMuted(data.startWithVideoMuted);
    setStep('waiting');
  };

  const handleAdmitted = (data: {
    meeting: any;
    role: string;
    identity: string;
    displayName: string;
    email?: string;
    meetingToken?: string;
    jitsiDomain?: string;
    jitsiRoomName?: string;
    startWithAudioMuted?: boolean;
    startWithVideoMuted?: boolean;
  }) => {
    setMeeting(data.meeting);
    setRole(data.role);
    setIdentity(data.identity);
    setDisplayName(data.displayName);
    if (data.email !== undefined) setUserEmail(data.email);
    if (data.meetingToken !== undefined) setMeetingToken(data.meetingToken);
    if (data.jitsiDomain) setJitsiDomain(data.jitsiDomain);
    if (data.jitsiRoomName) setJitsiRoomName(data.jitsiRoomName);
    if (data.startWithAudioMuted !== undefined) setInitialAudioMuted(data.startWithAudioMuted);
    if (data.startWithVideoMuted !== undefined) setInitialVideoMuted(data.startWithVideoMuted);
    setStep('room');
  };

  const handleLeave = (durationSeconds?: number, reason?: string, attendanceData?: SelfAttendanceInfo | null) => {
    if (typeof durationSeconds === 'number') {
      setSessionDurationSeconds(durationSeconds);
    }
    setIsWhiteboardOpen(false);
    setEndReason(reason);
    setEndedAttendance(attendanceData || null);
    setStep('ended');
  };

  const handleMovedToWaiting = () => {
    setIsWhiteboardOpen(false);
    setStep('waiting');
  };

  const handleRejoin = () => {
    autoJoinAttemptedRef.current = null;
    setIsWhiteboardOpen(false);
    setEndReason(undefined);
    setEndedAttendance(null);
    setMeetingToken('');
    setStep('join');
  };

  if (isLoadingAuth) {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-11 h-11 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-lg font-serif font-bold">Verifying Access...</h2>
      </div>
    );
  }

  if (isMissingRoomCode) {
    return (
      <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto border border-amber-500/20">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <Shield className="w-3.5 h-3.5" />
              <span>Private &amp; Invite-Only</span>
            </span>
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-white">
              Private Meeting Access Required
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              NexGen Council video conferences are private and hidden from public directories. Please use the direct private invitation link shared by your council coordinator or meeting host.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('home')}
            className="w-full min-h-[44px] py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to NexGen Council</span>
          </button>
        </div>
      </div>
    );
  }

  if (autoJoining && step === 'join') {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-11 h-11 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-lg font-serif font-bold">Launching NexGen Video Room...</h2>
        <p className="text-xs text-slate-400 mt-1">
          Preparing your session on <span className="font-mono text-slate-300">meet.nexgencouncil.bond</span>
        </p>
      </div>
    );
  }

  if (step === 'waiting') {
    return (
      <MeetingWaitingRoomPage
        meeting={meeting}
        participantId={participantId}
        identity={identity}
        displayName={displayName}
        email={userEmail}
        meetingToken={meetingToken}
        onAdmitted={handleAdmitted}
        onLeave={(reason) => handleLeave(0, reason)}
      />
    );
  }

  if (step === 'room') {
    return (
      <LiveMeetingRoom
        jitsiDomain={jitsiDomain}
        jitsiRoomName={jitsiRoomName}
        initialAudioMuted={initialAudioMuted}
        initialVideoMuted={initialVideoMuted}
        meeting={meeting}
        role={role}
        identity={identity}
        displayName={displayName}
        userEmail={userEmail || currentUser?.email}
        meetingToken={meetingToken}
        whiteboardOpen={isWhiteboardOpen}
        onWhiteboardOpenChange={setIsWhiteboardOpen}
        whiteboardSplitMode={whiteboardSplitMode}
        onWhiteboardSplitModeChange={setWhiteboardSplitMode}
        onLeave={handleLeave}
        onMovedToWaiting={handleMovedToWaiting}
      />
    );
  }

  if (step === 'ended') {
    return (
      <MeetingEndedPage
        meeting={meeting}
        meetingTitle={meeting?.title}
        roomSlug={meeting?.meetingCode || code}
        durationSeconds={sessionDurationSeconds}
        reason={endReason}
        attendanceSummary={endedAttendance}
        onRejoin={handleRejoin}
      />
    );
  }

  return (
    <MeetingJoinPage
      meetingCode={code}
      onWaiting={handleWaiting}
      onAdmitted={handleAdmitted}
    />
  );
};
