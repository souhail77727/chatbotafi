"""MAJED - step 5: the deadline engine. Plain code, no AI, same input -> same result.

    validated Event + validated DeadlineRule   ->  Deadline, with the calculation written out
    validated Event = a rule's closing event   ->  Deadline MET (or MISSED if late, + penalty proposal)
    suspension / extension / stop-resume order /
    signed amendment                           ->  NEW Deadline that replaces the old one (history kept)
    refresh() on every page load               ->  MISSED statuses + T-5 / T / T+5 alerts

How days are counted:
- The event day is day 0: "within N days from X" -> due = X + N.
- CALENDAR: every day counts. WORKING: weekends (WEEKEND) and Holiday rows are skipped.
- A rule whose counting mode is not confirmed (day_type None) or not validated is NOT computed.
- A due date on a weekend or holiday is not moved: no text given to us says so. Add it only with a reference.
"""
from datetime import date, timedelta
from typing import Optional

from sqlmodel import Session, col, select

from models import (Alert, AlertLevel, Amendment, AmendmentStatus, AuditLog, Contract, DayType, Deadline,
                    DeadlineRule, DeadlineStatus, Event, EventType, Holiday, LegalDoc, Milestone,
                    MilestoneStatus, Penalty, Project, Suspension, SuspensionKind, Tender, ValidationStatus, now)

WEEKEND = {5, 6}          # Saturday, Sunday. Check AFI's official working days before using WORKING rules.
LIVE = [DeadlineStatus.OPEN, DeadlineStatus.MISSED, DeadlineStatus.SUSPENDED]   # still running


def fmt(day: date) -> str:
    return day.strftime("%d/%m/%Y")


# ============================================================
# Counting days
# ============================================================
def add_days(start: date, days: int, day_type: DayType, holidays: set[date]) -> tuple[date, int]:
    """start + days. Returns the due date and how many non-working days were skipped."""
    if day_type == DayType.CALENDAR:
        return start + timedelta(days=days), 0
    current, counted, skipped = start, 0, 0
    while counted < days:
        current += timedelta(days=1)
        if current.weekday() in WEEKEND or current in holidays:
            skipped += 1
        else:
            counted += 1
    return current, skipped


def counted_days(start: date, end: date, day_type: DayType, holidays: set[date]) -> int:
    """How many days of this type are in [start, end): used for suspensions."""
    if day_type == DayType.CALENDAR:
        return max((end - start).days, 0)
    n, current = 0, start
    while current < end:
        if current.weekday() not in WEEKEND and current not in holidays:
            n += 1
        current += timedelta(days=1)
    return n


# ============================================================
# Small helpers
# ============================================================
def _log(s: Session, action: str, entity: str, entity_id: Optional[int], after: Optional[dict] = None,
         before: Optional[dict] = None) -> None:
    """Audit row written by the engine itself (user_id None = system)."""
    s.add(AuditLog(user_id=None, action=f"engine.{action}", entity=entity, entity_id=entity_id,
                   before=before, after=after))


def basis(s: Session, rule: DeadlineRule) -> str:
    """Where the rule comes from, e.g. 'art. 72, Decret n° 2014-1039'."""
    doc = s.get(LegalDoc, rule.legal_doc_id) if rule.legal_doc_id else None
    parts = [p for p in (rule.article, doc.reference if doc else None) if p]
    return ", ".join(parts) or rule.category.value.lower()


def holidays(s: Session) -> set[date]:
    return {h.day for h in s.exec(select(Holiday)).all()}


def current_amount(s: Session, contract: Contract) -> float:
    """Initial amount + signed amendments."""
    signed = s.exec(select(Amendment).where(Amendment.contract_id == contract.id,
                                            Amendment.status == AmendmentStatus.SIGNED)).all()
    return contract.amount_ttc + sum(a.amount_change for a in signed)


