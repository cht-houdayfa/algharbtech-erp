# Algharbtech ERP

نظام ERP موجّه للسوق المغربي، مبني على **Odoo Community 19 (LGPLv3)** مع وحدات توطين مغربية خاصة وواجهة حديثة.

## البنية

| المجلد | المحتوى |
|---|---|
| `addons/algharb_l10n_ma` | التوطين المحاسبي والجبائي (PCGM، TVA، معرفات ICE/IF/RC/TP) |
| `addons/algharb_payroll_ma` | الأجور المغربية (CNSS، AMO، IR، Damancom) |
| `addons/algharb_einvoice_ma` | الفوترة الإلكترونية DGI (UBL 2.1، clearance) |
| `frontend/` | الواجهة الحديثة (Next.js، عربي RTL / فرنسي / إنجليزي) |
| `docs/` | الخطة والمواصفات |

## التشغيل المحلي

```bash
cp config/odoo.conf.example config/odoo.conf
docker compose up -d
# ثم افتح http://localhost:8069
```

## الاختبارات (منطق الأجور، بدون Odoo)

```bash
python3 -m unittest discover -s addons/algharb_payroll_ma/tests -t .
```

## اللغات

النظام كله متاح بثلاث لغات: **العربية (RTL)، الفرنسية، الإنجليزية**.

- نصوص الكود المصدرية بالإنجليزية، والترجمات في `i18n/ar.po` و`i18n/fr.po` داخل كل وحدة.
- كل وحدة جديدة يجب أن تأتي بترجمة كاملة للغات الثلاث قبل الدمج.
- الواجهة الحديثة والوثائق والمساعدة بنفس اللغات الثلاث.

## ملاحظات

- الأرقام الجبائية (TVA، CNSS، AMO، IR) مأخوذة من مصادر مهنية لسنة 2026 ويجب مراجعتها من خبير محاسب قبل الإنتاج.
- لا يُستعمل اسم "Odoo" في اسم المنتج التجاري.
- الكود الخاص بـ algharbtech ملكية خاصة؛ نواة Odoo تبقى تحت LGPLv3.
