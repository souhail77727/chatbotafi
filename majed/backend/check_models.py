"""Step 1 check: create the database, insert one object of each kind (27 tables), read them back.

Run:  python check_models.py
It uses a separate test file (check.db), so your real majed.db stays empty.
"""
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlmodel import Session, SQLModel, create_engine, select

from models import (TUNIS, AIAnalysis, Alert, AlertLevel, Amendment, AmendmentStatus, AuditLog, ChatMessage,
                    Contract, ContractStatus, DayType, Deadline, DeadlineCategory, DeadlineRule, DeadlineStatus,
                    Declaration, DeclarationStatus, Decision, DecisionType, DocCategory, Event, EventType,
                    Guarantee, GuaranteeKind, Holiday, LegalArticle, LegalDoc, MarketNature, Milestone,
                    Payment, PaymentKind, Penalty, Project, ProjectType, Reception, ReceptionKind, Report,
                    Role, Suspension, SuspensionKind, Task, Tender, User, ValidationStatus, Verdict, now)

TEST_DB = Path(__file__).resolve().parent / "check.db"
TEST_DB.unlink(missing_ok=True)
engine = create_engine(f"sqlite:///{TEST_DB}")
SQLModel.metadata.create_all(engine)
print("tables:", ", ".join(sorted(SQLModel.metadata.tables)))

with Session(engine) as s:
    # the 3 humans: ONE class, 3 roles
    boss = User(username="superadmin", full_name="Super Admin", password_hash="x", role=Role.SUPER_ADMIN)
    dg = User(username="dg", full_name="Admin Expert DG", password_hash="x", role=Role.ADMIN_DG)
    agent = User(username="agent1", full_name="Agent AFI", password_hash="x", role=Role.AGENT_AFI)
    s.add_all([boss, dg, agent])
    s.commit()

    # a tender from the Excel sheet, and its project
    tender = Tender(ref="02/2026", object="أشغال تهيئة المنطقة الصناعية كندار 02 من ولاية سوسة",
                    awardee="Ste Bouzguenda Frères", amount_dt=14575354.538,
                    validity_deadline=datetime(2026, 9, 19, 9, 30, tzinfo=TUNIS), source="excel:as .xlsx:row 9")
    s.add(tender)
    s.commit()
    project = Project(type=ProjectType.ENTREPRENEUR, name="Aménagement ZI Kondar 02",
                      company="Ste Bouzguenda Frères", tender_id=tender.id, created_by=dg.id)
    s.add(project)
    s.commit()
    step = Milestone(project_id=project.id, name="Terrassement", deadline=date.today() + timedelta(days=4))
    s.add(step)
    s.commit()

    # the workflow: declaration -> task -> AI analysis -> human report -> human decision
    decl = Declaration(project_id=project.id, milestone_id=step.id, text="Terrassement terminé.",
                       submitted_by=agent.id)
    s.add(decl)
    s.commit()
    task = Task(declaration_id=decl.id, assigned_to=agent.id, assigned_by=dg.id)
    ai = AIAnalysis(declaration_id=decl.id, findings=["PV de réception absent"],
                    missing_items=["PV de réception"], sources=[{"title": "CCAG travaux", "ref": "art. ?"}],
                    confidence=0.7, recommendation="Demander le PV avant validation.", model="test")
    s.add_all([task, ai])
    s.commit()
    s.add(Report(declaration_id=decl.id, task_id=task.id, author_id=agent.id, verdict=Verdict.INCOMPLETE))
    s.add(Decision(declaration_id=decl.id, decided_by=boss.id, decision=DecisionType.NEEDS_MORE_INFORMATION,
                   reason="PV manquant"))
    decl.status = DeclarationStatus.NEEDS_MORE_INFORMATION
    s.add(AuditLog(user_id=boss.id, action="declaration.decide", entity="Declaration", entity_id=decl.id,
                   before={"status": "PENDING_SUPER_ADMIN_APPROVAL"}, after={"status": decl.status.value}))
    s.add(Alert(milestone_id=step.id, level=AlertLevel.T_MINUS_5, deadline=step.deadline, days_late=-4))
    s.add(LegalDoc(title="Réglementation des marchés publics", reference="Décret n° 2014-1039",
                   category=DocCategory.REGULATION, effective_date=date(2014, 3, 13),
                   validation=ValidationStatus.PENDING))
    s.commit()

    # read back
    for model in (User, Tender, Project, Milestone, Declaration, Task, AIAnalysis, Report,
                  Decision, Alert, LegalDoc, AuditLog):
        print(f"{model.__name__:12} {len(s.exec(select(model)).all())} row(s)")
    d = s.get(Declaration, decl.id)
    print("declaration status:", d.status.value)
    print("AI findings:", s.exec(select(AIAnalysis)).first().findings)
    print("J120 read back:", s.get(Tender, tender.id).validity_deadline)

    # the alert cannot be created twice
    s.add(Alert(milestone_id=step.id, level=AlertLevel.T_MINUS_5, deadline=step.deadline, days_late=-4))
    try:
        s.commit()
        print("ERROR: duplicate alert was accepted")
    except Exception:
        s.rollback()
        print("duplicate alert refused: OK")

