import React, { useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';

export type DevicePermissionState = 'checking' | 'granted' | 'prompt' | 'denied' | 'unavailable';
export type SpeakerCheckState = 'untested' | 'playing' | 'verified' | 'blocked';

interface PreJoinPermissionsPanelProps {
  micPermission: DevicePermissionState;
  camPermission: DevicePermissionState;
  speakerState: SpeakerCheckState;
  micEnabled: boolean;
  camEnabled: boolean;
  micLevel: number;
  micSignalDetected: boolean;
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  selectedAudioInputId: string;
  selectedVideoInputId: string;
  selectedAudioOutputId: string;
  onSelectAudioInput: (id: string) => void;
  onSelectVideoInput: (id: string) => void;
  onSelectAudioOutput: (id: string) => void;
  onRequestAllPermissions: () => Promise<void>;
  onSpeakerTested: (state: SpeakerCheckState) => void;
  requestingPermissions: boolean;
  permissionError: string | null;
}

function createChimeWavUrl(): string {
  const sampleRate = 22050;
  const durationSec = 0.68;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Clean 3-note chime (C5 -> E5 -> G5)
  const notes = [
    { freq: 523.25, start: 0.0, len: 0.24 },
    { freq: 659.25, start: 0.14, len: 0.26 },
    { freq: 783.99, start: 0.28, len: 0.38 }
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const n of notes) {
      if (t >= n.start && t <= n.start + n.len) {
        const local = t - n.start;
        const env = Math.min(1, local / 0.015) * Math.exp(-local * 7.5);
        sample += Math.sin(2 * Math.PI * n.freq * local) * 0.28 * env;
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clamped * 32767, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

export function playUnlockAudioChime(sinkId?: string): Promise<boolean> {
  return new Promise(async (resolve) => {
    try {
      const audio = new Audio(createChimeWavUrl());
      audio.volume = 0.75;
      if (sinkId && typeof (audio as any).setSinkId === 'function') {
        try {
          await (audio as any).setSinkId(sinkId);
        } catch {
          // Ignore if browser rejects custom sinkId
        }
      }
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      await audio.play();
    } catch {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return resolve(false);
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.46);
        setTimeout(() => {
          ctx.close().catch(() => {});
          resolve(true);
        }, 480);
      } catch {
        resolve(false);
      }
    }
  });
}

function getPermissionStatusDisplay(state: DevicePermissionState, kind: 'mic' | 'cam') {
  switch (state) {
    case 'granted':
      return {
        label: 'Allowed',
        colorClass: 'text-emerald-400',
        Icon: CheckCircle2
      };
    case 'denied':
      return {
        label: 'Blocked in Browser',
        colorClass: 'text-rose-400',
        Icon: AlertTriangle
      };
    case 'unavailable':
      return {
        label: kind === 'cam' ? 'No Camera Found' : 'No Mic Found',
        colorClass: 'text-amber-400',
        Icon: AlertTriangle
      };
    case 'checking':
      return {
        label: 'Checking...',
        colorClass: 'text-slate-400',
        Icon: RefreshCw
      };
    default:
      return {
        label: 'Permission Needed',
        colorClass: 'text-amber-400',
        Icon: AlertTriangle
      };
  }
}

export const PreJoinPermissionsPanel: React.FC<PreJoinPermissionsPanelProps> = ({
  micPermission,
  camPermission,
  speakerState,
  micEnabled,
  camEnabled,
  micLevel,
  micSignalDetected,
  audioInputs,
  videoInputs,
  audioOutputs,
  selectedAudioInputId,
  selectedVideoInputId,
  selectedAudioOutputId,
  onSelectAudioInput,
  onSelectVideoInput,
  onSelectAudioOutput,
  onRequestAllPermissions,
  onSpeakerTested,
  requestingPermissions,
  permissionError
}) => {
  const [testingSound, setTestingSound] = useState(false);
  const testLockRef = useRef(false);

  const micMeta = getPermissionStatusDisplay(micPermission, 'mic');
  const camMeta = getPermissionStatusDisplay(camPermission, 'cam');

  const handleTestSpeaker = async () => {
    if (testLockRef.current) return;
    testLockRef.current = true;
    setTestingSound(true);
    onSpeakerTested('playing');
    const ok = await playUnlockAudioChime(selectedAudioOutputId || undefined);
    onSpeakerTested(ok ? 'verified' : 'blocked');
    setTestingSound(false);
    testLockRef.current = false;
  };

  const needsPrompt =
    micPermission === 'prompt' ||
    micPermission === 'denied' ||
    camPermission === 'prompt' ||
    camPermission === 'denied';

  const activeBars = Math.round((Math.min(100, Math.max(0, micLevel)) / 100) * 12);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
          <h2 className="text-xs sm:text-sm font-semibold text-white">
            Audio, Video &amp; Sound Check
          </h2>
        </div>

        <button
          type="button"
          onClick={onRequestAllPermissions}
          disabled={requestingPermissions}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
            needsPrompt
              ? 'bg-blue-600 hover:bg-blue-500 text-white'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${requestingPermissions ? 'animate-spin' : ''}`} />
          <span>{needsPrompt ? 'Allow Mic, Camera & Sound' : 'Re-Check Devices'}</span>
        </button>
      </div>

      {/* 3-Row Device & Permission Status Grid */}
      <div className="divide-y divide-slate-800/90 text-xs">
        {/* Microphone Row */}
        <div className="py-2.5 first:pt-0 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-200 font-medium">
              {micEnabled ? (
                <Mic className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <MicOff className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>Microphone</span>
            </div>
            <div className={`inline-flex items-center gap-1.5 font-semibold ${micMeta.colorClass}`}>
              <micMeta.Icon
                className={`w-3.5 h-3.5 shrink-0 ${micPermission === 'checking' ? 'animate-spin' : ''}`}
              />
              <span>{micMeta.label}</span>
            </div>
          </div>

          {micPermission === 'granted' && (
            <div className="flex items-center justify-between gap-3 pl-6">
              <div className="flex items-center gap-1 flex-1" aria-label="Live microphone input level">
                {Array.from({ length: 12 }).map((_, i) => {
                  const lit = micEnabled && i < activeBars;
                  return (
                    <span
                      key={i}
                      className={`h-2 flex-1 rounded-xs transition-colors duration-75 ${
                        lit
                          ? i >= 9
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                          : 'bg-slate-800'
                      }`}
                    />
                  );
                })}
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
                {!micEnabled
                  ? 'Muted for join'
                  : micSignalDetected
                  ? 'Voice detected'
                  : 'Speak to test'}
              </span>
            </div>
          )}
        </div>

        {/* Camera Row */}
        <div className="py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-200 font-medium">
            {camEnabled ? (
              <Video className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <VideoOff className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>Camera</span>
          </div>
          <div className={`inline-flex items-center gap-1.5 font-semibold ${camMeta.colorClass}`}>
            <camMeta.Icon
              className={`w-3.5 h-3.5 shrink-0 ${camPermission === 'checking' ? 'animate-spin' : ''}`}
            />
            <span>{camMeta.label}</span>
          </div>
        </div>

        {/* Speaker & Audio Sound Check Row */}
        <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-200 font-medium min-w-0">
            <Volume2 className="w-4 h-4 text-slate-400 shrink-0" />
            <div className="min-w-0">
              <span className="block">Speaker &amp; Meeting Audio</span>
              <span className="text-[11px] text-slate-400 font-normal block">
                {speakerState === 'verified'
                  ? 'Sound output verified & unlocked'
                  : speakerState === 'playing'
                  ? 'Playing test chime...'
                  : speakerState === 'blocked'
                  ? 'Tap Test Sound to unlock audio'
                  : 'Click Test Sound to verify audio'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestSpeaker}
            disabled={testingSound}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              speakerState === 'verified'
                ? 'bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 hover:bg-emerald-900/60'
                : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{testingSound ? 'Playing...' : speakerState === 'verified' ? 'Sound Tested' : 'Test Sound'}</span>
          </button>
        </div>
      </div>

      {/* Blocked / Error Guidance */}
      {(permissionError || micPermission === 'denied' || camPermission === 'denied') && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-800/70 text-[11px] text-rose-200 space-y-1 leading-relaxed">
          <p className="font-semibold text-rose-100">
            {permissionError || 'Microphone or Camera access is currently blocked by your browser.'}
          </p>
          <p className="text-rose-200/90">
            Open the site settings icon in your browser address bar, set Microphone and Camera to{' '}
            <strong>Allow</strong>, then click <strong>Re-Check Devices</strong>.
          </p>
        </div>
      )}

      {/* Device Pickers (Mic / Camera / Speaker) */}
      {(audioInputs.length > 0 || videoInputs.length > 0 || audioOutputs.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800">
          {audioInputs.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Microphone</label>
              <select
                value={selectedAudioInputId}
                onChange={e => onSelectAudioInput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {audioInputs.map((d, idx) => (
                  <option key={d.deviceId || `mic-${idx}`} value={d.deviceId}>
                    {d.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {videoInputs.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Camera</label>
              <select
                value={selectedVideoInputId}
                onChange={e => onSelectVideoInput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {videoInputs.map((d, idx) => (
                  <option key={d.deviceId || `cam-${idx}`} value={d.deviceId}>
                    {d.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {audioOutputs.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Speaker</label>
              <select
                value={selectedAudioOutputId}
                onChange={e => onSelectAudioOutput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {audioOutputs.map((d, idx) => (
                  <option key={d.deviceId || `spk-${idx}`} value={d.deviceId}>
                    {d.label || `Speaker ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
