import React, { useRef, useState } from 'react';
import { Upload, PenTool, Trash2, Check, X, Loader2 } from 'lucide-react';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';

interface GuestSignatureInputProps {
  value: string;
  onChange: (url: string) => void;
  suggestedName?: string;
  label?: string;
  dark?: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode signature image.'));
    img.src = src;
  });
}

/**
 * Crops any empty transparent margins and, when cleanBackground=true and the image
 * has a light/white paper background, removes the paper background smoothly to produce
 * a crisp transparent PNG signature asset.
 */
async function processSignatureCanvas(
  sourceCanvas: HTMLCanvasElement,
  cleanBackground: boolean
): Promise<string> {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas not supported in this browser.');

  const imageData = ctx.getImageData(0, 0, w, h);
  const px = imageData.data;

  let hasTransparency = false;
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] < 250) {
      hasTransparency = true;
      break;
    }
  }

  if (cleanBackground && !hasTransparency) {
    const corners = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4
    ];
    let bright = 0;
    corners.forEach(c => {
      bright += Math.min(px[c], px[c + 1], px[c + 2]);
    });
    bright /= corners.length;

    if (bright > 170) {
      const hi = 235;
      const lo = 150;
      for (let i = 0; i < px.length; i += 4) {
        const minc = Math.min(px[i], px[i + 1], px[i + 2]);
        if (minc >= hi) {
          px[i + 3] = 0;
        } else if (minc > lo) {
          const a = (hi - minc) / (hi - lo);
          px[i + 3] = Math.round(px[i + 3] * a);
        }
      }
    }
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) {
    throw new Error('No signature ink detected. Draw or upload a dark-ink signature on a light background.');
  }

  const padX = Math.round((maxX - minX + 1) * 0.04) + 4;
  const padY = Math.round((maxY - minY + 1) * 0.04) + 4;
  minX = Math.max(0, minX - padX);
  minY = Math.max(0, minY - padY);
  maxX = Math.min(w - 1, maxX + padX);
  maxY = Math.min(h - 1, maxY + padY);

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;

  ctx.putImageData(imageData, 0, 0);
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas export failed.');
  octx.drawImage(sourceCanvas, minX, minY, cw, ch, 0, 0, cw, ch);
  return out.toDataURL('image/png');
}

export const GuestSignatureInput: React.FC<GuestSignatureInputProps> = ({
  value,
  onChange,
  suggestedName = 'guest-speaker-signature',
  label = 'Guest Speaker Signature Image',
  dark = false
}) => {
  const { addToast } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawnStroke, setHasDrawnStroke] = useState(false);

  const uploadProcessedSignature = async (pngDataUrl: string) => {
    try {
      const res = await authFetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: pngDataUrl,
          suggestedName: `${suggestedName || 'guest-speaker'}-signature`,
          entityType: 'event'
        })
      });
      const data = await res.json();
      if (res.ok && data?.url) {
        onChange(data.url);
        addToast('Guest speaker signature uploaded and background cleaned.', 'success');
        return;
      }
    } catch {
      /* fallback to inline data URL below */
    }
    onChange(pngDataUrl);
    addToast('Guest speaker signature saved.', 'success');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      addToast('Please select a PNG, JPG, or WEBP signature image.', 'error');
      return;
    }

    setUploading(true);
    try {
      const rawUrl = await readFileAsDataUrl(file);
      const img = await loadHtmlImage(rawUrl);
      const maxSide = 900;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported.');
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const cleanedPng = await processSignatureCanvas(canvas, true);
      await uploadProcessedSignature(cleanedPng);
    } catch (err: any) {
      addToast(err?.message || 'Could not process signature image.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const getPadCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / (rect.width || 1)) * canvas.width,
      y: ((e.clientY - rect.top) / (rect.height || 1)) * canvas.height
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPadCoords(e);
    ctx.strokeStyle = '#162A4D';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setIsDrawing(true);
    setHasDrawnStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = padCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getPadCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const clearPad = () => {
    const canvas = padCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawnStroke(false);
  };

  const saveDrawnPad = async () => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    setUploading(true);
    try {
      const croppedPng = await processSignatureCanvas(canvas, false);
      await uploadProcessedSignature(croppedPng);
      setDrawOpen(false);
      setHasDrawnStroke(false);
    } catch (err: any) {
      addToast(err?.message || 'Please draw a signature first.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const labelCls = dark ? 'text-slate-300 font-semibold' : 'text-slate-700 font-semibold';
  const btnSecondaryCls = dark
    ? 'bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-600'
    : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className={`text-xs ${labelCls}`}>{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${btnSecondaryCls}`}
          >
            {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
            <span>{uploading ? 'Processing...' : 'Upload Image'}</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => setDrawOpen(v => !v)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
              drawOpen
                ? 'bg-amber-400 text-slate-950 border border-amber-400'
                : btnSecondaryCls
            }`}
          >
            <PenTool className="w-3 h-3" />
            <span>{drawOpen ? 'Hide Pad' : 'Draw Signature'}</span>
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 border border-rose-500/30 inline-flex items-center gap-1 cursor-pointer"
              title="Remove signature"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {drawOpen && (
        <div
          className={`p-2.5 rounded-xl border space-y-2 ${
            dark ? 'bg-slate-900 border-slate-600' : 'bg-white border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className={dark ? 'text-slate-400' : 'text-slate-500'}>
              Draw the guest speaker&apos;s signature below using mouse or touch:
            </span>
            <button
              type="button"
              onClick={() => setDrawOpen(false)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="Close drawing pad"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="rounded-lg bg-[#FBF9F5] border border-dashed border-amber-400/70 overflow-hidden">
            <canvas
              ref={padCanvasRef}
              width={560}
              height={160}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-24 cursor-crosshair touch-none block"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={clearPad}
              className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-600 text-[11px] font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Clear Pad
            </button>
            <button
              type="button"
              disabled={!hasDrawnStroke || uploading}
              onClick={saveDrawnPad}
              className="px-3 py-1 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Check className="w-3 h-3" />
              <span>Use Drawn Signature</span>
            </button>
          </div>
        </div>
      )}

      {value ? (
        <div
          className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border ${
            dark ? 'bg-[#FBF9F5] border-slate-600' : 'bg-[#FBF9F5] border-amber-200'
          }`}
        >
          <img
            src={value}
            alt="Guest speaker signature preview"
            className="h-10 max-w-[200px] object-contain"
          />
          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            <span>Signature Attached</span>
          </span>
        </div>
      ) : (
        <p className={`text-[11px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
          Optional: Upload a PNG/JPG photo of the guest speaker&apos;s signature (white paper background is automatically removed) or draw it above.
        </p>
      )}
    </div>
  );
};
