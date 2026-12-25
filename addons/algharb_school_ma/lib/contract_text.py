"""The school-family contract: default clauses (from the standard contract signed in September 2023 by the
private-school federations and the parents' federation, applied by ministerial circular and required by
article 50 of framework bill 59.21) and the plain-text <-> HTML conversion of the clause editor.

The clauses are a starting point the school adapts; they are not legal advice. Plain text format: a line
starting with "## " is a heading, blank lines separate paragraphs, {school} and {year} are filled in."""
import html
import re

DEFAULT_CLAUSES = {
    "fr": """## 1. Objet
Le présent contrat lie {school} et la famille de l'élève pour l'année scolaire {year}. Il est renouvelé chaque année, avec ses frais, lors de la réinscription.

## 2. Frais
Les frais sont ceux du tableau ci-dessus. Ils sont affichés en permanence à l'école et remis par écrit à la famille avec ce contrat, à l'inscription et à chaque réinscription. Aucun autre frais ne peut être exigé de la famille. Les frais de transport et de cantine ne sont dus que si l'élève utilise ces services.

## 3. Paiement
Une facture est émise chaque mois au nom du responsable de l'élève, payable au plus tard le 10 du mois. Chaque paiement donne lieu à un reçu.

## 4. Révision des frais
Les frais ne peuvent pas augmenter pendant l'année scolaire. Toute augmentation est décidée en fin d'année, justifiée par une amélioration pédagogique ou des équipements, et communiquée aux familles avant la réinscription.

## 5. Assurance scolaire
L'élève est assuré pour l'année. L'école communique à la famille l'assureur, les garanties, le montant de la prime et les démarches à suivre après un accident, et lui remet une copie du contrat d'assurance sur demande. La famille peut souscrire une assurance complémentaire.

## 6. Documents de l'élève
L'école délivre les documents de l'élève (certificat de scolarité, certificat de départ, bulletins) dans un délai de 72 heures après la demande, même en cas de retard de paiement : ils ne peuvent pas être retenus pour une raison financière.

## 7. Continuité de la scolarité
Un litige financier ne peut pas entraîner l'exclusion de l'élève pendant l'année ni le refus de sa réinscription. Seule une faute grave, traitée selon le règlement intérieur, peut interrompre la scolarité.

## 8. Engagements de la famille
La famille s'engage à payer les frais convenus aux échéances, à respecter le règlement intérieur et à informer l'école de tout changement de coordonnées ou de situation de l'élève.

## 9. Départ de l'élève
La famille peut retirer l'élève à tout moment en informant l'école par écrit. Les frais du mois en cours restent dus ; aucun frais n'est dû pour les mois suivants.

## 10. Association des parents
L'école favorise l'existence d'une association des parents d'élèves et l'accès des familles au projet pédagogique, aux installations et aux résultats des examens certificatifs.

## 11. Données personnelles
Les données de l'élève et de sa famille sont traitées par l'école pour la scolarité, conformément à la loi 09-08, et ne sont communiquées qu'aux personnes qui en ont besoin.

## 12. Litiges
Tout désaccord est d'abord réglé par le dialogue avec la direction. À défaut, chaque partie peut saisir la commission de médiation de la direction provinciale de l'éducation.""",
    "ar": """## 1. موضوع العقد
يربط هذا العقد بين {school} وأسرة التلميذ(ة) برسم السنة الدراسية {year}. ويُجدَّد كل سنة، مع رسومه، عند إعادة التسجيل.

## 2. الرسوم
الرسوم هي المبينة في الجدول أعلاه، وهي معلقة بصفة دائمة داخل المؤسسة، وتُسلَّم للأسرة مكتوبةً مع هذا العقد عند التسجيل وعند كل إعادة تسجيل. لا يمكن مطالبة الأسرة بأي رسوم أخرى. ولا تُستحق رسوم النقل والمطعم إلا إذا استعمل التلميذ(ة) هذه الخدمات.

## 3. الأداء
تصدر كل شهر فاتورة باسم ولي أمر التلميذ(ة)، تؤدى في أجل أقصاه اليوم العاشر من الشهر. ويُسلَّم وصل عن كل أداء.

## 4. مراجعة الرسوم
لا يمكن الزيادة في الرسوم خلال السنة الدراسية. وكل زيادة تُقرَّر في نهاية السنة، مبررة بتحسين تربوي أو في التجهيزات، وتُبلَّغ للأسر قبل إعادة التسجيل.

## 5. التأمين المدرسي
التلميذ(ة) مؤمَّن(ة) طيلة السنة. وتُخبر المؤسسة الأسرة بشركة التأمين والضمانات ومبلغ القسط والخطوات الواجب اتباعها بعد وقوع حادث، وتسلّمها عند الطلب نسخة من عقد التأمين. ويمكن للأسرة اكتتاب تأمين تكميلي.

## 6. وثائق التلميذ
تسلّم المؤسسة وثائق التلميذ(ة) (شهادة التمدرس، شهادة المغادرة، بيانات النتائج) داخل أجل 72 ساعة من الطلب، ولو في حالة التأخر في الأداء: ولا يجوز حجزها لسبب مالي.

## 7. استمرارية التمدرس
لا يمكن أن يؤدي نزاع مالي إلى طرد التلميذ(ة) خلال السنة ولا إلى رفض إعادة تسجيله(ا). ولا يوقف التمدرسَ إلا خطأ جسيم يُعالَج وفق النظام الداخلي.

## 8. التزامات الأسرة
تلتزم الأسرة بأداء الرسوم المتفق عليها في آجالها، واحترام النظام الداخلي، وإخبار المؤسسة بكل تغيير في معطيات الاتصال أو في وضعية التلميذ(ة).

## 9. مغادرة التلميذ
يمكن للأسرة سحب التلميذ(ة) في أي وقت بإخبار المؤسسة كتابة. وتبقى رسوم الشهر الجاري مستحقة، ولا تُستحق أي رسوم عن الأشهر الموالية.

## 10. جمعية الآباء
تشجع المؤسسة وجود جمعية لآباء وأمهات وأولياء التلاميذ، وولوج الأسر إلى المشروع التربوي والمرافق ونتائج الامتحانات الإشهادية.

## 11. المعطيات الشخصية
تعالج المؤسسة معطيات التلميذ(ة) وأسرته لأغراض التمدرس، طبقاً للقانون 09-08، ولا تطلع عليها إلا الأشخاص الذين يحتاجونها.

## 12. النزاعات
يُسوّى كل خلاف أولاً بالحوار مع الإدارة. وعند تعذر ذلك، يمكن لكل طرف اللجوء إلى لجنة الوساطة بالمديرية الإقليمية للتربية الوطنية.""",
    "en": """## 1. Purpose
This contract binds {school} and the pupil's family for the school year {year}. It is renewed every year, with its fees, at re-enrolment.

## 2. Fees
The fees are those of the table above. They are permanently displayed at the school and given to the family in writing with this contract, at enrolment and at each re-enrolment. No other fee may be required from the family. Transport and canteen fees are due only if the pupil uses these services.

## 3. Payment
An invoice is issued every month to the pupil's guardian, payable by the 10th of the month at the latest. Every payment gets a receipt.

## 4. Fee changes
Fees cannot rise during the school year. Any increase is decided at the end of the year, justified by educational or equipment improvements, and announced to families before re-enrolment.

## 5. School insurance
The pupil is insured for the year. The school tells the family the insurer, the cover, the premium and the steps to follow after an accident, and gives a copy of the insurance contract on request. The family may take out additional insurance.

## 6. The pupil's documents
The school issues the pupil's documents (school certificate, leaving certificate, report cards) within 72 hours of the request, even when payments are late: they cannot be withheld for a financial reason.

## 7. Continuity of schooling
A financial dispute cannot lead to the pupil's exclusion during the year or to a refusal of re-enrolment. Only serious misconduct, handled under the school rules, can interrupt schooling.

## 8. The family's commitments
The family undertakes to pay the agreed fees when due, to follow the school rules and to tell the school of any change of contact details or of the pupil's situation.

## 9. Leaving the school
The family may withdraw the pupil at any time by telling the school in writing. The current month's fees remain due; no fee is due for the following months.

## 10. Parents' association
The school supports a parents' association and gives families access to the educational project, the premises and the results of certifying exams.

## 11. Personal data
The data of the pupil and family are processed by the school for schooling, under law 09-08, and shared only with the people who need them.

## 12. Disputes
Any disagreement is first settled by talking with the school's management. Failing that, either party may refer it to the mediation committee of the provincial education directorate.""",
}

