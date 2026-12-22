import React, { useEffect, useRef, useState } from 'react';
import { PenTool, Upload, UserCheck, Eraser, Trash2, Sparkles } from 'lucide-react';
import type { SignatoryProfile } from '../../types.ts';

export type SignatureMode = 'profile' | 'draw' | 'upload';

interface CertificateSignatureInputProps {
  heading: string;
  helperText?: string;
  signatories: SignatoryProfile[];
  sigImages: Record<string, { sig?: string; stamp?: string }>;
  selectedProfileId: string;
  onSelectProfileId: (id: string) => void;
  name: string;
  onNameChange: (val: string) => void;
  title: string;
  onTitleChange: (val: string) => void;
  customSignatureUrl: string;
  onCustomSignatureUrlChange: (dataUrl: string) => void;
  namePlaceholder?: string;
  titlePlaceholder?: string;
  profileNoneLabel?: string;
  isDarkPreview?: boolean;
  allowDefaultFallback?: boolean;
}

const INK_COLORS = [
  { id: 'navy', label: 'Navy', value: '#162A4D' },
  { id: 'black', label: 'Black', value: '#111827' },
  { id: 'blue', label: 'Ink Blue', value: '#1D4ED8' },
  { id: 'gold', label: 'Gold', value: '#C59A2E' },
  { id: 'white', label: 'White', value: '#F8FAFC' }
];

