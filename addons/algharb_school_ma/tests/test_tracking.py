from freezegun import freeze_time

from odoo.exceptions import UserError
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
        S.algharb_school_transport_assign(cls.a["id"], cls.route["id"], cls.stop2)
        S.algharb_school_transport_assign(cls.b["id"], cls.route["id"], cls.stop1, "to_school")
        cls.to_school, cls.home = (t["id"] for t in cls.route["trips"])
        cls.Run = cls.env["algharb.school.run"].sudo()

    def test_crew_link_and_trip(self):
        S, Run = self.S, self.Run
        token = S.algharb_school_bus_link(self.bus["id"])["token"]
        self.assertEqual(S.algharb_school_bus_link(self.bus["id"])["token"], token)  # kept until renewed
        self.assertIsNone(Run._algharb_crew_info("x" * 32))
        with freeze_time("2095-10-06 06:00:00"):  # 07:00 in Casablanca
            info = Run._algharb_crew_info(token)
            self.assertEqual((info["date"], [(t["direction"], t["run"]) for t in info["trips"]]),
                             ("2095-10-06", [("to_school", None), ("home", None)]))
            self.assertEqual([(p["name"], p["stop_id"]) for p in info["trips"][0]["pupils"]],
                             [("Amine", self.stop2), ("Basma", self.stop1)])
            self.assertEqual([p["name"] for p in info["trips"][1]["pupils"]], ["Amine"])  # Basma goes home otherwise
            run = Run._algharb_crew_start(token, self.to_school)
            self.assertEqual((run["state"], run["riders"], run["position"]), ("running", 2, None))
            # Positions: a phone without a fix is ignored; the trail keeps a point every 10 s or 30 m.
            self.assertTrue(Run._algharb_crew_ping(token, run["id"], 0, 0)["ignored"])
            self.assertTrue(Run._algharb_crew_ping(token, run["id"], 33.5890, -7.6320, 15, 8)["ok"])
            Run._algharb_crew_ping(token, run["id"], 33.58901, -7.63201, 15, 8)
            record = Run.browse(run["id"])
            self.assertEqual(len(record.point_ids), 1)
            self.assertAlmostEqual(record.speed, 28.8)
            # Pupils boarding; a stranger to the trip is refused.
            Run._algharb_crew_mark(token, run["id"], self.a["id"], "boarded")
            Run._algharb_crew_mark(token, run["id"], self.b["id"], "absent")
            with self.assertRaises(UserError):
                Run._algharb_crew_mark(token, run["id"], self.c["id"], "boarded")
            # The stop's position, only from a precise fix.
            with self.assertRaises(UserError):
                Run._algharb_crew_stop_here(token, run["id"], self.stop2, 33.59, -7.63, 300)
            Run._algharb_crew_stop_here(token, run["id"], self.stop2, 33.5950, -7.6280, 10)
            # Another bus's link cannot touch this run.
            other = S.algharb_school_bus_link(self.bus2["id"])["token"]
            with self.assertRaises(UserError):
                Run._algharb_crew_ping(other, run["id"], 33.59, -7.63)
            with self.assertRaises(UserError):  # nor start a trip of this bus
                Run._algharb_crew_start(other, self.home)
        with freeze_time("2095-10-06 06:01:00"):
            Run._algharb_crew_ping(token, run["id"], 33.5891, -7.6321, 15)
            live = S.algharb_school_live()
            row = live["runs"][0]
            self.assertEqual((row["boarded"], row["absent"], row["position"]["stale"], len(row["trail"])), (1, 1, False, 2))
            self.assertEqual([s["name"] for s in live["stops"]], ["Lusitania"])
        with freeze_time("2095-10-06 06:05:00"):
            self.assertTrue(S.algharb_school_live()["runs"][0]["position"]["stale"])  # silent for 4 minutes
        with freeze_time("2095-10-06 15:30:00"):  # the afternoon trip finishes the morning one left running
            Run._algharb_crew_start(token, self.home)
            self.assertEqual(record.state, "done")
        # A renewed link replaces the old one.
        S.algharb_school_bus_link(self.bus["id"], renew=True)
        self.assertIsNone(Run._algharb_crew_info(token))
        with self.assertRaises(UserError):
            Run._algharb_crew_finish(token, run["id"])

    def test_cron(self):
        token = self.S.algharb_school_bus_link(self.bus["id"])["token"]
        with freeze_time("2095-10-06 06:00:00"):
            run = self.Run._algharb_crew_start(token, self.to_school)
            self.Run._algharb_crew_ping(token, run["id"], 33.5890, -7.6320)
        with freeze_time("2095-10-07 06:00:00"):
            self.Run._algharb_cron_tracking()
            record = self.Run.browse(run["id"])
            self.assertEqual((record.state, len(record.point_ids)), ("done", 1))
        with freeze_time("2095-10-20 06:00:00"):  # positions are forgotten after a week
            self.Run._algharb_cron_tracking()
            self.assertEqual((len(record.point_ids), record.position_at), (0, False))

    def test_paired_phone_batches_and_stall(self):
        S, Run = self.S, self.Run
        with freeze_time("2095-10-07 06:00:00"):
            pairing = S.algharb_school_bus_pair(self.bus["id"])
            self.assertEqual(pairing["minutes"], 15)
            with self.assertRaises(UserError):
                Run._algharb_crew_pair("y" * 24)
            paired = Run._algharb_crew_pair(pairing["code"], "Redmi 12", "android")
            key = paired["key"]
            self.assertTrue(key.startswith("dv"))
            self.assertEqual(paired["bus"]["name"], "Bus G")
            with self.assertRaises(UserError):  # the code works once
                Run._algharb_crew_pair(pairing["code"])
            device = self.env["algharb.school.bus.device"].browse(paired["device_id"])
            self.assertNotEqual(device.sudo().key_hash, key)  # only a fingerprint is stored
            self.assertEqual([(d["name"], d["state"]) for d in S.algharb_school_bus_devices()], [("Redmi 12", "paired")])
            run = Run._algharb_crew_start(key, self.to_school)
            self.assertEqual(run["device"], "Redmi 12")
        # Positions kept by the phone while offline, sent together; sending them again counts nothing twice.
        with freeze_time("2095-10-07 06:05:00"):
            import datetime as dt
            t0 = (dt.datetime(2095, 10, 7, 6, 1) - dt.datetime(1970, 1, 1)).total_seconds()
            points = [{"seq": i + 1, "at": t0 + 20 * i, "lat": 33.5890 + 0.001 * i, "lon": -7.6320, "accuracy": 12,
                       "speed": 9} for i in range(10)]
            reply = Run._algharb_crew_positions(key, run["id"], points)
            self.assertEqual((reply["accepted"], reply["last_seq"]), (10, 10))
            record = Run.browse(run["id"])
            self.assertEqual(len(record.point_ids), 10)
            self.assertAlmostEqual(record.latitude, 33.5980)
            again = Run._algharb_crew_positions(key, run["id"], points)
            self.assertEqual((again["accepted"], len(record.point_ids)), (0, 10))
            # A position from before the trip started, or a broken one, is ignored.
            late = Run._algharb_crew_positions(key, run["id"], [
                {"seq": 11, "at": t0 - 3600, "lat": 33.6, "lon": -7.6}, {"seq": 12, "at": "x", "lat": 1, "lon": 1}])
            self.assertEqual(late["accepted"], 0)
            with self.assertRaises(UserError):
                Run._algharb_crew_positions(key, run["id"], points * 30)
        # Silent for more than 5 minutes: flagged for the office, cleared as soon as it sends again.
        with freeze_time("2095-10-07 06:12:00"):
            Run._algharb_cron_stalled()
            self.assertTrue(record.stalled)
            self.assertTrue(S.algharb_school_live()["runs"][0]["stalled"])
            Run._algharb_crew_ping(key, run["id"], 33.60, -7.63, 10)
            self.assertFalse(record.stalled)
        # Revoked: the phone's key no longer works, the shareable link still does.
        S.algharb_school_bus_device_revoke(device.id)
        with self.assertRaises(UserError):
            Run._algharb_crew_ping(key, run["id"], 33.60, -7.63, 10)
        self.assertIsNone(Run._algharb_crew_info(key))
        self.assertEqual(S.algharb_school_bus_devices()[0]["state"], "revoked")
