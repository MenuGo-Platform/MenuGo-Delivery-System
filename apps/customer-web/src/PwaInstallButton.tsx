import { useEffect, useState } from 'react';
import { useAppFeedback } from '@delivery/ui';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

export default function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const { notify } = useAppFeedback();

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setHelpOpen(false);
      notify('أصبح MenuGo مثبتاً على جهازك. يمكنك فتحه من الشاشة الرئيسية.', 'success', 'تم تثبيت التطبيق');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [notify]);

  async function install() {
    if (installed) return;
    if (!installPrompt) {
      setHelpOpen(true);
      return;
    }
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        setInstallPrompt(null);
        notify('تمت إضافة MenuGo إلى جهازك.', 'success', 'تم التثبيت');
      } else {
        notify('يمكنك تثبيت MenuGo لاحقاً من قائمة المتصفح.', 'info', 'التثبيت متاح لاحقاً');
      }
    } catch {
      setHelpOpen(true);
    } finally {
      setInstalling(false);
    }
  }

  if (installed) return null;
  const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  return <>
    <button type="button" className="pwa-install-button" onClick={() => void install()} disabled={installing}>
      <span aria-hidden="true">⇩</span>{installing ? 'جارٍ تجهيز التطبيق...' : 'تحميل التطبيق'}
    </button>
    {helpOpen && <div className="pwa-help-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHelpOpen(false); }}>
      <section className="pwa-help-card" role="dialog" aria-modal="true" aria-labelledby="pwa-help-title">
        <button type="button" className="pwa-help-close" aria-label="إغلاق" onClick={() => setHelpOpen(false)}>×</button>
        <img src={`${import.meta.env.BASE_URL}brand/menugo-mark.png`} alt="" />
        <p className="eyebrow">تطبيق MenuGo</p>
        <h2 id="pwa-help-title">أضف MenuGo إلى جهازك</h2>
        {isAppleMobile ? <ol>
          <li>اضغط زر المشاركة في شريط المتصفح.</li>
          <li>اختر «إضافة إلى الشاشة الرئيسية».</li>
          <li>اضغط «إضافة» لظهور أيقونة MenuGo على جهازك.</li>
        </ol> : <ol>
          <li>افتح قائمة المتصفح من النقاط الثلاث.</li>
          <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
          <li>أكد التثبيت، وستظهر أيقونة MenuGo بين تطبيقاتك.</li>
        </ol>}
        <p className="pwa-help-note">قد تختلف تسمية الخيار حسب الجهاز والمتصفح. يتطلب التثبيت فتح الموقع عبر اتصال آمن HTTPS.</p>
        <button type="button" className="pwa-help-primary" onClick={() => setHelpOpen(false)}>حسناً</button>
      </section>
    </div>}
  </>;
}
