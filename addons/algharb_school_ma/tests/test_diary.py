import base64
from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestDiaryAndMessages(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@school.example"
        S = cls.S = cls.env["algharb.student"]
        today = cls.today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.today = min(today, date(start.year + 1, 6, 20))  # a lesson day inside the year, even in summer
        if cls.today.weekday() == 6:  # no lessons on Sunday: it belongs to no school week
            cls.today -= timedelta(days=1)
        cls.year = S.algharb_school_year_save({"name": "D-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        level = cls.level = S.algharb_school_level_save({"name": "5AP-D", "cycle": "primary", "tuition": 2000})
        cls.a = S.algharb_school_class_save({"name": "5-A", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.b = S.algharb_school_class_save({"name": "5-B", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français", "level_id": level["id"], "coefficient": 2})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim Idrissi", "email": "karim@school.example"})
        cls.nadia = S.algharb_school_teacher_save({"name": "Nadia Berrada"})
        cls.pa = S.algharb_school_student_create({"name": "Yassine", "class_id": cls.a["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Alaoui", "email": "alaoui@example.ma", "lang": "ar"}})
        cls.pb = S.algharb_school_student_create({"name": "Salma", "class_id": cls.b["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Bennani", "email": "bennani@example.ma"}})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.maths["id"], "teacher_id": cls.karim["id"], "hours": 5})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.french["id"], "teacher_id": cls.nadia["id"], "hours": 6})
        S.algharb_school_teacher_invite(cls.karim["id"], lang="fr", link_base="https://ecole.example")
        cls.user = cls.env["algharb.school.teacher"].browse(cls.karim["id"]).user_id
        cls.T = S.with_user(cls.user)

    def test_teacher_writes_own_diary(self):
        T, day = self.T, self.today
        due = day + timedelta(days=2)
        saved = T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day),
                                             "content": "Fractions: partage", "homework": "Ex. 3 p. 42", "due_date": str(due)})
        self.assertEqual(saved["entry"]["teacher_name"], "Karim Idrissi")
        # Saving the same class, subject and day replaces the entry.
        T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day),
                                     "content": "Fractions: partage et comparaison", "homework": "Ex. 3 p. 42", "due_date": str(due)})
        view = T.algharb_school_diary(self.a["id"], str(day))
        self.assertEqual([e["content"] for e in view["entries"]], ["Fractions: partage et comparaison"])
        self.assertEqual([h["homework"] for h in view["homework"]], ["Ex. 3 p. 42"])
        self.assertEqual({s["name"]: s["editable"] for s in view["subjects"]}, {"Maths": True, "Français": False})
        self.assertLessEqual(view["week_start"], str(day))
        with self.assertRaises(AccessError):  # French in 5-A is Nadia's
            T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.french["id"], "date": str(day), "content": "x"})
        with self.assertRaises(AccessError):  # Karim does not teach 5-B
            T.algharb_school_diary(self.b["id"])
        with self.assertRaises(UserError):  # homework without a due date
            T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day), "homework": "Lire"})
        with self.assertRaises(UserError):  # due before the lesson
            T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day),
                                         "homework": "Lire", "due_date": str(day - timedelta(days=1))})
        # Office staff write in any subject; emptying an entry removes it.
        self.S.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.french["id"], "date": str(day), "content": "Dictée"})
        self.assertEqual(len(self.S.algharb_school_diary(self.a["id"], str(day))["entries"]), 2)
        T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day)})
        self.assertEqual([e["subject_name"] for e in self.S.algharb_school_diary(self.a["id"], str(day))["entries"]], ["Français"])

    def test_diary_files(self):
        T, day = self.T, self.today
        entry = T.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "date": str(day),
                                             "homework": "Ex. 3", "due_date": str(day + timedelta(days=2))})["entry"]
        pdf = base64.b64encode(b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF").decode()
        added = T.algharb_school_diary_attach(entry["id"], "C:\\docs\\exercice.pdf", pdf)["file"]
        self.assertEqual((added["name"], added["mimetype"]), ("exercice.pdf", "application/pdf"))
        view = T.algharb_school_diary(self.a["id"], str(day))
        self.assertEqual([f["name"] for f in view["entries"][0]["files"]], ["exercice.pdf"])
        self.assertEqual(base64.b64decode(T.algharb_school_diary_download(added["id"])["data"])[:4], b"%PDF")
        att = self.env["ir.attachment"].browse(added["id"])
        self.assertFalse(att.public)
        with self.assertRaises(UserError):  # a web page is not a school file, whatever its name
            T.algharb_school_diary_attach(entry["id"], "page.pdf", base64.b64encode(b"<html><script>x</script></html>").decode())
        with self.assertRaises(UserError):
            T.algharb_school_diary_attach(entry["id"], "run.exe", pdf)
        with self.assertRaises(UserError):  # too large
            T.algharb_school_diary_attach(entry["id"], "big.pdf", base64.b64encode(b"%PDF" + b"0" * (10 * 1024 * 1024)).decode())
        for i in range(4):
            T.algharb_school_diary_attach(entry["id"], f"p{i}.pdf", pdf)
        with self.assertRaises(UserError):  # five per lesson
            T.algharb_school_diary_attach(entry["id"], "p5.pdf", pdf)
        # Only the subject's teacher or the office adds or removes a lesson's files.
        S = self.S
        office = S.algharb_school_diary_save({"class_id": self.a["id"], "subject_id": self.french["id"], "date": str(day),
                                              "content": "Dictée"})["entry"]
        theirs = S.algharb_school_diary_attach(office["id"], "dictee.pdf", pdf)["file"]
        with self.assertRaises(AccessError):  # Karim does not teach French
            T.algharb_school_diary_detach(theirs["id"])
        T.algharb_school_diary_detach(added["id"])  # his own
        S.algharb_school_diary_detach(theirs["id"])  # the office removes any
        # Deleting the lesson takes its files with it.
        ids = [f["id"] for f in T.algharb_school_diary(self.a["id"], str(day))["entries"][0]["files"]]
        T.algharb_school_diary_delete(entry["id"])
        self.assertFalse(self.env["ir.attachment"].browse(ids).exists())

    def test_announcements(self):
        mails = self.env["mail.mail"].search_count([])
        T = self.T
        with self.assertRaises(AccessError):  # teachers post to their classes only
            T.algharb_school_announcement_post({"title": "Sortie", "body": "Demain", "audience": "school"})
        with self.assertRaises(AccessError):
            T.algharb_school_announcement_post({"title": "Sortie", "body": "Demain", "audience": "class", "class_id": self.b["id"]})
        posted = T.algharb_school_announcement_post({"title": "Contrôle", "body": "Contrôle de maths jeudi.",
                                                     "audience": "class", "class_id": self.a["id"], "email": True},
                                                    link_base="https://ecole.example")
        self.assertEqual((posted["announcement"]["target"], posted["announcement"]["emailed"]), ("5-A", 1))
        mail = self.env["mail.mail"].search([("email_to", "=", "alaoui@example.ma")], limit=1)
        self.assertIn("Contrôle de maths jeudi.", mail.body_html)
        self.assertIn("https://ecole.example/ar/parent/messages", mail.body_html)
        school = self.S.algharb_school_announcement_post({"title": "Vacances", "body": "Reprise lundi.", "audience": "school",
                                                          "email": True})
        self.assertEqual(school["announcement"]["emailed"], 2)
        self.assertEqual(self.env["mail.mail"].search_count([]), mails + 3)
        listing = T.algharb_school_announcements()
        self.assertEqual({a["title"] for a in listing["announcements"]}, {"Contrôle", "Vacances"})
        self.assertFalse(listing["whole_school"])
        with self.assertRaises(AccessError):  # only its author or the director
            T.algharb_school_announcement_delete(school["announcement"]["id"])
        T.algharb_school_announcement_delete(posted["announcement"]["id"])

    def test_announcement_to_several_classes_and_levels(self):
        S, T = self.S, self.T
        mails = self.env["mail.mail"].search_count([])
        # One family with a child in each class: one email only.
        S.algharb_school_student_create({"name": "Adam", "class_id": self.b["id"], "guardian_id": self.pa["guardian_id"],
                                         "enrolment_date": self.pa["enrolment_date"]})
        both = S.algharb_school_announcement_post({"title": "Sortie", "body": "Musée vendredi.", "audience": "class",
                                                   "class_ids": [self.a["id"], self.b["id"]], "email": True})["announcement"]
        self.assertEqual((both["target"], sorted(both["class_ids"]), both["emailed"]),
                         ("5-A, 5-B", sorted([self.a["id"], self.b["id"]]), 2))
        self.assertEqual(self.env["mail.mail"].search_count([]), mails + 2)
        other = S.algharb_school_level_save({"name": "6AP-D", "cycle": "primary", "tuition": 2100})
        levels = S.algharb_school_announcement_post({"title": "Réunion", "body": "Parents", "audience": "level",
                                                     "level_ids": [self.level["id"], other["id"]]})["announcement"]
        self.assertEqual(levels["target"], "5AP-D, 6AP-D")
        notice = self.env["algharb.school.announcement"].browse(levels["id"])
        self.assertEqual(set(notice._algharb_pupils().mapped("name")), {"Yassine", "Salma", "Adam"})
        with self.assertRaises(UserError):  # no class chosen
            S.algharb_school_announcement_post({"title": "X", "body": "Y", "audience": "class", "class_ids": []})
        with self.assertRaises(AccessError):  # a teacher may not add a class he does not teach
            T.algharb_school_announcement_post({"title": "X", "body": "Y", "audience": "class",
                                                "class_ids": [self.a["id"], self.b["id"]]})

    def test_announcement_files(self):
        S, T = self.S, self.T
        pdf = base64.b64encode(b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF").decode()
        mails = self.env["mail.mail"].search_count([])
        # With files on their way, the email waits for them, then names them.
        posted = T.algharb_school_announcement_post({"title": "Fournitures", "body": "Liste jointe.", "audience": "class",
                                                     "class_ids": [self.a["id"]], "email": True, "files_to_come": True},
                                                    link_base="https://ecole.example")["announcement"]
        self.assertEqual((posted["emailed"], posted["email_pending"]), (0, True))
        added = T.algharb_school_announcement_attach(posted["id"], "liste.pdf", pdf)["file"]
        self.assertEqual(self.env["mail.mail"].search_count([]), mails)
        sent = T.algharb_school_announcement_send(posted["id"])["announcement"]
        self.assertEqual((sent["emailed"], sent["email_pending"], [f["name"] for f in sent["files"]]), (1, False, ["liste.pdf"]))
        mail = self.env["mail.mail"].search([("email_to", "=", "alaoui@example.ma")], order="id desc", limit=1)
        self.assertIn("liste.pdf", mail.body_html)
        self.assertIn("https://ecole.example/ar/parent/messages", mail.body_html)
        self.assertFalse(mail.attachment_ids)
        T.algharb_school_announcement_send(posted["id"])  # sent once only
        self.assertEqual(self.env["mail.mail"].search_count([]), mails + 1)
        self.assertFalse(self.env["ir.attachment"].browse(added["id"]).public)
        self.assertEqual(base64.b64decode(S.algharb_school_announcement_download(added["id"])["data"])[:4], b"%PDF")
        with self.assertRaises(UserError):  # not a school file
            T.algharb_school_announcement_attach(posted["id"], "page.pdf", base64.b64encode(b"<html><script>x</script></html>").decode())
        for i in range(4):
            T.algharb_school_announcement_attach(posted["id"], f"p{i}.pdf", pdf)
        with self.assertRaises(UserError):  # five per announcement
            T.algharb_school_announcement_attach(posted["id"], "p5.pdf", pdf)
        # The office's notice to a class: another teacher neither changes nor opens its files.
        office = S.algharb_school_announcement_post({"title": "Note", "body": "Interne", "audience": "class",
                                                     "class_ids": [self.b["id"]]})["announcement"]
        theirs = S.algharb_school_announcement_attach(office["id"], "note.pdf", pdf)["file"]
        with self.assertRaises(AccessError):
            T.algharb_school_announcement_attach(office["id"], "x.pdf", pdf)
        with self.assertRaises(AccessError):
            T.algharb_school_announcement_detach(theirs["id"])
        with self.assertRaises(UserError):
            T.algharb_school_announcement_download(theirs["id"])
        T.algharb_school_announcement_detach(added["id"])
        ids = [f["id"] for f in T.algharb_school_announcements()["announcements"][0]["files"]]
        self.assertEqual(len(ids), 4)
        T.algharb_school_announcement_delete(posted["id"])  # its files go with it
        self.assertFalse(self.env["ir.attachment"].browse(ids).exists())

    def test_held_announcement_email_sent_by_cron(self):
        posted = self.T.algharb_school_announcement_post({"title": "Sortie", "body": "Jeudi", "audience": "class",
                                                          "class_ids": [self.a["id"]], "email": True, "files_to_come": True},
                                                         link_base="https://ecole.example")["announcement"]
        notice = self.env["algharb.school.announcement"].browse(posted["id"])
        self.S._cron_algharb_announcement_emails()
        self.assertTrue(notice.email_pending)  # not yet: the files may still be on their way
        self.env.cr.execute("UPDATE algharb_school_announcement SET create_date = now() - interval '1 hour' WHERE id = %s",
                            [notice.id])
        notice.invalidate_recordset()
        self.S._cron_algharb_announcement_emails()
        self.assertEqual((notice.email_pending, notice.emailed), (False, 1))
        mail = self.env["mail.mail"].search([("email_to", "=", "alaoui@example.ma")], order="id desc", limit=1)
        self.assertIn("https://ecole.example/ar/parent/messages", mail.body_html)

    def test_office_messages(self):
        S = self.S
        family = self.pa["guardian_id"]
        S.algharb_school_message_send(family, "Bonjour, merci de passer au secrétariat.", self.pa["id"], "https://ecole.example")
        conv = S.algharb_school_conversation(family)
        self.assertEqual([m["author"] for m in conv["messages"]], ["school"])
        self.assertFalse(conv["messages"][0]["read"])  # not read by the family yet
        with self.assertRaises(UserError):  # Salma is not this family's child
            S.algharb_school_message_send(family, "x", self.pb["id"])
        self.env["algharb.school.message"].create({"guardian_id": family, "author": "family", "body": "D'accord, jeudi."})
        inbox = S.algharb_school_inbox()
        self.assertEqual((inbox["unread"], inbox["threads"][0]["last"]), (1, "D'accord, jeudi."))
        S.algharb_school_conversation(family)
        self.assertEqual(S.algharb_school_inbox()["unread"], 0)
        with self.assertRaises(AccessError):  # teachers do not read families' messages
            self.T.algharb_school_inbox()
