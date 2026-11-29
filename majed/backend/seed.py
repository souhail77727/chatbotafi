"""Fill majed.db with demo data, so every page has something to show.

Run:  python seed.py           does nothing if accounts already exist
      python seed.py --reset   deletes majed.db (and uploads/) first, then fills it again
(stop the app before --reset)

What is real and what is invented:
- Tender 02/2026 (Kondar 02, Bouzguenda, amount) comes from AFI's sheet. Its dates here are INVENTED.
- Everything named "DEMO-..." is invented. Dates are relative to today, so the demo looks the same any day.
- The deadline rules come from the spec (section VI). LegalArticle texts are the spec's SUMMARIES,
  not the official text: load the JORT text before any real use.
- Legal rules stay PENDING with no counting mode: the Super Admin confirms them in the app (part of the demo).
  Only the two contractual rules (J120, execution time) are validated, so the pages are not empty.

Every demo account uses DEMO_PASSWORD. It is for the demo only: change it before any real use.
"""
import shutil
import sys
from datetime import date, timedelta

from sqlmodel import Session, select

import engine
import followup as fu
import workflow as wf
from auth import hash_password
from database import DB_FILE, create_db, engine as db
from models import (DayType, DeadlineCategory, DeadlineRule, DocCategory, Event, EventType, GuaranteeKind, Holiday,
                    LegalArticle, LegalDoc, MarketNature, Milestone, PaymentKind, Project, ProjectType,
                    ReceptionKind, Role, Tender, User, ValidationStatus, now)

DEMO_PASSWORD = "majed2026"

ACCOUNTS = [
    ("superadmin", "Super Admin", Role.SUPER_ADMIN),
    ("dg", "Admin Expert DG", Role.ADMIN_DG),
    ("agent1", "Agent AFI 1", Role.AGENT_AFI),
    ("agent2", "Agent AFI 2", Role.AGENT_AFI),
]

SPEC_SUMMARY = "Resume du cahier des charges AFI - charger le texte officiel (JORT)"
ARTICLES = {
    "72": "Avis de la commission de controle sur le rapport d'evaluation : delai maximum de 20 jours a compter "
          "de la reception d'un dossier complet avec les documents et eclaircissements requis.",
    "101": "Constatation et acceptation des decomptes provisoires de travaux : 8 jours maximum. Constatation des "
           "prestations de fournitures et services : 15 jours maximum a compter de la livraison.",
    "102": "Notification des motifs empechant l'acompte ou le paiement pour solde : 15 jours maximum a compter "
           "de la constatation.",
    "103": "Mandatement : 30 jours maximum a compter de la constatation des droits ou de la regularisation du "
           "dossier (45 jours dans le cas particulier prevu par le texte). Paiement par le comptable : 15 jours "
           "maximum a compter de la reception de l'ordre de paiement.",
    "104": "Reglement definitif : soumission a la commission de controle dans les 90 jours a compter de la "
           "reception definitive ; examen par la commission dans les 20 jours a compter de la reception de "
           "toutes les pieces.",
}

