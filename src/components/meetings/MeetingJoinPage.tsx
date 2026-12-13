import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { getInMemoryAuthToken } from '../../lib/api.ts';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  ShieldAlert,
  Lock,
  UserCheck,
  ArrowRight,
  RefreshCw,
  LogOut,
  Copy,
  Check,
  Camera,
  Award,
  Ticket,
  Clock,
  Play
} from 'lucide-react';

interface MeetingJoinPageProps {
  meetingCode: string;
  onAdmitted: (data: {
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
  }) => void;
  onWaiting: (data: {
    meeting: any;
    participantId: string;
    identity: string;
    displayName: string;
    email?: string;
    meetingToken?: string;
    startWithAudioMuted?: boolean;
    startWithVideoMuted?: boolean;
  }) => void;
}

export const MeetingJoinPage: React.FC<MeetingJoinPageProps> = ({ meetingCode, onAdmitted, onWaiting }) => {
  const { currentUser, addToast, setActivePage } = useApp();

  const [meeting, setMeeting] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(currentUser?.name || '');
  const [guestEmail, setGuestEmail] = useState(currentUser?.email || '');
  const [eventPassCode, setEventPassCode] = useState('');
  const [password, setPassword] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [guestKeyParam, setGuestKeyParam] = useState('');
  const [isHostOrModerator, setIsHostOrModerator] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const passParam = params.get('pass') || '';
      const guestParam = params.get('guest') || params.get('guestKey') || '';
      if (guestParam) setGuestKeyParam(guestParam.trim());
      const storedPass = sessionStorage.getItem('nexgen_event_pass_prefill') || '';
      if (storedPass) sessionStorage.removeItem('nexgen_event_pass_prefill');
      const initialPass = (passParam || storedPass).trim().toUpperCase();
      if (initialPass) setEventPassCode(initialPass);
    } catch {
      // ignore storage errors
    }
  }, [meetingCode]);

  // Pre-join camera/mic controls
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [mediaPermissionHint, setMediaPermissionHint] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let active = true;
    const fetchInfo = async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
        const token = getInMemoryAuthToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const qs = guestKeyParam ? `?guest=${encodeURIComponent(guestKeyParam)}` : '';
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingCode)}${qs}`, {
          headers,
          credentials: 'include'
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Meeting not found');
        }
        if (!active) return;
        setMeeting(data.meeting);
        setIsHostOrModerator(Boolean(data.isHostOrModerator));
        if (!silent) {
          if (data.meeting?.startWithAudioMuted) setMicEnabled(false);
          if (data.meeting?.startWithVideoMuted) setCamEnabled(false);
        }
      } catch (err: any) {
        if (!silent && active) setError(err.message || 'Could not load meeting');
      } finally {
        if (!silent && active) setLoading(false);
      }
    };

    fetchInfo(false);
    const pollTimer = setInterval(() => {
      setNowTick(Date.now());
      fetchInfo(true);
    }, 8000);
    return () => {
      active = false;
      clearInterval(pollTimer);
    };
  }, [meetingCode, guestKeyParam]);

  const startPreview = async () => {
    setMediaPermissionHint(null);
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }

      const constraints: MediaStreamConstraints = {
        audio: micEnabled ? { deviceId: selectedAudioId ? { exact: selectedAudioId } : undefined } : false,
        video: camEnabled
          ? {
              deviceId: selectedVideoId ? { exact: selectedVideoId } : undefined,
              facingMode: selectedVideoId ? undefined : 'user'
            }
          : false
      };

      if (!micEnabled && !camEnabled) {
        if (videoRef.current) videoRef.current.srcObject = null;
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMediaPermissionHint('Camera/Mic preview unavailable in this browser view; you can still join directly.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      mediaStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter(d => d.kind === 'audioinput'));
      setVideoDevices(devices.filter(d => d.kind === 'videoinput'));
    } catch {
      setMediaPermissionHint('Allow camera/mic access to preview, or continue straight into the meeting.');
    }
  };

  useEffect(() => {
    if (!loading && meeting) {
      startPreview();
    }
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
    };
  }, [camEnabled, micEnabled, selectedAudioId, selectedVideoId, loading, meeting]);

  const handleCopyInvite = () => {
    const slug = meeting?.meetingCode || meetingCode;
    const url = `${window.location.origin}/meeting/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    addToast('Meeting link copied!', 'success');
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleJoin = async (e?: React.FormEvent, startNow = false) => {
    e?.preventDefault();
    if (!displayName.trim()) {
      addToast('Please enter your name to join the meeting', 'error');
      return;
    }

    const isEventLinked = Boolean(meeting?.linkWithEvent && meeting?.linkedEventId);
    if (
      isEventLinked &&
      meeting?.requireEventRegistration !== false &&
      !currentUser &&
      !isHostOrModerator &&
      !meeting?.isGuestBypass &&
      !eventPassCode.trim() &&
      !guestEmail.trim()
    ) {
      addToast('Please enter your Delegate Pass Code (NXG-EVT-...) or registered email address', 'error');
      return;
    }

    setIsJoining(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
      const token = getInMemoryAuthToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const guestStorageKey = `ng_mtg_guest_${meetingCode}`;
      let savedGuestId = '';
      if (!currentUser && typeof sessionStorage !== 'undefined') {
        savedGuestId = sessionStorage.getItem(guestStorageKey) || '';
      }

      const res = await fetch(`/api/meetings/${encodeURIComponent(meetingCode)}/join`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: guestEmail.trim(),
          password,
          startNow,
          ...(guestKeyParam ? { guestKey: guestKeyParam } : {}),
          ...(eventPassCode.trim() ? { eventPassCode: eventPassCode.trim().toUpperCase() } : {}),
          ...(savedGuestId ? { participantId: savedGuestId } : {})
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to join meeting');
      }

      if (!currentUser && data.identity && typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(guestStorageKey, data.identity);
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }

      const muteAudio = Boolean(data.startWithAudioMuted) || !micEnabled;
      const muteVideo = Boolean(data.startWithVideoMuted) || !camEnabled;

      if (data.waitingRoom) {
        onWaiting({
          meeting: data.meeting,
          participantId: data.participantId,
          identity: data.identity,
          displayName: data.displayName,
          email: data.email || guestEmail.trim(),
          meetingToken: data.meetingToken,
          startWithAudioMuted: muteAudio,
          startWithVideoMuted: muteVideo
        });
      } else {
        onAdmitted({
          meeting: data.meeting,
          role: data.role,
          identity: data.identity,
          displayName: data.displayName,
          email: data.email || guestEmail.trim(),
          meetingToken: data.meetingToken,
          jitsiDomain: data.jitsiDomain,
          jitsiRoomName: data.jitsiRoomName,
          startWithAudioMuted: muteAudio,
          startWithVideoMuted: muteVideo
        });
      }
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setIsJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-11 h-11 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-lg font-serif font-bold">Loading Meeting Room...</h2>
        <p className="text-xs text-slate-400 mt-1">Checking room details and access rules</p>
      </div>
    );
  }

  if (error || !meeting) {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/10 text-rose-400 flex items-center justify-center mx-auto border border-rose-500/20">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-white">Meeting Unavailable</h2>
          <p className="text-slate-400 text-sm">{error || 'The meeting room link is invalid, expired, or ended.'}</p>
          <button
            type="button"
            onClick={() => setActivePage('home')}
            className="w-full min-h-[44px] py-3 bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            Return to NexGen Council
          </button>
        </div>
      </div>
    );
  }

  const roomNotices: string[] = [];
  if (meeting.waitingRoomEnabled) roomNotices.push('Lobby Enabled');
  if (meeting.hasPassword) roomNotices.push('Password Required');
  if (meeting.startWithAudioMuted) roomNotices.push('Muted on Join');

  const scheduledMs = meeting.scheduledStart ? new Date(meeting.scheduledStart).getTime() : NaN;
  const isEarlyScheduled =
    meeting.status === 'Scheduled' && !Number.isNaN(scheduledMs) && nowTick < scheduledMs - 5 * 60 * 1000;
  const canJoinEarly = isHostOrModerator || Boolean(meeting?.isGuestBypass);
  const blockParticipantJoin = isEarlyScheduled && !canJoinEarly;

  const formatCountdown = (targetMs: number) => {
    const diff = Math.max(0, targetMs - nowTick);
    const totalMins = Math.ceil(diff / 60000);
    if (totalMins < 60) return `${totalMins}m`;
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  };

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col justify-between selection:bg-blue-600 selection:text-white">
      {/* Compact Header */}
      <header className="h-14 sm:h-16 px-4 sm:px-6 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md flex items-center justify-between gap-3 w-full">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo.png" alt="NexGen Council" className="h-8 w-8 sm:h-9 sm:w-9 object-contain shrink-0" />
          <div className="min-w-0">
            <span className="font-serif font-bold text-white text-sm sm:text-base block leading-tight truncate">
              NexGen Council Meet
            </span>
            <span className="text-[11px] text-amber-400 tracking-wide font-medium hidden sm:block">
              Secure Video Portal
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden xs:inline">{copiedLink ? 'Copied' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('home')}
            className="min-h-[40px] text-xs font-semibold text-slate-300 hover:text-white px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Main Pre-Join Content */}
      <main className="max-w-6xl mx-auto w-full px-4 py-5 sm:py-8 flex-1 flex flex-col lg:flex-row items-center justify-center gap-6 lg:gap-10">
        {/* Camera Preview Box */}
        <div className="w-full lg:w-1/2 space-y-3">
          <div className="relative aspect-video bg-slate-900 rounded-2xl sm:rounded-3xl overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center">
            {camEnabled && !mediaPermissionHint ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover transform -scale-x-100"
              />
            ) : (
              <div className="text-center space-y-2.5 px-6 text-slate-400">
                {mediaPermissionHint ? (
                  <Camera className="w-10 h-10 mx-auto text-slate-500" />
                ) : (
                  <VideoOff className="w-10 h-10 mx-auto text-slate-500" />
                )}
                <p className="text-xs font-medium max-w-xs mx-auto leading-relaxed">
                  {mediaPermissionHint || 'Camera muted before joining'}
                </p>
                {mediaPermissionHint && (
                  <button
                    type="button"
                    onClick={startPreview}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry Preview</span>
                  </button>
                )}
              </div>
            )}

            {/* Quick Mic/Camera Toggles */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-slate-950/90 backdrop-blur-md px-4 py-2 rounded-2xl border border-slate-800 shadow-lg">
              <button
                type="button"
                onClick={() => setMicEnabled(!micEnabled)}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  micEnabled
                    ? 'bg-slate-800 text-white hover:bg-slate-700'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                }`}
                aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              >
                {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => setCamEnabled(!camEnabled)}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  camEnabled
                    ? 'bg-slate-800 text-white hover:bg-slate-700'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                }`}
                aria-label={camEnabled ? 'Turn off camera' : 'Turn on camera'}
                title={camEnabled ? 'Turn off camera' : 'Turn on camera'}
              >
                {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Device Selectors */}
          {(audioDevices.length > 0 || videoDevices.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {audioDevices.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Microphone</label>
                  <select
                    value={selectedAudioId}
                    onChange={(e) => setSelectedAudioId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {audioDevices.map(d => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${d.deviceId.slice(0, 5)}`}</option>
                    ))}
                  </select>
                </div>
              )}

              {videoDevices.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Camera</label>
                  <select
                    value={selectedVideoId}
                    onChange={(e) => setSelectedVideoId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {videoDevices.map(d => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${d.deviceId.slice(0, 5)}`}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean Guest / Host Pre-Join Card */}
        <div className="w-full lg:w-1/2 max-w-md bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 shadow-2xl space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-blue-400 mb-2">
              <Video className="w-4 h-4 shrink-0" />
              <span>Meeting Room</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-300">{meeting.meetingCode}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-white leading-snug">{meeting.title}</h1>
            {meeting.description && (
              <p className="text-slate-400 text-xs mt-1.5 line-clamp-2">{meeting.description}</p>
            )}
            <div className="text-xs text-slate-400 mt-2.5 font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Hosted by <span className="text-amber-400 font-semibold">{meeting.hostName}</span>
              </span>
              {roomNotices.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">{roomNotices.join(' · ')}</span>
                </>
              )}
            </div>
          </div>

          {Boolean(meeting.linkWithEvent && meeting.linkedEventId) && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <Award className="w-4 h-4 shrink-0" />
                <span>Event-Linked Session: {meeting.linkedEventTitle || 'Official Council Event'}</span>
              </div>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Attendance is verified automatically for Official E-Certificates{' '}
                {(meeting.minAttendanceMinutes ?? 5) > 0
                  ? `(minimum ${meeting.minAttendanceMinutes ?? 5} min session time required).`
                  : '(issued upon joining).'}
              </p>
            </div>
          )}

          {(meeting?.isGuestBypass || guestKeyParam) && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1 text-emerald-200">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>VIP Guest Speaker / Host Pass Active</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Room password and event registration requirements have been automatically bypassed for your session.
              </p>
            </div>
          )}

          {isEarlyScheduled && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs space-y-1.5 text-amber-100">
              <div className="flex items-center justify-between gap-2 font-bold text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>{isHostOrModerator ? 'Scheduled — Not Active Live Yet' : 'Meeting Not Started Yet'}</span>
                </span>
                <span className="text-[11px] font-mono bg-amber-500/20 px-2 py-0.5 rounded-md">
                  Starts in {formatCountdown(scheduledMs)}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Scheduled for{' '}
                <strong className="text-white">
                  {new Date(meeting.scheduledStart).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })}
                </strong>
                .{' '}
                {isHostOrModerator
                  ? 'Previewing keeps status Scheduled. Click "Start Meeting Now" below to go Live early, or it auto-starts 5 minutes before scheduled time.'
                  : 'This room opens automatically 5 minutes before the scheduled start time (or once started by the host).'}
              </p>
            </div>
          )}

          <form onSubmit={(e) => handleJoin(e, false)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Your Name *
              </label>
              <input
                type="text"
                required
                placeholder="Enter your full name..."
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>

            {currentUser ? (
              <div className="p-3 bg-blue-950/50 border border-blue-800/60 rounded-xl text-xs text-blue-200 flex items-start gap-2.5">
                <UserCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Signed in as <strong>{currentUser.name}</strong> (Admin / Staff). Room PIN, Token Code, and Lobby checks are automatically bypassed.
                </span>
              </div>
            ) : (
              <>
                {Boolean(meeting.linkWithEvent && meeting.linkedEventId) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                      <span>
                        Delegate Pass Code{' '}
                        {meeting.requireEventRegistration !== false ? '(or Registered Email)' : '(Optional)'}
                      </span>
                      <Ticket className="w-3.5 h-3.5 text-amber-400" />
                    </label>
                    <input
                      type="text"
                      placeholder="NXG-EVT-..."
                      value={eventPassCode}
                      onChange={(e) => setEventPassCode(e.target.value.toUpperCase())}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono uppercase tracking-wide"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Enter the Pass Code from your event RSVP so your attendance links to your Official E-Certificate.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {Boolean(meeting.linkWithEvent && meeting.linkedEventId)
                      ? `Registered Delegate Email ${
                          meeting.requireEventRegistration !== false && !eventPassCode.trim() ? '*' : '(Optional)'
                        }`
                      : 'Email Address (Optional)'}
                  </label>
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {meeting.hasPassword && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                      <span>Room Password / Access PIN *</span>
                      <Lock className="w-3.5 h-3.5 text-rose-400" />
                    </label>
                    <input
                      type="password"
                      required
                      placeholder="Enter room password or PIN..."
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                    />
                  </div>
                )}

                {meeting.waitingRoomEnabled && (
                  <div className="p-3 bg-indigo-950/40 border border-indigo-800/50 rounded-xl text-xs text-indigo-300 flex items-start gap-2.5">
                    <UserCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>Lobby is enabled. The host will admit you into the meeting shortly after submitting.</span>
                  </div>
                )}
              </>
            )}

            {isEarlyScheduled && isHostOrModerator ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isJoining}
                  onClick={() => handleJoin(undefined, true)}
                  className="w-full min-h-[48px] py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-bold transition-colors shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isJoining ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Starting Live Session...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-white" />
                      <span>Start Meeting Now (Go Live)</span>
                    </>
                  )}
                </button>
                <button
                  type="submit"
                  disabled={isJoining}
                  className="w-full min-h-[44px] py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>Check / Preview Room (Keep Scheduled)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={isJoining || blockParticipantJoin}
                className="w-full min-h-[48px] py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold transition-colors shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isJoining ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Launching Meeting...</span>
                  </>
                ) : blockParticipantJoin ? (
                  <>
                    <Clock className="w-4 h-4" />
                    <span>Opens 5 Min Before Scheduled Time</span>
                  </>
                ) : (
                  <>
                    <span>{meeting.waitingRoomEnabled && !canJoinEarly ? 'Request Admission' : 'Join Meeting'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-center text-xs text-slate-500 border-t border-slate-900">
        NexGen Council Secure Video Conferencing
      </footer>
    </div>
  );
};
