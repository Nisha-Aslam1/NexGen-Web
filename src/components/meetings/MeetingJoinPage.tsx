import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Play,
  ShieldCheck,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  X
} from 'lucide-react';
import {
  PreJoinPermissionsPanel,
  DevicePermissionState,
  SpeakerCheckState,
  playUnlockAudioChime
} from './PreJoinPermissionsPanel.tsx';

export interface SelectedAvDevices {
  audioInputId?: string;
  audioInputLabel?: string;
  videoInputId?: string;
  videoInputLabel?: string;
  audioOutputId?: string;
  audioOutputLabel?: string;
}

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
    selectedDevices?: SelectedAvDevices;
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
    selectedDevices?: SelectedAvDevices;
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

  // Pre-join AV permissions & devices state
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [micPermission, setMicPermission] = useState<DevicePermissionState>('checking');
  const [camPermission, setCamPermission] = useState<DevicePermissionState>('checking');
  const [speakerState, setSpeakerState] = useState<SpeakerCheckState>('untested');
  const [requestingPermissions, setRequestingPermissions] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [allowListenOnlyNoMic, setAllowListenOnlyNoMic] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [permissionModalDismissed, setPermissionModalDismissed] = useState(false);

  const [micLevel, setMicLevel] = useState(0);
  const [micSignalDetected, setMicSignalDetected] = useState(false);

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (currentUser) {
      if (!displayName) setDisplayName(currentUser.name || currentUser.username || '');
      if (!guestEmail && currentUser.email) setGuestEmail(currentUser.email);
    }
  }, [currentUser]);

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

  const stopMicMeter = useCallback(() => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopMediaStream = useCallback(() => {
    stopMicMeter();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => {
        try {
          t.stop();
        } catch {}
      });
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [stopMicMeter]);

  const startMicMeter = useCallback(
    (stream: MediaStream) => {
      stopMicMeter();
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) return;
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);

        const data = new Uint8Array(analyser.fftSize);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const normalized = (data[i] - 128) / 128;
            sumSq += normalized * normalized;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const pct = Math.min(100, Math.round(rms * 380));
          setMicLevel(pct);
          if (pct >= 8) {
            setMicSignalDetected(true);
          }
          analyserRafRef.current = requestAnimationFrame(tick);
        };
        analyserRafRef.current = requestAnimationFrame(tick);
      } catch {
        // Ignore AudioContext restriction errors until user gesture
      }
    },
    [stopMicMeter]
  );

  const refreshEnumeratedDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter(d => d.kind === 'audioinput');
      const cams = devices.filter(d => d.kind === 'videoinput');
      const spks = devices.filter(d => d.kind === 'audiooutput');
      setAudioInputs(mics);
      setVideoInputs(cams);
      setAudioOutputs(spks);

      if (mics.length > 0 && !selectedAudioId) {
        setSelectedAudioId(mics[0].deviceId);
      }
      if (cams.length > 0 && !selectedVideoId) {
        setSelectedVideoId(cams[0].deviceId);
      }
      if (spks.length > 0 && !selectedSpeakerId) {
        setSelectedSpeakerId(spks[0].deviceId);
      }
    } catch {
      // Ignore enumeration errors
    }
  }, [selectedAudioId, selectedVideoId, selectedSpeakerId]);

  const attachPreviewStream = useCallback(
    (stream: MediaStream) => {
      stopMediaStream();
      mediaStreamRef.current = stream;

      stream.getAudioTracks().forEach(track => {
        track.enabled = micEnabled;
      });
      stream.getVideoTracks().forEach(track => {
        track.enabled = camEnabled;
      });

      if (videoRef.current) {
        videoRef.current.srcObject = camEnabled ? stream : null;
      }

      if (micEnabled && stream.getAudioTracks().length > 0) {
        startMicMeter(stream);
      }
    },
    [camEnabled, micEnabled, startMicMeter, stopMediaStream]
  );

  const classifyMediaError = (err: any): DevicePermissionState => {
    const name = String(err?.name || '');
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'unavailable';
    }
    if (
      name === 'NotAllowedError' ||
      name === 'PermissionDeniedError' ||
      name === 'SecurityError'
    ) {
      return 'denied';
    }
    return 'prompt';
  };

  const requestAllPermissions = useCallback(
    async (
      withSoundUnlock = true,
      overrides?: { audioId?: string; videoId?: string; closeModalOnGrant?: boolean }
    ) => {
      setPermissionError(null);
      let latestErr: string | null = null;

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicPermission('unavailable');
        setCamPermission('unavailable');
        setPermissionError(
          'Your browser or embedded view does not support live camera/microphone permissions. Please open this meeting link in Chrome, Edge, or Safari.'
        );
        return false;
      }

      setRequestingPermissions(true);

      // Unlock / verify speaker sound output on user click gesture
      if (withSoundUnlock) {
        playUnlockAudioChime(selectedSpeakerId || undefined)
          .then(ok => setSpeakerState(ok ? 'verified' : 'blocked'))
          .catch(() => {});
      }

      try {
        stopMediaStream();

        const targetAudioId = overrides?.audioId ?? selectedAudioId;
        const targetVideoId = overrides?.videoId ?? selectedVideoId;
        const audioConstraint: boolean | MediaTrackConstraints = targetAudioId
          ? { deviceId: { ideal: targetAudioId } }
          : true;
        const videoConstraint: boolean | MediaTrackConstraints = targetVideoId
          ? { deviceId: { ideal: targetVideoId } }
          : { facingMode: 'user' };

        try {
          const combined = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraint,
            video: videoConstraint
          });
          setMicPermission('granted');
          setCamPermission('granted');
          attachPreviewStream(combined);
          await refreshEnumeratedDevices();
          if (overrides?.closeModalOnGrant) {
            setShowPermissionModal(false);
            addToast('Microphone, Camera & Sound permissions allowed!', 'success');
          }
          return true;
        } catch (combinedErr: any) {
          // Combined failed (e.g. PC has mic but no webcam, or camera blocked while mic works).
          // Probe individually so we capture exact state of each device!
          let audioStream: MediaStream | null = null;
          let videoStream: MediaStream | null = null;
          let finalMicState: DevicePermissionState = 'prompt';
          let finalCamState: DevicePermissionState = 'prompt';

          try {
            audioStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
            finalMicState = 'granted';
            setMicPermission('granted');
          } catch (aErr: any) {
            finalMicState = classifyMediaError(aErr);
            setMicPermission(finalMicState);
            if (finalMicState === 'denied') {
              latestErr = 'Microphone permission was blocked. Please allow microphone access in browser settings.';
              setPermissionError(latestErr);
            }
          }

          try {
            videoStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
            finalCamState = 'granted';
            setCamPermission('granted');
          } catch (vErr: any) {
            finalCamState = classifyMediaError(vErr);
            setCamPermission(finalCamState);
            if (finalCamState === 'denied' && !latestErr) {
              latestErr =
                'Camera permission was blocked. Please allow camera access in browser settings, then try again.';
              setPermissionError(latestErr);
            }
          }

          const tracks: MediaStreamTrack[] = [
            ...(audioStream ? audioStream.getAudioTracks() : []),
            ...(videoStream ? videoStream.getVideoTracks() : [])
          ];
          if (tracks.length > 0) {
            attachPreviewStream(new MediaStream(tracks));
          } else if (classifyMediaError(combinedErr) === 'denied' && !latestErr) {
            latestErr =
              'Microphone and Camera access were denied. Please click the site settings icon in your address bar to Allow permissions.';
            setPermissionError(latestErr);
          }
          await refreshEnumeratedDevices();

          const allOk =
            finalMicState === 'granted' && (finalCamState === 'granted' || finalCamState === 'unavailable');
          if (allOk && overrides?.closeModalOnGrant) {
            setShowPermissionModal(false);
            addToast('Audio & device permissions allowed!', 'success');
          }
          return allOk;
        }
      } finally {
        setRequestingPermissions(false);
      }
    },
    [
      addToast,
      attachPreviewStream,
      refreshEnumeratedDevices,
      selectedAudioId,
      selectedSpeakerId,
      selectedVideoId,
      stopMediaStream
    ]
  );

  // Initial browser permission probe + listener
  useEffect(() => {
    if (loading || !meeting) return;

    let cancelled = false;
    let micPermStatus: PermissionStatus | null = null;
    let camPermStatus: PermissionStatus | null = null;

    const inspectInitialPermissions = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setMicPermission('unavailable');
          setCamPermission('unavailable');
          setShowPermissionModal(true);
        }
        return;
      }

      let mState: DevicePermissionState = 'prompt';
      let cState: DevicePermissionState = 'prompt';

      if (navigator.permissions?.query) {
        try {
          micPermStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          mState = micPermStatus.state as DevicePermissionState;
          micPermStatus.onchange = () => {
            if (cancelled) return;
            const next = micPermStatus?.state as DevicePermissionState;
            setMicPermission(next);
            if (next === 'granted') {
              requestAllPermissions(false, { closeModalOnGrant: true });
            }
          };
        } catch {
          mState = 'prompt';
        }

        try {
          camPermStatus = await navigator.permissions.query({ name: 'camera' as PermissionName });
          cState = camPermStatus.state as DevicePermissionState;
          camPermStatus.onchange = () => {
            if (cancelled) return;
            const next = camPermStatus?.state as DevicePermissionState;
            setCamPermission(next);
            if (next === 'granted') {
              requestAllPermissions(false, { closeModalOnGrant: true });
            }
          };
        } catch {
          cState = 'prompt';
        }
      }

      if (!cancelled) {
        setMicPermission(mState);
        setCamPermission(cState);
      }

      // If permissions are already granted from earlier session, attach live preview automatically.
      // Otherwise show the dedicated Allow Permissions popup so user clicks Allow right away.
      if (mState === 'granted' && cState === 'granted') {
        await requestAllPermissions(false);
      } else if (!cancelled && !permissionModalDismissed) {
        setShowPermissionModal(true);
      }
    };

    inspectInitialPermissions();

    return () => {
      cancelled = true;
      if (micPermStatus) micPermStatus.onchange = null;
      if (camPermStatus) camPermStatus.onchange = null;
      stopMediaStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, meeting?.id]);

  // Toggle mic/cam tracks cleanly without losing granted permissions
  useEffect(() => {
    const stream = mediaStreamRef.current;
    if (!stream) return;

    stream.getAudioTracks().forEach(track => {
      track.enabled = micEnabled;
    });
    stream.getVideoTracks().forEach(track => {
      track.enabled = camEnabled;
    });

    if (videoRef.current) {
      videoRef.current.srcObject = camEnabled && camPermission === 'granted' ? stream : null;
    }

    if (micEnabled && micPermission === 'granted' && stream.getAudioTracks().length > 0) {
      startMicMeter(stream);
    } else {
      stopMicMeter();
    }
  }, [camEnabled, micEnabled, camPermission, micPermission, startMicMeter, stopMicMeter]);

  // Re-bind device when user switches Mic or Camera dropdown
  const handleSelectAudioInput = async (newId: string) => {
    setSelectedAudioId(newId);
    if (micPermission === 'granted') {
      await requestAllPermissions(false, { audioId: newId });
    }
  };

  const handleSelectVideoInput = async (newId: string) => {
    setSelectedVideoId(newId);
    if (camPermission === 'granted') {
      await requestAllPermissions(false, { videoId: newId });
    }
  };

  const handleCopyInvite = () => {
    const slug = meeting?.meetingCode || meetingCode;
    const url = `${window.location.origin}/meeting/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    addToast('Meeting link copied!', 'success');
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const micReady =
    micPermission === 'granted' || (micPermission === 'unavailable' && allowListenOnlyNoMic);
  const camReady = camPermission === 'granted' || camPermission === 'unavailable';
  const permissionsGranted = micReady && camReady;

  const buildSelectedDevicesPayload = (): SelectedAvDevices => {
    const audioMatch = audioInputs.find(d => d.deviceId === selectedAudioId);
    const videoMatch = videoInputs.find(d => d.deviceId === selectedVideoId);
    const speakerMatch = audioOutputs.find(d => d.deviceId === selectedSpeakerId);
    return {
      ...(selectedAudioId ? { audioInputId: selectedAudioId, audioInputLabel: audioMatch?.label } : {}),
      ...(selectedVideoId ? { videoInputId: selectedVideoId, videoInputLabel: videoMatch?.label } : {}),
      ...(selectedSpeakerId ? { audioOutputId: selectedSpeakerId, audioOutputLabel: speakerMatch?.label } : {})
    };
  };

  const handleJoin = async (e?: React.FormEvent, startNow = false) => {
    e?.preventDefault();

    // Enforce browser permissions before entering meeting room
    if (!permissionsGranted) {
      await requestAllPermissions(true);
      addToast('Please allow Microphone, Camera & Sound permissions before joining.', 'error');
      return;
    }

    // Ensure browser audio playback is unlocked via this user click gesture
    if (speakerState !== 'verified') {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') await ctx.resume();
          ctx.close().catch(() => {});
        }
        setSpeakerState('verified');
      } catch {}
    }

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
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
      };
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

      // Release hardware preview tracks so Jitsi Meet can claim them cleanly
      stopMediaStream();

      const muteAudio = Boolean(data.startWithAudioMuted) || !micEnabled || micPermission === 'unavailable';
      const muteVideo = Boolean(data.startWithVideoMuted) || !camEnabled || camPermission === 'unavailable';
      const selectedDevices = buildSelectedDevicesPayload();

      if (data.waitingRoom) {
        onWaiting({
          meeting: data.meeting,
          participantId: data.participantId,
          identity: data.identity,
          displayName: data.displayName,
          email: data.email || guestEmail.trim(),
          meetingToken: data.meetingToken,
          startWithAudioMuted: muteAudio,
          startWithVideoMuted: muteVideo,
          selectedDevices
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
          startWithVideoMuted: muteVideo,
          selectedDevices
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
              Pre-Join Audio &amp; Video Check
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
            onClick={() => {
              stopMediaStream();
              setActivePage('home');
            }}
            className="min-h-[40px] text-xs font-semibold text-slate-300 hover:text-white px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Main Pre-Join Content */}
      <main className="max-w-6xl mx-auto w-full px-4 py-5 sm:py-8 flex-1 flex flex-col lg:flex-row items-start justify-center gap-6 lg:gap-10">
        {/* Left Column: Camera Preview + Permissions & Sound Check */}
        <div className="w-full lg:w-[52%] space-y-4">
          <div className="relative aspect-video bg-slate-900 rounded-2xl sm:rounded-3xl overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center">
            {camEnabled && camPermission === 'granted' ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover transform -scale-x-100"
              />
            ) : (
              <div className="text-center space-y-3 px-6 text-slate-400 max-w-sm">
                {camPermission === 'granted' ? (
                  <>
                    <VideoOff className="w-10 h-10 mx-auto text-slate-500" />
                    <p className="text-xs font-medium leading-relaxed text-slate-300">
                      Camera muted for join (permission already allowed)
                    </p>
                  </>
                ) : camPermission === 'unavailable' ? (
                  <>
                    <Camera className="w-10 h-10 mx-auto text-amber-400" />
                    <p className="text-xs font-medium leading-relaxed text-slate-300">
                      No camera hardware found — you can still join with microphone and sound.
                    </p>
                  </>
                ) : (
                  <>
                    <Camera className="w-10 h-10 mx-auto text-blue-400" />
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-white">
                        {camPermission === 'denied'
                          ? 'Camera & Microphone Access Blocked'
                          : 'Permissions Needed Before Joining'}
                      </p>
                      <p className="text-[11px] leading-relaxed text-slate-400">
                        Allow microphone, camera, and sound access so you can hear and participate cleanly in the meeting.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => requestAllPermissions(true)}
                      disabled={requestingPermissions}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{requestingPermissions ? 'Requesting...' : 'Allow Mic, Camera & Sound'}</span>
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Quick Mic/Camera Toggles */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-slate-950/90 backdrop-blur-md px-4 py-2 rounded-2xl border border-slate-800 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  if (micPermission !== 'granted') {
                    requestAllPermissions(true);
                  } else {
                    setMicEnabled(prev => !prev);
                  }
                }}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  micEnabled && micPermission === 'granted'
                    ? 'bg-slate-800 text-white hover:bg-slate-700'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                }`}
                aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              >
                {micEnabled && micPermission === 'granted' ? (
                  <Mic className="w-5 h-5" />
                ) : (
                  <MicOff className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (camPermission !== 'granted' && camPermission !== 'unavailable') {
                    requestAllPermissions(true);
                  } else {
                    setCamEnabled(prev => !prev);
                  }
                }}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  camEnabled && camPermission === 'granted'
                    ? 'bg-slate-800 text-white hover:bg-slate-700'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                }`}
                aria-label={camEnabled ? 'Turn off camera' : 'Turn on camera'}
                title={camEnabled ? 'Turn off camera' : 'Turn on camera'}
              >
                {camEnabled && camPermission === 'granted' ? (
                  <Video className="w-5 h-5" />
                ) : (
                  <VideoOff className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>

          <PreJoinPermissionsPanel
            micPermission={micPermission}
            camPermission={camPermission}
            speakerState={speakerState}
            micEnabled={micEnabled}
            camEnabled={camEnabled}
            micLevel={micLevel}
            micSignalDetected={micSignalDetected}
            audioInputs={audioInputs}
            videoInputs={videoInputs}
            audioOutputs={audioOutputs}
            selectedAudioInputId={selectedAudioId}
            selectedVideoInputId={selectedVideoId}
            selectedAudioOutputId={selectedSpeakerId}
            onSelectAudioInput={handleSelectAudioInput}
            onSelectVideoInput={handleSelectVideoInput}
            onSelectAudioOutput={setSelectedSpeakerId}
            onRequestAllPermissions={async () => {
              await requestAllPermissions(true, { closeModalOnGrant: true });
            }}
            onSpeakerTested={setSpeakerState}
            requestingPermissions={requestingPermissions}
            permissionError={permissionError}
          />
        </div>

        {/* Right Column: Guest / Host Pre-Join Form */}
        <div className="w-full lg:w-[48%] max-w-md bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-blue-400 mb-2">
              <Video className="w-4 h-4 shrink-0" />
              <span>Meeting Room</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-300 tabular-nums">{meeting.meetingCode}</span>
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
                <span className="text-[11px] font-mono tabular-nums bg-amber-500/20 px-2 py-0.5 rounded-md">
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

          <form onSubmit={e => handleJoin(e, false)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Your Name *</label>
              <input
                type="text"
                required
                placeholder="Enter your full name..."
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              />
            </div>

            {currentUser ? (
              <div className="p-3 bg-blue-950/50 border border-blue-800/60 rounded-xl text-xs text-blue-200 flex items-start gap-2.5">
                <UserCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Signed in as <strong>{currentUser.name}</strong> (Admin / Staff). Room PIN, Token Code, and Lobby
                  checks are automatically bypassed once permissions are allowed.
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
                      onChange={e => setEventPassCode(e.target.value.toUpperCase())}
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
                    onChange={e => setGuestEmail(e.target.value)}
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
                      onChange={e => setPassword(e.target.value)}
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

            {/* Hardware-unavailable fallback if device literally lacks any microphone */}
            {micPermission === 'unavailable' && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/40 border border-amber-800/60 text-xs text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowListenOnlyNoMic}
                  onChange={e => setAllowListenOnlyNoMic(e.target.checked)}
                  className="mt-0.5 rounded border-amber-500"
                />
                <span>No microphone detected on this device. Continue in listen-only mode.</span>
              </label>
            )}

            {/* Pre-join Permission Readiness Banner */}
            {!permissionsGranted && !blockParticipantJoin && (
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Microphone, camera &amp; audio permissions must be allowed before entering the meeting room.
                </span>
              </div>
            )}

            {!permissionsGranted && !blockParticipantJoin ? (
              <button
                type="button"
                disabled={requestingPermissions}
                onClick={() => requestAllPermissions(true)}
                className="w-full min-h-[48px] py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold transition-colors shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className={`w-4 h-4 ${requestingPermissions ? 'animate-pulse' : ''}`} />
                <span>
                  {requestingPermissions ? 'Requesting Permissions...' : 'Allow Mic, Camera & Sound First'}
                </span>
              </button>
            ) : isEarlyScheduled && isHostOrModerator ? (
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

      {/* Pre-Join Allow Permissions Prompt Modal */}
      {showPermissionModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="allow-permissions-title"
        >
          <div className="max-w-md w-full bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="allow-permissions-title" className="text-base sm:text-lg font-serif font-bold text-white leading-snug">
                    Allow Permissions to Join Meeting
                  </h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Click <strong className="text-slate-200">Allow Permissions</strong> below to enable your microphone, camera, and meeting audio sound before entering.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPermissionModalDismissed(true);
                  setShowPermissionModal(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close permission prompt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl divide-y divide-slate-800 px-3.5 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-slate-200 font-medium">
                  <Mic className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Microphone Access</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    micPermission === 'granted'
                      ? 'text-emerald-400'
                      : micPermission === 'denied'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                  }`}
                >
                  {micPermission === 'granted' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {micPermission === 'granted'
                      ? 'Allowed'
                      : micPermission === 'denied'
                      ? 'Blocked'
                      : micPermission === 'unavailable'
                      ? 'Not Found'
                      : 'Allow Required'}
                  </span>
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-slate-200 font-medium">
                  <Video className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Camera Access</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    camPermission === 'granted'
                      ? 'text-emerald-400'
                      : camPermission === 'denied'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                  }`}
                >
                  {camPermission === 'granted' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {camPermission === 'granted'
                      ? 'Allowed'
                      : camPermission === 'denied'
                      ? 'Blocked'
                      : camPermission === 'unavailable'
                      ? 'No Camera'
                      : 'Allow Required'}
                  </span>
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-slate-200 font-medium">
                  <Volume2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Speaker &amp; Meeting Sound</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    speakerState === 'verified' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {speakerState === 'verified' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>{speakerState === 'verified' ? 'Audio Ready' : 'Unlocks on Allow'}</span>
                </span>
              </div>
            </div>

            {(permissionError || micPermission === 'denied' || camPermission === 'denied') && (
              <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-800/70 text-[11px] text-rose-200 leading-relaxed">
                <strong className="text-rose-100 block mb-0.5">Browser Permission Blocked</strong>
                Click the site settings icon next to the URL bar in your browser, set Microphone &amp; Camera to{' '}
                <strong>Allow</strong>, then click <strong>Allow Permissions</strong> below.
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={requestingPermissions}
                onClick={() => requestAllPermissions(true, { closeModalOnGrant: true })}
                className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-lg"
              >
                <ShieldCheck className={`w-4 h-4 ${requestingPermissions ? 'animate-pulse' : ''}`} />
                <span>{requestingPermissions ? 'Allowing Permissions...' : 'Allow Permissions'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPermissionModalDismissed(true);
                  setShowPermissionModal(false);
                }}
                className="w-full sm:w-auto min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
