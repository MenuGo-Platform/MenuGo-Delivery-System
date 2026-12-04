# الجلسة 46 — قائمة التحقق

## تجهيز التوليد
- [x] تثبيت الإصدار المعتمد `pnpm@9.15.0` في `package.json`.
- [x] حصر جميع importers في مساحة العمل.
- [x] إنشاء أداة توليد لا تقبل نسخة pnpm مختلفة.
- [x] إنشاء فحص وجود وبنية ملف القفل.
- [x] إضافة `lockfile:generate` و`lockfile:check`.
- [x] جعل `pnpm verify` يفشل بوضوح عند غياب ملف القفل.
- [x] إنشاء GitHub Actions workflow لتوليد القفل ورفع artifact.
- [x] إضافة اختبارات آلية لأدوات الجلسة 46.
- [x] نجاح اختبارات Node المحلية 54/54.
- [x] نجاح فاحص المصدر لـ41 ملف TypeScript/TSX.
- [x] تحليل YAML لـCI وWorkflow التوليد دون أخطاء صياغة.

## إنشاء القفل واعتماده
- [ ] تنزيل/تفعيل pnpm 9.15.0 على بيئة متصلة.
- [ ] تشغيل `pnpm install --lockfile-only --no-frozen-lockfile`.
- [ ] إنشاء `pnpm-lock.yaml` حقيقي من manifests.
- [ ] مراجعة الملف والتأكد من وجود importers التسعة (الجذر + 8 workspaces).
- [ ] نجاح `pnpm install --lockfile-only --frozen-lockfile`.
- [ ] نجاح `pnpm install --frozen-lockfile`.
- [ ] إيداع `pnpm-lock.yaml` في GitHub.
- [ ] نجاح CI و`pnpm verify`.

## الحالة

التوليد الفعلي متوقف بسبب خطأ DNS `EAI_AGAIN` عند الاتصال بـ`registry.npmjs.org`. لا يوجد ملف قفل مصطنع في المستودع. تبقى البنود غير المحددة مانعة لاعتماد البناء النهائي.
