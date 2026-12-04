# الجلسة 37 — الإشعارات والتكاملات الخارجية والأتمتة

## النطاق المنفذ

أُضيف مركز موحد لإدارة قنوات الإشعارات الخارجية مع الإبقاء على الإشعارات داخل المنصة مستقلة. القنوات الخارجية هي Push عبر Expo، وSMS عبر Twilio، والبريد الإلكتروني عبر SendGrid، وWhatsApp Business Cloud API عبر Meta. جميع القنوات تبدأ متوقفة وغير موثقة، ولا يمكن اعتماد القناة `verified` إلا بعد نجاح رسالة اختبار مرسلة إلى حساب المدير خلال آخر 24 ساعة.

### المكونات

- Migration: `supabase/migrations/20261204003700_notification_center_and_integrations.sql`.
- لوحة الإدارة: `apps/admin-web/src/NotificationCenter.tsx`.
- تفضيلات العميل: `apps/customer-web/src/NotificationPreferences.tsx`.
- تفضيلات المطعم وصندوق إشعاراته داخل المنصة: `apps/restaurant-web/src/NotificationPreferences.tsx` و`apps/restaurant-web/src/App.tsx`.
- تسجيل جهاز السائق لاستقبال Push: `apps/driver-app/app/index.tsx`.
- عامل الإرسال: `services/api/src/index.ts`.
- إعدادات العامل: `services/api/wrangler.toml`.

## مسار الإرسال

1. يُنشأ إشعار داخل المنصة عند الحدث التشغيلي.
2. تُنشأ رسالة خارجية في الطابور فقط إذا كانت القناة معتمدة ومفعّلة، والمستخدم قد فعّل تفضيل القناة، ووجهة الإرسال موثقة ومتاحة.
3. تُسحب الرسائل بواسطة `claim_notification_deliveries` باستخدام `FOR UPDATE SKIP LOCKED` مع حجز مؤقت لمنع التزامن المكرر.
4. يرسل العامل الرسائل من Cloudflare Worker إلى المزود المناسب.
5. تُحفظ نتيجة المحاولة في `notification_delivery_attempts`، وتُجدول إعادة المحاولة بتأخير تصاعدي، بحد أقصى خمس محاولات.
6. إذا أوقف المستخدم الموافقة أو أصبحت القناة معطلة أو لم تعد الوجهة موثقة، يتم تجاوز الرسالة بدلاً من إرسالها.
7. يستطيع المدير إعادة وضع الرسائل الفاشلة في الطابور، لكن إعادة الإرسال تحترم تفضيل المستخدم الحالي.

## اختبار المزود واعتماد القناة

من لوحة الإدارة، يرسل المدير رسالة اختبار إلى وجهته هو فقط. لا يوجد حقل يتيح إدخال رقم عميل أو سائق آخر للاختبار. بعد أن يقبل المزود الإرسال بنجاح، يسمح النظام باعتماد القناة `verified` ثم تفعيلها. اختبار Push يتطلب تسجيل جهاز اختبار تملكه الشركة وربطه بحساب المدير؛ يمكن نسخ Expo Push Token من جهاز السائق الاختباري ثم لصقه في مركز الإدارة، ويُحفظ في سجل أجهزة اختبار منفصل؛ وترفض قاعدة البيانات أي رمز مسجل أصلاً لحساب عميل أو سائق، فلا تنتقل ملكية الرمز ولا يُعاد استخدامه. اختبار SMS/WhatsApp يتطلب هاتف المدير موثقاً، والبريد يتطلب عنوانه الموثق.

حالة `قبله مزود الخدمة` تعني أن واجهة المزود قبلت طلب الإرسال؛ ولا تعني بالضرورة أن الجهاز عرض الإشعار أو أن الشخص قرأ الرسالة. بالنسبة إلى Expo Push، يتطلب التحقق النهائي من التسليم متابعة Push Receipts عند تشغيل إنتاجي واسع النطاق. تُعطّل الرموز التي يبلغ Expo أنها `DeviceNotRegistered` حتى يعيد الجهاز التسجيل.

## الأسرار المطلوبة

تُضاف الأسرار التالية من إعدادات Cloudflare Worker باستخدام `wrangler secret put NAME`، ولا تُكتب في `.env` أو المستودع أو قاعدة البيانات:

