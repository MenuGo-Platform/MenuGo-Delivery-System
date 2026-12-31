import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

type ToastKind = 'success' | 'error' | 'warning' | 'info';
type ToastItem = { id: number; title: string; message: string; kind: ToastKind };
type DialogRequest = {
  kind: 'confirm' | 'prompt';
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  placeholder?: string;
  fieldLabel?: string;
  initialValue?: string;
  required?: boolean;
  multiline?: boolean;
};
type FeedbackApi = {
  notify: (message: string, kind?: ToastKind, title?: string) => void;
  confirm: (request: Omit<DialogRequest, 'kind'>) => Promise<boolean>;
  prompt: (request: Omit<DialogRequest, 'kind'>) => Promise<string | null>;
};
type PendingDialog = DialogRequest & { resolve: (value: boolean | string | null) => void };

const FeedbackContext = createContext<FeedbackApi | null>(null);
let toastSequence = 0;

export function useAppFeedback(): FeedbackApi {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useAppFeedback must be used inside FeedbackProvider');
  return value;
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<PendingDialog | null>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [dialogError, setDialogError] = useState('');
  const toastTimers = useRef<Map<number, number>>(new Map());

  // إصلاح TypeScript: السماح بتعيين null أو عنصر HTML إلى current
  const inputRef = useRef<
    HTMLInputElement | HTMLTextAreaElement | null
  >(null);

  const activeDialogRef = useRef<PendingDialog | null>(null);

  const notify = useCallback((message: string, kind: ToastKind = 'info', title?: string) => {
    if (!message?.trim()) return;
    const id = ++toastSequence;
    const defaultTitles: Record<ToastKind, string> = {
      success: 'تم بنجاح', error: 'تعذر إكمال العملية', warning: 'يرجى الانتباه', info: 'معلومة',
    };
    setToasts(current => [...current.slice(-3), { id, title: title || defaultTitles[kind], message, kind }]);
    const timer = window.setTimeout(() => {
      setToasts(current => current.filter(item => item.id !== id));
      toastTimers.current.delete(id);
    }, kind === 'error' ? 7000 : 4600);
    toastTimers.current.set(id, timer);
  }, []);

  const openDialog = useCallback((request: DialogRequest) => new Promise<boolean | string | null>(resolve => {
    setDialogValue(request.initialValue ?? '');
    setDialogError('');
    const pending = { ...request, resolve };
    activeDialogRef.current = pending;
    setDialog(pending);
  }), []);

  const confirm = useCallback((request: Omit<DialogRequest, 'kind'>) =>
    openDialog({ ...request, kind: 'confirm' }).then(value => value === true), [openDialog]);

  const prompt = useCallback((request: Omit<DialogRequest, 'kind'>) =>
    openDialog({ ...request, kind: 'prompt', required: request.required ?? true }).then(value => typeof value === 'string' ? value : null), [openDialog]);

  const closeDialog = useCallback((value: boolean | string | null) => {
    const pending = activeDialogRef.current;
    activeDialogRef.current = null;
    if (pending) pending.resolve(value);
    setDialog(null);
    setDialogError('');
  }, []);

  useEffect(() => {
    const invalidForms = new WeakSet<HTMLFormElement>();

    const handleInvalid = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
      event.preventDefault();
      const form = target.form;
      if (form && invalidForms.has(form)) return;
      if (form) {
        invalidForms.add(form);
        queueMicrotask(() => invalidForms.delete(form));
      }

      const label = target.labels?.[0]?.innerText?.replace(/\s+/g, ' ').trim();
      let message = 'يرجى مراجعة البيانات المدخلة.';

      if (target.validity.valueMissing) message = label ? `يرجى استكمال حقل «${label}».` : 'يرجى استكمال الحقل المطلوب.';
      else if (target.validity.typeMismatch) message = target.type === 'email' ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'صيغة البيانات المدخلة غير صحيحة.';
      else if (target.validity.rangeUnderflow || target.validity.rangeOverflow) message = 'القيمة المدخلة خارج النطاق المسموح.';
      else if (target.validity.tooShort || target.validity.tooLong) message = 'طول النص المدخل غير مناسب.';
      else if (target.validity.patternMismatch) message = 'صيغة البيانات المدخلة لا تطابق المطلوب.';

      notify(message, 'warning', 'تحقق من البيانات');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    const handleOffline = () => notify('انقطع اتصال الإنترنت. بعض العمليات قد لا تعمل حتى عودة الاتصال.', 'warning', 'الاتصال غير متاح');
    const handleOnline = () => notify('عاد الاتصال بالإنترنت.', 'success', 'تم استعادة الاتصال');

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dialog) closeDialog(null);
    };

    document.addEventListener('invalid', handleInvalid, true);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('keydown', handleKey);

    return () => {
      document.removeEventListener('invalid', handleInvalid, true);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('keydown', handleKey);
    };
  }, [notify, dialog, closeDialog]);

  useEffect(() => {
    if (dialog) inputRef.current?.focus();
  }, [dialog]);

  useEffect(() => () => {
    toastTimers.current.forEach(timer => window.clearTimeout(timer));
    toastTimers.current.clear();
  }, []);

  const value: FeedbackApi = { notify, confirm, prompt };

  return <FeedbackContext.Provider value={value}>
    {children}

    <div className="app-toast-region" aria-live="polite" aria-relevant="additions text">
      {toasts.map(item => <article className={`app-toast app-toast-${item.kind}`} key={item.id} role={item.kind === 'error' ? 'alert' : 'status'}>
        <span className="app-toast-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            {item.kind === 'success' ? <path d="m5 12 4 4L19 6" /> : item.kind === 'error' ? <><path d="M12 8v5" /><path d="M12 17h.01" /></> : item.kind === 'warning' ? <><path d="M12 3 2.8 19h18.4L12 3Z" /><path d="M12 9v4" /><path d="M12 16h.01" /></> : <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></>}
          </svg>
        </span>
        <div><strong>{item.title}</strong><p>{item.message}</p></div>
        <button type="button" className="app-toast-close" aria-label="إغلاق التنبيه" onClick={() => setToasts(current => current.filter(toast => toast.id !== item.id))}>×</button>
      </article>)}
    </div>

    {dialog && <div className="app-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(null); }}>
      <section className="app-dialog" role="dialog" aria-modal="true" aria-labelledby="app-dialog-title">
        <div className="app-dialog-symbol" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            {dialog.danger ? <><path d="M12 3 2.8 19h18.4L12 3Z" /><path d="M12 9v4" /><path d="M12 16h.01" /></> : dialog.kind === 'prompt' ? <><path d="m15 5 4 4" /><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z" /></> : <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.3 2.3 0 1 1 4.1 1.4c-1.1 1.1-1.9 1.3-1.9 3" /><path d="M12 17h.01" /></>}
          </svg>
        </div>
        <h2 id="app-dialog-title">{dialog.title}</h2>
        <p>{dialog.message}</p>

        {dialog.kind === 'prompt' && <label className="app-dialog-field">
          <span>{dialog.fieldLabel || 'التفاصيل'}</span>
          {dialog.multiline
            ? <textarea ref={node => { inputRef.current = node; }} rows={4} value={dialogValue} placeholder={dialog.placeholder} onChange={event => setDialogValue(event.target.value)} />
            : <input ref={node => { inputRef.current = node; }} value={dialogValue} placeholder={dialog.placeholder} onChange={event => setDialogValue(event.target.value)} />}
        </label>}

        {dialogError && <small className="app-dialog-error">{dialogError}</small>}

        <div className="app-dialog-actions">
          <button type="button" className="app-dialog-cancel" onClick={() => closeDialog(null)}>{dialog.cancelLabel || 'إلغاء'}</button>
          <button type="button" className={dialog.danger ? 'app-dialog-danger' : 'app-dialog-confirm'} onClick={() => {
            if (dialog.kind === 'prompt') {
              if (dialog.required && !dialogValue.trim()) {
                setDialogError('هذا الحقل مطلوب لإكمال العملية.');
                return;
              }
              closeDialog(dialogValue.trim());
            } else {
              closeDialog(true);
            }
          }}>{dialog.confirmLabel || (dialog.kind === 'prompt' ? 'حفظ ومتابعة' : 'تأكيد')}</button>
        </div>
      </section>
    </div>}
  </FeedbackContext.Provider>;
}
