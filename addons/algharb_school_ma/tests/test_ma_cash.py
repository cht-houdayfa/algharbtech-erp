import unittest

from ..lib import cash


class TestCashCount(unittest.TestCase):
    def test_total(self):
        self.assertEqual(cash.count_total({"200": 3, "20": "2", "0.5": 3, "0.1": 1}), 641.6)
        self.assertEqual(cash.count_total({}), 0)

    def test_clean(self):
        self.assertEqual(cash.clean_counts({"200": "3", "0.5": 0, "10": ""}), {"200": 3})
        for bad in ({"300": 1}, {"200": -1}, {"200": "x"}, {"200": 1.5}, {"200": 100001}, [1]):
            with self.assertRaises(ValueError):
                cash.clean_counts(bad)


if __name__ == "__main__":
    unittest.main()
