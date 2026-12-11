import unittest

from ..lib import geo


class TestGeo(unittest.TestCase):
    def test_distance(self):
        # Casablanca, Twin Center to the Hassan II mosque: about 2.5 km.
        d = geo.distance_m(33.5862, -7.6327, 33.6084, -7.6326)
        self.assertAlmostEqual(d, 2470, delta=30)
        self.assertEqual(geo.distance_m(33.5, -7.6, 33.5, -7.6), 0)

    def test_position(self):
        self.assertEqual(geo.position("33.5862", "-7.6327", "12"), (33.5862, -7.6327, 12.0))
        self.assertEqual(geo.position(33.5, -7.6), (33.5, -7.6, None))
        for bad in [(None, -7.6), ("x", 1), (91, 0), (0, 181), (0, 0), (float("nan"), 1), (33.5, -7.6, 5000),
                    (33.5, -7.6, -1)]:
            self.assertIsNone(geo.position(*bad), bad)

    def test_approach(self):
        self.assertEqual([geo.approach(d) for d in (None, 50, 500, 2000)], [None, "at_stop", "near", "far"])