# The fees sentence of clause 2 until 19.0.0.46.0, and its replacement: prices are no longer shown on the public
# page. Law 59.21, article 49, asks for the list to be posted inside the school; online is optional.
FEES_ONLINE = [
    ("Ils sont affichés à l'école et publiés en ligne.",
     "Ils sont affichés en permanence à l'école et remis par écrit à la famille avec ce contrat, à l'inscription et à chaque réinscription."),
    ("الرسوم هي المبينة في الجدول أعلاه، وهي معلنة بالمؤسسة ومنشورة عبر الإنترنت.",
     "الرسوم هي المبينة في الجدول أعلاه، وهي معلقة بصفة دائمة داخل المؤسسة، وتُسلَّم للأسرة مكتوبةً مع هذا العقد عند التسجيل وعند كل إعادة تسجيل."),
    ("They are displayed at the school and published online.",
     "They are permanently displayed at the school and given to the family in writing with this contract, at enrolment and at each re-enrolment."),
]


def without_fees_online(clauses):
    """Clauses kept as HTML, with only the old "published online" sentence replaced: the school's own changes stay."""
    for old, new in FEES_ONLINE:
        for form in (str, html.escape, lambda text: html.escape(text).replace("&#x27;", "&#39;")):
            clauses = clauses.replace(form(old), html.escape(new))
    return clauses


