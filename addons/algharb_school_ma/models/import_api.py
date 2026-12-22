import base64
import binascii
import logging

from odoo import api, models
from odoo.exceptions import AccessError, UserError, ValidationError

from ..lib import school_import, school_template

_logger = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
# error codes the frontend translates; anything else is shown as Odoo's own message
FILE_ERRORS = {"file_unreadable", "file_type", "too_many_rows", "empty", "file_too_large", "kind"}
# a family's other columns: its own, and those of its second guardian (kept together)
GUARDIAN_COLUMNS = (("algharb_relation", "guardian_relation"), ("algharb_cin", "guardian_cin"))
GUARDIAN2_COLUMNS = (("algharb_guardian2_name", "guardian2"), ("algharb_guardian2_relation", "guardian2_relation"),
                     ("algharb_guardian2_phone", "guardian2_phone"))
SEARCH_LANGS = ("ar_001", "fr_FR", "en_US")


class AlgharbStudent(models.Model):
    """Web frontend API: a school's lists from Excel or CSV (pupils and families, teachers, subjects, timetable).
    The file is read twice: a preview that writes nothing, then the import of the valid rows, each one through the
    same checks as the screens (a row that fails is reported and the others are kept)."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_import_parse(self, kind, filename, data_b64):
        try:
            data = base64.b64decode(data_b64 or "", validate=True)
        except (binascii.Error, ValueError):
            raise UserError("file_unreadable") from None
        if len(data) > MAX_BYTES:
            raise UserError("file_too_large")
        try:
            return school_import.parse(kind, filename, data)
        except ValueError as exc:
            raise UserError(str(exc) if str(exc) in FILE_ERRORS else "file_unreadable") from None

    @api.model
    def _algharb_import_rights(self, kind):
        group = "algharb_school_ma.group_school_user" if kind == "students" else "algharb_school_ma.group_school_manager"
        return self.env.user.has_group(group)

    @api.model
    def _algharb_by_name(self, model, name, domain):
        """A record by its name, whatever the language it was typed in (names of levels and subjects are translated)."""
        if not name:
            return self.env[model]
        Model = self.env[model].with_context(active_test=False)
        for lang in (self.env.lang, *SEARCH_LANGS):
            found = Model.with_context(lang=lang).search(domain + [("name", "=ilike", name)], limit=1)
            if found:
                return found.with_context(lang=self.env.lang)
        return self.env[model]

    @api.model
    def _algharb_import_class(self, name, year):
        return self._algharb_by_name("algharb.school.class", name, [("year_id", "=", year.id)]) if year else self.env["algharb.school.class"]

    @api.model
    def _algharb_import_family(self, values):
        """The family a row belongs to: a guardian of the school with the same phone, email or name."""
        company = self.env.company
        guardians = self.with_context(active_test=False).search([("company_id", "=", company.id)]).guardian_id
        for field, key in (("phone", "guardian_phone"), ("email", "guardian_email")):
            if values.get(key):
                found = guardians.filtered(lambda g, f=field, v=values[key]: (g[f] or "").strip().lower() == v.lower())
                if found:
                    return found[:1]
        name = (values.get("guardian") or "").strip().lower()
        found = guardians.filtered(lambda g: (g.name or "").strip().lower() == name)
        return found[:1]

    @api.model
    def _algharb_import_pupil(self, values):
        Student = self.with_context(active_test=False)
        base = [("company_id", "=", self.env.company.id)]
        if values.get("massar"):
            found = Student.search(base + [("massar_code", "=", values["massar"])], limit=1)
            if found:
                return found
        family = self._algharb_import_family(values)
        if not family:
            return Student
        return Student.search(base + [("name", "=ilike", values["name"]), ("guardian_id", "=", family.id)], limit=1)

    # ------------------------------------------------------------------ preview
    @api.model
    def _algharb_import_resolve(self, kind, row, year, cache):
        """Adds the action (create, update, error), the record it updates and notes such as the family found."""
        v, errors, notes = row["values"], row["errors"], []
        match = None
        if kind == "students":
            if v.get("class") and not self._algharb_import_class(v["class"], year):
                errors.append("class_unknown")
            if not errors:
                match = self._algharb_import_pupil(v)
                family = self._algharb_import_family(v)
                # a new family is created once: the next rows with its phone, email or name are its children
                keys = {k.lower() for k in (v.get("guardian_phone"), v.get("guardian_email"), v["guardian"]) if k}
                seen = cache.setdefault("families", set())
                if family:
                    notes.append({"code": "family", "name": family.name})
                elif keys & seen:
                    notes.append({"code": "sibling", "name": v["guardian"]})
                else:
                    notes.append({"code": "new_family", "name": v["guardian"]})
                seen |= keys
        elif kind == "teachers":
            Teacher = self.env["algharb.school.teacher"].with_context(active_test=False)
            base = [("company_id", "=", self.env.company.id)]
            match = (v.get("email") and Teacher.search(base + [("email", "=ilike", v["email"])], limit=1)) \
                or Teacher.search(base + [("name", "=ilike", v["name"])], limit=1)
        elif kind == "subjects":
            level = self._algharb_by_name("algharb.school.level", v["level"], [("company_id", "=", self.env.company.id)])
            if v["level"] and not level:
                errors.append("level_unknown")
            elif level and v["name"]:
                match = self._algharb_by_name("algharb.school.subject", v["name"], [("level_id", "=", level.id)])
        elif kind == "competencies":
            level = self._algharb_by_name("algharb.school.level", v["level"], [("company_id", "=", self.env.company.id)])
            subject = level and self._algharb_by_name("algharb.school.subject", v["subject"], [("level_id", "=", level.id)])
            if v["level"] and not level:
                errors.append("level_unknown")
            elif v["subject"] and not subject:
                errors.append("subject_unknown")
            elif subject and v["term"] and v["code"]:
                match = self.env["algharb.school.competency"].with_context(active_test=False).search(
                    [("subject_id", "=", subject.id), ("term", "=", v["term"]), ("code", "=", v["code"])], limit=1)
        elif kind == "timetable":
            cls = self._algharb_import_class(v["class"], year)
            if v["class"] and not cls:
                errors.append("class_unknown")
            subject = cls and self._algharb_by_name("algharb.school.subject", v["subject"], [("level_id", "=", cls.level_id.id)])
            if cls and v["subject"] and not subject:
                errors.append("subject_unknown")
            if v.get("teacher"):
                teacher = self._algharb_by_name("algharb.school.teacher", v["teacher"], [("company_id", "=", self.env.company.id)])
                if not teacher:
                    errors.append("teacher_unknown")
            if v.get("room") and not self._algharb_by_name("algharb.school.room", v["room"], [("company_id", "=", self.env.company.id)]):
                notes.append({"code": "new_room", "name": v["room"]})
            if cls and not errors:
                match = self.env["algharb.school.slot"].search([
                    ("class_id", "=", cls.id), ("weekday", "=", v["day"]), ("start", "=", v["start_h"])], limit=1)
        row["notes"] = notes
        if errors:
            row["action"] = "error"
        elif match:
            row["action"] = "update"
            row["match"] = {"id": match.id, "name": match.display_name}
        else:
            row["action"] = "create"
        return row

    @api.model
    def algharb_school_import_template(self, kind, lang=None, columns=None, help_texts=None, titles=None):
        """The Excel template of a list (base64 .xlsx), with drop-downs of the school's classes, levels, subjects,
        teachers and rooms, names in the user's language. Headers and help come from the frontend's dictionary."""
        self._algharb_check()
        if kind not in school_import.KINDS or not isinstance(columns, dict) or not columns:
            raise UserError(self.env._("Choose the list to import."))
        clean = lambda d: {str(k)[:40]: str(v)[:400] for k, v in (d or {}).items()} if isinstance(d, dict) else {}  # noqa: E731
        code = school_template.language(lang)
        env = self.with_context(lang={"ar": "ar_001", "fr": "fr_FR"}.get(code, "en_US")).env
        company = self.env.company
        year = env["algharb.school.year"]._current()
        names = lambda records: sorted(records.mapped("name"))  # noqa: E731
        lists = {
            "classes": names(env["algharb.school.class"].search([("year_id", "=", year.id)])) if year else [],
            "levels": names(env["algharb.school.level"].search([("company_id", "=", company.id)])),
            "subjects": sorted(set(env["algharb.school.subject"].search([("level_id.company_id", "=", company.id)]).mapped("name"))),
            "teachers": names(env["algharb.school.teacher"].search([("company_id", "=", company.id)])),
            "rooms": names(env["algharb.school.room"].search([("company_id", "=", company.id)])),
        }
        data = school_template.build(kind, code, clean(columns), clean(help_texts), clean(titles), lists)
        return {"filename": "%s-%s.xlsx" % (kind, code), "data": base64.b64encode(data).decode()}

    @api.model
    def algharb_school_import_preview(self, kind, filename, data_b64):
        """What the import would do, row by row, without writing anything."""
        self._algharb_check()
        parsed = self._algharb_import_parse(kind, filename, data_b64)
        year = self.env["algharb.school.year"]._current()
        counts = {"create": 0, "update": 0, "skip": 0, "error": 0}
        cache = {}
        for row in parsed["rows"]:
            self._algharb_import_resolve(kind, row, year, cache)
            counts[row["action"]] += 1
        parsed["counts"] = counts
        parsed["can_import"] = self._algharb_import_rights(kind)
        parsed["year"] = year.name if year else None
        return parsed

    # ------------------------------------------------------------------ writing
    @api.model
    def _algharb_import_guardians(self, family, v):
        """What the row adds to the family's guardians: only what the school did not have yet."""
        updates = {k: v[f] for k, f in GUARDIAN_COLUMNS if v.get(f) and not family[k]}
        if v.get("guardian2") and not family.algharb_guardian2_name:
            updates.update({k: v[f] for k, f in GUARDIAN2_COLUMNS if v.get(f)})
        return updates

    @api.model
    def _algharb_import_student(self, v, existing, year):
        cls = self._algharb_import_class(v.get("class"), year)
        current = existing._algharb_row() if existing else {}
        vals = {
            "name": v["name"],
            "name_latin": v.get("name_latin") or (existing.name_latin if existing else ""),
            "massar_code": v.get("massar") or (existing.massar_code if existing else ""),
            "birth_date": v.get("birth_date") or (existing.birth_date if existing else False),
            "gender": v.get("gender") or (existing.gender if existing else False),
            "transport": v["transport"] if v.get("transport") is not None else current.get("transport", False),
            "canteen": v["canteen"] if v.get("canteen") is not None else current.get("canteen", False),
            "scholarship": v["scholarship"] if v.get("scholarship") is not None else current.get("scholarship", 0),
            "note": existing.note if existing else "",
            "class_id": cls.id if cls else (existing.class_id.id if existing else False),
        }
        family = self._algharb_import_family(v)
        if family:
            vals["guardian_id"] = family.id
            # fill in what the school did not have yet
            updates = {k: v[f] for k, f in (("phone", "guardian_phone"), ("email", "guardian_email"))
                       if v.get(f) and not family[k]}
            updates.update(self._algharb_import_guardians(family, v))
            if updates:
                family.write(updates)
        else:
            vals["guardian"] = {"name": v["guardian"], "phone": v.get("guardian_phone") or "",
                                "email": v.get("guardian_email") or "", "lang": v.get("guardian_lang") or ""}
        if existing:
            row = self.algharb_school_student_update(existing.id, vals)
        else:
            row = self.algharb_school_student_create(vals)
        student = self.browse(row["id"])
        if not family:
            student.guardian_id.write(self._algharb_import_guardians(student.guardian_id, v))
        if not student.transport and (student.route_id or student.return_route_id):
            student.write({"route_id": False, "stop_id": False, "return_route_id": False, "return_stop_id": False})
        return student

    @api.model
    def _algharb_import_write(self, kind, row, year, touched):
        v = row["values"]
        existing_id = row["match"]["id"] if row["action"] == "update" else False
        if kind == "students":
            existing = self.browse(existing_id) if existing_id else self.browse()
            return self._algharb_import_student(v, existing, year)
        if kind == "teachers":
            vals = {"name": v["name"], "email": v.get("email") or "", "phone": v.get("phone") or "",
                    "specialty": v.get("specialty") or "", "weekly_hours": v.get("weekly_hours") or 0}
            if existing_id:
                teacher = self.env["algharb.school.teacher"].browse(existing_id)
                vals = {"id": existing_id, "active": True, "note": teacher.note or "",
                        "email": vals["email"] or teacher.email or "", "phone": vals["phone"] or teacher.phone or "",
                        "specialty": vals["specialty"] or teacher.specialty or "",
                        "weekly_hours": v.get("weekly_hours") if v.get("weekly_hours") is not None else teacher.weekly_hours,
                        "name": v["name"]}
            return self.algharb_school_teacher_save(vals)
        if kind == "subjects":
            level = self._algharb_by_name("algharb.school.level", v["level"], [("company_id", "=", self.env.company.id)])
            vals = {"name": v["name"], "level_id": level.id}
            if existing_id:
                subject = self.env["algharb.school.subject"].browse(existing_id)
                vals.update(id=existing_id, name=subject.name, active=True,
                            coefficient=v.get("coefficient") or subject.coefficient,
                            sequence=v["order"] if v.get("order") is not None else subject.sequence)
            else:
                vals.update(coefficient=v.get("coefficient") or 1, sequence=v["order"] if v.get("order") is not None else 10)
            return self.algharb_school_subject_save(vals)
        if kind == "competencies":
            level = self._algharb_by_name("algharb.school.level", v["level"], [("company_id", "=", self.env.company.id)])
            subject = self._algharb_by_name("algharb.school.subject", v["subject"], [("level_id", "=", level.id)])
            vals = {"subject_id": subject.id, "term": v["term"], "code": v["code"], "names": v["names"], "active": True}
            if existing_id:
                vals["id"] = existing_id
            return self.algharb_school_comp_save(vals)
        # timetable
        company = [("company_id", "=", self.env.company.id)]
        cls = self._algharb_import_class(v["class"], year)
        subject = self._algharb_by_name("algharb.school.subject", v["subject"], [("level_id", "=", cls.level_id.id)])
        vals = {"class_id": cls.id, "subject_id": subject.id, "weekday": v["day"], "start": v["start_h"], "end": v["end_h"]}
        if existing_id:
            vals["id"] = existing_id
        if v.get("teacher"):
            teacher = self._algharb_by_name("algharb.school.teacher", v["teacher"], company)
            if not cls.assignment_ids.filtered(lambda a: a.subject_id == subject):
                # the file gives the subject's teacher in the class: record it, hours counted at the end
                self.algharb_school_assignment_save({"class_id": cls.id, "subject_id": subject.id,
                                                     "teacher_id": teacher.id, "hours": 0})
            vals["teacher_id"] = teacher.id
        if v.get("room"):
            room = self._algharb_by_name("algharb.school.room", v["room"], company)
            if not room:
                room = self.env["algharb.school.room"].browse(self.algharb_school_room_save({"name": v["room"]})["id"])
            vals["room_id"] = room.id
        touched.add((cls.id, subject.id))
        return self.algharb_school_slot_save(vals)

    @api.model
    def algharb_school_import_apply(self, kind, filename, data_b64):
        """Imports the valid rows one by one; a row that fails is reported and the others are kept."""
        if not self._algharb_import_rights(kind):
            raise AccessError(self.env._("Only the school's director can import this list."))
        parsed = self.algharb_school_import_preview(kind, filename, data_b64)
        year = self.env["algharb.school.year"]._current()
        result = {"created": 0, "updated": 0, "skipped": 0, "failed": []}
        touched = set()
        for row in parsed["rows"]:
            if row["action"] == "error":
                result["skipped"] += 1
                continue
            try:
                with self.env.cr.savepoint():
                    self._algharb_import_write(kind, row, year, touched)
            except (UserError, ValidationError, AccessError) as exc:
                result["failed"].append({"line": row["line"], "message": exc.args[0] if exc.args else str(exc)})
                continue
            except Exception:
                _logger.exception("School import row %s failed", row["line"])
                result["failed"].append({"line": row["line"], "message": self.env._("Unexpected error")})
                continue
            result["created" if row["action"] == "create" else "updated"] += 1
        # teachers given by the timetable file: their weekly hours are the lessons of the subject in the class
        for class_id, subject_id in touched:
            assignment = self.env["algharb.school.assignment"].search(
                [("class_id", "=", class_id), ("subject_id", "=", subject_id)], limit=1)
            if assignment and not assignment.hours:
                slots = assignment.class_id.slot_ids.filtered(lambda s: s.subject_id == assignment.subject_id)
                assignment.hours = round(sum(s.end - s.start for s in slots), 2)
        return result
