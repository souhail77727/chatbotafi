"""MAJED - step 5: contract follow-up actions (events, contracts, payments, receptions, amendments...).

Same pattern as workflow.py: check the role -> change the data -> AuditLog -> commit once.
A refused action saves nothing, is logged, and raises a WorkflowError with a message for the screen.

The two-person rule for dates: an Agent AFI (or the DG) enters a dated fact with its proof,
ANOTHER person (DG or Super Admin) validates it. Only then the deadline engine uses it.
"""
from datetime import date
from typing import Optional

from sqlmodel import Session, select

import engine
from models import (Amendment, AmendmentStatus, AuditLog, Contract, ContractStatus, DayType, Deadline,
                    DeadlineRule, Event, EventType, Guarantee, GuaranteeKind, LegalDoc, MarketNature, Payment,
                    PaymentKind, PaymentStatus, Penalty, Reception, ReceptionKind, Role, Suspension,
                    SuspensionKind, User, ValidationStatus, now)
from workflow import NotAllowed, NotFound, WorkflowError, WrongStatus, _refuse, file_problem, store_file

RECORDERS = {Role.AGENT_AFI, Role.ADMIN_DG}
VALIDATORS = {Role.ADMIN_DG, Role.SUPER_ADMIN}

# facts that can happen several times for the same contract; all others only once
REPEATABLE = {EventType.SERVICE_ORDER_STOP, EventType.SERVICE_ORDER_RESUME, EventType.MISSING_DOCS_REQUESTED,
              EventType.DELIVERY, EventType.OTHER}

# what a validated event changes on the contract / payment / amendment
CONTRACT_STATUS_AFTER = {
    EventType.CONTRACT_SIGNED: ContractStatus.SIGNED,
    EventType.SERVICE_ORDER_START: ContractStatus.IN_PROGRESS,
    EventType.SERVICE_ORDER_STOP: ContractStatus.SUSPENDED,
    EventType.SERVICE_ORDER_RESUME: ContractStatus.IN_PROGRESS,
    EventType.PROVISIONAL_RECEPTION: ContractStatus.PROVISIONALLY_RECEIVED,
    EventType.FINAL_RECEPTION: ContractStatus.FINALLY_RECEIVED,
    EventType.SETTLEMENT_OPINION: ContractStatus.SETTLED,
}
PAYMENT_STATUS_AFTER = {
    EventType.STATEMENT_ACCEPTED: PaymentStatus.ACCEPTED,
    EventType.PAYMENT_BLOCKED: PaymentStatus.BLOCKED,
    EventType.PAYMENT_ORDER_ISSUED: PaymentStatus.ORDERED,
    EventType.PAYMENT_MADE: PaymentStatus.PAID,
}


# ============================================================
# Helpers
# ============================================================
def _require(s: Session, user: User, roles: set[Role], action: str, entity: str = "Event") -> None:
    if not user.active or user.role not in roles:
        names = " or ".join(sorted(r.value for r in roles))
        _refuse(s, user, action, NotAllowed(f"Only {names} can do '{action}'."), entity=entity)


def _audit(s: Session, user: User, action: str, entity: str, entity_id: Optional[int],
           after: Optional[dict] = None, before: Optional[dict] = None) -> None:
    s.add(AuditLog(user_id=user.id, action=action, entity=entity, entity_id=entity_id, before=before, after=after))


def _get(s: Session, model, obj_id: Optional[int]):
    obj = s.get(model, obj_id) if obj_id else None
    if obj is None:
        raise NotFound(f"{model.__name__} {obj_id} does not exist.")
    return obj


def _file(s: Session, user: User, action: str, folder: str, file: Optional[tuple[str, bytes]]) -> Optional[str]:
    """file = (name, bytes) or None. Checked, then stored under uploads/<folder>/."""
    if not file:
        return None
    problem = file_problem(*file)
    if problem:
        _refuse(s, user, action, WorkflowError(problem))
    return str(store_file(folder, *file))


