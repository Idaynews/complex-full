import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eraser, PenLine, X } from 'lucide-react';
import { formatDateTimeFr, formatFcfa } from '../utils/format';

export function isSafeSignatureDataUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url.trim());
}

interface SignaturePadProps {
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
  label?: string;
}

export function SignaturePad({
  onChange,
  disabled = false,
  label,
}: SignaturePadProps) {
  const { t } = useTranslation();
  const resolvedLabel = label ?? t('uiShared.signaturePad.defaultLabel');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [hasStroke, setHasStroke] = useState(false);

  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  useEffect(() => {
    setupCanvas();
  }, [setupCanvas]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    lastPointRef.current = pt;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    const pt = getPoint(e);
    const prev = lastPointRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx || !prev) return;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPointRef.current = pt;
  };

  const commitSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      onChange(dataUrl);
    } catch {
      onChange(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    commitSignature();
  };

  const handleClear = () => {
    setupCanvas();
    setHasStroke(false);
    onChange(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--rm-ink)]">
          <PenLine className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
          <span>{resolvedLabel}</span>
        </span>
        <button
          type="button"
          onClick={handleClear}
          disabled={disabled || !hasStroke}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2 py-1 text-[11px] font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] disabled:opacity-40 cursor-pointer"
        >
          <Eraser className="w-3 h-3" />
          <span>{t('uiShared.signaturePad.clear')}</span>
        </button>
      </div>
      <div className="relative rounded-lg border border-dashed border-[var(--rm-accent-border)] bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label={resolvedLabel}
          className="block w-full h-32 touch-none cursor-crosshair"
        />
        {!hasStroke && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 select-none">
            <PenLine className="w-5 h-5 mb-1 opacity-50" />
            <span className="text-[11px] font-medium">
              {t('uiShared.signaturePad.hint')}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-4 bottom-5 border-b border-slate-200" />
      </div>
    </div>
  );
}

interface SignatureViewerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  amountXof: number;
  signatureDataUrl?: string | null;
  signedByName?: string | null;
  signedAt?: string | null;
}

export function SignatureViewerModal({
  open,
  onClose,
  title,
  amountXof,
  signatureDataUrl,
  signedByName,
  signedAt,
}: SignatureViewerModalProps) {
  const { t } = useTranslation();
  if (!open || !isSafeSignatureDataUrl(signatureDataUrl)) return null;

  const signerName = signedByName || t('uiShared.signaturePad.defaultSigner');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1413]/60 backdrop-blur-[2px] flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t('uiShared.signaturePad.viewerAria')}
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[var(--rm-accent)]">
              {t('uiShared.signaturePad.viewerSubtitle')}
            </p>
            <h3 className="text-base font-semibold text-[var(--rm-ink)] mt-0.5">
              {title}
            </h3>
            <p className="text-xs font-semibold text-[var(--rm-ink-muted)] mt-0.5 tabular-nums">
              {t('uiShared.signaturePad.chargedAmount')}{' '}
              <strong className="text-[var(--rm-ink)]">{formatFcfa(amountXof)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('uiShared.signaturePad.closeAria')}
            className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--rm-border)] bg-white p-3">
          <img
            src={signatureDataUrl}
            alt={t('uiShared.signaturePad.alt', { name: signerName })}
            className="w-full h-36 object-contain"
          />
        </div>

        <div className="flex items-center justify-between text-xs text-[var(--rm-ink-muted)] border-t border-[var(--rm-border)] pt-3">
          <span>
            {t('uiShared.signaturePad.signedBy')}{' '}
            <strong className="text-[var(--rm-ink)]">{signerName}</strong>
          </span>
          <span className="tabular-nums">
            {signedAt ? formatDateTimeFr(signedAt) : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