def rule_days(s: Session, rule: DeadlineRule, contract: Optional[Contract]) -> tuple[int, str]:
    """Number of days and how it was obtained ('360 (contract) + 45 (amendment n° 1)')."""
    if not rule.days_from_contract:
        return rule.days, str(rule.days)
    if contract is None or contract.duration_days is None:
        raise ValueError(f"Rule {rule.code} needs a contract with a duration.")
    signed = s.exec(select(Amendment).where(Amendment.contract_id == contract.id,
                                            Amendment.status == AmendmentStatus.SIGNED)
                    .order_by(col(Amendment.number))).all()
    text = f"{contract.duration_days} (contract)" + "".join(
        f" {'+' if a.days_change >= 0 else '-'} {abs(a.days_change)} (amendment n° {a.number})"
        for a in signed if a.days_change)
    return contract.duration_days + sum(a.days_change for a in signed), text


def event_tender_id(s: Session, event: Event) -> Optional[int]:
    if event.tender_id:
        return event.tender_id
    contract = s.get(Contract, event.contract_id) if event.contract_id else None
    return contract.tender_id if contract else None


def nature_ok(s: Session, rule: DeadlineRule, event: Event) -> bool:
    """Art. 101 differs for works and supplies: check the nature of the contract / tender."""
    if rule.market_nature is None:
        return True
    if event.contract_id:
        return s.get(Contract, event.contract_id).market_nature == rule.market_nature
    tender_id = event_tender_id(s, event)
    tender = s.get(Tender, tender_id) if tender_id else None
    return tender is not None and tender.market_nature == rule.market_nature


def same_scope(s: Session, deadline: Deadline, event: Event) -> bool:
    """Does this event concern the same contract / tender (and the same payment, reception...)?"""
    if event.event_date < deadline.start_date:
        return False
    if deadline.contract_id:
        if event.contract_id != deadline.contract_id:
            return False
    elif deadline.tender_id:
        if event_tender_id(s, event) != deadline.tender_id:
            return False
    elif deadline.project_id and event.project_id != deadline.project_id:
        return False
    trigger = s.get(Event, deadline.trigger_event_id)
    if trigger.entity and event.entity:
        return (trigger.entity, trigger.entity_id) == (event.entity, event.entity_id)
    return True


def chain(s: Session, deadline: Deadline) -> list[Deadline]:
    """This deadline and every older version it replaces, newest first."""
    result = [deadline]
    while result[-1].replaces_id:
        result.append(s.get(Deadline, result[-1].replaces_id))
    return result


def suspensions_of(s: Session, deadline: Deadline) -> list[Suspension]:
    ids = [d.id for d in chain(s, deadline)]
    return list(s.exec(select(Suspension).where(col(Suspension.deadline_id).in_(ids))
                       .order_by(col(Suspension.start_date))).all())


def _resolve_alerts(s: Session, deadline: Deadline) -> None:
    for alert in s.exec(select(Alert).where(Alert.deadline_id == deadline.id,
                                            col(Alert.resolved).is_(False))).all():
        alert.resolved = True
        s.add(alert)


# ============================================================
# The calculation
# ============================================================
def compute(s: Session, rule: DeadlineRule, trigger: Event,
            suspensions: list[Suspension]) -> tuple[date, str, dict, bool]:
    """Returns (due date, calculation text, details, suspended now?)."""
    if rule.day_type is None:
        raise ValueError(f"Rule {rule.code}: calendar or working days not confirmed.")
    hol = holidays(s) if rule.day_type == DayType.WORKING else set()
    unit = "calendar" if rule.day_type == DayType.CALENDAR else "working"
    contract = s.get(Contract, trigger.contract_id) if trigger.contract_id else None
    days, days_text = rule_days(s, rule, contract)
    start, steps, suspended, skipped = trigger.event_date, [], False, 0

    for x in (x for x in suspensions if x.kind == SuspensionKind.INTERRUPTION):
        if x.end_date is None:
            suspended = True
            steps.append(f"interrupted since {fmt(x.start_date)} ({x.document_ref})")
        else:
            start = x.end_date
            steps.append(f"interrupted, count starts again on {fmt(start)} ({x.document_ref})")

    due, skipped = add_days(start, days, rule.day_type, hol)
    steps.append(f"{fmt(start)} + {days_text} {unit} days = {fmt(due)}")

    for x in (x for x in suspensions if x.kind == SuspensionKind.SUSPENSION):
        if x.end_date is None:
            suspended = True
            steps.append(f"suspended since {fmt(x.start_date)} ({x.document_ref}): count stopped")
            continue
        n = counted_days(x.start_date, x.end_date, rule.day_type, hol)
        due, more = add_days(due, n, rule.day_type, hol)
        skipped += more
        steps.append(f"+ {n} days suspended {fmt(x.start_date)}-{fmt(x.end_date)} ({x.document_ref}) = {fmt(due)}")

    for x in (x for x in suspensions if x.kind == SuspensionKind.EXTENSION):
        due, more = add_days(due, x.extra_days or 0, rule.day_type, hol)
        skipped += more
        steps.append(f"+ {x.extra_days} days extension ({x.document_ref} of {fmt(x.document_date)}) = {fmt(due)}")

    if skipped:
        steps.append(f"{skipped} weekend / holiday days not counted")
    calculation = "; ".join(steps) + f"   [{basis(s, rule)}]"
    details = {"start": start.isoformat(), "days": days, "day_type": rule.day_type.value,
               "suspension_ids": [x.id for x in suspensions], "skipped_days": skipped}
    return due, calculation, details, suspended


