import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import katex from 'katex';
import { CheckCircle2, AlertCircle, Info, X, BookOpen } from 'lucide-react';
import { apiFetchBlobUrl } from '../../lib/api.ts';
import type { SchoolProfile } from '../../types/sipena.ts';
import { STATUS_LABELS } from '../../types/sipena.ts';

export const DEFAULT_EMBLEM_URL = '/src/assets/images/sipena_emblem_1796567984101.jpg';
export const LOGIN_BACKDROP_URL = '/src/assets/images/login_hall_backdrop_1796567985196.jpg';

// --- TOAST SYSTEM ---
interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

const ToastContext = createContext<{
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
} | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }, 4200);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-lg border shadow-lg text-sm transition-all bg-white ${
              item.type === 'success'
                ? 'border-emerald-200 text-slate-900'
                : item.type === 'error'
                  ? 'border-red-200 text-slate-900'
                  : 'border-slate-200 text-slate-900'
            }`}
          >
            {item.type === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            )}
            {item.type === 'error' && (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            )}
            {item.type === 'info' && (
              <Info className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{item.message}</span>
            <button
              type="button"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
              className="text-slate-400 hover:text-slate-700 p-0.5"
              aria-label="Tutup notifikasi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

// --- SCHOOL CREST WITH MANDATORY FALLBACK ---
export const SchoolCrest: React.FC<{
  school: SchoolProfile | null;
  sizeClass?: string;
  className?: string;
}> = ({ school, sizeClass = 'w-10 h-10', className = '' }) => {
  const [imgError, setImgError] = useState(false);
  const src =
    school?.logoData && school.logoData.startsWith('data:image/')
      ? school.logoData
      : DEFAULT_EMBLEM_URL;

  useEffect(() => {
    setImgError(false);
  }, [src]);

  if (imgError) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-[#0B1F3A] border border-[#C9971A]/50 flex items-center justify-center shrink-0 ${className}`}
        aria-label="Logo SMP Negeri 2 Darmaraja"
      >
        <BookOpen className="w-1/2 h-1/2 text-[#EAB308]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Logo ${school?.name || 'SMP Negeri 2 Darmaraja'}`}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${sizeClass} rounded-lg object-cover shrink-0 border border-[#C9971A]/30 bg-[#0B1F3A] ${className}`}
    />
  );
};

// --- MODAL ---
export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-xl', children, footer }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4 overflow-y-auto no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white border border-slate-200 rounded-xl shadow-xl w-full ${maxWidth} flex flex-col max-h-[90vh]`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#0B1F3A] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100 transition-colors shrink-0"
            aria-label="Tutup dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 rounded-b-xl flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

// --- CONFIRM DIALOG ---
export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Konfirmasi',
  danger = false,
  loading = false,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title={title}
    maxWidth="max-w-md"
    footer={
      <>
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
            danger
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
          }`}
        >
          {loading ? 'Memproses...' : confirmLabel}
        </button>
      </>
    }
  >
    <p className="text-sm text-slate-600 leading-relaxed">{message}</p>
  </Modal>
);

// --- EMPTY STATE ---
export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-14 px-6 border border-dashed border-slate-300 rounded-xl bg-white">
    {icon && (
      <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mb-3.5">
        {icon}
      </div>
    )}
    <h4 className="text-sm font-semibold text-[#0B1F3A]">{title}</h4>
    <p className="text-xs text-slate-500 mt-1 max-w-md leading-relaxed">{description}</p>
    {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
  </div>
);

// --- ZERO-PILL SEMANTIC STATUS TEXT ---
export const StatusText: React.FC<{ status: string; label?: string }> = ({ status, label }) => {
  const text = label || STATUS_LABELS[status] || status;
  let color = 'text-slate-600';
  if (['published', 'ongoing', 'approved', 'submitted', 'graded', 'aktif', 'hadir', 'tuntas'].includes(status)) {
    color = 'text-emerald-700 font-medium';
  } else if (['completed', 'auto_submitted'].includes(status)) {
    color = 'text-[#1D4ED8] font-medium';
  } else if (['pending_approval', 'pending_grading', 'in_progress', 'reset', 'izin', 'sakit'].includes(status)) {
    color = 'text-amber-700 font-medium';
  } else if (['returned', 'nonaktif', 'alpa', 'expired', 'belum_tuntas'].includes(status)) {
    color = 'text-red-700 font-medium';
  }
  return <span className={`text-xs whitespace-nowrap ${color}`}>{text}</span>;
};

// --- SAFE KATEX MATH TEXT RENDERER (NO dangerouslySetInnerHTML) ---
const KatexNode: React.FC<{ formula: string; displayMode: boolean }> = ({
  formula,
  displayMode,
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      katex.render(formula, ref.current, {
        displayMode,
        throwOnError: false,
        trust: false,
        strict: false,
      });
    } catch {
      ref.current.textContent = formula;
    }
  }, [formula, displayMode]);

  return (
    <span
      ref={ref}
      className={displayMode ? 'block my-2 overflow-x-auto' : 'inline-block align-middle'}
    />
  );
};

export const MathText: React.FC<{ text: string; className?: string }> = ({
  text,
  className = '',
}) => {
  if (!text) return null;
  // Split on $$...$$ (display math) and $...$ (inline math)
  const parts = text.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, idx) => {
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          return <KatexNode key={idx} formula={part.slice(2, -2).trim()} displayMode />;
        }
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <KatexNode key={idx} formula={part.slice(1, -1).trim()} displayMode={false} />;
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};

// --- AUTHENTICATED MEDIA RENDERER (Image & Audio from PostgreSQL) ---
export const AuthMedia: React.FC<{
  mediaId: number;
  mediaType: 'image' | 'audio' | string;
  fileName: string;
  caption?: string | null;
  className?: string;
}> = ({ mediaId, mediaType, fileName, caption, className = '' }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let created: string | null = null;
    apiFetchBlobUrl(`/api/questions/media/${mediaId}`)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        created = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [mediaId]);

  if (failed) {
    return (
      <div className="text-xs text-slate-500 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
        Media tidak dapat dimuat ({fileName})
      </div>
    );
  }
  if (!blobUrl) {
    return <div className="h-24 w-48 rounded-lg bg-slate-100 animate-pulse" />;
  }

  if (mediaType === 'audio') {
    return (
      <figure className={`my-2 p-3 border border-slate-200 rounded-lg bg-slate-50 ${className}`}>
        <audio controls src={blobUrl} className="w-full h-9" />
        {(caption || fileName) && (
          <figcaption className="text-xs text-slate-500 mt-1.5">{caption || fileName}</figcaption>
        )}
      </figure>
    );
  }

  return (
    <figure className={`my-2 ${className}`}>
      <img
        src={blobUrl}
        alt={caption || fileName}
        referrerPolicy="no-referrer"
        className="max-h-80 rounded-lg border border-slate-200 object-contain bg-white"
      />
      {caption && <figcaption className="text-xs text-slate-500 mt-1">{caption}</figcaption>}
    </figure>
  );
};

// --- FORMAT DATE HELPERS ---
export function formatDateTimeId(val: string | Date | null | undefined): string {
  if (!val) return '-';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toDatetimeLocalInput(val: string | Date | null | undefined): string {
  if (!val) return '';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