function removeLightBackgroundToTransparent(img: HTMLImageElement, maxWidth = 720): string {
  const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC - minC;
    if (lum > 218 && sat < 35) {
      d[i + 3] = 0;
    } else if (lum > 180 && sat < 30) {
      d[i + 3] = Math.round(((218 - lum) / 38) * d[i + 3]);
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function convertImageToPngDataUrl(img: HTMLImageElement, maxWidth = 720): string {
  const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

export const CertificateSignatureInput: React.FC<CertificateSignatureInputProps> = ({
  heading,
  helperText,
  signatories,
  sigImages,
  selectedProfileId,
  onSelectProfileId,
  name,
  onNameChange,
  title,
  onTitleChange,
  customSignatureUrl,
  onCustomSignatureUrlChange,
  namePlaceholder = 'Full Name',
  titlePlaceholder = 'Official Title / Designation',
  profileNoneLabel = 'Custom / No Saved Profile',
  isDarkPreview = false,
  allowDefaultFallback = false
}) => {
  const [mode, setMode] = useState<SignatureMode>(() => {
    if (customSignatureUrl) return 'draw';
    if (selectedProfileId) return 'profile';
    return 'profile';
  });
  const [inkColor, setInkColor] = useState<string>(isDarkPreview ? '#F8FAFC' : '#162A4D');
  const [autoCleanWhiteBg, setAutoCleanWhiteBg] = useState(true);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const padRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasInkRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isDarkPreview && inkColor === '#162A4D') {
      setInkColor('#F8FAFC');
    } else if (!isDarkPreview && inkColor === '#F8FAFC') {
      setInkColor('#162A4D');
    }
  }, [isDarkPreview]);

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getPadPoint(e);
    if (!pt) return;
    drawingRef.current = true;
    lastPointRef.current = pt;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = padRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      hasInkRef.current = true;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getPadPoint(e);
    const prev = lastPointRef.current;
    const ctx = padRef.current?.getContext('2d');
    if (!pt || !prev || !ctx) return;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
    hasInkRef.current = true;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    const canvas = padRef.current;
    if (canvas && hasInkRef.current) {
      onCustomSignatureUrlChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClearPad = () => {
    const canvas = padRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasInkRef.current = false;
    onCustomSignatureUrlChange('');
  };

  const handleUploadFile = (file?: File | null) => {
    setUploadError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setUploadError('Please upload a PNG, JPG, or WEBP signature image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('Image is too large (max 4 MB).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const pngData = autoCleanWhiteBg
          ? removeLightBackgroundToTransparent(img)
          : convertImageToPngDataUrl(img);
        if (pngData) {
          onCustomSignatureUrlChange(pngData);
        } else {
          setUploadError('Could not process that image. Please try another file.');
        }
      };
      img.onerror = () => setUploadError('Could not read that image file.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const activeProfileImg = selectedProfileId ? sigImages[selectedProfileId]?.sig : undefined;
  const effectivePreview =
    customSignatureUrl ||
    activeProfileImg ||
    (allowDefaultFallback && (!selectedProfileId || selectedProfileId === 'sig_exec_default')
      ? '/assets/minahil_signature.png'
      : '');

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
      <div>
        <h3 className="font-serif font-bold text-sm text-slate-900">{heading}</h3>
        {helperText && <p className="text-[11px] text-slate-500 mt-0.5">{helperText}</p>}
      </div>

      {/* Mode Switcher: Profile | Draw | Upload */}
      <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-1 rounded-lg">
        {[
          { id: 'profile' as const, label: 'Saved Profile', icon: UserCheck },
          { id: 'draw' as const, label: 'Draw Sign', icon: PenTool },
          { id: 'upload' as const, label: 'Upload Image', icon: Upload }
        ].map(opt => {
          const Icon = opt.icon;
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`py-1.5 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-indigo-950 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mode Content */}
      {mode === 'profile' && (
        <div className="space-y-1.5">
          <select
            value={selectedProfileId}
            onChange={e => {
              const id = e.target.value;
              onSelectProfileId(id);
              if (id && customSignatureUrl) {
                // Keep custom signature cleared when intentionally switching to a saved profile
                onCustomSignatureUrlChange('');
              }
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-xs"
          >
            <option value="">{profileNoneLabel}</option>
            {signatories.map(sig => (
              <option key={sig.id} value={sig.id}>
                {sig.name} — {sig.roleType}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400">
            Or switch to <strong>Draw Sign</strong> / <strong>Upload Image</strong> above to add your own signature directly.
          </p>
        </div>
      )}

      {mode === 'draw' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-slate-500">Ink:</span>
              {INK_COLORS.map(c => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  onClick={() => setInkColor(c.value)}
                  className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                    inkColor === c.value ? 'ring-2 ring-indigo-600 scale-110 border-white' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={handleClearPad}
              className="px-2 py-1 rounded-md text-[10.5px] font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
            >
              <Eraser className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
          <div
            className={`rounded-lg border-2 border-dashed overflow-hidden ${
              isDarkPreview ? 'border-amber-400/50 bg-slate-900' : 'border-slate-300 bg-white'
            }`}
          >
            <canvas
              ref={padRef}
              width={520}
              height={160}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-24 touch-none cursor-crosshair block"
            />
          </div>
          <p className="text-[10px] text-slate-400">
            Draw with mouse or finger — updates live on the certificate preview immediately.
          </p>
        </div>
      )}

      {mode === 'upload' && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[10.5px] text-slate-700 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={autoCleanWhiteBg}
              onChange={e => setAutoCleanWhiteBg(e.target.checked)}
            />
            <span className="inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-600" />
              Auto-remove white paper background
            </span>
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={e => {
              handleUploadFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-3 px-3 rounded-lg border-2 border-dashed border-slate-300 hover:border-indigo-500 bg-white text-slate-700 hover:text-indigo-900 font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Choose Signature Image (PNG / JPG / WEBP)</span>
          </button>
          {uploadError && <p className="text-[10.5px] text-red-600 font-medium">{uploadError}</p>}
        </div>
      )}

      {/* Active Signature Thumbnail Preview */}
      {effectivePreview && (
        <div className="rounded-lg border border-slate-200 bg-white p-2 flex items-center justify-between gap-2">
          <div
            className={`h-10 flex-1 rounded flex items-center justify-center px-2 overflow-hidden ${
              isDarkPreview ? 'bg-slate-900' : 'bg-slate-50'
            }`}
          >
            <img
              src={effectivePreview}
              alt="Active signature preview"
              className="max-h-9 max-w-full object-contain"
            />
          </div>
          {customSignatureUrl && (
            <button
              type="button"
              onClick={() => {
                onCustomSignatureUrlChange('');
                handleClearPad();
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
              title="Remove custom signature"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Name & Official Designation */}
      <div className="grid grid-cols-1 gap-2 pt-1">
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Display Name</label>
          <input
            type="text"
            value={name}
            onChange={e => onNameChange(e.target.value)}
            placeholder={namePlaceholder}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Official Designation Title</label>
          <input
            type="text"
            value={title}
            onChange={e => onTitleChange(e.target.value)}
            placeholder={titlePlaceholder}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
          />
        </div>
      </div>
    </div>
  );
};
