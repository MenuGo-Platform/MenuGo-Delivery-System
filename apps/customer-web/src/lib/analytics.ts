import { supabase } from './supabase';

const CONSENT_KEY = 'dms-website-analytics-consent-v1';
const VISITOR_KEY = 'dms-website-analytics-visitor-v1';
const SESSION_KEY = 'dms-website-analytics-session-v1';

type AnalyticsEvent = 'page_view' | 'restaurant_list_view' | 'restaurant_open' | 'add_to_cart' | 'checkout_start';

export type AnalyticsConsent = 'accepted' | 'rejected' | null;

export function readAnalyticsConsent(): AnalyticsConsent {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
}

export function saveAnalyticsConsent(value: Exclude<AnalyticsConsent, null>) {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
    if (value === 'rejected') {
      window.localStorage.removeItem(VISITOR_KEY);
      window.sessionStorage.removeItem(SESSION_KEY);
    }
  } catch { /* Storage may be unavailable. */ }
}

function getOrCreateId(storage: Storage, key: string): string | null {
  try {
    const existing = storage.getItem(key);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
    storage.setItem(key, id);
    return id;
  } catch {
    return null;
  }
}

export function getAnalyticsIdentity() {
  try {
    const visitorKey = getOrCreateId(window.localStorage, VISITOR_KEY);
    const sessionKey = getOrCreateId(window.sessionStorage, SESSION_KEY);
    return visitorKey && sessionKey ? { visitorKey, sessionKey } : null;
  } catch {
    // Some browsers block storage access entirely; analytics must fail closed.
    return null;
  }
}

function classifyDevice(): 'mobile' | 'tablet' | 'desktop' | 'unknown' {
  const ua = navigator.userAgent || '';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return 'mobile';
  if (ua) return 'desktop';
  return 'unknown';
}

function classifyBrowser(): 'chrome' | 'safari' | 'firefox' | 'edge' | 'other' {
  const ua = navigator.userAgent || '';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox\//i.test(ua)) return 'firefox';
  if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) return 'chrome';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'safari';
  return 'other';
}

function campaignValue(name: string) {
  const value = new URL(window.location.href).searchParams.get(name);
  return value ? value.slice(0, 100) : null;
}

function referrerHost() {
  try { return document.referrer ? new URL(document.referrer).hostname.slice(0, 150) : null; }
  catch { return null; }
}

function trackingAllowed() {
  return readAnalyticsConsent() === 'accepted' && navigator.doNotTrack !== '1';
}

export async function trackCustomerAnalytics(eventType: AnalyticsEvent, restaurantId?: string | null) {
  if (!supabase || !trackingAllowed()) return;
  const identity = getAnalyticsIdentity();
  if (!identity) return;
  const { error } = await supabase.rpc('record_website_analytics_event', {
    p_event_type: eventType,
    p_visitor_key: identity.visitorKey,
    p_session_key: identity.sessionKey,
    p_path: window.location.pathname || '/',
    p_referrer_host: referrerHost() ?? undefined,
    p_utm_source: campaignValue('utm_source') ?? undefined,
    p_utm_medium: campaignValue('utm_medium') ?? undefined,
    p_utm_campaign: campaignValue('utm_campaign') ?? undefined,
    p_device_type: classifyDevice(),
    p_browser_family: classifyBrowser(),
    p_restaurant_id: restaurantId ?? undefined,
    p_analytics_consent: true,
  });
  if (error) console.debug('Website analytics event was not stored.', error.message);
}

export async function trackCustomerOrderConversion(orderId: string) {
  if (!supabase || !orderId || !trackingAllowed()) return;
  const identity = getAnalyticsIdentity();
  if (!identity) return;
  const { error } = await supabase.rpc('customer_record_website_order_conversion', {
    p_order_id: orderId,
    p_visitor_key: identity.visitorKey,
    p_session_key: identity.sessionKey,
    p_analytics_consent: true,
  });
  if (error) console.debug('Website order attribution was not stored.', error.message);
}

export function getAnalyticsTrackingContext() {
  if (!trackingAllowed()) return null;
  const identity = getAnalyticsIdentity();
  return identity ? { ...identity, deviceType: classifyDevice(), browserFamily: classifyBrowser() } : null;
}