# (code, label, category, article, trigger, closing events, days, extra fields)
RULES = [
    ("OFFER_VALIDITY_120", "Validite des offres (J120)", DeadlineCategory.CONTRACTUAL,
     "cahier des charges de l'appel d'offres", EventType.OFFERS_OPENED, [EventType.CONTRACT_SIGNED], 120,
     {"day_type": DayType.CALENDAR, "note": "J120 of AFI's follow-up sheet"}),
    ("CONTRACT_EXECUTION", "Delai d'execution du marche", DeadlineCategory.CONTRACTUAL, "art. 83 + marche / CCAG",
     EventType.SERVICE_ORDER_START, [EventType.PROVISIONAL_RECEPTION], 0,
     {"day_type": DayType.CALENDAR, "days_from_contract": True, "penalty_applies": True,
      "note": "Duration of each contract, + signed amendments"}),
    ("ART72_CONTROL_OPINION", "Avis de la commission de controle", DeadlineCategory.LEGAL, "art. 72",
     EventType.EVALUATION_FILE_COMPLETE, [EventType.CONTROL_OPINION], 20, {}),
    ("ART101_WORKS_STATEMENT", "Constatation du decompte provisoire (travaux)", DeadlineCategory.LEGAL, "art. 101",
     EventType.STATEMENT_RECEIVED, [EventType.STATEMENT_ACCEPTED], 8, {"market_nature": MarketNature.WORKS}),
    ("ART101_SUPPLIES", "Constatation des prestations (fournitures)", DeadlineCategory.LEGAL, "art. 101",
     EventType.DELIVERY, [EventType.STATEMENT_ACCEPTED], 15,
     {"market_nature": MarketNature.SUPPLIES, "note": "Same 15 days for services: add a SERVICES copy if needed"}),
    ("ART102_NOTICE", "Notification des motifs empechant le paiement", DeadlineCategory.LEGAL, "art. 102",
     EventType.STATEMENT_ACCEPTED, [EventType.PAYMENT_BLOCKED, EventType.PAYMENT_ORDER_ISSUED], 15,
     {"note": "Closed by the notice, or by the payment order when nothing blocks the payment"}),
    ("ART103_ORDER", "Mandatement", DeadlineCategory.LEGAL, "art. 103",
     EventType.STATEMENT_ACCEPTED, [EventType.PAYMENT_ORDER_ISSUED], 30,
     {"note": "45 days in the special case of the text"}),
    ("ART103_PAYMENT", "Paiement par le comptable", DeadlineCategory.LEGAL, "art. 103",
     EventType.PAYMENT_ORDER_RECEIVED, [EventType.PAYMENT_MADE], 15, {}),
    ("ART104_SUBMISSION", "Soumission du reglement definitif", DeadlineCategory.LEGAL, "art. 104",
     EventType.FINAL_RECEPTION, [EventType.SETTLEMENT_SUBMITTED], 90, {}),
    ("ART104_REVIEW", "Examen du reglement definitif", DeadlineCategory.LEGAL, "art. 104",
     EventType.SETTLEMENT_FILE_COMPLETE, [EventType.SETTLEMENT_OPINION], 20, {}),
    ("INTERNAL_EVAL_REPORT_15", "Rapport d'evaluation (delai interne)", DeadlineCategory.INTERNAL,
     "procedure interne AFI a identifier", EventType.OFFERS_OPENED, [EventType.EVALUATION_REPORT_SENT], 15,
     {"note": "Spec: NOT a legal deadline. Use only after validation, with an internal reference"}),
]

FIXED_HOLIDAYS = [(1, 1, "Jour de l'an"), (3, 20, "Fete de l'independance"), (4, 9, "Journee des martyrs"),
                  (5, 1, "Fete du travail"), (7, 25, "Fete de la republique"), (8, 13, "Fete de la femme"),
                  (10, 15, "Fete de l'evacuation"), (12, 17, "Fete de la revolution")]


