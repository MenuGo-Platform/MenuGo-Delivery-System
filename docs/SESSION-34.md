# الجلسة 34 — الحماية والأمان والاختبارات والاستعداد للاستعادة

## الهدف

تقوية الحماية الموجودة في المشروع دون إعادة بناء النظام أو تغيير تدفقات الطلبات والمالية. تركّز الجلسة على حماية سجلات التدقيق والأحداث التاريخية، والتأكد من تفعيل RLS، وتشديد نطاقات CORS في Cloudflare Worker، وإضافة فحوصات مصدر ثابتة وإجراءات موثقة للنسخ الاحتياطي والاستعادة.

## 1. حماية قاعدة البيانات وRLS

- أضيفت Migration `supabase/migrations/20261204003500_security_hardening.sql`.
- تفحص Migration جميع جداول `public` العادية والمقسمة، وتفعّل RLS على أي جدول لم يكن مفعّلاً.
- لا تضيف سياسات قراءة أو كتابة عامة جديدة. الجدول الذي لا يملك سياسة مطابقة يبقى محجوباً عن أدوار API وفق سلوك RLS الافتراضي.
- لم يتم تفعيل `FORCE ROW LEVEL SECURITY` بصورة شاملة، لأن ذلك قد يغيّر سلوك دوال `SECURITY DEFINER` الموثوقة ويعطل تدفقات النظام. يجب مراجعة كل جدول وسياسة على حدة قبل أي قرار إضافي.
- لا تعتبر حماية الواجهة أو إخفاء التبويب بديلاً عن RLS والتحقق داخل RPC.

## 2. حماية السجلات التاريخية

أضيف مانع على مستوى قاعدة البيانات يمنع `UPDATE` و`DELETE` و`TRUNCATE` على السجلات التالية:

- `audit_logs`
- `order_status_history`
- `driver_status_history`
- `order_note_history`
- `delivery_operations_events`
- `direct_delivery_events`
- `phone_order_events`
- `whatsapp_order_events`
- `system_setting_audit`
- `platform_revenue_settings_audit`
- `restaurant_commission_audit`
- `qr_scan_events`

كما أُزيلت صلاحيات الكتابة المباشرة وTRUNCATE من `public` و`anon` و`authenticated` على هذه الجداول، مع إبقاء صلاحيات القراءة الموجودة خاضعة لسياسات RLS. وتم تشديد صلاحيات `support_ticket_events` أيضاً؛ كانت تملك مسبقاً Trigger خاصاً يمنع التعديل والحذف.

تستمر عمليات الإضافة عبر دوال قاعدة البيانات الموثوقة والـTriggers الموجودة. ولا يغير هذا الإجراء سجلات قديمة ولا يحذف بيانات.

## 3. أمان API وCORS

- لم تعد واجهة `/delivery/quote` تقبل السماح الافتراضي `*`.
- يجب ضبط `CORS_ORIGIN` في Cloudflare Worker على أصل واحد أو أكثر، مفصولة بفواصل، مثل `https://customer.example,https://admin.example`.
- تتم مطابقة قيمة `Origin` مطابقة دقيقة مع القائمة.
- طلب `OPTIONS` من نطاق غير مسموح يُرفض.
- غياب قائمة النطاقات يجعل مسار التسعير يعيد `503` بدلاً من فتح CORS للجميع.
- طلبات الخادم إلى الخادم التي لا تحمل `Origin` لا تحصل على ترويسة CORS، لكنها ما زالت تحتاج إلى Bearer token صحيح.
- لا يوضع `SUPABASE_SERVICE_ROLE_KEY` في تطبيقات المتصفح أو الهاتف. يبقى في إعدادات الخادم السرية فقط.

## 4. فحص المصدر الثابت

أضيف الأمر:

```bash
pnpm audit:security
```

ويفحص:

- استبعاد ملفات `.env` و`.dev.vars` المحلية من المستودع.
- عدم وجود مراجع لمفتاح Supabase Service Role أو JWT-like credentials داخل تطبيقات المتصفح والهاتف.
- عدم وجود سماح CORS افتراضي بعلامة `*` في Worker.
- تغطية جداول التطبيق بمراجع تفعيل RLS.
- وجود حواجز السجلات التاريخية في Migration الجلسة 34.
- وجود `SET search_path` في تعريفات دوال `SECURITY DEFINER` ضمن ملفات Migration.

هذا فحص ساكن للمصدر، ولا يفحص الثغرات في المكتبات الخارجية ولا يثبت سلوك قاعدة البيانات الحية.

## 5. خطة النسخ الاحتياطي والاستعادة

أضيف الدليل `supabase/operations/BACKUP-RESTORE.md`. يشرح إنشاء نسخة PostgreSQL بصيغة مخصصة، وحفظها خارج مستودع الكود، وفحصها، وتجربة استعادتها على قاعدة اختبار منفصلة. كما يوضح أن نسخة قاعدة البيانات لا تكفي وحدها لحفظ ملفات Storage ومفاتيح الخدمات وإعدادات Auth وCloudflare.

## 6. الملفات

- `supabase/migrations/20261204003500_security_hardening.sql`
- `supabase/tests/SESSION-34-CHECKLIST.md`
- `supabase/tests/SESSION-34-DIAGNOSTICS.sql`
- `supabase/operations/BACKUP-RESTORE.md`
- `scripts/security-audit.mjs`
- `services/api/src/index.ts` — تشديد CORS
- `package.json` — أمر `audit:security`
- `.env.example` — توثيق قائمة CORS الدقيقة
- `README.md` — تحديث ملاحظات الحماية والتقدم

## 7. التحقق والقيود

تم تنفيذ فحص المصدر الثابت محلياً (7/7)، وفحص صياغة سكربت الفحص، وفحص صياغة TypeScript لملف Worker المعدّل دون أخطاء، وفحص إعداد `package.json`. اختبارات حزمة العملة نجحت 6/6 باستخدام إصدار TypeScript المتاح على بيئة التنفيذ دون إضافة تبعيات أو ملفات `node_modules` إلى المشروع.

لم يتم في هذه الجلسة:

- تطبيق Migration على مشروع Supabase حي أو محلي.
- تشغيل Postgres أو تنفيذ اختبارات RLS على مستخدمين بأدوار حقيقية.
- اختبار استعادة نسخة احتياطية على قاعدة Supabase ثانية.
- نشر Worker على Cloudflare أو اختبار CORS من متصفح فعلي.
- تنفيذ اختبار اختراق أو تدقيق شامل للمكتبات التابعة.
- بناء كل تطبيقات Vite وExpo؛ يلزم تثبيت تبعيات مساحة العمل لذلك.

لذلك هذه جلسة تقوية برمجية وفحوص مصدر وتوثيق، وليست شهادة بأن بيئة الإنتاج أصبحت آمنة أو جاهزة للإطلاق. يجب إكمال قوائم الاختبار على Supabase وCloudflare staging قبل الإنتاج.
