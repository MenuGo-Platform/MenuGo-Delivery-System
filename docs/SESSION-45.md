# الجلسة 45 — معالجة موانع الإصدار والاعتماد النهائي

## الهدف

إغلاق موانع الإصدار التي ظهرت في الفحص المستقل لنسخة الجلسة 44، مع عدم حذف وظائف الجلسات السابقة أو وضع أسرار/نطاقات إنتاجية غير معروفة داخل المستودع.

## ما تم تعديله في المستودع

1. تحديث تعريف اعتماديات تطبيق السائقين إلى Expo SDK 58 مع محاذاة React 19.3 وReact Native 0.88.1 (نسخة SDK 58 الحالية المتوافقة مع القوالب المنشورة) والحزم الأساسية الموصى بها في مرجع Expo SDK 58، بما فيها `expo-location` و`expo-notifications` و`expo-task-manager` و`expo-router` و`expo-build-properties` و`expo-dev-client` و`expo-linking` و`react-native-screens` و`react-native-safe-area-context` وAsyncStorage.
2. رفع حد Node.js في جذر المشروع إلى `>=22.13.0` بما يطابق الحد الأدنى المعلن لـSDK 58.
3. إضافة إعداد `expo-build-properties` صريح: Android `compileSdkVersion: 37` و`targetSdkVersion: 36`، وiOS deployment target `16.4`.
4. إضافة `apps/driver-app/app.config.js` لتمرير `EXPO_PUBLIC_EAS_PROJECT_ID` إلى `extra.eas.projectId` دون اختلاق رقم مشروع أو حفظ بيانات حساب.
5. إضافة إعدادات EAS في جذر المستودع وداخل `apps/driver-app/eas.json`؛ النسخة الموجودة داخل تطبيق السائق هي ملف الإعداد المستخدم عند تنفيذ EAS من مجلد التطبيق.
6. إضافة ملف تطوير داخلي Development Client وملفات أوامر EAS لبناء Android/iOS.
7. نقل تسجيل مهمة الموقع الخلفية ومعالج الإشعارات إلى `apps/driver-app/tasks/live-location.ts`، واستيراد المهمة من جذر Expo Router قبل تحميل الصفحات. شاشة السائق تستخدم الآن معرف المهمة المركزي فقط.
8. تحديث Notification Handler إلى حقول SDK 58 (`shouldShowBanner` و`shouldShowList`).
9. توسيع `production-preflight.mjs` لقراءة إعداد Wrangler والتحقق من اسم العامل ومسار التشغيل وتاريخ التوافق و`APP_ENV` وCORS وروابط مزود الطرق، ومنع وضع أسرار داخل `[vars]`.
10. إضافة مقارنة لمفتاح Web Push العام بين إعداد العملاء وWorker، ورفض عدم التطابق أو التكوين الجزئي.
11. إضافة فحوص واختبارات للجلسة 45 وربطها بأمر `pnpm verify`.
12. تشديد فحص Wrangler: يجب وجود Cron فعلي، وتصبح مقارنة مفتاح VAPID إلزامية عند تشغيل Browser Push.
13. جعل قالب سر Web Push الاختياري فارغاً بالكامل حتى لا يبدو مفعلاً جزئياً.
14. تحديث تدقيق الجلسة 42 واختبار Node الأدنى ليتوافقا مع Node 22 المطلوب لـSDK 58.
15. تصحيح أمر تصدير تطبيق السائقين ليستخدم `expo export --platform all` بدلاً من قيمة `android,ios` غير المدعومة.
16. تحديث قائمة قبول الإصدار ودليل الإنتاج لتوثيق خطوات التحقق المتبقية.

## ما تم التحقق منه محلياً

- سلامة JSON لملفات `package.json` و`app.json` و`eas.json`.
- تحليل صياغة TypeScript/TSX وفحوص AST.
- مجموعة اختبارات Node: 46/46 ناجحة (بعد إتاحة TypeScript المثبت في بيئة الفحص عبر وصلة مؤقتة؛ الوصلة لا تُضمّن في الأرشيف).
- فاحص AST: 41 ملف TypeScript/TSX دون أخطاء الصياغة/الأنماط المحظورة التي يغطيها الفاحص.
- اختبارات `production-preflight`: قراءة Wrangler، منع نطاقات الأمثلة، منع CORS wildcard، منع الأسرار في Wrangler vars، فرض Cron، وفرض مقارنة VAPID عند تفعيله.
- اختبارات تسجيل مهمة الموقع من Root Layout قبل تحميل Route.
- تدقيقات المصدر السابقة للجلسات 38–44 بعد تحديث تحقق Node 22: نجحت تدقيقات 38 و40 و41 و42 و43 و44 البنيوية؛ جلسة 45 اجتازت 17/17 فحصاً بنيوياً، لكنها تكشف صراحةً أن ملف القفل مفقود وتُبقي حالة الإصدار محجوبة.