def _status(due: date, suspended: bool) -> DeadlineStatus:
    if suspended:
        return DeadlineStatus.SUSPENDED
    return DeadlineStatus.MISSED if due < now().date() else DeadlineStatus.OPEN


# ============================================================
# Creating, closing and recalculating deadlines
# ============================================================
def create_deadline(s: Session, rule: DeadlineRule, trigger: Event) -> Optional[Deadline]:
    """One deadline per (rule, trigger event). Closes it at once if the closing event already exists."""
    already = s.exec(select(Deadline).where(Deadline.rule_id == rule.id, Deadline.trigger_event_id == trigger.id,
                                            Deadline.status != DeadlineStatus.REPLACED)).first()
    if already:
        return None
    due, calculation, details, suspended = compute(s, rule, trigger, [])
    deadline = Deadline(rule_id=rule.id, trigger_event_id=trigger.id, tender_id=event_tender_id(s, trigger),
                        contract_id=trigger.contract_id, project_id=trigger.project_id,
                        start_date=trigger.event_date, due_date=due, calculation=calculation, details=details,
                        responsible_id=trigger.validated_by, status=_status(due, suspended))
    s.add(deadline)
    s.flush()
    _log(s, "deadline_created", "Deadline", deadline.id, {"rule": rule.code, "due": due.isoformat()})

    done = [e for e in _validated_events(s, rule.closing_events) if same_scope(s, deadline, e)]
    if done:
        close(s, deadline, min(done, key=lambda e: e.event_date))
    return deadline


def _validated_events(s: Session, types: list) -> list[Event]:
    if not types:
        return []
    return list(s.exec(select(Event).where(col(Event.type).in_(types),
                                           Event.validation == ValidationStatus.VALIDATED)).all())


def close(s: Session, deadline: Deadline, event: Event) -> str:
    """The closing event happened: MET if in time, MISSED (closed late) if not."""
    rule = s.get(DeadlineRule, deadline.rule_id)
    late = (event.event_date - deadline.due_date).days
    deadline.closing_event_id = event.id
    deadline.closed_on = event.event_date
    deadline.status = DeadlineStatus.MET if late <= 0 else DeadlineStatus.MISSED
    s.add(deadline)
    _resolve_alerts(s, deadline)
    _log(s, "deadline_closed", "Deadline", deadline.id, {"status": deadline.status.value, "days_late": max(late, 0)})
    if late <= 0:
        return f"Deadline met: {rule.label} ({fmt(event.event_date)}, due {fmt(deadline.due_date)})."
    message = f"Deadline closed {late} days late: {rule.label} (due {fmt(deadline.due_date)})."
    if rule.penalty_applies:
        penalty = propose_penalty(s, deadline, late)
        if penalty:
            message += f" Penalty proposed: {penalty.amount:,.3f} DT, waiting for the Super Admin."
    return message