- `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` (مطلوبان للعامل كما في الجلسات السابقة).
- `NOTIFICATION_WORKER_SECRET` لتأمين endpoint الاختبار اليدوي `/internal/notifications/run`.
- `EXPO_ACCESS_TOKEN` اختياري إذا كان مشروع Expo يستخدم Enhanced Push Security.
- لتجربة Push، سجّل الدخول بحساب المالك/المدير في تطبيق السائق على جهاز اختبار تابع للشركة (من دون ملف سائق)، ثم استخدم زر تسجيل جهاز الاختبار. لا تستخدم جهاز عميل أو سائق حقيقي، لأن قاعدة البيانات سترفض رمزاً مسجلاً مسبقاً لحساب مستخدم.
- `TWILIO_ACCOUNT_SID` و`TWILIO_AUTH_TOKEN` و`TWILIO_FROM` لإرسال SMS.
- `SENDGRID_API_KEY` و`EMAIL_FROM` لإرسال البريد.
- `META_WHATSAPP_PHONE_NUMBER_ID` و`META_WHATSAPP_ACCESS_TOKEN` و`META_WHATSAPP_TEMPLATE_NAME` و`META_WHATSAPP_TEMPLATE_LANGUAGE` و`META_GRAPH_API_VERSION` لإرسال قالب WhatsApp Business معتمد.

في تطبيق السائق يُضبط `EXPO_PUBLIC_EAS_PROJECT_ID` كمتغير بناء عام؛ وهو معرّف المشروع وليس مفتاحاً سرياً. ويجب إعداد اعتمادات Push في حساب Expo/EAS وبناء التطبيق على جهاز حقيقي لاختبار الإشعارات.

## إعداد Cloudflare

- يحتوي `services/api/wrangler.toml` على Cron كل دقيقة لمعالجة طابور الإشعارات ومهام الإسناد بصورة مستقلة.
- يُستخدم `NOTIFICATION_WORKER_SECRET` فقط للـendpoint الداخلي اليدوي. التشغيل المجدول لا يحتاج إلى إرسال هذا الرمز.
- لا تضع Service Role Key أو مفاتيح المزود في متغيرات `VITE_` أو `EXPO_PUBLIC_`.
- يجب إضافة الأسرار من لوحة Cloudflare أو عبر Wrangler Secret Store، وليس حفظها في ZIP.

مثال أوامر إعداد (تُنفذ من مجلد `services/api` بعد تسجيل الدخول إلى Cloudflare):

```bash
wrangler secret put NOTIFICATION_WORKER_SECRET
wrangler secret put TWILIO_ACCOUNT_SID
wrangler secret put TWILIO_AUTH_TOKEN
wrangler secret put TWILIO_FROM
wrangler secret put SENDGRID_API_KEY
wrangler secret put EMAIL_FROM
wrangler secret put META_WHATSAPP_PHONE_NUMBER_ID
wrangler secret put META_WHATSAPP_ACCESS_TOKEN
wrangler secret put META_WHATSAPP_TEMPLATE_NAME
wrangler secret put META_WHATSAPP_TEMPLATE_LANGUAGE
wrangler secret put META_GRAPH_API_VERSION
wrangler secret put EXPO_ACCESS_TOKEN
```

لا يلزم إعداد كل مزود. اترك القنوات التي لم تُعتمد متوقفة.

## فصل رسائل OTP عن الإشعارات

- يظل إرسال رمز تسجيل الدخول والتحقق من رقم الهاتف ضمن Supabase Auth وإعداداته السابقة.
- طابور SMS في هذه الجلسة مخصص لإشعارات الخدمة فقط، ولا يحل محل OTP ولا يتجاوز إعدادات التحقق.
- لا يؤدي فتح واتساب أو إرسال رسالة طلب إلى قبول المطعم للطلب. موافقة المطعم تبقى من خلال حالة الطلب المسجلة في المنصة.

## متغيرات القوالب

- `{{title}}`
- `{{body}}`
- `{{order_number}}`

تُستخدم قوالب Meta المعتمدة لرسائل WhatsApp؛ يجب أن تتوافق أسماء المتغيرات وترتيبها مع القالب المعتمد لدى حساب Business.

## الاختبارات قبل الإنتاج

راجع `supabase/tests/SESSION-37-CHECKLIST.md` و`supabase/tests/SESSION-37-DIAGNOSTICS.sql`. يجب تطبيق Migration على بيئة Supabase تجريبية أولاً، ثم اختبار إرسال فعلي إلى حسابات اختبار يملكها فريق المنصة قبل تغيير حالة القناة إلى `verified`.

## قيود معلنة

- لم تُضف بيانات اعتماد فعلية للمزودين إلى المشروع.
- لم يُطبق Migration على Supabase فعلي ولم تُنفذ رسالة حقيقية.
- قبول المزود لا يثبت عرض الرسالة أو قراءتها.
- متابعة Push Receipts من Expo وإدارة حالات ارتداد البريد أو تسليم SMS تحتاج إلى استكمال تشغيلي بحسب المزود وحجم الاستخدام.
- لا تُعد القنوات الخارجية جاهزة للإنتاج قبل إعداد الحسابات، القوالب، الأسرار، والاختبارات الحقيقية.
