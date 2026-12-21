from datetime import timedelta

from freezegun import freeze_time

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestBusTracking(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.partner_id.tz = "Africa/Casablanca"
        S = cls.S = cls.env["algharb.student"]
        S.algharb_school_year_save({"name": "2095-2096", "date_start": "2095-09-01", "date_end": "2096-06-30"})
        year = cls.env["algharb.school.year"].search([("name", "=", "2095-2096")])
        level = S.algharb_school_level_save({"name": "CE2-G", "cycle": "primary", "tuition": 1000})
        klass = S.algharb_school_class_save({"name": "CE2-G", "year_id": year.id, "level_id": level["id"]})
        new = lambda name: S.algharb_school_student_create({  # noqa: E731
            "name": name, "class_id": klass["id"], "enrolment_date": "2095-09-01",
            "guardian": {"name": f"Famille {name}", "phone": "0661"}})
        cls.a, cls.b, cls.c = new("Amine"), new("Basma"), new("Chadi")
        cls.bus = S.algharb_school_bus_save({"name": "Bus G", "seats": 20, "driver": "Hamid", "driver_phone": "0661"})
        cls.bus2 = S.algharb_school_bus_save({"name": "Bus H", "seats": 20})
        cls.route = S.algharb_school_route_save({"name": "Gauthier", "bus_id": cls.bus["id"], "stops": [
            {"name": "Gauthier", "pickup": "07:10", "dropoff": "17:10"}, {"name": "Lusitania", "pickup": "07:25", "dropoff": "17:00"}]})
        cls.stop1, cls.stop2 = cls.route["stops"][0]["id"], cls.route["stops"][1]["id"]
        cls.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        S.algharb_school_transport_assign(cls.a["id"], cls.route["id"], cls.stop2)
        S.algharb_school_transport_assign(cls.b["id"], cls.route["id"], cls.stop1, "to_school")
        cls.to_school, cls.home = (t["id"] for t in cls.route["trips"])
        cls.Run = cls.env["algharb.school.run"].sudo()
        cls.hamid = S.algharb_school_crew_save({"name": "Hamid", "role": "driver", "phone": "0661 23 45 67", "bus_id": cls.bus["id"]})
        cls.other = S.algharb_school_crew_save({"name": "Omar", "role": "driver", "phone": "+212 662 00 00 01", "bus_id": cls.bus2["id"]})
        invite = S.algharb_school_crew_invite(cls.hamid["id"], "ar", "https://ecole.example.ma")
        cls.invite = invite
        cls.user = cls.env["res.users"].search([("login", "=", "0661234567")])
        S.algharb_school_crew_invite(cls.other["id"], "fr", "https://ecole.example.ma")
        cls.user2 = cls.env["res.users"].search([("login", "=", "0662000001")])

    def app(self, user=None):
        return self.env["algharb.school.crew.app"].with_user(user or self.user)

    def test_crew_account(self):
        S = self.S
        self.assertTrue(self.invite["url"].startswith("https://ecole.example.ma/ar/invite?token="))
        self.assertFalse(self.invite["emailed"])  # no email: the link is sent by WhatsApp or SMS
        self.assertEqual(self.invite["login"], "0661234567")
        self.assertTrue(self.user.share)  # a portal account: no access to the office's screens
        self.assertEqual(self.user._algharb_frontend_area(), "crew")
        with self.assertRaises(AccessError):
            S.with_user(self.user).algharb_school_live()
        with self.assertRaises(AccessError):  # a parent or office user is not crew
            self.env["algharb.school.crew.app"].algharb_crew_info()
        with self.assertRaises(UserError):
            S.algharb_school_crew_save({"name": "X", "phone": "12345", "bus_id": self.bus["id"]})
        rows = {r["name"]: r for r in S.algharb_school_crew()}
        self.assertEqual((rows["Hamid"]["state"], rows["Hamid"]["bus_name"]), ("invited", "Bus G"))
        # Signed out of every device, then the account closed: the crew area is refused.
        self.env["res.users.apikeys"].with_user(self.user)._generate("rpc", "Algharb frontend test", fields.Datetime.now() + timedelta(hours=1))
        self.assertEqual(S.algharb_school_crew()[0]["sessions"], 1)
        self.assertEqual(S.algharb_school_crew_sign_out(self.hamid["id"])["sessions"], 0)
        S.algharb_school_crew_revoke(self.hamid["id"])
        self.assertFalse(self.user.active)
        self.assertEqual(S.algharb_school_crew_invite(self.hamid["id"], "fr", "https://ecole.example.ma")["crew"]["state"], "invited")

    def test_director_manages_crew(self):
        """A real director (not the superuser): crew records are read-only to the staff, changed through the API."""
        director = self.env["res.users"].create({
            "name": "Directrice", "login": "directrice@ecole.example.ma", "company_id": self.env.company.id,
            "company_ids": [(6, 0, [self.env.company.id])],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("algharb_school_ma.group_school_manager").id])]})
        S = self.S.with_user(director)
        m = S.algharb_school_crew_save({"name": "Naima", "role": "attendant", "phone": "0662112233", "bus_id": self.bus["id"]})
        S.algharb_school_crew_save({**m, "name": "Naïma B."})
        invite = S.algharb_school_crew_invite(m["id"], "fr", "https://ecole.example.ma")
        self.assertEqual((invite["login"], invite["crew"]["name"]), ("0662112233", "Naïma B."))
        S.algharb_school_crew_sign_out(m["id"])
        S.algharb_school_crew_revoke(m["id"])
        self.assertTrue(S.algharb_school_crew_delete(m["id"]))
        secretary = self.env["res.users"].create({
            "name": "Secrétaire", "login": "secretaire@ecole.example.ma", "company_id": self.env.company.id,
            "company_ids": [(6, 0, [self.env.company.id])],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("algharb_school_ma.group_school_user").id])]})
        self.assertEqual(len(self.S.with_user(secretary).algharb_school_crew()), 2)  # sees the crew ...
        with self.assertRaises(AccessError):  # ... but only the director opens accounts
            self.S.with_user(secretary).algharb_school_crew_invite(self.other["id"], "fr", "https://ecole.example.ma")

    def test_crew_trip(self):
        S, Run = self.S, self.Run
        app = self.app()
        with freeze_time("2095-10-06 06:00:00"):  # 07:00 in Casablanca
            info = app.algharb_crew_info()
            self.assertEqual((info["date"], info["bus"]["name"], [(t["direction"], t["run"]) for t in info["trips"]]),
                             ("2095-10-06", "Bus G", [("to_school", None), ("home", None)]))
            self.assertEqual([(p["name"], p["stop_id"]) for p in info["trips"][0]["pupils"]],
                             [("Amine", self.stop2), ("Basma", self.stop1)])
            self.assertEqual([p["name"] for p in info["trips"][1]["pupils"]], ["Amine"])  # Basma goes home otherwise
            run = app.algharb_crew_start(self.to_school)
            self.assertEqual((run["state"], run["riders"], run["position"], run["started_by"]), ("running", 2, None, "Hamid"))
            # Positions: a phone without a fix is ignored; the trail keeps a point every 10 s or 30 m.
            self.assertTrue(app.algharb_crew_ping(run["id"], 0, 0)["ignored"])
            self.assertTrue(app.algharb_crew_ping(run["id"], 33.5890, -7.6320, 15, 8)["ok"])
            app.algharb_crew_ping(run["id"], 33.58901, -7.63201, 15, 8)
            record = Run.browse(run["id"])
            self.assertEqual(len(record.point_ids), 1)
            self.assertAlmostEqual(record.speed, 28.8)
            # Pupils boarding, with who ticked them; a stranger to the trip is refused.
            app.algharb_crew_mark(run["id"], self.a["id"], "boarded")
            app.algharb_crew_mark(run["id"], self.b["id"], "absent")
            self.assertEqual(record.boarding_ids.user_id, self.user)
            with self.assertRaises(UserError):
                app.algharb_crew_mark(run["id"], self.c["id"], "boarded")
            # The stop's position, only from a precise fix.
            with self.assertRaises(UserError):
                app.algharb_crew_stop_here(run["id"], self.stop2, 33.59, -7.63, 300)
            app.algharb_crew_stop_here(run["id"], self.stop2, 33.5950, -7.6280, 10)
            # Another bus's crew cannot touch this run, nor start this bus's trips.
            other = self.app(self.user2)
            with self.assertRaises(UserError):
                other.algharb_crew_ping(run["id"], 33.59, -7.63)
            with self.assertRaises(UserError):
                other.algharb_crew_start(self.home)
        with freeze_time("2095-10-06 06:01:00"):
            app.algharb_crew_ping(run["id"], 33.5891, -7.6321, 15)
            live = S.algharb_school_live()
            row = live["runs"][0]
            self.assertEqual((row["boarded"], row["absent"], row["position"]["stale"], len(row["trail"])), (1, 1, False, 2))
            self.assertEqual([s["name"] for s in live["stops"]], ["Lusitania"])
        with freeze_time("2095-10-06 06:05:00"):
            self.assertTrue(S.algharb_school_live()["runs"][0]["position"]["stale"])  # silent for 4 minutes
        with freeze_time("2095-10-06 15:30:00"):  # the afternoon trip finishes the morning one left running
            app.algharb_crew_start(self.home)
            self.assertEqual((record.state, record.ended_by_id), ("done", self.user))
        # Moved to another bus: the crew member now sees that bus only.
        S.algharb_school_crew_save({**self.hamid, "bus_id": self.bus2["id"]})
        with self.assertRaises(UserError):
            app.algharb_crew_finish(run["id"])

    def test_boarding_times(self):
        """The times each pupil got on and got off are kept apart, also when the phone sends them late; the office
        sees them against each pupil's own time."""
        S, app = self.S, self.app()
        self.env.company.partner_id.tz = "Africa/Lagos"  # UTC+1 all year (Casablanca's Ramadan hour is not known in 2095)
        S.algharb_school_bus_times(self.route["id"], [{"student_id": self.a["id"], "pickup": "07:30", "dropoff": "17:05"}])
        with freeze_time("2095-10-06 06:00:00"):  # 07:00 at school
            run = app.algharb_crew_start(self.to_school)
            info = app.algharb_crew_info()
            amine = next(p for p in info["trips"][0]["pupils"] if p["id"] == self.a["id"])
            self.assertEqual((amine["time"], amine["boarded_at"]), ("07:30", None))
        with freeze_time("2095-10-06 06:45:00"):  # 07:45: Amine boards a quarter of an hour late
            reply = app.algharb_crew_mark(run["id"], self.a["id"], "boarded")
            self.assertEqual(reply["boarded_at"], "2095-10-06T06:45:00Z")
            # Basma was ticked with no network at 07:20: the phone sends the time it was ticked.
            app.algharb_crew_mark(run["id"], self.b["id"], "boarded", fields.Datetime.to_datetime("2095-10-06 06:20:00").replace(
                tzinfo=__import__("datetime").timezone.utc).timestamp())
            # A time from before the trip or from the future is not believed.
            self.assertEqual(app.algharb_crew_mark(run["id"], self.b["id"], "boarded", 1)["boarded_at"],
                             "2095-10-06T06:20:00Z")  # sent twice: the first time stays
        with freeze_time("2095-10-06 06:55:00"):  # 07:55 at school: everyone on the bus gets off at once
            dropped = app.algharb_crew_drop_all(run["id"])
            self.assertEqual(sorted(dropped["dropped"]), sorted([self.a["id"], self.b["id"]]))
            boarding = self.Run.browse(run["id"]).boarding_ids.filtered(lambda b: b.student_id.id == self.a["id"])
            self.assertEqual((str(boarding.boarded_at), str(boarding.dropped_at), boarding.state),
                             ("2095-10-06 06:45:00", "2095-10-06 06:55:00", "dropped"))
            # A mistaken drop-off taken back: the boarding time stays.
            app.algharb_crew_mark(run["id"], self.a["id"], "boarded")
            self.assertEqual((str(boarding.boarded_at), boarding.dropped_at, boarding.state),
                             ("2095-10-06 06:45:00", False, "boarded"))
            app.algharb_crew_mark(run["id"], self.a["id"], "dropped")
            times = S.algharb_school_transport_times("2095-10-06", self.route["id"])
            morning = next(t for t in times["trips"] if t["direction"] == "to_school")
            rows = {r["name"]: r for r in morning["pupils"]}
            self.assertEqual((rows["Amine"]["time"], rows["Amine"]["own_time"], rows["Amine"]["boarded"],
                              rows["Amine"]["dropped"], rows["Amine"]["gap"], rows["Amine"]["late"]),
                             ("07:30", True, "07:45", "07:55", 15, True))
            self.assertEqual((rows["Basma"]["time"], rows["Basma"]["boarded"], rows["Basma"]["gap"], rows["Basma"]["late"]),
                             ("07:10", "07:20", 10, True))
            self.assertEqual((morning["late"], morning["started"]), (2, "07:00"))
            # Absent: no times.
            app.algharb_crew_mark(run["id"], self.b["id"], "absent")
            rows = {r["name"]: r for r in next(t for t in S.algharb_school_transport_times("2095-10-06")["trips"]
                                               if t["direction"] == "to_school")["pupils"]}
            self.assertEqual((rows["Basma"]["state"], rows["Basma"]["boarded"], rows["Basma"]["late"]), ("absent", "", False))

    def test_batches_and_stall(self):
        import datetime as dt
        Run, app = self.Run, self.app()
        with freeze_time("2095-10-07 06:00:00"):
            run = app.algharb_crew_start(self.to_school)
        # Positions kept by the phone while offline, sent together; sending them again counts nothing twice.
        with freeze_time("2095-10-07 06:05:00"):
            t0 = (dt.datetime(2095, 10, 7, 6, 1) - dt.datetime(1970, 1, 1)).total_seconds()
            points = [{"seq": int((t0 + 20 * i) * 1000), "at": t0 + 20 * i, "lat": 33.5890 + 0.001 * i, "lon": -7.6320,
                       "accuracy": 12, "speed": 9} for i in range(10)]
            reply = app.algharb_crew_positions(run["id"], points)
            self.assertEqual(reply["accepted"], 10)
            record = Run.browse(run["id"])
            self.assertEqual(len(record.point_ids), 10)
            self.assertAlmostEqual(record.latitude, 33.5980)
            again = app.algharb_crew_positions(run["id"], points)
            self.assertEqual((again["accepted"], len(record.point_ids)), (0, 10))
            # A position from before the trip started, or a broken one, is ignored.
            late = app.algharb_crew_positions(run["id"], [
                {"seq": int(t0 * 1000) + 999999, "at": t0 - 3600, "lat": 33.6, "lon": -7.6}, {"seq": "x", "at": "x"}])
            self.assertEqual(late["accepted"], 0)
            with self.assertRaises(UserError):
                app.algharb_crew_positions(run["id"], points * 30)
        # Silent for more than 5 minutes: flagged for the office, cleared as soon as it sends again.
        with freeze_time("2095-10-07 06:12:00"):
            Run._algharb_cron_stalled()
            self.assertTrue(record.stalled)
            self.assertTrue(self.S.algharb_school_live()["runs"][0]["stalled"])
            app.algharb_crew_ping(run["id"], 33.60, -7.63, 10)
            self.assertFalse(record.stalled)

    def test_cron(self):
        app = self.app()
        with freeze_time("2095-10-06 06:00:00"):
            run = app.algharb_crew_start(self.to_school)
            app.algharb_crew_ping(run["id"], 33.5890, -7.6320)
        with freeze_time("2095-10-07 06:00:00"):
            self.Run._algharb_cron_tracking()
            record = self.Run.browse(run["id"])
            self.assertEqual((record.state, len(record.point_ids)), ("done", 1))
        with freeze_time("2095-10-20 06:00:00"):  # positions are forgotten after a week
            self.Run._algharb_cron_tracking()
            self.assertEqual((len(record.point_ids), record.position_at), (0, False))
