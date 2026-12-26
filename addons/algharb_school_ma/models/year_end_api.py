import re
from collections import Counter, defaultdict

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools.misc import format_date

from ..lib.levels import propose_next_levels
from ..lib.school import decision_fits, month_start, pick_class, proposed_decision, ranks, yearly_average
from .charge import VAT_FIELD, YEARLY_KINDS
from .school_api import _date, _ds, _num
from .year_end import DECISIONS

DECISION_KEYS = [d for d, _label in DECISIONS]
ARABIC = re.compile("[\u0600-\u06ff]")


def _f(value):
    return round(float(value), 2) if value is not None else None


class AlgharbSchoolEnrolment(models.Model):
    _inherit = "algharb.school.enrolment"

    @api.model
    def _algharb_move_started(self, years=None):
        """Seats pupils in the class they were re-enrolled in, once its school year has started (or for `years`
        right away). Returns the pupils moved."""
        domain = [("next_class_id", "!=", False), ("moved", "=", False)]
        if years is not None:
            domain.append(("next_class_id.year_id", "in", years.ids))
        else:
            domain.append(("next_class_id.year_id.date_start", "<=", fields.Date.context_today(self)))
        lines = self.search(domain)
        moved = self.env["algharb.student"]
        for line in lines:
            student = line.student_id
            if student.state != "enrolled":
                continue
            student.class_id = line.next_class_id
            line.moved = True
            moved |= student
        return moved

    @api.model
    def _algharb_cron_start_years(self):
        self.sudo()._algharb_move_started()


class AlgharbSchoolCharge(models.Model):
    _inherit = "algharb.school.charge"

    @api.model
    def _algharb_billing_lines(self, month):
        # Pupils re-enrolled for a year that has started sit in their new class before its first bill.
        self.env["algharb.school.enrolment"].sudo()._algharb_move_started()
        return super()._algharb_billing_lines(month)