# ============================================================
# Events: enter a dated fact, then a second person validates it
# ============================================================
def record_event(s: Session, user: User, type: EventType, event_date: date, reference: str, *,
                 tender_id: Optional[int] = None, contract_id: Optional[int] = None,
                 entity: Optional[str] = None, entity_id: Optional[int] = None, description: str = "",
                 file: Optional[tuple[str, bytes]] = None, details: Optional[dict] = None) -> Event:
    _require(s, user, RECORDERS, "event.record")
    if not tender_id and not contract_id:
        _refuse(s, user, "event.record", WorkflowError("Choose the tender or the contract this fact is about."))
    if event_date > now().date():
        _refuse(s, user, "event.record", WorkflowError("A fact cannot be in the future: enter it once it happened."))
    if not reference.strip():
        _refuse(s, user, "event.record",
                WorkflowError("The proof is required: PV n°, OS n°, letter n°... (spec 6.1)."))
    if type == EventType.AMENDMENT_SIGNED:
        amendment = s.get(Amendment, entity_id) if entity == "Amendment" else None
        if amendment is None:
            _refuse(s, user, "event.record", WorkflowError("Choose which amendment was signed."))
        if amendment.status != AmendmentStatus.READY_TO_SIGN:
            _refuse(s, user, "event.record",
                    WrongStatus(f"Amendment n° {amendment.number} is {amendment.status.value}: "
                                f"it needs its prior opinion before it can be signed (BF13)."))
    if type not in REPEATABLE:
        twin = s.exec(select(Event).where(Event.type == type, Event.tender_id == tender_id,
                                          Event.contract_id == contract_id, Event.entity == entity,
                                          Event.entity_id == entity_id,
                                          Event.validation != ValidationStatus.REJECTED)).first()
        if twin:
            _refuse(s, user, "event.record",
                    WorkflowError(f"This fact was already entered (event {twin.id}, {twin.validation.value})."))

    event = Event(type=type, event_date=event_date, tender_id=tender_id, contract_id=contract_id, entity=entity,
                  entity_id=entity_id, reference=reference.strip(), description=description.strip(),
                  file_path=_file(s, user, "event.record", "events", file), details=details, entered_by=user.id)
    s.add(event)
    s.flush()
    _audit(s, user, "event.record", "Event", event.id,
           {"type": type.value, "date": event_date.isoformat(), "reference": event.reference})
    s.commit()
    return event


def validate_event(s: Session, user: User, event_id: int, accept: bool, reason: str = "") -> list[str]:
    """Second pair of eyes. Accepted -> effects on the contract/payment + deadline engine."""
    event = _get(s, Event, event_id)
    _require(s, user, VALIDATORS, "event.validate")
    if event.validation != ValidationStatus.PENDING:
        _refuse(s, user, "event.validate", WrongStatus(f"Event {event.id} is already {event.validation.value}."))
    if event.entered_by == user.id:
        _refuse(s, user, "event.validate", NotAllowed("The person who entered a date cannot validate it."))
    if not accept and not reason.strip():
        _refuse(s, user, "event.validate", WorkflowError("Say why the date is rejected."))

    event.validation = ValidationStatus.VALIDATED if accept else ValidationStatus.REJECTED
    event.validated_by, event.validated_at = user.id, now()
    if not accept:
        event.details = {**(event.details or {}), "rejected_reason": reason.strip()}
    s.add(event)
    _audit(s, user, "event.validate" if accept else "event.reject", "Event", event.id,
           {"validation": event.validation.value, "reason": reason.strip()})
    messages = []
    if accept:
        _apply_effects(s, user, event)
        messages = engine.on_event_validated(s, event)
    s.commit()
    return messages


def _apply_effects(s: Session, user: User, event: Event) -> None:
    if event.contract_id and event.type in CONTRACT_STATUS_AFTER:
        contract = s.get(Contract, event.contract_id)
        before = contract.status
        contract.status = CONTRACT_STATUS_AFTER[event.type]
        s.add(contract)
        _audit(s, user, "contract.status", "Contract", contract.id, {"status": contract.status.value},
               {"status": before.value})
    if event.entity == "Payment" and event.type in PAYMENT_STATUS_AFTER:
        payment = s.get(Payment, event.entity_id)
        payment.status = PAYMENT_STATUS_AFTER[event.type]
        if event.type == EventType.PAYMENT_BLOCKED:
            payment.blocked_reason = event.description or event.reference
        s.add(payment)
    if event.entity == "Amendment" and event.type == EventType.AMENDMENT_SIGNED:
        amendment = s.get(Amendment, event.entity_id)
        amendment.status = AmendmentStatus.SIGNED
        s.add(amendment)


