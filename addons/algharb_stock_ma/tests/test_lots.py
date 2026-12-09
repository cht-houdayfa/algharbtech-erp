import datetime

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestLots(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Picking = cls.env["stock.picking"]
        cls.Product = cls.env["product.product"]
        cls.Lot = cls.env["stock.lot"]
        cls.today = fields.Date.today()
        cls.milk = cls.Product.browse(cls.Product.algharb_create_stock_product({
            "name": "Lait UHT 1L", "code": "LAIT-1L", "tracking": "lot", "use_expiry": True,
            "expiry_days": 90, "alert_days": 10, "qty": 5, "lot": "L-OLD",
            "lot_expiry": str(cls.today + datetime.timedelta(days=5)),
        }))
        cls.phone = cls.Product.browse(cls.Product.algharb_create_stock_product({
            "name": "Téléphone X1", "code": "TEL-X1", "tracking": "serial"}))
        cls.partner = cls.env["res.partner"].create({"name": "Laiterie Atlas", "is_company": True})
        cls.warehouse = cls.env["stock.warehouse"].search([("company_id", "=", cls.env.company.id)], limit=1)

    def _picking(self, kind, product, qty):
        ptype = self.warehouse.in_type_id if kind == "incoming" else self.warehouse.out_type_id
        src = ptype.default_location_src_id.id or self.env.ref("stock.stock_location_suppliers").id
        dest = ptype.default_location_dest_id.id or self.env.ref("stock.stock_location_customers").id
        picking = self.Picking.create({
            "picking_type_id": ptype.id, "partner_id": self.partner.id, "location_id": src, "location_dest_id": dest,
            "move_ids": [(0, 0, {"product_id": product.id, "product_uom_qty": qty, "product_uom": product.uom_id.id,
                                 "location_id": src, "location_dest_id": dest})],
        })
        picking.action_confirm()
        return picking

    def test_product_and_opening_lot(self):
        row = self.milk.algharb_stock_detail()
        self.assertEqual((row["tracking"], row["use_expiry"], row["expiry_days"], row["alert_days"]), ("lot", True, 90, 10))
        [lot] = row["lots"]
        self.assertEqual((lot["name"], lot["qty"], lot["status"]), ("L-OLD", 5, "expiring"))
        self.assertTrue(self.env.user.has_group("stock.group_production_lot"))
        with self.assertRaises(UserError):
            self.milk.algharb_set_quantity(3)  # counted lot by lot
        with self.assertRaises(UserError):
            self.phone.algharb_set_lot_quantity("SN-1", 2)

    def test_receive_then_deliver_fefo(self):
        receipt = self._picking("incoming", self.milk, 40)
        move = receipt.move_ids
        later = str(self.today + datetime.timedelta(days=60))
        for bad in ({str(move.id): [{"name": "", "qty": 1}]},
                    {str(move.id): [{"name": "L1", "qty": 1, "expiry": "31/12/2026"}]},
                    {str(move.id): [{"name": "L1", "qty": 1}, {"name": "L1", "qty": 2}]}):
            with self.assertRaises(UserError):
                receipt.algharb_picking_validate({}, lots=bad)
        receipt.algharb_picking_validate({}, lots={str(move.id): [{"name": "L-NEW", "qty": 30, "expiry": later}]})
        self.assertEqual(receipt.state, "done")
        self.assertEqual(move.quantity, 30)
        self.assertEqual(len(receipt.backorder_ids), 1)  # 10 still expected
        new = self.Lot.search([("name", "=", "L-NEW"), ("product_id", "=", self.milk.id)])
        self.assertEqual(new.expiration_date.date().isoformat(), later)
        self.assertEqual(receipt.algharb_picking_detail()["lines"][0]["lots"][0]["name"], "L-NEW")

        delivery = self._picking("outgoing", self.milk, 8)
        available = delivery.algharb_picking_detail()["lines"][0]["available_lots"]
        self.assertEqual([a["name"] for a in available], ["L-OLD", "L-NEW"])  # first to expire first
        dmove = delivery.move_ids
        old = self.Lot.search([("name", "=", "L-OLD"), ("product_id", "=", self.milk.id)])
        with self.assertRaises(UserError):
            delivery.algharb_picking_validate({}, lots={str(dmove.id): [{"lot_id": old.id, "qty": 6}]})  # only 5
        delivery.algharb_picking_validate({}, lots={str(dmove.id): [{"lot_id": old.id, "qty": 5},
                                                                    {"lot_id": new.id, "qty": 3}]})
        self.assertEqual(self.milk.qty_available, 27)
        lots = {lot["name"]: lot["qty"] for lot in self.milk.algharb_stock_detail()["lots"]}
        self.assertEqual(lots, {"L-NEW": 27})

        # Customer brings 2 of L-OLD back: per lot.
        detail = delivery.algharb_picking_detail()
        self.assertEqual({r["name"]: r["qty"] for r in detail["lines"][0]["returnable_lots"]}, {"L-NEW": 3, "L-OLD": 5})
        with self.assertRaises(UserError):
            delivery.algharb_picking_return({str(dmove.id): 2})  # lots required
        with self.assertRaises(UserError):
            delivery.algharb_picking_return({}, lots={str(dmove.id): {str(old.id): 6}})
        back = self.Picking.browse(delivery.algharb_picking_return({}, lots={str(dmove.id): {str(old.id): 2}})["id"])
        self.assertEqual(back.state, "done")
        self.assertEqual(back.move_line_ids.lot_id, old)
        self.assertEqual({r["name"]: r["qty"] for r in delivery.algharb_picking_detail()["lines"][0]["returnable_lots"]},
                         {"L-NEW": 3, "L-OLD": 3})

    def test_expired_lot_refused_on_delivery(self):
        self.milk.algharb_set_lot_quantity("L-EXP", 4, str(self.today - datetime.timedelta(days=1)))
        listing = self.Lot.algharb_lots("expired")
        self.assertEqual([r["name"] for r in listing["rows"]], ["L-EXP"])
        self.assertEqual(listing["totals"]["expiring"], 1)  # L-OLD
        delivery = self._picking("outgoing", self.milk, 2)
        exp = self.Lot.search([("name", "=", "L-EXP")])
        avail = delivery.algharb_picking_detail()["lines"][0]["available_lots"]
        self.assertTrue(next(a for a in avail if a["name"] == "L-EXP")["expired"])
        with self.assertRaises(UserError):
            delivery.algharb_picking_validate({}, lots={str(delivery.move_ids.id): [{"lot_id": exp.id, "qty": 2}]})

    def test_serial_numbers(self):
        receipt = self._picking("incoming", self.phone, 2)
        move = receipt.move_ids
        with self.assertRaises(UserError):
            receipt.algharb_picking_validate({}, lots={str(move.id): [{"name": "SN-1", "qty": 2}]})
        receipt.algharb_picking_validate({}, lots={str(move.id): [{"name": "SN-1", "qty": 1}, {"name": "SN-2", "qty": 1}]})
        self.assertEqual(self.phone.qty_available, 2)
        self.assertEqual(sorted(receipt.move_line_ids.lot_id.mapped("name")), ["SN-1", "SN-2"])
        # Return one serial to the supplier.
        sn2 = self.Lot.search([("name", "=", "SN-2"), ("product_id", "=", self.phone.id)])
        back = self.Picking.browse(receipt.algharb_picking_return({}, lots={str(move.id): {str(sn2.id): 1}})["id"])
        self.assertEqual((back.picking_type_code, back.state), ("outgoing", "done"))
        self.assertEqual(self.phone.qty_available, 1)
        # A lot-less quantity on a tracked line is not enough.
        other = self._picking("incoming", self.phone, 1)
        with self.assertRaises(UserError):
            other.algharb_picking_validate({str(other.move_ids.id): 1})