def lang_key(lang):
    """ar_001 -> ar, fr_FR -> fr, anything else -> en."""
    code = (lang or "")[:2]
    return code if code in DEFAULT_CLAUSES else "en"


def text_to_html(text):
    """Plain clauses ("## " headings, blank-line paragraphs) to the HTML kept on the template and the contract."""
    blocks = [b.strip() for b in re.split(r"\n\s*\n", (text or "").replace("\r\n", "\n")) if b.strip()]
    out = []
    for block in blocks:
        lines = block.split("\n")
        if lines[0].startswith("## "):
            out.append(f"<h3>{html.escape(lines[0][3:].strip())}</h3>")
            lines = lines[1:]
        body = "<br/>".join(html.escape(line.strip()) for line in lines if line.strip())
        if body:
            out.append(f"<p>{body}</p>")
    return "".join(out)


def html_to_text(value):
    """The HTML written by text_to_html back to the editor's plain text."""
    value = str(value or "")
    value = re.sub(r"<h3[^>]*>(.*?)</h3>", lambda m: f"\n\n## {m.group(1)}\n", value, flags=re.S)
    value = re.sub(r"<br\s*/?>", "\n", value)
    value = re.sub(r"</p>", "\n\n", value)
    value = re.sub(r"<[^>]+>", "", value)
    value = html.unescape(value)
    return re.sub(r"\n{3,}", "\n\n", value).strip()


def fill(text, school, year):
    return (text or "").replace("{school}", school or "").replace("{year}", year or "")


def text_lang(text):
    """The language the clauses are written in: ar, fr or en."""
    words = re.sub(r"<[^>]+>", " ", text or "").lower()
    if len(re.findall("[\u0600-\u06ff]", words)) > len(re.findall("[a-z]", words)):
        return "ar"
    count = lambda some: len(re.findall(rf"\b(?:{some})\b", words))  # noqa: E731
    return "en" if count("the|of|and|is") > count("le|la|les|de|et|est") else "fr"


def wrong_language(values):
    """The languages (codes) of {code: clauses} that hold a copy of another language's text."""
    return sorted(code for code, text in values.items() if text and text_lang(text) != lang_key(code)
                  and any(other == text and text_lang(other) == lang_key(c) for c, other in values.items() if c != code))