# ============================================================
# Contracts and what hangs on them
# ============================================================
def create_contract(s: Session, user: User, ref: str, contractor: str, amount_ttc: float, *,
                    tender_id: Optional[int] = None, market_nature: Optional[MarketNature] = None,
                    duration_days: Optional[int] = None, ccag: Optional[str] = None,
                    penalty_rate: Optional[float] = None, penalty_cap: Optional[float] = None) -> Contract:
    _require(s, user, {Role.ADMIN_DG}, "contract.create", "Contract")
    if not ref.strip() or not contractor.strip() or amount_ttc <= 0:
        _refuse(s, user, "contract.create", WorkflowError("Reference, company and a positive amount are required."),
                entity="Contract")
    contract = Contract(tender_id=tender_id, ref=ref.strip(), contractor=contractor.strip(), amount_ttc=amount_ttc,
                        market_nature=market_nature, duration_days=duration_days, ccag=ccag,
                        penalty_rate=penalty_rate, penalty_cap=penalty_cap, created_by=user.id)
    s.add(contract)
    s.flush()
    _audit(s, user, "contract.create", "Contract", contract.id, {"ref": contract.ref, "amount_ttc": amount_ttc})
    s.commit()
    return contract


def add_guarantee(s: Session, user: User, contract_id: int, kind: GuaranteeKind, amount: float, *,
                  issuer: str = "", reference: str = "", issued_on: Optional[date] = None,
                  expires_on: Optional[date] = None, file: Optional[tuple[str, bytes]] = None) -> Guarantee:
    _require(s, user, RECORDERS, "guarantee.add", "Contract")
    contract = _get(s, Contract, contract_id)
    if amount <= 0:
        _refuse(s, user, "guarantee.add", WorkflowError("The amount must be positive."), entity="Contract")
    guarantee = Guarantee(contract_id=contract.id, kind=kind, amount=amount, issuer=issuer or None,
                          reference=reference or None, issued_on=issued_on, expires_on=expires_on,
                          file_path=_file(s, user, "guarantee.add", f"contract-{contract.id}", file),
                          created_by=user.id)
    s.add(guarantee)
    s.flush()
    _audit(s, user, "guarantee.add", "Contract", contract.id, {"guarantee_id": guarantee.id, "kind": kind.value})
    s.commit()
    return guarantee


def add_amendment(s: Session, user: User, contract_id: int, object: str, amount_change: float = 0.0,
                  days_change: int = 0, needs_prior_opinion: bool = True) -> Amendment:
    _require(s, user, {Role.ADMIN_DG}, "amendment.add", "Contract")
    contract = _get(s, Contract, contract_id)
    if not object.strip():
        _refuse(s, user, "amendment.add", WorkflowError("Describe the amendment."), entity="Contract")
    number = len(s.exec(select(Amendment).where(Amendment.contract_id == contract.id)).all()) + 1
    amendment = Amendment(contract_id=contract.id, number=number, object=object.strip(), amount_change=amount_change,
                          days_change=days_change, needs_prior_opinion=needs_prior_opinion, created_by=user.id,
                          status=AmendmentStatus.WAITING_OPINION if needs_prior_opinion else AmendmentStatus.READY_TO_SIGN)
    s.add(amendment)
    s.flush()
    _audit(s, user, "amendment.add", "Contract", contract.id,
           {"amendment": number, "amount_change": amount_change, "days_change": days_change})
    s.commit()
    return amendment


def record_opinion(s: Session, user: User, amendment_id: int, favorable: bool, opinion: str,
                   opinion_date: date) -> Amendment:
    amendment = _get(s, Amendment, amendment_id)
    _require(s, user, {Role.ADMIN_DG}, "amendment.opinion", "Contract")
    if amendment.status != AmendmentStatus.WAITING_OPINION:
        _refuse(s, user, "amendment.opinion", WrongStatus(f"Amendment n° {amendment.number} is not waiting for an opinion."),
                entity="Contract")
    if not opinion.strip():
        _refuse(s, user, "amendment.opinion", WorkflowError("Write the opinion and its reference."), entity="Contract")
    amendment.prior_opinion, amendment.prior_opinion_date = opinion.strip(), opinion_date
    amendment.status = AmendmentStatus.READY_TO_SIGN if favorable else AmendmentStatus.CANCELLED
    s.add(amendment)
    _audit(s, user, "amendment.opinion", "Contract", amendment.contract_id,
           {"amendment": amendment.number, "status": amendment.status.value})
    s.commit()
    return amendment


