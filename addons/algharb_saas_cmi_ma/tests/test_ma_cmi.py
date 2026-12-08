import base64
import hashlib
import unittest

from ..lib import ma_cmi



class TestCmiSignature(unittest.TestCase):
    KEY = "Store|Key\\1"

    def test_natcasesort_ignores_case(self):
        names = ["rnd", "BillToName", "amount", "TranType", "callbackUrl", "clientid", "EXTRA.TRXDATE", "email", "oid", "okUrl"]
        self.assertEqual(ma_cmi.natcasesort(names), [
            "amount", "BillToName", "callbackUrl", "clientid", "email", "EXTRA.TRXDATE", "oid", "okUrl", "rnd", "TranType"])

    def test_natcasesort_numbers(self):
        self.assertEqual(ma_cmi.natcasesort(["item10", "Item2", "item1"]), ["item1", "Item2", "item10"])

    def test_escape(self):
        self.assertEqual(ma_cmi.escape("a|b\\c"), "a\\|b\\\\c")

    def test_sign_matches_the_documented_recipe(self):
        fields = {"oid": "SUB-1", "amount": "10.00", "BillToName": "A|B", "encoding": "UTF-8", "clientid": "6000"}
        text = "10.00|A\\|B|6000|SUB-1|" + "Store\\|Key\\\\1"
        expected = base64.b64encode(hashlib.sha512(text.encode()).digest()).decode()
        self.assertEqual(ma_cmi.sign(fields, self.KEY), expected)

    def test_request_fields_are_signed(self):
        fields = ma_cmi.request_fields(
            client_id="600000000", store_key=self.KEY, oid="SUB-12-ab", amount=1068, ok_url="https://a.ma/ok",
            fail_url="https://a.ma/ko", callback_url="https://c.ma/cb", shop_url="https://a.ma", email="k@s.ma",
            name="Karim <Bennani>", lang="ar", rnd="123", company="Souk Pro | SARL")
        self.assertEqual(fields["amount"], "1068.00")
        self.assertEqual(fields["currency"], "504")
        self.assertEqual(fields["BillToName"], "Karim Bennani")
        self.assertEqual(fields["BillToCompany"], "Souk Pro SARL")
        self.assertEqual(fields["HASH"], ma_cmi.sign({k: v for k, v in fields.items() if k != "HASH"}, self.KEY))

    def test_verify_callback(self):
        params = {"oid": "SUB-12-ab", "amount": "1068.00", "ProcReturnCode": "00", "Response": "Approved",
                  "BillToName": "Souk &amp; Co", "encoding": "UTF-8"}
        # CMI signs the decoded value; the form carries it HTML-encoded.
        signed = ma_cmi.sign({**params, "BillToName": "Souk & Co"}, self.KEY)
        self.assertTrue(ma_cmi.verify({**params, "HASH": signed}, self.KEY))
        self.assertFalse(ma_cmi.verify({**params, "amount": "1.00", "HASH": signed}, self.KEY))
        self.assertFalse(ma_cmi.verify(params, self.KEY))
        self.assertEqual(ma_cmi.outcome(params), "approved")
        self.assertEqual(ma_cmi.outcome({**params, "ProcReturnCode": "05"}), "declined")

    def test_format_amount(self):
        self.assertEqual(ma_cmi.format_amount(125.6578), "125.66")
        self.assertEqual(ma_cmi.format_amount("0.005"), "0.01")
        self.assertEqual(ma_cmi.format_amount(1990), "1990.00")


if __name__ == "__main__":
    unittest.main()