def recompute(s: Session, deadline: Deadline, why: str) -> Deadline:
    """New calculation with every suspension of the chain. The old row stays, marked REPLACED."""
    rule = s.get(DeadlineRule, deadline.rule_id)
    trigger = s.get(Event, deadline.trigger_event_id)
    due, calculation, details, suspended = compute(s, rule, trigger, suspensions_of(s, deadline))
    new = Deadline(rule_id=rule.id, trigger_event_id=trigger.id, tender_id=deadline.tender_id,
                   contract_id=deadline.contract_id, project_id=deadline.project_id, start_date=deadline.start_date,
                   due_date=due, calculation=calculation, details={**details, "why": why},
                   responsible_id=deadline.responsible_id, status=_status(due, suspended), replaces_id=deadline.id)
    deadline.status = DeadlineStatus.REPLACED
    _resolve_alerts(s, deadline)
    s.add_all([deadline, new])
    s.flush()
    _log(s, "deadline_recomputed", "Deadline", new.id, {"due": due.isoformat(), "why": why},
         before={"deadline_id": deadline.id, "due": deadline.due_date.isoformat()})
    return new


def recompute_contract(s: Session, contract_id: int, why: str) -> list[str]:
    """After a signed amendment: the contract's execution deadline uses the new duration."""
    messages = []
    for d in _live(s, contract_id=contract_id):
        if s.get(DeadlineRule, d.rule_id).days_from_contract:
            new = recompute(s, d, why)
            messages.append(f"Execution deadline recomputed: {fmt(d.due_date)} -> {fmt(new.due_date)} ({why}).")
    return messages


def _live(s: Session, contract_id: Optional[int] = None) -> list[Deadline]:
    query = select(Deadline).where(col(Deadline.status).in_(LIVE), col(Deadline.closed_on).is_(None))
    if contract_id:
        query = query.where(Deadline.contract_id == contract_id)
    return list(s.exec(query).all())


def _service_order(s: Session, event: Event) -> list[str]:
    """Stop order -> suspension of the execution deadline. Resume order -> end of that suspension."""
    messages = []
    for d in _live(s, contract_id=event.contract_id):
        if not s.get(DeadlineRule, d.rule_id).days_from_contract:
            continue
        if event.type == EventType.SERVICE_ORDER_STOP:
            s.add(Suspension(deadline_id=d.id, kind=SuspensionKind.SUSPENSION, start_date=event.event_date,
                             reason="Ordre d'arret", document_ref=event.reference or "ordre d'arret",
                             document_date=event.event_date, decided_by=event.validated_by))
            s.flush()
            recompute(s, d, f"stop order {event.reference}")
            messages.append(f"Execution deadline suspended from {fmt(event.event_date)}.")
        else:
            running = [x for x in suspensions_of(s, d) if x.kind == SuspensionKind.SUSPENSION and x.end_date is None]
            for x in running:
                x.end_date = event.event_date
                s.add(x)
            if running:
                new = recompute(s, d, f"resume order {event.reference}")
                messages.append(f"Execution deadline resumed: new due date {fmt(new.due_date)}.")
    return messages


def on_event_validated(s: Session, event: Event) -> list[str]:
    """Called when a person validated an event. Returns messages for the screen. The caller commits."""
    messages = []
    rules = s.exec(select(DeadlineRule).where(DeadlineRule.trigger_event == event.type,
                                              col(DeadlineRule.active).is_(True))).all()
    for rule in rules:
        if not nature_ok(s, rule, event):
            continue
        if rule.validation != ValidationStatus.VALIDATED or rule.day_type is None:
            messages.append(f"'{rule.label}' ({basis(s, rule)}) not computed yet: "
                            f"the rule waits for the Super Admin.")
            continue
        deadline = create_deadline(s, rule, event)
        if deadline:
            messages.append(f"New deadline: {rule.label}, due {fmt(deadline.due_date)} ({basis(s, rule)}).")

    for deadline in _live(s):
        rule = s.get(DeadlineRule, deadline.rule_id)
        if event.type.value in rule.closing_events and same_scope(s, deadline, event):
            messages.append(close(s, deadline, event))

    if event.contract_id and event.type in (EventType.SERVICE_ORDER_STOP, EventType.SERVICE_ORDER_RESUME):
        messages += _service_order(s, event)
    if event.contract_id and event.type == EventType.AMENDMENT_SIGNED:
        messages += recompute_contract(s, event.contract_id, f"amendment signed, {event.reference}")
    return messages


