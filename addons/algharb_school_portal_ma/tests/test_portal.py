import base64

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged

from odoo.addons.algharb_cmi_ma.lib import ma_cmi


@tagged("post_install", "-at_install")
class TestParentsPortal(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@ecole.example.ma"
        S = cls.Student = cls.env["algharb.student"]
        S.algharb_school_year_save({"name": "2024-2025", "date_start": "2024-09-01", "date_end": "2025-06-30"})
        year = cls.env["algharb.school.year"].search([("name", "=", "2024-2025")])
        level = S.algharb_school_level_save({"name": "CM2", "cycle": "primary", "mark_scale": "20", "tuition": 1200})
        cls.cls = S.algharb_school_class_save({"name": "CM2-C", "year_id": year.id, "level_id": level["id"]})
        cls.math = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.a = S.algharb_school_student_create({"name": "Sara", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Sara", "lang": "fr"}})
        cls.b = S.algharb_school_student_create({"name": "Other", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Other"}})
        cls.guardian = cls.env["res.partner"].browse(cls.a["guardian_id"])
        S.algharb_school_grades_save(cls.cls["id"], "1", cls.math["id"], {str(cls.a["id"]): [16, 14, None, None],
                                                                          str(cls.b["id"]): [10, None, None, None]})
        S.algharb_school_roll_save(cls.cls["id"], "2024-10-07", [{"student_id": cls.a["id"], "status": "late"}])
        S.algharb_school_bill("2024-09-01", "2024-09-01")

    def _invite(self):
        return self.Student.algharb_school_parent_invite(self.guardian.id, "sara.parent@example.ma", "fr",
                                                         "https://ecole.algharb.ma")

    def test_second_guardian_account(self):
        base = "https://ecole.algharb.ma"
        self.assertIsNone(self.Student.algharb_school_family(self.guardian.id)["parent2"])
        with self.assertRaises(UserError):  # no second guardian yet
            self.Student.algharb_school_parent_invite(self.guardian.id, "mum@example.ma", "fr", base, second=True)
        family = {"name": "Famille Sara", "second": {"name": "Mum Sara", "relation": "mother", "email": "mum@example.ma"}}
        self.Student.algharb_school_guardians_save(self.guardian.id, family)
        self._invite()
        with self.assertRaises(UserError):  # the first guardian's address
            self.Student.algharb_school_parent_invite(self.guardian.id, "sara.parent@example.ma", "fr", base, second=True)
        self.assertEqual(self.Student.algharb_school_family(self.guardian.id)["parent2"]["state"], "none")
        result = self.Student.algharb_school_parent_invite(self.guardian.id, "mum@example.ma", "fr", base, second=True)
        self.assertEqual(result["parent"]["state"], "invited")
        user = self.env["res.users"].search([("login", "=", "mum@example.ma")])
        self.assertTrue(user._is_portal())
        self.assertNotEqual(user.partner_id, self.guardian)
        self.assertEqual(len(self.guardian._algharb_family_users()), 2)
        # The same family: the same children and the same conversation with the office.
        Parent = self.env["algharb.school.parent"].with_user(user)
        home = Parent.algharb_parent_home()
        self.assertEqual((home["name"], [c["name"] for c in home["children"]]), ("Mum Sara", ["Sara"]))
        Parent.algharb_parent_message_send("Bonjour")
        self.assertEqual(self.env["algharb.school.message"].search([("body", "=", "Bonjour")]).guardian_id, self.guardian)
        # A corrected name keeps the account; closing it leaves the first guardian's one.
        family["second"]["name"] = "Mum S."
        self.Student.algharb_school_guardians_save(self.guardian.id, family)
        self.assertEqual((user.partner_id.name, user.active), ("Mum S.", True))
        self.assertEqual(self.Student.algharb_school_parent_revoke(self.guardian.id, second=True)["parent"]["state"], "revoked")
        self.assertFalse(user.active)
        self.assertEqual(self.Student.algharb_school_family(self.guardian.id)["parent"]["state"], "invited")
        self.Student.algharb_school_parent_invite(self.guardian.id, "mum@example.ma", "fr", base, second=True)
        self.assertTrue(user.active)
        # Removed from the family: the account is closed and no longer reaches it; the address can be used again.
        self.Student.algharb_school_guardians_save(self.guardian.id, {"name": "Famille Sara", "second": {}})
        self.assertFalse(user.active)
        self.assertFalse(user.partner_id.algharb_family_id)
        with self.assertRaises(AccessError):
            self.env["algharb.school.parent"].with_user(user).algharb_parent_home()
        self.Student.algharb_school_guardians_save(self.guardian.id, family)
        again = self.Student.algharb_school_parent_invite(self.guardian.id, "mum@example.ma", "fr", base, second=True)
        self.assertEqual(again["parent"]["state"], "invited")

    def test_invite_and_revoke(self):
        self.assertEqual(self.Student.algharb_school_family(self.guardian.id)["parent"]["state"], "none")
        result = self._invite()
        self.assertTrue(result["url"].startswith("https://ecole.algharb.ma/fr/invite?token="))
        self.assertEqual(result["parent"]["state"], "invited")
        self.assertTrue(result["parent"]["invite"]["expires"])
        # The link alone can be cancelled: the access stays, a new link can be sent.
        cancelled = self.Student.algharb_school_parent_invite_cancel(self.guardian.id)["parent"]
        self.assertEqual((cancelled["state"], cancelled["invite"]), ("invited", None))
        result = self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        self.assertTrue(user._is_portal())
        self.assertEqual(user.partner_id, self.guardian)
        self.assertEqual(self.guardian.email, "sara.parent@example.ma")
        mail = self.env["mail.mail"].search([("email_to", "=", "sara.parent@example.ma")], order="id desc", limit=1)
        self.assertIn(result["url"].replace("&", "&amp;"), mail.body_html)
        # The same address cannot open a second account.
        other = self.env["res.partner"].browse(self.b["guardian_id"])
        with self.assertRaises(UserError):
            self.Student.algharb_school_parent_invite(other.id, "sara.parent@example.ma", "fr", "https://ecole.algharb.ma")
        revoked = self.Student.algharb_school_parent_revoke(self.guardian.id)
        self.assertEqual(revoked["parent"]["state"], "revoked")
        self.assertFalse(user.active)
        # Invited again: the same account comes back.
        self.assertEqual(self._invite()["parent"]["state"], "invited")
        self.assertTrue(user.active)

    def test_parent_sees_own_children_and_published_marks(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        P = self.env["algharb.school.parent"].with_user(user)
        home = P.algharb_parent_home()
        self.assertEqual([c["name"] for c in home["children"]], ["Sara"])
        self.assertEqual(home["children"][0]["late"], 1)
        self.assertGreater(home["balance"], 0)
        # Marks stay hidden until the director publishes the term.
        child = P.algharb_parent_child(self.a["id"])
        self.assertIsNone(child["term"])
        self.assertIsNone(child["card"])
        # The director validates each subject's marks before publishing; the family sees validated marks.
        with self.assertRaises(UserError):
            self.Student.algharb_school_publish(self.cls["id"], "1")
        marks = P.algharb_parent_marks(self.a["id"], "1")
        self.assertFalse(marks["subjects"][0]["validated"])
        self.Student.algharb_school_markbook_action(self.cls["id"], "1", self.math["id"], "validate")
        marks = P.algharb_parent_marks(self.a["id"], "1")
        self.assertEqual([c["mark"] for c in marks["subjects"][0]["cells"][:2]], [16.0, 14.0])
        self.assertEqual(marks["subjects"][0]["average"], 15.0)
        self.assertEqual(marks["progress"], [{"name": "Maths", "t1": 15.0, "t2": None}])
        results = self.Student.algharb_school_publish(self.cls["id"], "1")
        self.assertTrue(results["published"])
        child = P.algharb_parent_child(self.a["id"], "1")
        self.assertEqual(child["card"]["average"], 15.0)
        self.assertEqual(child["card"]["rank"], 1)
        self.assertEqual(child["card"]["subjects"][0]["marks"][:2], [16.0, 14.0])
        with self.assertRaises(UserError):
            P.algharb_parent_child(self.b["id"])
        account = P.algharb_parent_account()
        self.assertEqual(len(account["invoices"]), 1)
        self.assertFalse(account["card"])
        # Staff screens stay closed to parents.
        with self.assertRaises(AccessError):
            self.Student.with_user(user).algharb_school_family(self.guardian.id)
        with self.assertRaises(AccessError):
            self.env["algharb.school.parent"].algharb_parent_home()  # an internal user

    def test_parent_opens_diary_files(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        S = self.Student
        entry = S.algharb_school_diary_save({"class_id": self.cls["id"], "subject_id": self.math["id"], "date": "2024-10-07",
                                             "homework": "Ex. 3", "due_date": "2024-10-09"})["entry"]
        f = S.algharb_school_diary_attach(entry["id"], "tableau.png", base64.b64encode(
            b"\x89PNG\r\n\x1a\n" + b"0" * 32).decode())["file"]
        P = self.env["algharb.school.parent"].with_user(user)
        diary = P.algharb_parent_diary(self.a["id"], "2024-10-07")
        self.assertEqual([x["name"] for x in diary["entries"][0]["files"]], ["tableau.png"])
        self.assertEqual(P.algharb_parent_diary_download(self.a["id"], f["id"])["mimetype"], "image/png")
        with self.assertRaises(UserError):  # not one of the family's children
            P.algharb_parent_diary_download(self.b["id"], f["id"])
        with self.assertRaises(AccessError):  # the staff download stays closed to parents
            S.with_user(user).algharb_school_diary_download(f["id"])

    def test_card_payment(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        self.Student.algharb_school_cmi_save({"client_id": "600000001", "store_key": "SchoolKey|1", "live": False})
        settings = self.Student.algharb_school_setup()["settings"]
        self.assertTrue(settings["cmi_key_set"])
        self.assertNotIn("SchoolKey", str(settings))
        P = self.env["algharb.school.parent"].with_user(user)
        invoice = self.env["account.move"].search([("partner_id", "=", self.guardian.id)])
        form = P.algharb_parent_card_start(invoice.id, "fr", "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")
        self.assertEqual(form["url"], ma_cmi.TEST_GATEWAY)
        self.assertEqual(form["fields"]["amount"], "1200.00")
        tx = self.env["algharb.school.card.payment"].search([("move_id", "=", invoice.id)])
        Tx = self.env["algharb.school.card.payment"]
        params = {"oid": tx.name, "amount": "1200.00", "currency": "504", "ProcReturnCode": "00", "Response": "Approved",
                  "TransId": "T1", "MaskedPan": "4111XXXXXXXX1111"}
        bad = dict(params, HASH="forged")
        self.assertEqual(Tx._handle_callback(bad), ma_cmi.REFUSE)
        params["HASH"] = ma_cmi.sign(params, "SchoolKey|1")
        self.assertEqual(Tx._handle_callback(params), ma_cmi.CAPTURE)
        self.assertEqual(tx.state, "done")
        self.assertIn(invoice.payment_state, ("paid", "in_payment"))
        # The same result delivered twice records one payment.
        self.assertEqual(Tx._handle_callback(params), ma_cmi.CAPTURE)
        self.assertEqual(len(self.env["account.payment"].search([("partner_id", "=", self.guardian.id)])), 1)
        self.assertEqual(P.algharb_parent_card_status(invoice.id)["state"], "done")
        with self.assertRaises(UserError):
            P.algharb_parent_card_start(invoice.id, "fr", "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")


    def test_card_payment_by_child_and_fee(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        self.Student.algharb_school_cmi_save({"client_id": "600000001", "store_key": "SchoolKey|1", "live": False})
        P = self.env["algharb.school.parent"].with_user(user)
        owed = P.algharb_parent_account()["owed"]
        self.assertEqual([(r["student"], r["kind"], r["residual"]) for r in owed], [("Sara", "tuition", 1200.0)])
        with self.assertRaises(UserError):
            P.algharb_parent_card_start_split([{"student_id": self.a["id"], "kind": "canteen"}], "fr",
                                              "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")
        form = P.algharb_parent_card_start_split([{"student_id": self.a["id"], "kind": "tuition"}], "fr",
                                                 "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")
        self.assertEqual(form["fields"]["amount"], "1200.00")
        Tx = self.env["algharb.school.card.payment"]
        tx = Tx.search([("move_id", "=", form["invoice_id"])], limit=1)
        params = {"oid": tx.name, "amount": "1200.00", "currency": "504", "ProcReturnCode": "00", "Response": "Approved",
                  "TransId": "T2"}
        params["HASH"] = ma_cmi.sign(params, "SchoolKey|1")
        self.assertEqual(Tx._handle_callback(params), ma_cmi.CAPTURE)
        self.assertEqual(tx.state, "done")
        self.assertEqual(self.env["algharb.school.allocation"].search([("payment_id", "=", tx.payment_id.id)]).amount, 1200)
        account = P.algharb_parent_account()
        self.assertEqual(account["owed"], [])
        self.assertEqual(account["payments"][0]["split"][0]["student"], "Sara")


@tagged("post_install", "-at_install")
class TestParentsDiaryMessages(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from datetime import date, timedelta
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@ecole.example.ma"
        S = cls.Student = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        day = min(today, date(start.year + 1, 6, 20))
        cls.day = str(day - timedelta(days=day.weekday() == 6))  # Sunday belongs to no school week
        year = S.algharb_school_year_save({"name": "P-year", "date_start": str(start), "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "CE2-P", "cycle": "primary", "mark_scale": "20", "tuition": 1200})
        other_level = S.algharb_school_level_save({"name": "CE1-P", "cycle": "primary", "mark_scale": "20", "tuition": 1100})
        cls.mine = S.algharb_school_class_save({"name": "CE2-P", "year_id": year["id"], "level_id": level["id"]})
        cls.other = S.algharb_school_class_save({"name": "CE1-P", "year_id": year["id"], "level_id": other_level["id"]})
        cls.math = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.math1 = S.algharb_school_subject_save({"name": "Maths", "level_id": other_level["id"], "coefficient": 3})
        cls.child = S.algharb_school_student_create({"name": "Sara", "class_id": cls.mine["id"], "enrolment_date": str(start),
                                                     "guardian": {"name": "Famille Sara", "lang": "fr"}})
        cls.stranger = S.algharb_school_student_create({"name": "Other", "class_id": cls.other["id"], "enrolment_date": str(start),
                                                        "guardian": {"name": "Famille Other"}})
        cls.guardian = cls.env["res.partner"].browse(cls.child["guardian_id"])
        S.algharb_school_parent_invite(cls.guardian.id, "sara.parent@example.ma", "fr", "https://ecole.algharb.ma")
        cls.P = cls.env["algharb.school.parent"].with_user(cls.env["res.users"].search([("login", "=", "sara.parent@example.ma")]))

    def test_diary_announcements_and_messages(self):
        S, P = self.Student, self.P
        S.algharb_school_diary_save({"class_id": self.mine["id"], "subject_id": self.math["id"], "date": self.day,
                                     "content": "Tables de 7", "homework": "Réciter la table de 7", "due_date": self.day})
        S.algharb_school_diary_save({"class_id": self.other["id"], "subject_id": self.math1["id"], "date": self.day,
                                     "content": "Additions"})
        diary = P.algharb_parent_diary(self.child["id"], self.day)
        self.assertEqual([e["content"] for e in diary["entries"]], ["Tables de 7"])
        with self.assertRaises(UserError):  # not one of the family's children
            P.algharb_parent_diary(self.stranger["id"])

        S.algharb_school_announcement_post({"title": "Kermesse", "body": "Samedi", "audience": "school"})
        S.algharb_school_announcement_post({"title": "CE1 sortie", "body": "Zoo", "audience": "class", "class_id": self.other["id"]})
        S.algharb_school_announcement_post({"title": "CE2 réunion", "body": "Parents", "audience": "level",
                                            "level_id": self.env["algharb.school.class"].browse(self.mine["id"]).level_id.id})
        self.assertEqual({a["title"] for a in P.algharb_parent_messages()["announcements"]}, {"Kermesse", "CE2 réunion"})
        # A notice to several classes reaches the families of each; its files are theirs to open, no one else's.
        pdf = base64.b64encode(b"%PDF-1.4\n%%EOF").decode()
        both = S.algharb_school_announcement_post({"title": "Sortie commune", "body": "Musée", "audience": "class",
                                                   "class_ids": [self.other["id"], self.mine["id"]]})["announcement"]
        mine = S.algharb_school_announcement_attach(both["id"], "programme.pdf", pdf)["file"]
        alone = S.algharb_school_announcement_post({"title": "CE1 seul", "body": "Zoo", "audience": "class",
                                                    "class_ids": [self.other["id"]]})["announcement"]
        theirs = S.algharb_school_announcement_attach(alone["id"], "ce1.pdf", pdf)["file"]
        notices = {a["title"]: a for a in P.algharb_parent_messages()["announcements"]}
        self.assertEqual([f["name"] for f in notices["Sortie commune"]["files"]], ["programme.pdf"])
        self.assertNotIn("CE1 seul", notices)
        self.assertEqual(P.algharb_parent_announcement_download(mine["id"])["mimetype"], "application/pdf")
        with self.assertRaises(UserError):
            P.algharb_parent_announcement_download(theirs["id"])
        S.algharb_school_announcement_delete(both["id"])
        S.algharb_school_announcement_delete(alone["id"])

        S.algharb_school_message_send(self.guardian.id, "Merci de signer le cahier.")
        home = P.algharb_parent_home()
        self.assertEqual(home["unread"], 1)
        self.assertEqual(len(home["news"]), 2)
        messages = P.algharb_parent_messages()["messages"]
        self.assertEqual([m["body"] for m in messages], ["Merci de signer le cahier."])
        self.assertEqual(P.algharb_parent_home()["unread"], 0)  # read when opened
        sent = self.env["mail.mail"].search_count([("email_to", "=", "contact@ecole.example.ma")])
        P.algharb_parent_message_send("C'est fait, merci.", self.child["id"])
        self.assertEqual(self.env["mail.mail"].search_count([("email_to", "=", "contact@ecole.example.ma")]), sent + 1)
        inbox = S.algharb_school_inbox()
        self.assertEqual((inbox["unread"], inbox["threads"][0]["name"]), (1, "Famille Sara"))
        with self.assertRaises(UserError):
            P.algharb_parent_message_send("   ")

    def test_calendar_for_the_family(self):
        import json
        from datetime import date, timedelta
        S, P = self.Student, self.P
        self.env["res.users"].with_user(P.env.user).algharb_push_subscribe("https://push.example.com/cal", {"p256dh": "x", "auth": "y"})
        soon = date.today() + timedelta(days=3)
        level = self.env["algharb.school.class"].browse(self.mine["id"]).level_id
        other = self.env["algharb.school.class"].browse(self.other["id"]).level_id
        S.algharb_school_calendar_save({"name": "Grève", "kind": "closure", "date_from": str(soon), "level_ids": [level.id]})
        S.algharb_school_calendar_save({"name": "Sortie CE1", "kind": "closure", "date_from": str(soon), "level_ids": [other.id]})
        S.algharb_school_calendar_save({"name": "Fête de fin d'année", "kind": "event", "date_from": str(soon + timedelta(days=5))})
        names = [c["name"] for c in P.algharb_parent_diary(self.child["id"])["calendar"]]
        self.assertEqual(names, ["Grève", "Fête de fin d'année"])  # not the other level's outing
        payloads = [json.loads(p.payload) for p in self.env["mail.push"].sudo().search(
            [("mail_push_device_id.endpoint", "=", "https://push.example.com/cal")])]
        self.assertEqual(len(payloads), 1)  # the closure of the child's level only; events are not pushed
        self.assertIn("Grève", payloads[0]["title"])

    def test_bus_and_canteen(self):
        S, P = self.Student, self.P
        bus = S.algharb_school_bus_save({"name": "Bus 2", "seats": 20, "driver": "Hamid", "driver_phone": "0661000000"})
        route = S.algharb_school_route_save({"name": "Hay Riad", "bus_id": bus["id"],
                                             "stops": [{"name": "Mosquée", "pickup": "07:20", "dropoff": "17:05"}]})
        S.algharb_school_transport_assign(self.child["id"], route["id"], route["stops"][0]["id"])
        S.algharb_school_transport_assign(self.stranger["id"], route["id"])
        S.algharb_school_canteen_assign(self.child["id"], "meal", "Sans gluten")
        S.algharb_school_menu_save({"date": self.day, "main": "Couscous"})
        S.algharb_school_meals_save(self.day, [self.child["id"]])
        out = P.algharb_parent_services(self.day)
        child = out["children"][0]
        self.assertEqual([c["name"] for c in out["children"]], ["Sara"])  # only the family's children
        morning, home = child["transport"]["to_school"], child["transport"]["home"]
        self.assertEqual((morning["stop"], morning["time"], morning["driver_phone"]), ("Mosquée", "07:20", "0661000000"))
        self.assertEqual((home["stop"], home["time"], home["start"], home["end"]), ("Mosquée", "17:05", "16:50", "17:05"))
        # Taken home by the parents: no afternoon trip.
        S.algharb_school_transport_assign(self.child["id"], None, direction="home")
        child = P.algharb_parent_services(self.day)["children"][0]
        self.assertEqual((bool(child["transport"]["to_school"]), child["transport"]["home"]), (True, None))
        self.assertEqual((child["canteen"]["plan"], child["allergies"]), ("meal", "Sans gluten"))
        self.assertIn("Couscous", [m["main"] for m in out["menus"]])

    def test_bus_live(self):
        S, P = self.Student, self.P
        bus = S.algharb_school_bus_save({"name": "Bus L", "seats": 20, "driver_phone": "0661000000"})
        route = S.algharb_school_route_save({"name": "Live", "bus_id": bus["id"],
                                             "stops": [{"name": "Mosquée", "pickup": "07:20", "dropoff": "17:05"}]})
        self.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        S.algharb_school_transport_assign(self.child["id"], route["id"], route["stops"][0]["id"])
        S.algharb_school_transport_assign(self.stranger["id"], route["id"])
        self.env["algharb.school.stop"].browse(route["stops"][0]["id"]).write({"latitude": 33.5950, "longitude": -7.6280})
        Run = self.env["algharb.school.run"].sudo()
        bus_rec = self.env["algharb.school.bus"].browse(bus["id"])  # the crew's calls, checked by the crew API
        trips = P.algharb_parent_bus_live()["trips"]
        self.assertEqual([(t["child_name"], t["direction"], t["state"]) for t in trips],
                         [("Sara", "to_school", "planned"), ("Sara", "home", "planned")])  # only the family's child
        run = Run._algharb_crew_start(bus_rec, route["trips"][0]["id"])
        Run._algharb_crew_ping(bus_rec, run["id"], 33.6000, -7.6280, 10)  # about 560 m away
        morning = P.algharb_parent_bus_live()["trips"][0]
        self.assertEqual((morning["state"], morning["approach"], morning["mark"]), ("running", "near", None))
        self.assertAlmostEqual(morning["distance"], 556, delta=10)
        Run._algharb_crew_ping(bus_rec, run["id"], 33.5951, -7.6280, 10)
        Run._algharb_crew_mark(bus_rec, run["id"], self.child["id"], "boarded")
        morning = P.algharb_parent_bus_live()["trips"][0]
        self.assertEqual((morning["approach"], morning["mark"], bool(morning["boarded_at"]), morning["dropped_at"]),
                         ("at_stop", "boarded", True, None))
        # At school, everyone gets off at once: the family sees both times.
        self.assertEqual(Run._algharb_crew_drop_all(bus_rec, run["id"])["dropped"], [self.child["id"]])
        Run._algharb_crew_finish(bus_rec, run["id"])
        morning = P.algharb_parent_bus_live()["trips"][0]
        self.assertEqual((morning["state"], morning["position"], morning["mark"]), ("done", None, "dropped"))
        self.assertTrue(morning["boarded_at"] and morning["dropped_at"] >= morning["boarded_at"])

    def test_bus_week_and_not_riding(self):
        from datetime import timedelta
        from odoo.exceptions import AccessError
        S, P = self.Student, self.P
        bus = S.algharb_school_bus_save({"name": "Bus S", "seats": 20, "driver_phone": "0661000000"})
        route = S.algharb_school_route_save({"name": "Skip", "bus_id": bus["id"],
                                             "stops": [{"name": "Mosquée", "pickup": "00:40", "dropoff": "17:05"}],
                                             "trips": [{"direction": "to_school", "start": "00:30", "end": "01:00"},
                                                       {"direction": "home", "start": "16:50", "end": "17:20"}]})
        self.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        S.algharb_school_transport_assign(self.child["id"], route["id"], route["stops"][0]["id"])
        S.algharb_school_transport_assign(self.stranger["id"], route["id"])
        transport = P.algharb_parent_services(self.day)["children"][0]["transport"]
        self.assertEqual(len(transport["week"]), 6)
        self.assertEqual((transport["week"][0]["to_school"]["time"], transport["week"][0]["home"]["time"]), ("00:40", "17:05"))
        Run = self.env["algharb.school.run"].sudo()
        today = Run._algharb_today(self.env.company)
        later = today + timedelta(days=3)
        skips = P.algharb_parent_ride_skip(self.child["id"], str(later), "both")
        self.assertEqual(sorted((s["date"], s["direction"], s["source"]) for s in skips),
                         [(str(later), "home", "family"), (str(later), "to_school", "family")])
        self.assertEqual(P.algharb_parent_ride_skip(self.child["id"], str(later), "both", True), [])
        with self.assertRaises(UserError):  # the morning bus left at half past midnight
            P.algharb_parent_ride_skip(self.child["id"], str(today), "to_school")
        with self.assertRaises(AccessError):  # another family's child
            P.algharb_parent_ride_skip(self.stranger["id"], str(later), "both")
        # The school office may still note it; the crew see it.
        S.algharb_school_ride_skip(self.child["id"], str(today), "to_school")
        info = Run._algharb_crew_info(self.env["algharb.school.bus"].browse(bus["id"]))
        morning = next(t for t in info["trips"] if t["direction"] == "to_school")
        self.assertEqual({p["name"]: p["skip"] for p in morning["pupils"]}["Sara"], "school")
        self.assertTrue(next(t for t in P.algharb_parent_bus_live()["trips"] if t["direction"] == "to_school")["skip"])

    def test_notifications(self):
        import json
        from unittest.mock import patch
        S, P = self.Student, self.P
        parent = P.env.user
        Users = self.env["res.users"]
        keys = {"p256dh": "BPkey", "auth": "authkey"}
        Users.with_user(parent).algharb_push_subscribe("https://push.example.com/parent", keys)
        director = Users.create({"name": "Directrice", "login": "directrice.notif@example.ma",
                                 "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_manager").id)]})
        Users.with_user(director).algharb_push_subscribe("https://push.example.com/office", keys)
        Push = self.env["mail.push"].sudo()

        def pushes(endpoint):
            return [json.loads(p.payload) for p in Push.search([("mail_push_device_id.endpoint", "=", endpoint)])]

        self.env.company.algharb_school_bus_alert_minutes = 3  # at the town speed: about 900 m
        bus = S.algharb_school_bus_save({"name": "Bus N", "seats": 20})
        route = S.algharb_school_route_save({"name": "Notif", "bus_id": bus["id"],
                                             "stops": [{"name": "Mosquée", "pickup": "07:20", "dropoff": "17:05"}]})
        self.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        S.algharb_school_transport_assign(self.child["id"], route["id"], route["stops"][0]["id"])
        self.env["algharb.school.stop"].browse(route["stops"][0]["id"]).write({"latitude": 33.5950, "longitude": -7.6280})
        Run = self.env["algharb.school.run"].sudo()
        bus_rec = self.env["algharb.school.bus"].browse(bus["id"])
        with patch.object(type(self.env["ir.cron"]), "_trigger"):
            run = Run._algharb_crew_start(bus_rec, route["trips"][0]["id"])
            Run._algharb_crew_ping(bus_rec, run["id"], 33.6100, -7.6280, 10)  # about 1.7 km: not yet
            self.assertEqual(pushes("https://push.example.com/parent"), [])
            Run._algharb_crew_ping(bus_rec, run["id"], 33.6000, -7.6280, 10)  # about 560 m: approaching
            Run._algharb_crew_ping(bus_rec, run["id"], 33.5990, -7.6280, 10)  # still close: told once only
            sent = pushes("https://push.example.com/parent")
            self.assertEqual(len(sent), 1)
            self.assertEqual(sent[0]["url"], "/fr/parent/services")
            self.assertIn("Sara", sent[0]["body"])
            self.assertEqual(pushes("https://push.example.com/office"), [])

            S.algharb_school_message_send(self.guardian.id, "Merci de signer le cahier.")
            sent = pushes("https://push.example.com/parent")
            self.assertEqual(sent[-1]["url"], "/fr/parent/messages")
            self.assertNotIn("cahier", sent[-1]["body"])  # the message itself stays in the app
            P.algharb_parent_message_send("C'est fait, merci.")
            office = pushes("https://push.example.com/office")
            self.assertEqual(len(office), 1)
            self.assertTrue(office[0]["url"].endswith(f"/school/messages/{self.guardian.id}"))
            self.assertEqual(len(pushes("https://push.example.com/parent")), 2)  # not told of their own message

    def test_bus_day_for_the_family(self):
        """A family asks to change a trip for a day (the office is told, then the family), the crew see the child on
        the other trip, the family is told when the child gets on and off, and places their door."""
        import json
        from datetime import timedelta
        from unittest.mock import patch
        S, P = self.Student, self.P
        parent = P.env.user
        Users = self.env["res.users"]
        keys = {"p256dh": "BPkey", "auth": "authkey"}
        Users.with_user(parent).algharb_push_subscribe("https://push.example.com/parent-d", keys)
        director = Users.create({"name": "Directrice D", "login": "directrice.day@example.ma",
                                 "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_manager").id)]})
        Users.with_user(director).algharb_push_subscribe("https://push.example.com/office-d", keys)
        Push = self.env["mail.push"].sudo()

        def pushes(endpoint):
            return [json.loads(p.payload) for p in Push.search([("mail_push_device_id.endpoint", "=", endpoint)])]

        bus = S.algharb_school_bus_save({"name": "Bus J", "seats": 20})
        home = S.algharb_school_route_save({"name": "Jour", "bus_id": bus["id"], "stops": [
            {"name": "Mosquée", "pickup": "00:40", "dropoff": "23:30"}]})
        bus2 = S.algharb_school_bus_save({"name": "Bus M", "seats": 20})
        other = S.algharb_school_route_save({"name": "Mamie", "bus_id": bus2["id"], "stops": [
            {"name": "Place", "pickup": "00:45", "dropoff": "23:35"}]})
        self.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        self.env["algharb.school.trip"].browse(other["trips"][1]["id"]).write({"start": 23.75, "end": 23.9})
        self.env["algharb.school.trip"].browse(home["trips"][1]["id"]).write({"start": 23.4, "end": 23.6})
        S.algharb_school_transport_assign(self.child["id"], home["id"], home["stops"][0]["id"])
        Run = self.env["algharb.school.run"].sudo()
        today = Run._algharb_today(self.env.company)
        services = P.algharb_parent_services(self.day)
        self.assertIn("Mamie", [r["name"] for r in services["routes"]])
        with patch.object(type(self.env["ir.cron"]), "_trigger"):
            changes = P.algharb_parent_ride_change(self.child["id"], str(today), "home", other["id"],
                                                   other["stops"][0]["id"], "Chez sa grand-mère")
            self.assertEqual([c["state"] for c in changes], ["requested"])
            self.assertEqual(len(pushes("https://push.example.com/office-d")), 1)
            with self.assertRaises(UserError):  # a stop of another route
                P.algharb_parent_ride_change(self.child["id"], str(today), "home", other["id"], home["stops"][0]["id"])
            S.algharb_school_ride_change_decide(changes[0]["id"], True)
            told = pushes("https://push.example.com/parent-d")
            self.assertEqual(len(told), 1)
            # The crew of the other trip see the child, marked as a change of the day.
            info = Run._algharb_crew_info(self.env["algharb.school.bus"].browse(bus2["id"]))
            mamie = next(t for t in info["trips"] if t["route_name"] == "Mamie" and t["direction"] == "home")
            pupil = next(p for p in mamie["pupils"] if p["name"] == "Sara")
            self.assertEqual((pupil["changed"], pupil["stop_id"], pupil["time"]), (True, other["stops"][0]["id"], "23:35"))
            jour = Run._algharb_crew_info(self.env["algharb.school.bus"].browse(bus["id"]))["trips"]
            self.assertFalse(any(p["name"] == "Sara" for t in jour if t["direction"] == "home" for p in t["pupils"]))
            live = next(t for t in P.algharb_parent_bus_live()["trips"] if t["direction"] == "home")
            self.assertEqual((live["route"], live["changed"]), ("Mamie", True))
            # Told when the child gets on and off the bus, once each.
            bus_rec = self.env["algharb.school.bus"].browse(bus2["id"])
            run = Run._algharb_crew_start(bus_rec, mamie["id"])
            Run._algharb_crew_mark(bus_rec, run["id"], self.child["id"], "boarded")
            Run._algharb_crew_mark(bus_rec, run["id"], self.child["id"], "boarded")
            Run._algharb_crew_mark(bus_rec, run["id"], self.child["id"], "dropped")
            told = pushes("https://push.example.com/parent-d")
            self.assertEqual(len(told), 3)
            self.assertIn("Place", told[-1]["body"])
        # The family's door, placed from their phone after agreeing.
        S.algharb_school_transport_assign(self.child["id"], home["id"], "home")
        doors = P.algharb_parent_services(self.day)["children"][0]["transport"]["doors"]
        self.assertEqual(len(doors), 1)
        with self.assertRaises(UserError):
            P.algharb_parent_door_location(self.child["id"], doors[0]["stop_id"], 33.6, -7.6, 10)
        doors = P.algharb_parent_door_location(self.child["id"], doors[0]["stop_id"], 33.6, -7.6, 10, True)
        self.assertEqual((doors[0]["proposed"], doors[0]["located"]), (True, False))
        with self.assertRaises(UserError):  # only the family's own door
            P.algharb_parent_door_location(self.child["id"], other["stops"][0]["id"], 33.6, -7.6, 10, True)

    def test_health_record_by_the_family(self):
        S, P = self.Student, self.P
        self.assertTrue(next(c for c in P.algharb_parent_home()["children"] if c["id"] == self.child["id"])["health_todo"])
        row = P.algharb_parent_health_save(self.child["id"], {"allergy_level": "mild", "allergies": "Lactose",
                                                               "share_alerts": True, "contact1_name": "Oncle",
                                                               "contact1_phone": "+212 661 000 000"})
        self.assertTrue(row["confirmed"] and row["share_alerts"])
        self.assertEqual(row["consent_by"], P.env.user.name)
        self.assertFalse(next(c for c in P.algharb_parent_home()["children"] if c["id"] == self.child["id"])["health_todo"])
        self.assertEqual(S.algharb_school_health(self.child["id"])["allergies"], "Lactose")  # the office sees it
        with self.assertRaises(UserError):  # not one of the family's children
            P.algharb_parent_health(self.stranger["id"])

    def test_insurance_shown_to_the_family(self):
        S, P = self.Student, self.P
        self.assertFalse(P.algharb_parent_insurance()["known"])
        S.algharb_school_insurance_save({"insurer": "Assureur Test", "premium": 95, "cover": "Accidents", "steps": "Prévenir l'école"})
        child = S.browse(self.child["id"])
        child.level_id.insurance = 150
        info = P.algharb_parent_insurance()
        self.assertTrue(info["known"])
        self.assertEqual((info["insurer"], info["premium"], info["cover"], info["steps"]),
                         ("Assureur Test", 95, "Accidents", "Prévenir l'école"))
        fees = {c["child"]: c["fee"] for c in info["children"]}
        self.assertEqual(fees[child.name], child.level_id._algharb_fees(child.class_id.year_id)["insurance"])
        self.assertNotIn(S.browse(self.stranger["id"]).name, fees)

    def test_contract_and_documents_by_the_family(self):
        S, P = self.Student, self.P
        child = S.browse(self.child["id"])
        year = child.class_id.year_id
        S.algharb_school_contract_issue(year.id, [child.id])
        todo = P.algharb_parent_home()["contracts_todo"]
        self.assertEqual([t["child"] for t in todo], [child.name])
        contract = P.algharb_parent_contract(todo[0]["id"])
        self.assertEqual(contract["state"], "sent")
        self.assertTrue(contract["content"]["fees"])
        with self.assertRaises(UserError):
            P.algharb_parent_contract_sign(contract["id"], child.guardian_id.name)  # the box is not ticked
        signed = P.algharb_parent_contract_sign(contract["id"], child.guardian_id.name, True)
        self.assertEqual((signed["state"], signed["sign_method"]), ("signed", "portal"))
        record = self.env["algharb.school.contract"].browse(contract["id"])
        self.assertEqual(record.signer_user_id, P.env.user)
        self.assertEqual(P.algharb_parent_home()["contracts_todo"], [])
        html = self.env["ir.actions.report"]._render_qweb_html("algharb_school_ma.action_report_school_contract", record.ids)[0]
        self.assertIn(record.content_hash, html.decode())
        stranger = S.browse(self.stranger["id"])
        S.algharb_school_contract_issue(stranger.class_id.year_id.id, [stranger.id])
        other = self.env["algharb.school.contract"].search([("student_id", "=", stranger.id)])
        with self.assertRaises(UserError):  # not one of the family's children
            P.algharb_parent_contract(other.id)
        docs = P.algharb_parent_doc_request(child.id, "certificate", "Pour la CNSS")
        self.assertEqual(docs["requests"][0]["status"], "open")
        P.algharb_parent_doc_request(child.id, "report_card")
        P.algharb_parent_doc_request(child.id, "other")
        with self.assertRaises(UserError):  # three open requests at most
            P.algharb_parent_doc_request(child.id, "leaving")
        S.algharb_school_doc_set(docs["requests"][0]["id"], "done")
        self.assertEqual(S.algharb_school_docs()["open"], 2)

    def test_plan_and_cheques_for_the_family(self):
        from datetime import date
        from unittest.mock import patch
        S, P = self.Student, self.P
        child = S.browse(self.child["id"])
        year = child.class_id.year_id
        S.algharb_school_family_plan_save(child.guardian_id.id, year.id, "yearly")
        month = str(max(year.date_start, date.today().replace(day=1)))
        S.algharb_school_bill(month, month)
        bank = self.env["account.journal"].search([("company_id", "=", self.env.company.id), ("type", "=", "bank")], limit=1)
        res = S.algharb_school_cheque_save({"partner_id": child.guardian_id.id, "bank": "CIH Bank", "number": "777",
                                            "amount": 100, "due_date": str(date.today())})
        S.algharb_school_cheque_deposit(res["ids"], bank.id)
        with patch.object(type(self.env["algharb.school.cheque"]), "_algharb_notify_bounce",
                          autospec=True, side_effect=lambda rec: True) as notify:
            S.algharb_school_cheque_action(res["ids"][0], "bounce", {"reason": "Sans provision"})
            self.assertEqual(notify.call_count, 1)
        account = P.algharb_parent_account()
        self.assertEqual(account["plan"]["frequency"], "yearly")
        self.assertEqual(len(account["plan"]["schedule"]), 1)
        self.assertTrue(account["plan"]["schedule"][0]["invoices"])
        self.assertEqual([(c["number"], c["state"], c["open_bounce"]) for c in account["cheques"]], [("777", "bounced", True)])
        # The family is told by a push (no device here: nothing is sent, nothing fails).
        self.env["algharb.school.cheque"].browse(res["ids"])._algharb_notify_bounce()

    def test_observations_for_the_family(self):
        import json
        from unittest.mock import patch
        S, P = self.Student, self.P
        sheet = S.algharb_school_obs_sheet(self.mine["id"], self.math["id"])
        cat = {c["code"]: c["id"] for c in sheet["categories"]}
        sara = self.child["id"]

        def save(*items):
            S.algharb_school_obs_save(self.mine["id"], self.math["id"], None, list(items))

        save({"student_id": sara, "category_id": cat["participation"]},
             {"student_id": sara, "category_id": cat["homework_missing"], "note": "Exercice 3"},
             {"student_id": sara, "category_id": cat["homework_missing"]})
        out = P.algharb_parent_observations(sara)
        self.assertEqual([(p["week"], p["period"]) for p in out["positives"]], [(1, 1)])
        self.assertEqual(out["notes"], [])  # twice only: not told yet
        save({"student_id": sara, "category_id": cat["homework_missing"]})
        notes = P.algharb_parent_observations(sara)["notes"]
        self.assertEqual(len(notes), 3)  # the third time: the family sees them
        self.assertEqual({n["note"] for n in notes}, {""})  # a teacher's note stays private unless passed on
        save({"student_id": sara, "category_id": cat["behaviour"], "note": "Bavardage", "inform": True})
        self.assertIn("Bavardage", [n["note"] for n in P.algharb_parent_observations(sara)["notes"]])
        with self.assertRaises(UserError):  # not one of the family's children
            P.algharb_parent_observations(self.stranger["id"])

        self.env["res.users"].with_user(P.env.user).algharb_push_subscribe("https://push.example.com/obs", {"p256dh": "x", "auth": "y"})
        Obs = self.env["algharb.school.observation"]

        def pushes():
            return [json.loads(p.payload) for p in self.env["mail.push"].sudo().search(
                [("mail_push_device_id.endpoint", "=", "https://push.example.com/obs")])]

        with patch.object(type(self.env["ir.cron"]), "_trigger"):
            Obs._algharb_cron_family(weekly=True)
            sent = pushes()
            self.assertEqual(len(sent), 2)  # the note to pass on, and the week's summary
            self.assertTrue(any(p["url"] == f"/fr/parent/child/{sara}" for p in sent))
            self.assertTrue(any("✋1" in p["body"] for p in sent))
            Obs._algharb_cron_family(weekly=True)
            self.assertEqual(len(pushes()), 2)  # told once
