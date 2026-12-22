import unittest
from decimal import Decimal as D

from ..lib.assessment import (distribution, effective, from_scale, mean, risk_reasons, subject_mark,
                              success_rate, suggested_distinction, to_scale)

THRESHOLDS = {"honour": 16, "congrats": 14, "encourage": 12, "warning": 8}


class TestAssessment(unittest.TestCase):
    def test_scale(self):
        self.assertEqual(from_scale("7,5", 10), D("15.00"))
        self.assertEqual(from_scale("12.25", 20), D("12.25"))
        self.assertIsNone(from_scale("11", 10))
        self.assertIsNone(from_scale("-1", 20))
        self.assertIsNone(from_scale("abc", 20))
        self.assertIsNone(from_scale("nan", 20))
        self.assertEqual(to_scale(15, 10), D("7.50"))
        self.assertIsNone(to_scale(None, 10))

    def test_effective(self):
        self.assertEqual(effective("given", 12), D(12))
        self.assertEqual(effective("absent", None), D(0))
        self.assertIsNone(effective("absent", None, absent_zero=False))
        self.assertEqual(effective("absent", None, makeup=13), D(13))
        self.assertIsNone(effective("exempt", 18))

    def test_subject_mark(self):
        self.assertEqual(subject_mark([12, 14, None, None]), D("13.00"))
        # The integrated activities count as one more test.
        self.assertEqual(subject_mark([12, 14], activity=16, activity_weight=1), D("14.00"))
        self.assertEqual(subject_mark([10], activity=16, oral=13, activity_weight=2, oral_weight=1), D("13.75"))
        self.assertEqual(subject_mark([12], oral=20, oral_weight=0), D("12.00"))
        self.assertIsNone(subject_mark([None, None]))
        self.assertEqual(subject_mark([], activity=15, activity_weight=1), D("15.00"))

    def test_distinctions(self):
        self.assertEqual(suggested_distinction(17, THRESHOLDS), "honour")
        self.assertEqual(suggested_distinction(14, THRESHOLDS), "congrats")
        self.assertEqual(suggested_distinction(12.5, THRESHOLDS), "encourage")
        self.assertIsNone(suggested_distinction(10, THRESHOLDS))
        self.assertEqual(suggested_distinction(7.99, THRESHOLDS), "warning")
        self.assertIsNone(suggested_distinction(None, THRESHOLDS))
        self.assertIsNone(suggested_distinction(17, {}))

    def test_statistics(self):
        self.assertEqual(distribution([5, 9, 10, 11.99, 15, 16, 20, None]), [1, 1, 2, 0, 1, 2])
        self.assertEqual(success_rate([8, 10, 12, None]), D("66.67"))
        self.assertIsNone(success_rate([None]))
        self.assertEqual(mean([10, 11, None]), D("10.50"))

    def test_risk(self):
        self.assertEqual(risk_reasons(9, None), ["low"])
        self.assertEqual(risk_reasons(12, 14.5), ["drop"])
        self.assertEqual(risk_reasons(9, 12), ["low", "drop"])
        self.assertEqual(risk_reasons(13, 14), [])
        self.assertEqual(risk_reasons(None, 14), [])