def backfill(s: Session, rule: DeadlineRule) -> int:
    """A rule was just validated: compute it for the validated events that already happened."""
    created = 0
    for event in _validated_events(s, [rule.trigger_event]):
        if nature_ok(s, rule, event) and create_deadline(s, rule, event):
            created += 1
    return created


# ============================================================
# Penalties
# ============================================================
def propose_penalty(s: Session, deadline: Deadline, days_late: int) -> Optional[Penalty]:
    """Contract terms x days late, capped. Stored with its formula, PENDING until a human validates it."""
    contract = s.get(Contract, deadline.contract_id) if deadline.contract_id else None
    if contract is None or not contract.penalty_rate:
        return None
    base = current_amount(s, contract)
    raw = base * contract.penalty_rate * days_late
    cap_amount = base * contract.penalty_cap if contract.penalty_cap else None
    amount = round(min(raw, cap_amount) if cap_amount is not None else raw, 3)
    formula = f"{base:,.3f} DT x {contract.penalty_rate:g} per day x {days_late} days late = {raw:,.3f} DT"
    if cap_amount is not None:
        formula += f"; cap {contract.penalty_cap:.0%} = {cap_amount:,.3f} DT" + (" -> capped" if raw > cap_amount else "")
    penalty = Penalty(contract_id=contract.id, deadline_id=deadline.id, days_late=days_late, base_amount=base,
                      rate=contract.penalty_rate, cap=contract.penalty_cap, amount=amount, formula=formula)
    s.add(penalty)
    s.flush()
    _log(s, "penalty_proposed", "Penalty", penalty.id, {"amount": amount, "formula": formula})
    return penalty


# ============================================================
# Daily check: statuses and alerts (runs on every page load, safe to repeat)
# ============================================================
def _alert(s: Session, today: date, due: date, reminder: int, escalation: int, responsible_id: Optional[int],
           deadline_id: Optional[int] = None, milestone_id: Optional[int] = None) -> None:
    left = (due - today).days
    if left <= -escalation:
        level = AlertLevel.T_PLUS_5
    elif left <= 0:
        level = AlertLevel.T
    elif left <= reminder:
        level = AlertLevel.T_MINUS_5
    else:
        return
    query = select(Alert).where(Alert.level == level, Alert.deadline == due)
    query = query.where(Alert.deadline_id == deadline_id) if deadline_id else query.where(Alert.milestone_id == milestone_id)
    alert = s.exec(query).first()
    if alert is None:
        s.add(Alert(deadline_id=deadline_id, milestone_id=milestone_id, level=level, deadline=due,
                    days_late=-left, responsible_id=responsible_id))
    elif not alert.resolved and alert.days_late != -left:
        alert.days_late = -left
        s.add(alert)


def refresh(s: Session, today: Optional[date] = None) -> None:
    today = today or now().date()
    for d in s.exec(select(Deadline).where(col(Deadline.status).in_([DeadlineStatus.OPEN, DeadlineStatus.MISSED]),
                                           col(Deadline.closed_on).is_(None))).all():
        if d.status == DeadlineStatus.OPEN and d.due_date < today:
            d.status = DeadlineStatus.MISSED
            s.add(d)
            _log(s, "deadline_missed", "Deadline", d.id, {"due": d.due_date.isoformat()})
        rule = s.get(DeadlineRule, d.rule_id)
        _alert(s, today, d.due_date, rule.reminder_days, rule.escalation_days, d.responsible_id, deadline_id=d.id)
    for m in s.exec(select(Milestone).where(Milestone.status == MilestoneStatus.OPEN)).all():
        project = s.get(Project, m.project_id)
        _alert(s, today, m.deadline, 5, 5, project.created_by if project else None, milestone_id=m.id)
    s.commit()
