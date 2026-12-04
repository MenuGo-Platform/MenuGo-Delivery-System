# الجلسة 41 — تكامل خدمات API وCloudflare Workers والتوجيه

## الهدف

إصلاح فصل مساري تسعير المطاعم والدليفري المباشر، وتصحيح إعداد نشر عامل الدليفري المباشر، وتحسين التحقق من طلبات التسعير، وإظهار أخطاء المهام المجدولة بصورة قابلة للمراقبة. لم تُدمج العاملين في Worker واحد؛ فهما خدمتان منفصلتان لكل منهما مسؤوليات وCron مستقلان.

## 1. فصل عنواني API في تطبيق العميل

كان تطبيق العميل يقرأ `VITE_DELIVERY_API_URL` واحداً لكل من:
- `POST /delivery/quote` لطلبات المطاعم، المنفذ في `services/api`.
- `POST /delivery/direct-quote` للدليفري المباشر، المنفذ في `workers/delivery-api`.

أصبح الإعداد صريحاً عبر:
- `VITE_RESTAURANT_DELIVERY_API_URL`: عنوان Worker الخاص بـ `services/api`.
- `VITE_DIRECT_DELIVERY_API_URL`: عنوان Worker الخاص بـ `workers/delivery-api`.

أزيل اعتماد التطبيق على المتغير القديم `VITE_DELIVERY_API_URL` حتى لا يرسل أحد المسارين إلى الخدمة الخاطئة بصمت. يجب تحديث متغيرات بيئة بناء تطبيق العميل.

## 2. تصحيح إعداد Wrangler لعامل الدليفري المباشر

كان `wrangler.toml` موجوداً داخل `workers/delivery-api/src/` مع `main = "src/index.ts"`، ما يجعل مسار ملف الدخول نسبياً إلى مجلد الإعداد الخاطئ.

نُقل إلى:
- `workers/delivery-api/wrangler.toml`

وأصبح مسار الدخول `main = "src/index.ts"` صحيحاً نسبة إلى جذر العامل. كما نُقل README إلى جذر العامل، وأضيفت إرشادات نشر وضبط أسرار.

## 3. CORS والإعدادات

- أُبقيت قائمة أصول دقيقة بلا wildcard، ودُعم أكثر من أصل مفصول بفواصل في عامل الدليفري المباشر.
- أصبحت استجابة OPTIONS تتحقق من Origin قبل السماح بالطلب.
- أضيفت إعدادات `CORS_ORIGIN` و`ROUTING_BASE_URL` إلى ملفي Wrangler كقيم توضيحية يجب استبدالها بالقيم الفعلية.
- أضيف فحص `GET /health` للعامل المباشر يعرض حالة وجود الإعدادات دون كشف الأسرار.
- أضيفت متغيرات CORS والتوجيه إلى إعداد Worker الرئيسي أيضاً.

## 4. التحقق من طلبات أجرة الدليفري المباشر

- التحقق من أن الإحداثيات أرقام منتهية وتقع ضمن حدود خطوط العرض والطول الصحيحة.
- التحقق من HTTPS لمزود التوجيه، مع السماح بـ localhost للتطوير.
- إضافة مهلة 12 ثانية لطلبات المصادقة وRPC والتوجيه.
- منع تمرير تفاصيل أخطاء SQL الداخلية للمتصفح.
- التحقق من صحة المسافة والمدة والقيم المالية الآمنة قبل إرجاع العرض.
- استخدام مضيف مزود التوجيه كمعرف موفر الخدمة بدلاً من تسمية ثابتة.
- إضافة `cache-control: no-store` للاستجابة الحساسة لعرض السعر.

## 5. المهام المجدولة ومراقبتها

- بقي Cron العامل الرئيسي كل دقيقة لمهام توزيع طلبات المطاعم والإشعارات والحملات وPush، مع استمرار تشغيل المهام بصورة مستقلة.
- أضيف تسجيل واضح لاسم أي مهمة مجدولة تفشل بدلاً من إسقاط نتائج `Promise.allSettled` بصمت.
- بقي Cron عامل الدليفري المباشر كل دقيقة لتوزيع طلباته، مع تسجيل إحصائيات دورة التنفيذ والأخطاء دون تسجيل مفاتيح أو بيانات اعتماد.
- أضيفت معالجة فشل لكل طلب مباشر حتى لا يوقف خطأ طلب واحد بقية الدفعة.

## 6. ملفات أضيفت أو عُدلت

- `apps/customer-web/src/App.tsx`
- `.env.example`
- `apps/customer-web/.env.example`
- `services/api/src/index.ts`
- `services/api/wrangler.toml`
- `services/api/README.md`
- `workers/delivery-api/src/index.ts`
- `workers/delivery-api/wrangler.toml`
- `workers/delivery-api/README.md`
- `docs/SESSION-12.md` و`docs/SESSION-20.md` و`docs/SESSION-36.md`
- `docs/SESSION-41.md`
- `scripts/session-41-audit.mjs`

## 7. متغيرات البيئة المطلوبة لبناء العميل

```dotenv
VITE_RESTAURANT_DELIVERY_API_URL=https://<restaurant-api-worker-host>
VITE_DIRECT_DELIVERY_API_URL=https://<direct-delivery-worker-host>
```

كلاهما عناوين عامة وليسا أسراراً. لا توضع مفاتيح Supabase السرية أو مفاتيح التوجيه في متغيرات `VITE_`.

## 8. إعداد ونشر Workers

Worker المطاعم والعمليات:
- الإعداد: `services/api/wrangler.toml`
- المسار: `POST /delivery/quote`
- Cron: كل دقيقة لمهام التوزيع والإشعارات والحملات.

Worker الدليفري المباشر:
- الإعداد: `workers/delivery-api/wrangler.toml`
- المسار: `POST /delivery/direct-quote`
- فحص الصحة: `GET /health`
- Cron: كل دقيقة لمعالجة طلبات الدليفري المباشر.

يجب ضبط `CORS_ORIGIN` و`ROUTING_BASE_URL` الفعليين لكل Worker، وإضافة `SUPABASE_URL` و`SUPABASE_ANON_KEY` و`SUPABASE_SERVICE_ROLE_KEY` كأسرار مشفرة في Cloudflare. يضاف `ROUTING_API_KEY` عند اشتراط مزود التوجيه ذلك. لا يحتوي ZIP على أسرار إنتاجية.

## 9. فحوصات القبول وحدودها

- يجب اجتياز `node scripts/session-41-audit.mjs`.
- يجب التحقق من وجود ملف دخول Worker بالنسبة إلى ملف Wrangler.
- يجب نشر العاملين على بيئة staging والتحقق من `GET /health`.
- يجب اختبار CORS من أصل العميل الفعلي ومن أصل غير مسموح.
- يجب إرسال طلب مطعم موثق وطلب دليفري مباشر موثق، والتحقق من أن كل طلب يصل إلى Worker الصحيح.
- يجب التحقق من Cron منفصلاً ومراقبة عروض السائقين.

لم يتم في بيئة هذه الجلسة نشر Cloudflare Workers، أو ضبط أسرار حقيقية، أو الاتصال بمزود توجيه خارجي، أو اختبار Supabase فعلياً. لا تعني الفحوصات المصدرية أن الخدمات الخارجية تعمل إنتاجياً.