## ما لم يمكن تنفيذه في بيئة هذه الجلسة

1. لم أتمكن من تنزيل pnpm 9.15.0 من `registry.npmjs.org`؛ ظهر خطأ DNS `EAI_AGAIN`. لذلك لم أُنشئ `pnpm-lock.yaml` تخمينياً.
2. لم تُثبت اعتماديات المشروع، لذلك لم يتم تشغيل `pnpm install --frozen-lockfile` أو `expo install --check` أو `expo-doctor`.
3. لم يتم تنفيذ TypeScript الكامل أو Vite builds أو Wrangler dry-runs أو `expo export` بعد ترقية SDK 58.
4. لم يتم تنفيذ EAS Build أو تثبيت التطبيق على أجهزة Android/iOS فعلية.
5. لا تزال قيم `CORS_ORIGIN` و`ROUTING_BASE_URL` في ملفات Wrangler أمثلة توضيحية؛ لم أضع نطاقاً أو مزود طرق غير معروفين. فاحص الإنتاج يرفضها الآن.
6. لم تتوفر حسابات Supabase/Cloudflare/EAS أو أسرارها؛ لم يتم نشر Workers أو تطبيق Migrations أو اختبار النسخ الاحتياطي/الاستعادة على Staging.

## ملاحظة ترقية Expo

توصي Expo بالترقية التدريجية إصداراً واحداً في كل مرة. تم تحديث manifest إلى SDK 58 المتوافق مع Android API 36، لكن الترقية لا تُعد معتمدة نهائياً حتى تُثبت الاعتماديات، وتُشغّل `expo install --check` و`expo-doctor` واختبارات البناء. إذا ظهرت تغييرات كاسرة أثناء التحقق، تُعالج قبل اعتماد الإصدار.

## أوامر التحقق بعد توفر اتصال npm

من جذر المستودع:

```bash
corepack enable
corepack prepare pnpm@9.15.0 --activate
pnpm install
pnpm --filter @delivery/driver-app exec expo install --check
(cd apps/driver-app && pnpm dlx expo-doctor)
pnpm verify
```

بعد مراجعة ملف القفل وإيداعه:

```bash
pnpm install --frozen-lockfile
pnpm verify
```

ومن `apps/driver-app` بعد إعداد `EXPO_PUBLIC_EAS_PROJECT_ID` في بيئة البناء:

```bash
pnpm eas:development:android
pnpm eas:preview:android
```

## الحالة

**تم تنفيذ تغييرات الكود والتدقيقات المحلية المتاحة. مجموعة اختبارات Node المحلية 46/46 ناجحة، لكن لم يُعتمد الإصدار النهائي بعد؛ لا يزال ملف القفل والبناء الحي وبيانات الإنتاج واختبارات Staging والأجهزة عوائق مفتوحة.** يظل الإصدار محجوباً حتى إنشاء ملف القفل، نجاح التثبيت والفحص والبناء، ضبط عناوين Wrangler الحقيقية، واجتياز اختبارات Staging والأجهزة والاستعادة.

## المراجع التقنية التي تمت مراجعتها

- Expo SDK 58 reference: https://docs.expo.dev/versions/v58.0.0/
- Expo SDK 58 Location / قيود تتبع الموقع الخلفي: https://docs.expo.dev/versions/v58.0.0/sdk/location/
- Expo SDK 58 Task Manager: https://docs.expo.dev/versions/v58.0.0/sdk/task-manager/
- Expo issue الذي وثّق تحديث React Native 0.88.1 في قالب SDK 58 وإغلاق مشكلة فحص النسخة: https://github.com/expo/expo/issues/52454
- Google Play target API requirements: https://support.google.com/googleplay/android-developer/answer/11926878