def seed() -> None:
    create_db()
    with Session(db) as s:
        if s.exec(select(User)).first():
            print("Accounts already exist: nothing to do (use --reset to start again).")
            return
        today = now().date()
        ago = lambda n: today - timedelta(days=n)     # noqa: E731

        users = {name: User(username=name, full_name=full, password_hash=hash_password(DEMO_PASSWORD), role=role)
                 for name, full, role in ACCOUNTS}
        s.add_all(users.values())
        s.commit()
        boss, dg, agent1 = users["superadmin"], users["dg"], users["agent1"]

        # ---------- legal texts and the deadline referential ----------
        decree = LegalDoc(title="Reglementation des marches publics", reference="Decret n° 2014-1039",
                          category=DocCategory.REGULATION, version="modifie par le decret n° 2018-416",
                          issuer="Presidence du Gouvernement", effective_date=date(2014, 3, 13),
                          validation=ValidationStatus.VALIDATED, validated_by=boss.id, validated_at=now(),
                          created_by=boss.id)
        note = LegalDoc(title="Delai du rapport d'evaluation (exemple de demo)", reference="Note interne AFI - DEMO",
                        category=DocCategory.INTERNAL, issuer="AFI", created_by=dg.id)
        s.add_all([decree, note])
        s.commit()
        s.add_all([LegalArticle(legal_doc_id=decree.id, number=n, title=SPEC_SUMMARY, text=text, position=int(n))
                   for n, text in ARTICLES.items()])
        for code, label, category, article, trigger, closing, days, extra in RULES:
            validated = "day_type" in extra
            s.add(DeadlineRule(code=code, label=label, category=category, article=article, trigger_event=trigger,
                               closing_events=closing, days=days, created_by=boss.id,
                               legal_doc_id=(note.id if category == DeadlineCategory.INTERNAL else
                                             decree.id if category == DeadlineCategory.LEGAL or "art." in article
                                             else None),
                               validation=ValidationStatus.VALIDATED if validated else ValidationStatus.PENDING,
                               validated_by=boss.id if validated else None, validated_at=now() if validated else None,
                               **extra))
        s.add_all([Holiday(day=date(year, m, d), label=label, source="Fixed holidays (demo): add the religious ones")
                   for year in (2026, 2027) for m, d, label in FIXED_HOLIDAYS])
        s.commit()

        # ---------- tenders, contracts, projects ----------
        kondar = Tender(ref="02/2026", object="أشغال تهيئة المنطقة الصناعية كندار 02 من ولاية سوسة",
                        market_nature=MarketNature.WORKS, awardee="Ste Bouzguenda Freres", amount_dt=14575354.538,
                        source="excel:as .xlsx", validation=ValidationStatus.VALIDATED, validated_by=dg.id)
        study = Tender(ref="DEMO-03/2026", object="Etude de faisabilite - extension de zone industrielle (demo)",
                       market_nature=MarketNature.STUDIES, source="demo")
        furniture = Tender(ref="DEMO-01/2026", object="Fourniture de mobilier de bureau (demo)",
                           market_nature=MarketNature.SUPPLIES, source="demo")
        s.add_all([kondar, study, furniture])
        s.commit()
        works = fu.create_contract(s, dg, "02/2026", "Ste Bouzguenda Freres", 14575354.538, tender_id=kondar.id,
                                   market_nature=MarketNature.WORKS, duration_days=360, ccag="CCAG travaux",
                                   penalty_rate=0.001, penalty_cap=0.05)
        late = fu.create_contract(s, dg, "DEMO-07/2025", "Ste Exemple Travaux", 2400000.0,
                                  market_nature=MarketNature.WORKS, duration_days=180, ccag="CCAG travaux",
                                  penalty_rate=0.001, penalty_cap=0.05)

        project = Project(type=ProjectType.ENTREPRENEUR, name="Amenagement ZI Kondar 02", company="Ste Bouzguenda Freres",
                          tender_id=kondar.id, contract_id=works.id, contract_ref="02/2026", created_by=dg.id)
        land = Project(type=ProjectType.INVESTISSEUR, name="Usine textile - lot 12", company="Ste Exemple Industrie",
                       land_ref="ZI Enfidha, lot 12", created_by=dg.id)
        s.add_all([project, land])
        s.commit()
        steps = [
            Milestone(project_id=project.id, name="Installation de chantier", position=1, deadline=ago(6)),
            Milestone(project_id=project.id, name="Terrassement", position=2, deadline=today + timedelta(days=3)),
            Milestone(project_id=project.id, name="Voirie et reseaux", position=3, deadline=today + timedelta(days=45)),
            Milestone(project_id=land.id, name="Depot du permis de batir", position=1, deadline=today + timedelta(days=10)),
            Milestone(project_id=land.id, name="Demarrage des travaux", position=2, deadline=today + timedelta(days=90)),
            Milestone(project_id=land.id, name="Entree en production", position=3, deadline=today + timedelta(days=365)),
        ]
        s.add_all(steps)
        s.commit()

        # ---------- dated facts: agent1 enters, dg validates (the real two-person flow) ----------
        def fact(event_type: EventType, days_ago: int, reference: str, **scope) -> None:
            event = fu.record_event(s, agent1, event_type, ago(days_ago), reference, **scope)
            fu.validate_event(s, dg, event.id, True)

        fact(EventType.OFFERS_OPENED, 191, "PV d'ouverture TUNEPS", tender_id=kondar.id)
        fact(EventType.OFFERS_OPENED, 178, "PV d'ouverture", tender_id=furniture.id)     # J120 passed, never signed
        fact(EventType.CONTRACT_SIGNED, 160, "Marche n° 02/2026 signe", contract_id=works.id)
        fact(EventType.SERVICE_ORDER_START, 150, "OS n° 1 de commencement", contract_id=works.id)
        fact(EventType.OFFERS_OPENED, 117, "PV d'ouverture", tender_id=study.id)         # J120 in 3 days
        fact(EventType.EVALUATION_FILE_COMPLETE, 13, "Bordereau n° 88 - dossier complet", tender_id=study.id)
        fact(EventType.CONTRACT_SIGNED, 280, "Marche DEMO-07/2025 signe", contract_id=late.id)
        fact(EventType.SERVICE_ORDER_START, 270, "OS n° 1 de commencement", contract_id=late.id)
        reception = fu.add_reception(s, agent1, late.id, ReceptionKind.PROVISIONAL, ago(74),
                                     "PV de reception provisoire n° 7",
                                     ["Signalisation horizontale incomplete", "Regards d'assainissement a reprendre"])
        event = s.exec(select(Event).where(Event.entity == "Reception", Event.entity_id == reception.id)).one()
        fu.validate_event(s, dg, event.id, True)                                         # 16 days late: penalty

        fu.add_guarantee(s, agent1, works.id, GuaranteeKind.FINAL, round(14575354.538 * 0.03, 3), issuer="Banque (demo)",
                         reference="CD-2026-118", issued_on=ago(165), expires_on=today + timedelta(days=575))
        fu.add_guarantee(s, agent1, late.id, GuaranteeKind.RETENTION, 240000.0, issuer="Banque (demo)",
                         reference="RG-2025-044", issued_on=ago(280))
        fu.add_amendment(s, dg, works.id, "Travaux supplementaires de voirie", 850000.0, 45, needs_prior_opinion=True)

        # left for the demo: dg validates these two
        fu.add_statement(s, agent1, works.id, PaymentKind.INSTALLMENT, 1250000.0, ago(5), "Decompte provisoire n° 1")
        fu.record_event(s, agent1, EventType.SERVICE_ORDER_STOP, ago(2), "OS d'arret n° 2", contract_id=works.id,
                        description="Intemperies (demo)")

        # one declaration waiting for the DG (validation workflow)
        wf.submit(s, agent1, steps[0].id,
                  "Installation de chantier terminee. PV d'installation signe par l'entreprise.")
        engine.refresh(s)
    print(f"majed.db ready. Accounts: {', '.join(a[0] for a in ACCOUNTS)}  |  password: {DEMO_PASSWORD}")


if __name__ == "__main__":
    if "--reset" in sys.argv:
        try:
            DB_FILE.unlink(missing_ok=True)
        except PermissionError:
            sys.exit("majed.db is in use: stop the app first (Ctrl+C in its terminal), then run this again.")
        shutil.rmtree(wf.UPLOADS, ignore_errors=True)
    try:
        seed()
    except RuntimeError as error:          # e.g. majed.db made with older models
        sys.exit(str(error))
