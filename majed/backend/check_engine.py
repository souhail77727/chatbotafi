"""Step 5 check: the deadline engine and the contract follow-up, scenario by scenario.

Run:  python check_engine.py
Uses its own test file (check_engine.db) and a temp folder for files.
"""
import shutil
import tempfile
from datetime import date, timedelta
from pathlib import Path

from sqlmodel import Session, SQLModel, create_engine, select

import engine as eng
import followup as fu
import workflow as wf
from models import (Alert, AlertLevel, AmendmentStatus, AuditLog, Contract, ContractStatus, DayType, Deadline,
                    DeadlineCategory, DeadlineRule, DeadlineStatus, DocCategory, EventType, LegalDoc, MarketNature,
                    Payment, PaymentKind, PaymentStatus, Penalty, ReceptionKind, Role, SuspensionKind, Tender, User,
                    ValidationStatus, now)

TEST_DB = Path(__file__).resolve().parent / "check_engine.db"
TEST_DB.unlink(missing_ok=True)
db = create_engine(f"sqlite:///{TEST_DB}")
SQLModel.metadata.create_all(db)
wf.UPLOADS = Path(tempfile.mkdtemp())
today = now().date()
ago = lambda n: today - timedelta(days=n)          # noqa: E731
passed = 0


def ok(label: str, condition: bool) -> None:
    global passed
    if not condition:
        raise SystemExit(f"FAIL: {label}")
    passed += 1
    print(f"  ok   {label}")


def refused(label: str, error_type: type, fn, *args, **kwargs) -> None:
    try:
        fn(*args, **kwargs)
    except error_type as error:
        ok(f"{label}\n         -> refused: {error}", True)
        return
    raise SystemExit(f"FAIL: {label} was accepted")


def live(s, rule) -> Deadline:
    """The current (not replaced) deadline of a rule."""
    return s.exec(select(Deadline).where(Deadline.rule_id == rule.id,
                                         Deadline.status != DeadlineStatus.REPLACED)).one()


print("\n1) Counting days")
fri = date(2026, 11, 27)
ok("calendar: 27/11 + 3 = 30/11", eng.add_days(fri, 3, DayType.CALENDAR, set()) == (date(2026, 11, 30), 0))
ok("working: Fri 27/11 + 3 = Wed 02/12 (Sat, Sun skipped)",
   eng.add_days(fri, 3, DayType.WORKING, set()) == (date(2026, 12, 2), 2))
ok("working with a holiday on Tue 01/12: = Thu 03/12",
   eng.add_days(fri, 3, DayType.WORKING, {date(2026, 12, 1)}) == (date(2026, 12, 3), 3))
ok("5 working days between Mon 30/11 and Mon 07/12",
   eng.counted_days(date(2026, 11, 30), date(2026, 12, 7), DayType.WORKING, set()) == 5)

