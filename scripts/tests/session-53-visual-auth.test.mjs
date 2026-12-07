import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const app = readFileSync(new URL('../../apps/customer-web/src/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../apps/customer-web/src/styles.css', import.meta.url), 'utf8');

assert.match(app, /className="header-auth-trigger"[\s\S]*?تسجيل الدخول/);
assert.match(app, /className="auth-dialog-backdrop"/);
assert.match(app, /role="dialog" aria-modal="true"/);
assert.match(app, /authMode === 'register' \? 'إنشاء حساب عميل جديد' : 'تسجيل الدخول'/);
assert.doesNotMatch(app, /className="auth-card"><h2>/);
assert.doesNotMatch(app, /className="privacy-preferences"/);
assert.match(app, /analyticsConsent === null && <aside className="analytics-consent"/);
assert.match(css, /Session 53 — MenuGo crystal-glass visual refresh/);
assert.match(css, /backdrop-filter:blur\(20px\)/);
assert.match(css, /--mg-primary:#6550a5/);
console.log('Session 53 static checks passed.');
