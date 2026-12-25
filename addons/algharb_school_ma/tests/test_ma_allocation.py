import unittest

from ..lib.allocation import KIND_ORDER, allocate, fit, spread


class TestAllocation(unittest.TestCase):
    LINES = [{"key": "a-transport", "total": 40000, "order": (2, 1)},
             {"key": "a-tuition", "total": 150000, "order": (1, 1)},
             {"key": "b-tuition", "total": 135000, "order": (1, 2)}]

    def test_auto_order(self):
        out, left = allocate(self.LINES, [{"id": 1, "amount": 200000}])
        self.assertEqual(out[1], {"a-tuition": 150000, "b-tuition": 50000})
        self.assertEqual(left["a-transport"], 40000)

    def test_yearly_fees_come_first(self):
        self.assertEqual(sorted(KIND_ORDER, key=KIND_ORDER.get), ["registration", "insurance", "tuition", "transport", "canteen"])

    def test_explicit_first_then_auto(self):
        out, left = allocate(self.LINES, [{"id": 1, "amount": 40000, "explicit": {"a-transport": 40000}},
                                          {"id": 2, "amount": 160000}])
        self.assertEqual(out[1], {"a-transport": 40000})
        self.assertEqual(out[2], {"a-tuition": 150000, "b-tuition": 10000})
        self.assertEqual(left, {"a-transport": 0, "a-tuition": 0, "b-tuition": 125000})

    def test_explicit_capped(self):
        out, _ = allocate(self.LINES, [{"id": 1, "amount": 50000, "explicit": {"a-transport": 60000}}])
        self.assertEqual(out[1], {"a-transport": 40000, "a-tuition": 10000})

    def test_fit_and_spread(self):
        self.assertEqual(fit([3333, 3333, 3333], 10000), [3333, 3333, 3334])
        lines = [{"id": 1, "group": ("a", "tuition"), "residual": 1000},
                 {"id": 2, "group": ("a", "tuition"), "residual": 1000},
                 {"id": 3, "group": ("b", "canteen"), "residual": 500}]
        self.assertEqual(spread(lines, {("a", "tuition"): 1500, ("b", "canteen"): 500}), {1: 1000, 2: 500, 3: 500})
        with self.assertRaises(ValueError):
            spread(lines, {("b", "canteen"): 600})