def add_statement(s: Session, user: User, contract_id: int, kind: PaymentKind, amount_ttc: float,
                  received_on: date, reference: str, file: Optional[tuple[str, bytes]] = None) -> Payment:
    """A decompte arrives: the Payment row + its STATEMENT_RECEIVED event (to validate)."""
    _require(s, user, RECORDERS, "payment.add", "Contract")
    contract = _get(s, Contract, contract_id)
    if amount_ttc <= 0:
        _refuse(s, user, "payment.add", WorkflowError("The amount must be positive."), entity="Contract")
    number = len(s.exec(select(Payment).where(Payment.contract_id == contract.id)).all()) + 1
    payment = Payment(contract_id=contract.id, number=number, kind=kind, amount_ttc=amount_ttc, created_by=user.id)
    s.add(payment)
    s.flush()
    payment_id = payment.id
    s.commit()
    try:
        record_event(s, user, EventType.STATEMENT_RECEIVED, received_on, reference, contract_id=contract.id,
                     entity="Payment", entity_id=payment_id, file=file)
    except WorkflowError:
        s.delete(s.get(Payment, payment_id))          # no statement without its dated event
        s.commit()
        raise
    return s.get(Payment, payment_id)


def add_reception(s: Session, user: User, contract_id: int, kind: ReceptionKind, reception_date: date,
                  pv_ref: str, reserves: list[str], file: Optional[tuple[str, bytes]] = None) -> Reception:
    """A reception: the Reception row (PV, reserves) + its dated event (to validate)."""
    _require(s, user, RECORDERS, "reception.add", "Contract")
    contract = _get(s, Contract, contract_id)
    reception = Reception(contract_id=contract.id, kind=kind, pv_ref=pv_ref.strip() or None,
                          reserves=[r.strip() for r in reserves if r.strip()], created_by=user.id)
    s.add(reception)
    s.flush()
    reception_id = reception.id
    s.commit()
    event_type = EventType.PROVISIONAL_RECEPTION if kind == ReceptionKind.PROVISIONAL else EventType.FINAL_RECEPTION
    try:
        record_event(s, user, event_type, reception_date, pv_ref, contract_id=contract.id, entity="Reception",
                     entity_id=reception_id, file=file, details={"reserves": len(reception.reserves)})
    except WorkflowError:
        s.delete(s.get(Reception, reception_id))
        s.commit()
        raise
    return s.get(Reception, reception_id)


# ============================================================
# Deadlines: suspension / interruption / extension (DG)
# ============================================================
def add_suspension(s: Session, user: User, deadline_id: int, kind: SuspensionKind, reason: str,
                   document_ref: str, document_date: date, start_date: Optional[date] = None,
                   end_date: Optional[date] = None, extra_days: Optional[int] = None) -> Deadline:
    deadline = _get(s, Deadline, deadline_id)
    _require(s, user, {Role.ADMIN_DG}, "deadline.suspend", "Deadline")
    if deadline.status not in engine.LIVE or deadline.closed_on:
        _refuse(s, user, "deadline.suspend", WrongStatus("This deadline is closed or replaced."), entity="Deadline")
    if not reason.strip() or not document_ref.strip():
        _refuse(s, user, "deadline.suspend",
                WorkflowError("A reason and a dated document are required (spec section VI)."), entity="Deadline")
    if kind == SuspensionKind.EXTENSION and not (extra_days and extra_days > 0):
        _refuse(s, user, "deadline.suspend", WorkflowError("An extension needs a number of days."), entity="Deadline")
    if kind != SuspensionKind.EXTENSION and (start_date is None or (end_date and end_date < start_date)):
        _refuse(s, user, "deadline.suspend", WorkflowError("Give a start date (and an end date after it)."),
                entity="Deadline")
    suspension = Suspension(deadline_id=deadline.id, kind=kind, start_date=start_date or document_date,
                            end_date=end_date, extra_days=extra_days, reason=reason.strip(),
                            document_ref=document_ref.strip(), document_date=document_date, decided_by=user.id)
    s.add(suspension)
    s.flush()
    new = engine.recompute(s, deadline, f"{kind.value.lower()}: {document_ref.strip()}")
    _audit(s, user, "deadline.suspend", "Deadline", new.id,
           {"kind": kind.value, "document": document_ref.strip(), "due": new.due_date.isoformat()},
           {"deadline_id": deadline.id, "due": deadline.due_date.isoformat()})
    s.commit()
    return new


