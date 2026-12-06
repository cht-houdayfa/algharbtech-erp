import unittest
from decimal import Decimal as D

from ..lib.cnss_ebds import (
    EbdsError, Line, alpha, build_declaration, num, parse_preetabli,
)

AFF, PER = "2468107", "202611"


def a02(number, name, children=0):
    return ("A02" + AFF + PER + number + name.ljust(60) + num(children, 2) + "0" * 18).ljust(260)


def preetabli(*insured):
    a00 = ("A00" + "12345678901234" + "01").ljust(260)
    a01 = ("A01" + AFF + PER + "ATLAS DISTRIBUTION SARL".ljust(40)).ljust(260)
    numbers = sum(int(i[16:25]) for i in insured)
    a03 = ("A03" + AFF + PER + num(len(insured), 6) + num(0, 6) + "0" * 36 + num(numbers, 15)).ljust(260)
    return "\r\n".join([a00, a01, *insured, a03]).encode("latin-1") + b"\r\n"


class TestFormat(unittest.TestCase):
    def test_helpers(self):
        self.assertEqual(num(42, 5), "00042")
        self.assertEqual(alpha("Bennani Fâtima-Zahra", 10), "BENNANI FA")
        with self.assertRaises(EbdsError):
            num(123456, 5)

    def test_parse(self):
        pre = parse_preetabli(preetabli(a02("150077249", "BENNANI FATIMA", 2)))
        self.assertEqual((pre.affiliate, pre.period, pre.company_name), (AFF, PER, "ATLAS DISTRIBUTION SARL"))
        self.assertEqual([(i.number, i.name, i.children) for i in pre.a02], [("150077249", "BENNANI FATIMA", 2)])

    def test_parse_rejects_bad_length(self):
        with self.assertRaises(EbdsError):
            parse_preetabli(b"A00 short\r\n")

    def test_b02_matches_known_record(self):
        # Reference record for 22 days at 8 000 MAD (capped at 6 000).
        pre = parse_preetabli(preetabli(a02("150077249", "BENNANI FATIMA")))
        decl = build_declaration(pre, {"150077249": Line("150077249", 22, D("8000"))}, [])
        lines = decl.content.decode("latin-1").split("\r\n")
        self.assertEqual(
            lines[2],
            "B022468107202611150077249BENNANI FATIMA" + " " * 46
            + "00000000000000000000000000220000000800000000600000  0000000000151477271" + " " * 104,
        )

    def test_full_file(self):
        pre = parse_preetabli(preetabli(a02("150077249", "BENNANI FATIMA"), a02("186640785", "ALAOUI AMINE")))
        decl = build_declaration(
            pre,
            {"150077249": Line("150077249", 26, D("8000"))},  # ALAOUI has no payslip: 0 days
            [Line("", 10, D("2000.50"), "Idrissi Omar", "AB12345")],
        )
        self.assertEqual(decl.filename, "DS_2468107_112026.txt")
        lines = decl.content.decode("latin-1").split("\r\n")[:-1]
        self.assertEqual([l[:3] for l in lines], ["B00", "B01", "B02", "B02", "B03", "B04", "B05", "B06"])
        self.assertTrue(all(len(l) == 260 for l in lines))
        self.assertEqual(lines[3][105:113], "00000000")  # 0 days, AF
        self.assertEqual(lines[5][16:25 + 60 + 8], " " * 9 + "IDRISSI OMAR".ljust(60) + "AB12345 ")
        # B05: 1 entrant, 10 days, 2 000.50 real and capped, ctr = 10 + 2*200050
        self.assertEqual(lines[6][16:90], num(1, 6) + num(0, 15) + num(10, 6) + num(200050, 15) + num(200050, 13) + num(400110, 19))
        b06_numbers = 150077249 + 186640785
        b06_ctr = (150077249 + 26 + 800000 + 600000) + 186640785 + 400110
        self.assertEqual(
            lines[7][16:90],
            num(3, 6) + num(b06_numbers, 15) + num(36, 6) + num(1000050, 15) + num(800050, 13) + num(b06_ctr, 19),
        )

    def test_blank_b04_without_entrants(self):
        pre = parse_preetabli(preetabli(a02("150077249", "BENNANI FATIMA")))
        lines = build_declaration(pre, {}, []).content.decode("latin-1").split("\r\n")
        b04 = lines[4]
        self.assertEqual(b04, "B04" + AFF + PER + " " * 77 + "00" + "0" * 41 + " " * 124)

    def test_days_limit(self):
        pre = parse_preetabli(preetabli(a02("150077249", "BENNANI FATIMA")))
        with self.assertRaises(EbdsError):
            build_declaration(pre, {"150077249": Line("150077249", 27, D("1"))}, [])