with Session(db) as s:
    boss = User(username="superadmin", full_name="Super Admin", password_hash="x", role=Role.SUPER_ADMIN)
    dg = User(username="dg", full_name="Admin DG", password_hash="x", role=Role.ADMIN_DG)
    agent = User(username="agent1", full_name="Agent AFI 1", password_hash="x", role=Role.AGENT_AFI)
    decree = LegalDoc(title="Reglementation des marches publics", reference="Decret n° 2014-1039",
                      category=DocCategory.REGULATION, validation=ValidationStatus.VALIDATED)
    tender = Tender(ref="T-01", object="Travaux test", market_nature=MarketNature.WORKS)
    s.add_all([boss, dg, agent, decree, tender])
    s.commit()
    contract = fu.create_contract(s, dg, "C-01", "Ste Test", 2_400_000.0, tender_id=tender.id,
                                  market_nature=MarketNature.WORKS, duration_days=180,
                                  penalty_rate=0.001, penalty_cap=0.05)
    rule = lambda **kw: DeadlineRule(created_by=boss.id, **kw)    # noqa: E731
    j120 = rule(code="J120", label="Validite des offres", category=DeadlineCategory.CONTRACTUAL,
                article="cahier des charges", trigger_event=EventType.OFFERS_OPENED,
                closing_events=[EventType.CONTRACT_SIGNED], days=120, day_type=DayType.CALENDAR,
                validation=ValidationStatus.VALIDATED)
    execution = rule(code="EXEC", label="Delai d'execution", category=DeadlineCategory.CONTRACTUAL, article="marche",
                     trigger_event=EventType.SERVICE_ORDER_START, closing_events=[EventType.PROVISIONAL_RECEPTION],
                     days=0, days_from_contract=True, penalty_applies=True, day_type=DayType.CALENDAR,
                     validation=ValidationStatus.VALIDATED)
    art101 = rule(code="ART101", label="Constatation du decompte", category=DeadlineCategory.LEGAL,
                  legal_doc_id=decree.id, article="art. 101", trigger_event=EventType.STATEMENT_RECEIVED,
                  closing_events=[EventType.STATEMENT_ACCEPTED], days=8, market_nature=MarketNature.WORKS)
    art103 = rule(code="ART103", label="Mandatement", category=DeadlineCategory.LEGAL, legal_doc_id=decree.id,
                  article="art. 103", trigger_event=EventType.STATEMENT_ACCEPTED,
                  closing_events=[EventType.PAYMENT_ORDER_ISSUED], days=30)
    s.add_all([j120, execution, art101, art103])
    s.commit()

    # ------------------------------------------------------------
    print("\n2) Two-person rule for dates")
    opened = fu.record_event(s, agent, EventType.OFFERS_OPENED, ago(300), "PV d'ouverture", tender_id=tender.id)
    ok("agent1 enters 'offers opened' -> PENDING, no deadline yet",
       opened.validation == ValidationStatus.PENDING and not s.exec(select(Deadline)).all())
    refused("agent1 validates it", wf.NotAllowed, fu.validate_event, s, agent, opened.id, True)
    refused("a date in the future", wf.WorkflowError, fu.record_event, s, agent, EventType.TENDER_PUBLISHED,
            today + timedelta(days=1), "x", tender_id=tender.id)
    refused("no proof reference", wf.WorkflowError, fu.record_event, s, agent, EventType.TENDER_PUBLISHED,
            ago(310), "  ", tender_id=tender.id)
    refused("the same fact twice", wf.WorkflowError, fu.record_event, s, agent, EventType.OFFERS_OPENED,
            ago(300), "PV bis", tender_id=tender.id)
    own = fu.record_event(s, dg, EventType.TENDER_PUBLISHED, ago(330), "Avis TUNEPS", tender_id=tender.id)
    refused("DG validates a date he entered himself", wf.NotAllowed, fu.validate_event, s, dg, own.id, True)

    messages = fu.validate_event(s, dg, opened.id, True)
    d = live(s, j120)
    ok(f"DG validates -> {messages[0]}", d.due_date == ago(180))
    ok(f"calculation written out: {d.calculation}", "+ 120 calendar days" in d.calculation)

    # ------------------------------------------------------------
    print("\n3) Closing a deadline, contract status")
    signed = fu.record_event(s, agent, EventType.CONTRACT_SIGNED, ago(210), "Marche signe", contract_id=contract.id)
    messages = fu.validate_event(s, dg, signed.id, True)
    ok(f"contract signed before J120 -> {messages[0]}", live(s, j120).status == DeadlineStatus.MET)
    ok("contract status -> SIGNED", s.get(Contract, contract.id).status == ContractStatus.SIGNED)

    # ------------------------------------------------------------
    print("\n4) Execution deadline: days from the contract, stop and resume orders")
    start = fu.record_event(s, agent, EventType.SERVICE_ORDER_START, ago(200), "OS n° 1", contract_id=contract.id)
    fu.validate_event(s, dg, start.id, True)
    d = live(s, execution)
    ok(f"OS start + 180 days = {eng.fmt(d.due_date)}, already passed -> MISSED",
       d.due_date == ago(20) and d.status == DeadlineStatus.MISSED)
    eng.refresh(s)
    ok("refresh -> T+5 alert (20 days late)", s.exec(select(Alert).where(Alert.deadline_id == d.id)).one().level
       == AlertLevel.T_PLUS_5)
    stop = fu.record_event(s, agent, EventType.SERVICE_ORDER_STOP, ago(150), "OS d'arret n° 2", contract_id=contract.id)
    fu.validate_event(s, dg, stop.id, True)
    ok("stop order -> deadline SUSPENDED, old row REPLACED, its alert resolved",
       live(s, execution).status == DeadlineStatus.SUSPENDED and s.get(Deadline, d.id).status == DeadlineStatus.REPLACED
       and s.exec(select(Alert).where(Alert.deadline_id == d.id)).one().resolved)
    resume = fu.record_event(s, agent, EventType.SERVICE_ORDER_RESUME, ago(120), "OS de reprise n° 3",
                             contract_id=contract.id)
    messages = fu.validate_event(s, dg, resume.id, True)
    d = live(s, execution)
    ok(f"resume order -> {messages[0]}", d.due_date == today + timedelta(days=10) and d.status == DeadlineStatus.OPEN)
    ok(f"calculation: {d.calculation}", "30 days suspended" in d.calculation)
    ok("history kept: 3 versions", len(eng.chain(s, d)) == 3)

    # ------------------------------------------------------------
    print("\n5) Amendment: prior opinion first (BF13), then the deadline moves")
    amendment = fu.add_amendment(s, dg, contract.id, "Travaux supplementaires", 400_000.0, 15, True)
    ok("amendment n° 1 -> WAITING_OPINION", amendment.status == AmendmentStatus.WAITING_OPINION)
    refused("sign it before the opinion", wf.WrongStatus, fu.record_event, s, agent, EventType.AMENDMENT_SIGNED,
            ago(5), "Avenant n° 1", contract_id=contract.id, entity="Amendment", entity_id=amendment.id)
    fu.record_opinion(s, dg, amendment.id, True, "Avis favorable CSM n° 45", ago(8))
    sign = fu.record_event(s, agent, EventType.AMENDMENT_SIGNED, ago(5), "Avenant n° 1", contract_id=contract.id,
                           entity="Amendment", entity_id=amendment.id)
    messages = fu.validate_event(s, dg, sign.id, True)
    d = live(s, execution)
    ok(f"signed -> {messages[0]}", d.due_date == today + timedelta(days=25))
    ok(f"calculation: {d.calculation}", "15 (amendment n° 1)" in d.calculation)
    ok("contract amount now 2,800,000 DT", eng.current_amount(s, s.get(Contract, contract.id)) == 2_800_000.0)

    # ------------------------------------------------------------
    print("\n6) Late reception -> penalty proposed, capped, validated by a human (BF14)")
    late = fu.create_contract(s, dg, "C-02", "Ste Retard", 1_000_000.0, market_nature=MarketNature.WORKS,
                              duration_days=60, penalty_rate=0.002, penalty_cap=0.05)
    fu.validate_event(s, dg, fu.record_event(s, agent, EventType.SERVICE_ORDER_START, ago(100), "OS n° 1",
                                             contract_id=late.id).id, True)
    reception = fu.add_reception(s, agent, late.id, ReceptionKind.PROVISIONAL, ago(10), "PV n° 7",
                                 ["Peinture a reprendre", ""])
    event = s.exec(select(AuditLog).where(AuditLog.action == "event.record")).all()[-1]
    messages = fu.validate_event(s, dg, event.entity_id, True)
    penalty = s.exec(select(Penalty)).one()
    ok(f"reception 30 days late -> {messages[0]}", penalty.amount == 50_000.0 and penalty.days_late == 30)
    ok(f"formula: {penalty.formula}", "capped" in penalty.formula)
    ok("reception kept its reserve (empty line dropped)", reception.reserves == ["Peinture a reprendre"])
    refused("DG validates the penalty", wf.NotAllowed, fu.validate_penalty, s, dg, penalty.id, True)
    ok("Super Admin validates it", fu.validate_penalty(s, boss, penalty.id, True).validation == ValidationStatus.VALIDATED)

    # ------------------------------------------------------------
    print("\n7) A legal rule waits for the Super Admin, then is computed")
    payment = fu.add_statement(s, agent, contract.id, PaymentKind.INSTALLMENT, 500_000.0, ago(3), "Decompte n° 1")
    event = s.exec(select(AuditLog).where(AuditLog.action == "event.record")).all()[-1]
    messages = fu.validate_event(s, dg, event.entity_id, True)
    ok(f"statement validated -> {messages[0]}", "waits for the Super Admin" in messages[0])
    refused("DG validates the rule", wf.NotAllowed, fu.validate_rule, s, dg, art101.id, DayType.CALENDAR)
    created = fu.validate_rule(s, boss, art101.id, DayType.CALENDAR)
    d = live(s, art101)
    ok(f"Super Admin confirms CALENDAR -> {created} deadline computed, due {eng.fmt(d.due_date)}",
       created == 1 and d.due_date == today + timedelta(days=5))
    eng.refresh(s)
    ok("refresh -> T-5 alert", s.exec(select(Alert).where(Alert.deadline_id == d.id)).one().level == AlertLevel.T_MINUS_5)
    fu.validate_rule(s, boss, art103.id, DayType.WORKING)
    accepted = fu.record_event(s, agent, EventType.STATEMENT_ACCEPTED, ago(1), "PV de constatation",
                               contract_id=contract.id, entity="Payment", entity_id=payment.id)
    messages = fu.validate_event(s, dg, accepted.id, True)
    ok(f"statement accepted -> {' | '.join(messages)}",
       live(s, art101).status == DeadlineStatus.MET and s.get(Payment, payment.id).status == PaymentStatus.ACCEPTED)
    d = live(s, art103)
    ok(f"art. 103 in WORKING days: {d.calculation}", "working days" in d.calculation and d.due_date.weekday() < 5)

    # ------------------------------------------------------------
    print("\n8) Extension by the DG, always with a document")
    refused("extension without a document", wf.WorkflowError, fu.add_suspension, s, dg, d.id,
            SuspensionKind.EXTENSION, "Retard du visa", "", today, extra_days=10)
    new = fu.add_suspension(s, dg, d.id, SuspensionKind.EXTENSION, "Retard du visa", "Note DG n° 12", today,
                            extra_days=10)
    ok(f"+10 working days: {eng.fmt(d.due_date)} -> {eng.fmt(new.due_date)}",
       new.due_date == eng.add_days(d.due_date, 10, DayType.WORKING, set())[0] and new.replaces_id == d.id)

    # ------------------------------------------------------------
    print("\n9) Audit")
    logs = s.exec(select(AuditLog)).all()
    ok(f"{len([x for x in logs if x.action.startswith('engine.')])} rows written by the engine (user = system)",
       all(x.user_id is None for x in logs if x.action.startswith("engine.")))
    ok(f"{len([x for x in logs if x.action.startswith('refused.')])} refused attempts logged",
       len([x for x in logs if x.action.startswith("refused.")]) == 9)

shutil.rmtree(wf.UPLOADS, ignore_errors=True)
print(f"\nStep 5 OK ({passed} checks passed)")