def end_suspension(s: Session, user: User, deadline_id: int, end_date: date) -> Deadline:
    deadline = _get(s, Deadline, deadline_id)
    _require(s, user, {Role.ADMIN_DG}, "deadline.resume", "Deadline")
    running = [x for x in engine.suspensions_of(s, deadline)
               if x.kind != SuspensionKind.EXTENSION and x.end_date is None]
    if not running or deadline.status not in engine.LIVE:
        _refuse(s, user, "deadline.resume", WrongStatus("No running suspension on this deadline."), entity="Deadline")
    for x in running:
        if end_date < x.start_date:
            _refuse(s, user, "deadline.resume", WorkflowError("The end is before the start."), entity="Deadline")
        x.end_date = end_date
        s.add(x)
    new = engine.recompute(s, deadline, f"suspension ended {engine.fmt(end_date)}")
    _audit(s, user, "deadline.resume", "Deadline", new.id, {"due": new.due_date.isoformat()})
    s.commit()
    return new


# ============================================================
# Super Admin: rules, penalties, legal texts
# ============================================================
def validate_rule(s: Session, user: User, rule_id: int, day_type: DayType) -> int:
    """The Super Admin confirms the rule AND how its days are counted. Returns how many deadlines were computed."""
    rule = _get(s, DeadlineRule, rule_id)
    _require(s, user, {Role.SUPER_ADMIN}, "rule.validate", "DeadlineRule")
    before = {"validation": rule.validation.value, "day_type": rule.day_type.value if rule.day_type else None}
    rule.day_type, rule.validation = day_type, ValidationStatus.VALIDATED
    rule.validated_by, rule.validated_at, rule.active = user.id, now(), True
    s.add(rule)
    s.flush()
    created = engine.backfill(s, rule)
    _audit(s, user, "rule.validate", "DeadlineRule", rule.id,
           {"validation": "VALIDATED", "day_type": day_type.value, "deadlines_computed": created}, before)
    s.commit()
    return created


def reject_rule(s: Session, user: User, rule_id: int, reason: str) -> DeadlineRule:
    rule = _get(s, DeadlineRule, rule_id)
    _require(s, user, {Role.SUPER_ADMIN}, "rule.reject", "DeadlineRule")
    if not reason.strip():
        _refuse(s, user, "rule.reject", WorkflowError("Say why the rule is rejected."), entity="DeadlineRule")
    rule.validation, rule.active = ValidationStatus.REJECTED, False
    rule.validated_by, rule.validated_at = user.id, now()
    rule.note = f"{rule.note} | rejected: {reason.strip()}".strip(" |")
    s.add(rule)
    _audit(s, user, "rule.reject", "DeadlineRule", rule.id, {"reason": reason.strip()})
    s.commit()
    return rule


def validate_penalty(s: Session, user: User, penalty_id: int, accept: bool, reason: str = "") -> Penalty:
    penalty = _get(s, Penalty, penalty_id)
    _require(s, user, {Role.SUPER_ADMIN}, "penalty.validate", "Penalty")
    if penalty.validation != ValidationStatus.PENDING:
        _refuse(s, user, "penalty.validate", WrongStatus("This penalty was already decided."), entity="Penalty")
    if not accept and not reason.strip():
        _refuse(s, user, "penalty.validate", WorkflowError("Say why the penalty is rejected."), entity="Penalty")
    penalty.validation = ValidationStatus.VALIDATED if accept else ValidationStatus.REJECTED
    penalty.validated_by, penalty.validated_at = user.id, now()
    s.add(penalty)
    _audit(s, user, "penalty.validate" if accept else "penalty.reject", "Penalty", penalty.id,
           {"amount": penalty.amount, "validation": penalty.validation.value, "reason": reason.strip()})
    s.commit()
    return penalty


def validate_legal_doc(s: Session, user: User, doc_id: int, accept: bool) -> LegalDoc:
    doc = _get(s, LegalDoc, doc_id)
    _require(s, user, {Role.SUPER_ADMIN}, "legaldoc.validate", "LegalDoc")
    if doc.validation != ValidationStatus.PENDING:
        _refuse(s, user, "legaldoc.validate", WrongStatus("This text was already decided."), entity="LegalDoc")
    doc.validation = ValidationStatus.VALIDATED if accept else ValidationStatus.REJECTED
    doc.validated_by, doc.validated_at = user.id, now()
    s.add(doc)
    _audit(s, user, "legaldoc.validate", "LegalDoc", doc.id, {"validation": doc.validation.value})
    s.commit()
    return doc