# ============================================================
# The new tables: contract follow-up, deadline engine, chat
# ============================================================
print("\n--- contract follow-up, deadline engine, chat ---")
with Session(engine) as s:
    boss = s.exec(select(User).where(User.role == Role.SUPER_ADMIN)).one()
    dg = s.exec(select(User).where(User.role == Role.ADMIN_DG)).one()
    agent = s.exec(select(User).where(User.role == Role.AGENT_AFI)).one()
    tender = s.exec(select(Tender)).one()
    project = s.exec(select(Project)).one()
    decree = s.exec(select(LegalDoc)).one()

    # the legal text, article by article (BF02: cite text + article + version)
    s.add_all([LegalArticle(legal_doc_id=decree.id, number="72", position=72,
                            text="... dans un delai maximum de 20 jours a compter de la reception du dossier complet ..."),
               LegalArticle(legal_doc_id=decree.id, number="104", position=104,
                            text="... dans un delai maximum de 90 jours a compter de la reception definitive ...")])
    s.commit()

    # the contract and its follow-up
    contract = Contract(tender_id=tender.id, ref="02/2026", contractor=tender.awardee, market_nature=MarketNature.WORKS,
                        amount_ttc=tender.amount_dt, duration_days=360, ccag="CCAG travaux", penalty_rate=0.001,
                        penalty_cap=0.05, status=ContractStatus.IN_PROGRESS, created_by=dg.id)
    s.add(contract)
    s.commit()
    project.contract_id = contract.id
    payment = Payment(contract_id=contract.id, number=1, kind=PaymentKind.INSTALLMENT, amount_ttc=1250000.0)
    reception = Reception(contract_id=contract.id, kind=ReceptionKind.PROVISIONAL, pv_ref="PV n° 7",
                          reserves=["Signalisation horizontale incomplete"])
    s.add_all([project, payment, reception,
               Guarantee(contract_id=contract.id, kind=GuaranteeKind.FINAL, amount=round(contract.amount_ttc * 0.03, 3),
                         issuer="Banque X", issued_on=date(2026, 10, 1)),
               Amendment(contract_id=contract.id, number=1, object="Travaux supplementaires de voirie",
                         amount_change=850000.0, days_change=45, needs_prior_opinion=True,
                         status=AmendmentStatus.WAITING_OPINION)])
    s.commit()

    # two rules of the referential
    j120 = DeadlineRule(code="OFFER_VALIDITY_120", label="Validite des offres", category=DeadlineCategory.CONTRACTUAL,
                        article="cahier des charges", trigger_event=EventType.OFFERS_OPENED,
                        closing_events=[EventType.CONTRACT_SIGNED], days=120, day_type=DayType.CALENDAR,
                        validation=ValidationStatus.VALIDATED, validated_by=boss.id, validated_at=now())
    art72 = DeadlineRule(code="ART72_CONTROL_OPINION", label="Avis de la commission de controle",
                         category=DeadlineCategory.LEGAL, legal_doc_id=decree.id, article="art. 72",
                         trigger_event=EventType.EVALUATION_FILE_COMPLETE, closing_events=[EventType.CONTROL_OPINION],
                         days=20)   # day_type not set: calendar or working days not confirmed yet
    s.add_all([j120, art72])
    s.commit()

    # facts, each with its proof and who entered it
    opened = Event(type=EventType.OFFERS_OPENED, event_date=date(2026, 5, 22), tender_id=tender.id,
                   reference="PV d'ouverture", entered_by=agent.id,
                   validation=ValidationStatus.VALIDATED, validated_by=dg.id, validated_at=now())
    s.add_all([opened,
               Event(type=EventType.STATEMENT_RECEIVED, event_date=date(2026, 11, 20), contract_id=contract.id,
                     entity="Payment", entity_id=payment.id, reference="Decompte n° 1", entered_by=agent.id),
               Event(type=EventType.PROVISIONAL_RECEPTION, event_date=date(2026, 11, 25), contract_id=contract.id,
                     entity="Reception", entity_id=reception.id, reference="PV n° 7", entered_by=agent.id,
                     details={"reserves": 1})])
    s.commit()

    # what the engine will produce in step 5 (written by hand here, to test the tables)
    start = opened.event_date
    due = start + timedelta(days=j120.days)
    first = Deadline(rule_id=j120.id, trigger_event_id=opened.id, tender_id=tender.id, start_date=start, due_date=due,
                     calculation=f"{start:%d/%m/%Y} + 120 calendar days = {due:%d/%m/%Y} (offer validity, tender documents)",
                     details={"days": 120, "day_type": "CALENDAR"}, responsible_id=dg.id)
    s.add(first)
    s.commit()
    new_due = due + timedelta(days=30)
    second = Deadline(rule_id=j120.id, trigger_event_id=opened.id, tender_id=tender.id, start_date=start,
                      due_date=new_due, replaces_id=first.id, responsible_id=dg.id, status=DeadlineStatus.MISSED,
                      calculation=f"{start:%d/%m/%Y} + 120 days + 30 days extension (lettre n° 1234) = {new_due:%d/%m/%Y}",
                      details={"days": 120, "extension_days": 30, "day_type": "CALENDAR"})
    first.status = DeadlineStatus.REPLACED
    s.add_all([first, second,
               Suspension(deadline_id=first.id, kind=SuspensionKind.EXTENSION, start_date=due, extra_days=30,
                          reason="Les soumissionnaires ont prolonge la validite de leurs offres",
                          document_ref="Lettre AFI n° 1234", document_date=date(2026, 9, 10), decided_by=dg.id),
               Holiday(day=date(2027, 1, 1), label="Jour de l'an")])
    s.commit()
    s.add(Alert(deadline_id=second.id, level=AlertLevel.T_PLUS_5, deadline=second.due_date,
                days_late=(now().date() - second.due_date).days, responsible_id=dg.id))

    # a penalty: computed by code, formula stored, waits for a human
    days_late = 12
    raw = contract.amount_ttc * contract.penalty_rate * days_late
    cap = contract.amount_ttc * contract.penalty_cap
    s.add(Penalty(contract_id=contract.id, days_late=days_late, base_amount=contract.amount_ttc,
                  rate=contract.penalty_rate, cap=contract.penalty_cap, amount=round(min(raw, cap), 3),
                  formula=f"{contract.amount_ttc:,.3f} x {contract.penalty_rate} x {days_late} days = {raw:,.3f} DT "
                          f"(cap {contract.penalty_cap:.0%} = {cap:,.3f} DT)"))
    s.add(ChatMessage(user_id=agent.id, conversation="test-1", language="tn",
                      question="9addech 3andha wa9t commission de controle bech tjaweb?",
                      answer="20 jours a partir de la reception d'un dossier complet (art. 72) [1].",
                      sources=[{"doc": decree.reference, "article": "72", "version": decree.version}]))
    s.commit()

    # read back
    for model in (Contract, Guarantee, Amendment, Payment, Reception, Penalty, DeadlineRule, Event,
                  Deadline, Suspension, Holiday, LegalArticle, ChatMessage, Alert):
        print(f"{model.__name__:12} {len(s.exec(select(model)).all())} row(s)")
    latest = s.exec(select(Deadline).where(Deadline.replaces_id.is_not(None))).one()
    print("deadline:", latest.calculation, "->", latest.status.value)
    print("it replaces:", s.get(Deadline, latest.replaces_id).status.value)
    print("art. 72 day type:", s.get(DeadlineRule, art72.id).day_type, "(not confirmed: engine must refuse)")
    print("penalty:", s.exec(select(Penalty)).one().formula)
    print("project -> contract:", s.get(Project, project.id).contract_id == contract.id)

    # the deadline alert and the article number cannot be duplicated either
    for duplicate in (Alert(deadline_id=second.id, level=AlertLevel.T_PLUS_5, deadline=second.due_date),
                      LegalArticle(legal_doc_id=decree.id, number="72", text="again")):
        s.add(duplicate)
        try:
            s.commit()
            raise SystemExit(f"ERROR: duplicate {type(duplicate).__name__} was accepted")
        except SystemExit:
            raise
        except Exception:
            s.rollback()
            print(f"duplicate {type(duplicate).__name__} refused: OK")

print(f"\nStep 1 OK ({len(SQLModel.metadata.tables)} tables)")