class AlgharbStudent(models.Model):
    """Web frontend API, part three: end of the school year (class council decisions), re-enrolment of the
    pupils in the next year with its fee, school history and school certificates."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ settings and levels

    @api.model
    def _algharb_settings(self):
        result = super()._algharb_settings()
        result["pass_average"] = self.env.company.algharb_school_pass_average
        return result

    @api.model
    def algharb_school_settings_save(self, vals):
        if "pass_average" in vals:
            self._algharb_check(manager=True)
            average = _num(self.env, vals.get("pass_average") or 10, self.env._("The pass average"), 20)
            self.env.company.sudo().algharb_school_pass_average = average
        return super().algharb_school_settings_save(vals)

    @api.model
    def _algharb_level_row(self, level):
        row = super()._algharb_level_row(level)
        row.update({"next_level_id": level.next_level_id.id or None, "next_level_name": level.next_level_id.name or "",
                    "last_level": level.is_last_level, "reregistration": level.reregistration})
        return row

    @api.model
    def algharb_school_level_save(self, vals):
        row = super().algharb_school_level_save(vals)
        level = self._algharb_get("algharb.school.level", row["id"])
        data = {}
        if "next_level_id" in vals:
            data["next_level_id"] = self._algharb_get("algharb.school.level", vals["next_level_id"]).id \
                if vals.get("next_level_id") else False
        if "next_level_id" in vals or "last_level" in vals:
            data["is_last_level"] = bool(vals.get("last_level"))
        if "reregistration" in vals:
            data["reregistration"] = _num(self.env, vals.get("reregistration"), self.env._("The re-enrolment fee"))
        if data:
            level.write(data)
        return self._algharb_level_row(level)

    @api.model
    def _algharb_year_row(self, year):
        row = super()._algharb_year_row(year)
        row["state"] = year.state
        return row

    # ------------------------------------------------------------------ where each level moves up to

    @api.model
    def _algharb_levels_without_next(self):
        """Levels in use for which the school has not said yet where their pupils go."""
        return self.env["algharb.school.level"].search([
            ("company_id", "=", self.env.company.id), ("next_level_id", "=", False), ("is_last_level", "=", False)])

    @api.model
    def _algharb_next_level_proposals(self):
        """The usual Moroccan order applied to the levels not set yet, for the director to review."""
        unset = self._algharb_levels_without_next()
        if not unset:
            return []
        levels = self.env["algharb.school.level"].search([("company_id", "=", self.env.company.id)])
        langs = [code for code, _name in self.env["res.lang"].get_installed()]
        proposals = propose_next_levels([{
            "key": level.id, "names": [level.name] + [level.with_context(lang=lang).name for lang in langs],
            "cycle": level.cycle, "decided": level not in unset} for level in levels])
        return [{"id": level.id, "name": level.name, "kind": proposals[level.id][0],
                 "next_level_id": proposals[level.id][1] if proposals[level.id][0] == "next" else None,
                 "missing": proposals[level.id][1] if proposals[level.id][0] == "missing" else ""} for level in unset]

    @api.model
    def algharb_school_setup(self, year_id=None):
        result = super().algharb_school_setup(year_id)
        result["next_levels"] = self._algharb_next_level_proposals() if result["manager"] else []
        return result

    @api.model
    def algharb_school_next_levels_save(self, choices):
        """choices: {level_id: next level id, or "last"}. Only fills levels not set yet: one already set is changed
        on the level itself. Returns the number of levels set."""
        self._algharb_check(manager=True)
        unset = self._algharb_levels_without_next()
        done = 0
        for level_id, choice in (choices or {}).items():
            level = self._algharb_get("algharb.school.level", level_id)
            if level not in unset or not choice:
                continue
            level.write({"is_last_level": True} if choice == "last" else
                        {"next_level_id": self._algharb_get("algharb.school.level", choice).id})
            done += 1
        return done

    # ------------------------------------------------------------------ end of year

    @api.model
    def _algharb_year_results(self, year):
        """Live results of the pupils of each class of the year: {class: [(pupil, avg 1, avg 2, yearly, rank)]}."""
        result = {}
        for cls in year.class_ids:
            pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
            if not pupils:
                continue
            _s, r1, _r, _sr, _st = pupils[0]._algharb_class_results("1")
            _s, r2, _r, _sr, _st = pupils[0]._algharb_class_results("2")
            yearly = {p.id: yearly_average(r1[p.id]["average"], r2[p.id]["average"]) for p in pupils}
            rank = ranks(yearly)
            result[cls] = [(p, r1[p.id]["average"], r2[p.id]["average"], yearly[p.id], rank[p.id]) for p in pupils]
        return result

    @api.model
    def _algharb_get_year(self, year_id):
        return self._algharb_get("algharb.school.year", year_id) if year_id else self.env["algharb.school.year"]._current()

    @api.model
    def _algharb_save_decisions(self, year, decisions, fill=False):
        """Writes the decision of each pupil of the open year, with a snapshot of their results. With `fill`,
        pupils without a decision get the proposed one; raises when one has neither."""
        Enrolment = self.env["algharb.school.enrolment"]
        saved = {e.student_id.id: e for e in Enrolment.search([("year_id", "=", year.id)])}
        pass_average = year.company_id.algharb_school_pass_average
        missing = []
        for cls, rows in self._algharb_year_results(year).items():
            size = len([1 for r in rows if r[3] is not None])
            has_next = cls.level_id._algharb_has_next()
            for row in rows:
                pupil = row[0]
                decision = decisions.get(pupil.id)
                if not decision and pupil.id in saved and decision_fits(saved[pupil.id].decision, has_next):
                    decision = saved[pupil.id].decision
                if not decision and fill:
                    decision = proposed_decision(row[3], pass_average, has_next)
                if not decision:
                    if fill:
                        missing.append(pupil.name)
                    continue
                if decision == "graduated" and has_next is not False:
                    raise UserError(self.env._(
                        "%(pupil)s cannot complete the school: %(level)s is not set as its last level in Classes.",
                        pupil=pupil.name, level=cls.level_id.name))
                if decision == "promoted" and not has_next:
                    raise UserError(self.env._(
                        "%(pupil)s cannot be promoted: the level %(level)s has no next level. Set it in Classes.", pupil=pupil.name, level=cls.level_id.name))
                target = cls.level_id.next_level_id if decision == "promoted" else cls.level_id if decision == "repeat" else False
                vals = {
                    "student_id": pupil.id, "year_id": year.id, "class_id": cls.id, "decision": decision,
                    "average_1": float(row[1] or 0), "average_2": float(row[2] or 0), "average": float(row[3] or 0),
                    "has_average": row[3] is not None, "rank": row[4] or 0, "class_size": size,
                    "next_level_id": target.id if target else False,
                }
                if pupil.id in saved:
                    saved[pupil.id].write(vals)
                else:
                    saved[pupil.id] = Enrolment.create(vals)
        if missing:
            raise UserError(self.env._("Decide for these pupils, who have no marks: %s", ", ".join(missing[:10])))

    @api.model
    def algharb_school_year_end(self, year_id=None):
        """End of the year: each pupil's term and yearly averages, rank in the class, the proposed decision and
        the one saved; once the year is closed, the results kept."""
        self._algharb_check()
        year = self._algharb_get_year(year_id)
        Year = self.env["algharb.school.year"]
        years = Year.search([("company_id", "=", self.env.company.id)])
        base = {"years": [self._algharb_year_row(y) for y in years], "currency": self.env.company.currency_id.name,
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
                "pass_average": self.env.company.algharb_school_pass_average}
        if not year:
            return {**base, "year": None, "classes": [], "counts": {}, "unset_levels": []}
        labels = dict(DECISIONS)
        saved = {e.student_id.id: e for e in self.env["algharb.school.enrolment"].search([("year_id", "=", year.id)])}
        pass_average = self.env.company.algharb_school_pass_average
        classes, unset = [], self.env["algharb.school.level"]
        if year.state == "closed":
            by_class = defaultdict(list)
            for e in saved.values():
                by_class[e.class_id].append(e)
            for cls in year.class_ids:
                rows = sorted(by_class.get(cls, []), key=lambda e: e.student_id.name)
                if not rows:
                    continue
                classes.append({**self._algharb_class_row(cls), "next_level_name": cls.level_id.next_level_id.name or "",
                                "pupils": [{
                                    "id": e.student_id.id, "name": e.student_id.name,
                                    "average_1": _f(e.average_1) if e.has_average else None,
                                    "average_2": _f(e.average_2) if e.has_average else None,
                                    "average": _f(e.average) if e.has_average else None, "rank": e.rank or None,
                                    "proposed": None, "decision": e.decision, "saved": True,
                                    "next_class_name": e.next_class_id.name or "", "moved": e.moved,
                                } for e in rows]})
        else:
            for cls, rows in self._algharb_year_results(year).items():
                has_next = cls.level_id._algharb_has_next()
                if has_next is None:
                    unset |= cls.level_id
                pupils = []
                for pupil, a1, a2, avg, rank in rows:
                    proposal = proposed_decision(avg, pass_average, has_next)
                    line = saved.get(pupil.id)
                    if line and not decision_fits(line.decision, has_next):
                        line = None
                    pupils.append({"id": pupil.id, "name": pupil.name, "average_1": _f(a1), "average_2": _f(a2),
                                   "average": _f(avg), "rank": rank, "proposed": proposal,
                                   "decision": line.decision if line else proposal, "saved": bool(line),
                                   "next_class_name": "", "moved": False})
                classes.append({**self._algharb_class_row(cls), "next_level_name": cls.level_id.next_level_id.name or "",
                                "last_level": cls.level_id.is_last_level, "pupils": pupils})
        counts = Counter(p["decision"] or "undecided" for c in classes for p in c["pupils"])
        return {**base, "year": {**self._algharb_year_row(year), "closed_on": _ds(year.closed_on)},
                "classes": classes, "counts": {k: counts.get(k, 0) for k in DECISION_KEYS + ["undecided"]},
                "decision_labels": labels, "unset_levels": unset.sorted("sequence").mapped("name")}

    @api.model
    def algharb_school_decisions_save(self, year_id, decisions):
        """decisions: {student_id: promoted|repeat|graduated|left}. The director's class council decisions."""
        self._algharb_check(manager=True)
        year = self._algharb_get("algharb.school.year", year_id)
        year._algharb_check_open()
        clean = {}
        allowed = set(year.class_ids.student_ids.ids)
        for sid, decision in (decisions or {}).items():
            sid = int(sid)
            if sid not in allowed:
                raise UserError(self.env._("A pupil is not in a class of this year."))
            if decision not in DECISION_KEYS:
                raise UserError(self.env._("Choose promoted, repeats, completed or leaves."))
            clean[sid] = decision
        self._algharb_save_decisions(year, clean)
        return self.algharb_school_year_end(year.id)

    @api.model
    def algharb_school_year_close(self, year_id, decisions=None):
        """Closes the year: every pupil gets their decision (the proposed one when none was saved), their marks
        are frozen and those who complete or leave the school leave on the last day of the year."""
        self._algharb_check(manager=True)
        year = self._algharb_get("algharb.school.year", year_id)
        year._algharb_check_open()
        unset = year.class_ids.filtered(
            lambda c: any(s.state == "enrolled" for s in c.student_ids)).level_id.filtered(lambda lv: lv._algharb_has_next() is None)
        if unset:
            raise UserError(self.env._("Before closing the year, set in Classes the next level of these levels, or "
                                       "mark them as the last level: %s", ", ".join(unset.mapped("name"))))
        if decisions:
            self.algharb_school_decisions_save(year.id, decisions)
        self._algharb_save_decisions(year, {}, fill=True)
        lines = self.env["algharb.school.enrolment"].search([("year_id", "=", year.id)])
        if not lines:
            raise UserError(self.env._("This school year has no pupil to close."))
        for line in lines.filtered(lambda e: e.decision in ("graduated", "left") and e.student_id.state == "enrolled"):
            line.student_id.action_leave(year.date_end)
        year.write({"state": "closed", "closed_on": fields.Date.context_today(self)})
        return self.algharb_school_year_end(year.id)

    @api.model
    def algharb_school_year_reopen(self, year_id):
        self._algharb_check(manager=True)
        year = self._algharb_get("algharb.school.year", year_id)
        if year.state != "closed":
            raise UserError(self.env._("This school year is not closed."))
        lines = self.env["algharb.school.enrolment"].search([("year_id", "=", year.id)])
        if lines.filtered("next_class_id"):
            raise UserError(self.env._("Pupils of this year are already re-enrolled in the next year: cancel their "
                                       "re-enrolment first."))
        for line in lines.filtered(lambda e: e.decision in ("graduated", "left")):
            student = line.student_id
            if student.state == "left" and student.leave_date == year.date_end:
                student.action_reenrol()
        year.write({"state": "open", "closed_on": False})
        return self.algharb_school_year_end(year.id)

    # ------------------------------------------------------------------ re-enrolment

    @api.model
    def _algharb_reenrol_years(self, year_id, to_year_id=None):
        year = self._algharb_get("algharb.school.year", year_id)
        nexts = self.env["algharb.school.year"].search(
            [("company_id", "=", self.env.company.id), ("date_start", ">", year.date_end)], order="date_start")
        to_year = nexts.filtered(lambda y: y.id == int(to_year_id or 0)) or nexts[:1]
        return year, nexts, to_year

    @api.model
    def _algharb_seats(self, to_year):
        """Free seats of each class of the year: capacity less pupils seated and pupils re-enrolled there."""
        reserved = Counter(e.next_class_id.id for e in self.env["algharb.school.enrolment"].search(
            [("next_class_id.year_id", "=", to_year.id), ("moved", "=", False)]))
        return {c: (c.capacity - c.student_count - reserved.get(c.id, 0)) if c.capacity else 999
                for c in to_year.class_ids}

    @api.model
    def algharb_school_reenrolment(self, year_id, to_year_id=None):
        """Pupils of a closed year who stay in the school, with the level and class proposed for the next year,
        the yearly fee they owe and whether it is billed; those who leave."""
        self._algharb_check()
        year, nexts, to_year = self._algharb_reenrol_years(year_id, to_year_id)
        labels = dict(DECISIONS)
        result = {"year": self._algharb_year_row(year), "closed": year.state == "closed",
                  "next_years": [self._algharb_year_row(y) for y in nexts], "to_year": None, "lines": [],
                  "leavers": [], "currency": self.env.company.currency_id.name,
                  "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}
        if year.state != "closed":
            return result
        lines = self.env["algharb.school.enrolment"].search([("year_id", "=", year.id)]).sorted(
            lambda e: (e.class_id.level_sequence, e.class_id.name, e.student_id.name))
        result["leavers"] = [{"id": e.student_id.id, "name": e.student_id.name, "class_name": e.class_id.name,
                              "decision": e.decision, "decision_label": labels[e.decision]}
                             for e in lines if e.decision in ("graduated", "left")]
        if not to_year:
            return result
        seats = self._algharb_seats(to_year)
        billed = self.env["algharb.school.charge"]._algharb_yearly_billed(to_year)
        rows = []
        for e in lines.filtered(lambda e: e.decision in ("promoted", "repeat")):
            level = e.next_level_id
            options = to_year.class_ids.filtered(lambda c, lv=level: c.level_id == lv)
            proposal = e.next_class_id.id or pick_class(
                e.class_id.name, [(c.id, c.name, seats.get(c, 0)) for c in options])
            fees = dict(e.student_id._algharb_yearly_fees(to_year, level)) if level else {}
            due = sum(amount for kind, amount in fees.items() if (e.student_id.id, kind) not in billed)
            rows.append({
                "id": e.student_id.id, "name": e.student_id.name, "class_name": e.class_id.name,
                "decision": e.decision, "decision_label": labels[e.decision], "average": _f(e.average) if e.has_average else None,
                "level_id": level.id or None, "level_name": level.name or "",
                "class_id": e.next_class_id.id or None, "proposed_class_id": proposal or None, "moved": e.moved,
                "student_state": e.student_id.state,
                "classes": [{"id": c.id, "name": c.name, "free": max(seats.get(c, 0), 0) if c.capacity else None}
                            for c in options],
                "fee": fees.get("registration", 0.0), "insurance": fees.get("insurance", 0.0), "due": due,
                "billed": not due and any((e.student_id.id, kind) in billed for kind in YEARLY_KINDS),
            })
        result.update({
            "to_year": self._algharb_year_row(to_year), "lines": rows,
            "started": to_year.date_start <= fields.Date.context_today(self),
            "to_bill": sum(r["due"] for r in rows if r["class_id"]),
            "families_to_bill": len({self.browse(r["id"]).guardian_id.id for r in rows if r["class_id"] and r["due"]}),
        })
        return result

    @api.model
    def algharb_school_reenrol(self, year_id, to_year_id, lines):
        """lines: [{student_id, class_id}] — a class of the next year at the pupil's level, or empty to cancel
        their re-enrolment (only before they moved)."""
        self._algharb_check()
        year, _nexts, to_year = self._algharb_reenrol_years(year_id, to_year_id)
        if year.state != "closed":
            raise UserError(self.env._("Close the school year before re-enrolling its pupils."))
        if not to_year or to_year.id != int(to_year_id or 0):
            raise UserError(self.env._("Choose a school year that starts after this one."))
        enrolments = {e.student_id.id: e for e in self.env["algharb.school.enrolment"].search([("year_id", "=", year.id)])}
        reenrolled = self.browse()
        for line in lines or []:
            sid = int(line.get("student_id") or 0)
            e = enrolments.get(sid)
            if not e or e.decision not in ("promoted", "repeat"):
                raise UserError(self.env._("Only a promoted or repeating pupil of this year can be re-enrolled."))
            if e.moved:
                continue
            if e.student_id.state != "enrolled":
                raise UserError(self.env._("%s has left the school.", e.student_id.name))
            if not line.get("class_id"):
                e.next_class_id = False
                continue
            cls = self._algharb_get("algharb.school.class", line["class_id"])
            if cls.year_id != to_year or cls.level_id != e.next_level_id:
                raise UserError(self.env._("%(pupil)s goes to %(level)s: choose a class of that level.",
                                           pupil=e.student_id.name, level=e.next_level_id.name or "—"))
            e.next_class_id = cls
            reenrolled |= e.student_id
        full = [c.name for c, free in self._algharb_seats(to_year).items() if free < 0]
        if full:
            raise UserError(self.env._("These classes are over capacity: %s. Raise their capacity or choose another "
                                       "class.", ", ".join(full)))
        # The family receives the next year's contract (fees of the new class) to sign.
        for student in reenrolled:
            student._algharb_contract_issue(to_year)
        if to_year.date_start <= fields.Date.context_today(self):
            self.env["algharb.school.enrolment"]._algharb_move_started(to_year)
        return self.algharb_school_reenrolment(year.id, to_year.id)

    @api.model
    def algharb_school_reenrol_bill(self, year_id, to_year_id, invoice_date=None):
        """Bills now the next year's fees (re-enrolment, insurance) of each re-enrolled pupil not billed yet: one
        invoice per family. The monthly billing of the new year then leaves them out."""
        self._algharb_check()
        view = self.algharb_school_reenrolment(year_id, to_year_id)
        if not view["to_year"] or view["to_year"]["id"] != int(to_year_id or 0):
            raise UserError(self.env._("Choose a school year that starts after this one."))
        to_year = self.env["algharb.school.year"].browse(view["to_year"]["id"])
        rows = [r for r in view["lines"] if r["class_id"] and r["due"]]
        if not rows:
            raise UserError(self.env._("Every re-enrolled pupil's fee is already billed."))
        inv_date = _date(self.env, invoice_date, self.env._("The invoice date")) or fields.Date.context_today(self)
        billed = self.env["algharb.school.charge"]._algharb_yearly_billed(to_year)
        by_family = defaultdict(list)
        for row in rows:
            pupil, cls = self.browse(row["id"]), self.env["algharb.school.class"].browse(row["class_id"])
            by_family[pupil.guardian_id] += [
                (pupil, cls, kind, amount) for kind, amount in pupil._algharb_yearly_fees(to_year, cls.level_id)
                if (pupil.id, kind) not in billed]
        moves = self.env["account.move"]
        for guardian, items in by_family.items():
            moves |= self._algharb_bill_yearly(guardian, to_year, items, inv_date, renewal=True)
        return {"count": len(moves), "total": sum(moves.mapped("amount_total"))}

    @api.model
    def _algharb_bill_yearly(self, guardian, year, items, inv_date, renewal=False):
        """Posts one invoice to the family for yearly fees: items [(pupil, class, kind, amount)], each on its own
        line (law 59.21: the insurance apart from the registration)."""
        company = self.env.company
        taxes = company.algharb_ma_sale_taxes()
        vats = {kind: company[VAT_FIELD[kind]] for _pupil, _cls, kind, _amount in items}
        for vat in vats.values():
            if vat != "0" and not taxes.get(vat):
                raise UserError(self.env._("No active sale VAT at %s%%.", vat))
        Move = self.env["account.move"].with_context(lang=guardian.lang or self.env.lang)
        menv = Move.env

        def label(pupil, cls, kind):
            values = {"pupil": pupil.name, "class": cls.name, "year": year.name}
            if kind == "insurance":
                return menv._("School insurance – %(pupil)s (%(class)s) – %(year)s", **values)
            return menv._("Re-enrolment – %(pupil)s (%(class)s) – %(year)s", **values) if renewal \
                else menv._("Registration – %(pupil)s (%(class)s) – %(year)s", **values)

        move = Move.create({
            "move_type": "out_invoice", "partner_id": guardian.id, "company_id": company.id,
            "invoice_date": inv_date, "invoice_date_due": inv_date,
            "invoice_origin": menv._("Re-enrolment %(year)s", year=year.name) if renewal
            else menv._("Registration %(year)s", year=year.name),
            "narration": menv._("Fees exempt from VAT (article 91 of the General Tax Code).")
            if "0" in vats.values() else False,
            "invoice_line_ids": [(0, 0, {
                "name": label(pupil, cls, kind), "quantity": 1, "price_unit": amount, **company._algharb_income_vals(kind),
                "tax_ids": [(6, 0, [taxes[vats[kind]]])] if vats[kind] != "0" else [(5, 0, 0)],
            }) for pupil, cls, kind, amount in items],
        })
        amls = move.invoice_line_ids.filtered(lambda l: l.display_type == "product").sorted("sequence")
        self.env["algharb.school.charge"].create([{
            "student_id": pupil.id, "guardian_id": guardian.id, "company_id": company.id, "year_id": year.id,
            "month": month_start(year.date_start), "kind": kind, "amount": amount, "discount": 0.0,
            "move_id": move.id, "move_line_id": aml.id,
        } for (pupil, _cls, kind, amount), aml in zip(items, amls)])
        move.action_post()
        return move

    @api.model
    def algharb_school_year_start(self, to_year_id):
        """Seats now every pupil re-enrolled in the year (otherwise done on its first day)."""
        self._algharb_check(manager=True)
        to_year = self._algharb_get("algharb.school.year", to_year_id)
        moved = self.env["algharb.school.enrolment"]._algharb_move_started(to_year)
        return {"moved": len(moved)}

    # ------------------------------------------------------------------ pupil: history and certificate

    @api.model
    def algharb_school_student_detail(self, student_id):
        result = super().algharb_school_student_detail(student_id)
        student = self._algharb_get("algharb.student", student_id)
        labels = dict(DECISIONS)
        result["history"] = [{
            "year_name": e.year_id.name, "class_name": e.class_id.name, "level_name": e.level_id.name,
            "average": _f(e.average) if e.has_average else None, "rank": e.rank or None, "size": e.class_size,
            "decision": e.decision, "decision_label": labels[e.decision], "next_class_name": e.next_class_id.name or "",
        } for e in student.enrolment_ids]
        return result

    def _algharb_certificate(self):
        """Text of the school certificate, in the language of the environment."""
        self.ensure_one()
        env = self.env
        company = self.company_id
        values = {"school": company.name, "pupil": self.name, "massar": self.massar_code or "—",
                  "class": self.class_id.name or "—", "level": self.level_id.name or "—",
                  "year": self.class_id.year_id.name or "—", "start": format_date(env, self.enrolment_date),
                  "end": format_date(env, self.leave_date) if self.leave_date else ""}
        if (env.lang or "").startswith("ar"):
            # Left-to-right marks keep codes, years and dates written in Latin digits whole in the Arabic sentence.
            values = {k: f"\u200e{v}\u200e" if v and not ARABIC.search(v) else v for k, v in values.items()}
        if self.state == "left":
            body = env._("The director of %(school)s certifies that the pupil %(pupil)s, Massar code %(massar)s, was "
                         "enrolled in our school from %(start)s to %(end)s, last in the class %(class)s (%(level)s) "
                         "of the school year %(year)s.", **values)
        else:
            body = env._("The director of %(school)s certifies that the pupil %(pupil)s, Massar code %(massar)s, is "
                         "enrolled in our school in the class %(class)s (%(level)s) for the school year %(year)s, "
                         "since %(start)s.", **values)
        return {
            "body": body,
            "purpose": env._("This certificate is issued at the request of the person concerned, to serve as needed."),
            "place": env._("Issued in %(city)s, on %(date)s.", city=company.city or "—",
                           date=format_date(env, fields.Date.context_today(self))),
        }
