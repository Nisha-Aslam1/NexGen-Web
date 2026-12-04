import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, AlertCircle } from 'lucide-react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (errorCode?: string | number) => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
      getResponse: (widgetId?: string) => string | undefined;
    };
  }
}

export const FALLBACK_TURNSTILE_SITE_KEY =
  (import.meta as any).env?.VITE_TURNSTILE_SITE_KEY || '0x4AAAAAAGfx6RuOYb_qscTu';

interface TurnstileConfig {
  siteKey: string;
  serverConfigured: boolean;
}

let cachedConfigPromise: Promise<TurnstileConfig> | null = null;
let turnstileScriptPromise: Promise<void> | null = null;

export function fetchTurnstileConfig(): Promise<TurnstileConfig> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/turnstile/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => ({
        siteKey:
          (typeof data?.siteKey === 'string' && data.siteKey.trim()) ||
          FALLBACK_TURNSTILE_SITE_KEY,
        serverConfigured: Boolean(data?.serverConfigured)
      }))
      .catch(() => ({
        siteKey: FALLBACK_TURNSTILE_SITE_KEY,
        serverConfigured: false
      }));
  }
  return cachedConfigPromise;
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
    );

    const waitForReady = (attempts = 0) => {
      if (window.turnstile) {
        resolve();
        return;
      }
      if (attempts > 60) {
        reject(new Error('Turnstile API failed to initialize.'));
        return;
      }
      window.setTimeout(() => waitForReady(attempts + 1), 150);
    };

    if (existing) {
      waitForReady();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => waitForReady();
    script.onerror = () => reject(new Error('Unable to load Cloudflare Turnstile script.'));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export interface TurnstileStatusInfo {
  serverConfigured: boolean;
  verified: boolean;
  domainBlocked: boolean;
}

interface TurnstileWidgetProps {
  onTokenChange: (token: string) => void;
  resetSignal?: number;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  className?: string;
  onStatusChange?: (status: TurnstileStatusInfo) => void;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  onTokenChange,
  resetSignal = 0,
  action = 'submit',
  theme = 'light',
  size = 'normal',
  className = '',
  onStatusChange
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onStatusChangeRef = useRef(onStatusChange);

  const [siteKey, setSiteKey] = useState<string>(FALLBACK_TURNSTILE_SITE_KEY);
  const [serverConfigured, setServerConfigured] = useState<boolean>(false);
  const [verified, setVerified] = useState<boolean>(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [scriptLoadFailed, setScriptLoadFailed] = useState<boolean>(false);
  const [renderNonce, setRenderNonce] = useState<number>(0);

  onTokenChangeRef.current = onTokenChange;
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    let active = true;
    fetchTurnstileConfig().then((cfg) => {
      if (!active) return;
      setSiteKey(cfg.siteKey);
      setServerConfigured(cfg.serverConfigured);
      onStatusChangeRef.current?.({
        serverConfigured: cfg.serverConfigured,
        verified: false,
        domainBlocked: false
      });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const mountWidget = async () => {
      try {
        await loadTurnstileScript();
        if (cancelled || !containerRef.current || !window.turnstile) return;

        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }

        containerRef.current.innerHTML = '';
        setErrorCode(null);
        setScriptLoadFailed(false);

        const widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          size,
          callback: (token: string) => {
            if (cancelled) return;
            setVerified(true);
            setErrorCode(null);
            onTokenChangeRef.current(token);
            onStatusChangeRef.current?.({
              serverConfigured,
              verified: true,
              domainBlocked: false
            });
          },
          'expired-callback': () => {
            if (cancelled) return;
            setVerified(false);
            onTokenChangeRef.current('');
            onStatusChangeRef.current?.({
              serverConfigured,
              verified: false,
              domainBlocked: false
            });
          },
          'error-callback': (code?: string | number) => {
            if (cancelled) return;
            const codeStr = code !== undefined ? String(code) : 'unknown';
            setVerified(false);
            setErrorCode(codeStr);
            onTokenChangeRef.current('');
            const isDomainMismatch = codeStr === '110200' || codeStr === '110100';
            onStatusChangeRef.current?.({
              serverConfigured,
              verified: false,
              domainBlocked: isDomainMismatch
            });
          }
        });

        widgetIdRef.current = widgetId;
      } catch {
        if (!cancelled) {
          setScriptLoadFailed(true);
          onTokenChangeRef.current('');
        }
      }
    };

    mountWidget();

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, action, theme, size, renderNonce, serverConfigured]);

  useEffect(() => {
    if (resetSignal <= 0) return;
    setVerified(false);
    setErrorCode(null);
    onTokenChangeRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        setRenderNonce((n) => n + 1);
      }
    }
  }, [resetSignal]);

  const handleRetry = () => {
    setVerified(false);
    setErrorCode(null);
    setScriptLoadFailed(false);
    onTokenChangeRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {}
    }
    setRenderNonce((n) => n + 1);
  };

  const isPreviewHostIssue = errorCode === '110200' || errorCode === '110100';

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-col gap-2">
        <div
          ref={containerRef}
          className="min-h-[65px] flex items-center"
          aria-label="Cloudflare Turnstile human verification"
        />

        {verified && (
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            Human verification completed via Cloudflare Turnstile
          </p>
        )}

        {(errorCode || scriptLoadFailed) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-800">
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
              {scriptLoadFailed
                ? 'Security widget could not load. Please check your connection and retry.'
                : isPreviewHostIssue && !serverConfigured
                  ? 'Turnstile widget is bound to nexgencouncil.bond (preview host verification bypassed until production secret is set).'
                  : `Verification check encountered an error${errorCode ? ` (${errorCode})` : ''}. Please retry.`}
            </span>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1 font-semibold text-amber-900 hover:text-amber-700 underline underline-offset-2"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
