"""MAJED - step 5 pages: deadlines, events, contracts, rules, penalties, legal texts.

Like app.py, these pages only SHOW data and CALL followup.py / engine.py, where every rule is checked.
"""
import streamlit as st
from sqlmodel import Session, col, select

import engine
import followup as fu
from models import (Alert, AlertLevel, Amendment, AmendmentStatus, Contract, DayType, Deadline, DeadlineCategory,
                    DeadlineRule, DeadlineStatus, Event, EventType, Guarantee, GuaranteeKind, LegalArticle, LegalDoc,
                    MarketNature, Milestone, Payment, PaymentKind, Penalty, Project, Reception, ReceptionKind, Role,
                    Suspension, SuspensionKind, Tender, User, ValidationStatus, now)
from ui import (FILE_TYPES, act, as_file, day, days_text, download, event_label, fmt, money, name_of, scope_text,
                table)

TENDER_EVENTS = [EventType.TENDER_PUBLISHED, EventType.OFFERS_OPENED, EventType.MISSING_DOCS_REQUESTED,
                 EventType.EVALUATION_REPORT_SENT, EventType.EVALUATION_FILE_COMPLETE, EventType.CONTROL_OPINION,
                 EventType.BOARD_APPROVAL, EventType.AWARD_PUBLISHED]
PAYMENT_EVENTS = [EventType.STATEMENT_ACCEPTED, EventType.PAYMENT_BLOCKED, EventType.PAYMENT_ORDER_ISSUED,
                  EventType.PAYMENT_ORDER_RECEIVED, EventType.PAYMENT_MADE]
ENTERED_ELSEWHERE = {EventType.STATEMENT_RECEIVED, EventType.PROVISIONAL_RECEPTION, EventType.FINAL_RECEPTION}
LEVEL_ORDER = {AlertLevel.T_PLUS_5: 0, AlertLevel.T: 1, AlertLevel.T_MINUS_5: 2}
CATEGORY_COLOR = {DeadlineCategory.LEGAL: "red", DeadlineCategory.CONTRACTUAL: "blue",
                  DeadlineCategory.INTERNAL: "violet", DeadlineCategory.INDICATIVE: "gray"}


# ============================================================
# Shared bits
# ============================================================
def deadline_row(s: Session, d: Deadline) -> dict:
    rule = s.get(DeadlineRule, d.rule_id)
    trigger = s.get(Event, d.trigger_event_id)
    if d.closed_on:
        timing = f"closed {day(d.closed_on)}" + (f", {(d.closed_on - d.due_date).days} days late"
                                                if d.closed_on > d.due_date else "")
    elif d.status == DeadlineStatus.SUSPENDED:
        timing = "suspended"
    elif d.status == DeadlineStatus.REPLACED:
        timing = "replaced"
    else:
        timing = days_text(d.due_date)
    return {"#": d.id, "deadline": rule.label, "type": rule.category.value, "basis": engine.basis(s, rule),
            "about": scope_text(s, d.tender_id if not d.contract_id else None, d.contract_id, trigger.entity,
                                trigger.entity_id),
            "start": day(d.start_date), "due": day(d.due_date), "time": timing, "status": d.status.value}


def waiting_rules(s: Session) -> list[str]:
    """Validated events whose rule is not confirmed yet: what the Super Admin must look at."""
    lines = []
    for rule in s.exec(select(DeadlineRule).where(col(DeadlineRule.active).is_(True))).all():
        if rule.validation == ValidationStatus.VALIDATED and rule.day_type:
            continue
        events = [e for e in s.exec(select(Event).where(Event.type == rule.trigger_event,
                                                        Event.validation == ValidationStatus.VALIDATED)).all()
                  if engine.nature_ok(s, rule, e)]
        if events:
            lines.append(f"**{rule.label}** ({engine.basis(s, rule)}): {len(events)} event(s) waiting. "
                         f"The Super Admin must confirm the rule and how its days are counted.")
    return lines


def alert_rows(s: Session) -> list[dict]:
    rows = []
    alerts = s.exec(select(Alert).where(col(Alert.resolved).is_(False))).all()
    for a in sorted(alerts, key=lambda a: (LEVEL_ORDER[a.level], a.deadline)):
        if a.deadline_id:
            d = s.get(Deadline, a.deadline_id)
            rule = s.get(DeadlineRule, d.rule_id)
            trigger = s.get(Event, d.trigger_event_id)
            about = f"{rule.label} · " + scope_text(s, d.tender_id if not d.contract_id else None, d.contract_id,
                                                     trigger.entity, trigger.entity_id)
            basis = engine.basis(s, rule)
        else:
            m = s.get(Milestone, a.milestone_id)
            about = f"{s.get(Project, m.project_id).name} -> {m.name}"
            basis = "project milestone"
        rows.append({"level": a.level.value.replace("_MINUS_", "-").replace("_PLUS_", "+"), "about": about,
                     "due": day(a.deadline), "time": days_text(a.deadline), "basis": basis,
                     "responsible": name_of(s, a.responsible_id)})
    return rows


# ============================================================
# Deadlines (DG, Super Admin)
# ============================================================
def deadlines_page(s: Session, user: User) -> None:
    alerts = alert_rows(s)
    st.subheader(f"Alerts ({len(alerts)})")
    table(alerts)
    for line in waiting_rules(s):
        st.warning(line)

    st.subheader("Deadlines")
    show = st.radio("Show", ["Running", "Closed", "All versions"], horizontal=True, key="deadline_filter",
                    label_visibility="collapsed")
    query = select(Deadline).order_by(col(Deadline.due_date))
    if show == "Running":
        query = query.where(col(Deadline.status).in_(engine.LIVE), col(Deadline.closed_on).is_(None))
    elif show == "Closed":
        query = query.where(col(Deadline.closed_on).is_not(None))
    deadlines = s.exec(query).all()
    table([deadline_row(s, d) for d in deadlines])
    if not deadlines:
        return

    chosen = st.selectbox("Open a deadline", [d.id for d in deadlines],
                          format_func=lambda i: f"#{i} - {deadline_row(s, s.get(Deadline, i))['deadline']}")
    deadline_card(s, user, s.get(Deadline, chosen))


def deadline_card(s: Session, user: User, d: Deadline) -> None:
    rule = s.get(DeadlineRule, d.rule_id)
    trigger = s.get(Event, d.trigger_event_id)
    with st.container(border=True):
        st.markdown(f"**#{d.id} · {rule.label}** · :{CATEGORY_COLOR[rule.category]}-badge[{rule.category.value}] "
                    f"· {engine.basis(s, rule)}")
        st.caption(f"Started by: {event_label(trigger.type)} on {day(trigger.event_date)} ({trigger.reference}) · "
                   f"responsible: {name_of(s, d.responsible_id)}")
        st.markdown("**How the date was computed**")
        st.code(d.calculation, language=None, wrap_lines=True)
        if d.closing_event_id:
            closing = s.get(Event, d.closing_event_id)
            st.caption(f"Closed by: {event_label(closing.type)} on {day(closing.event_date)} ({closing.reference})")
        if rule.note:
            st.caption(f"Note: {rule.note}")

        versions = engine.chain(s, d)
        if len(versions) > 1:
            st.markdown("**Earlier versions** (nothing is overwritten)")
            table([{"#": v.id, "due": day(v.due_date), "status": v.status.value, "why": (v.details or {}).get("why", "first calculation")}
                   for v in versions])
        suspensions = engine.suspensions_of(s, d)
        if suspensions:
            st.markdown("**Suspensions and extensions**")
            table([{"kind": x.kind.value, "from": day(x.start_date), "to": day(x.end_date), "extra days": str(x.extra_days) if x.extra_days else "",
                    "document": f"{x.document_ref} ({day(x.document_date)})", "reason": x.reason} for x in suspensions])

        running = d.status in engine.LIVE and not d.closed_on
        if user.role == Role.ADMIN_DG and running:
            suspension_forms(s, user, d, suspensions)


def suspension_forms(s: Session, user: User, d: Deadline, suspensions: list[Suspension]) -> None:
    open_ones = [x for x in suspensions if x.kind != SuspensionKind.EXTENSION and x.end_date is None]
    if open_ones:
        with st.form(f"resume_{d.id}"):
            st.markdown("**End the running suspension**")
            end = st.date_input("Resumed on", now().date(), format="DD/MM/YYYY")
            if st.form_submit_button("End the suspension", type="primary"):
                act(lambda: fu.end_suspension(s, user, d.id, end), "Suspension ended, deadline recomputed.")
        return
    with st.form(f"suspend_{d.id}", clear_on_submit=True):
        st.markdown("**Suspend, interrupt or extend** (always with a dated document)")
        left, right = st.columns(2)
        kind = left.selectbox("Kind", list(SuspensionKind), format_func=lambda k: k.value.capitalize())
        extra = right.number_input("Extra days (extension only)", min_value=0, step=1)
        left, middle, right = st.columns(3)
        start = left.date_input("From (suspension / interruption)", now().date(), format="DD/MM/YYYY")
        doc_ref = middle.text_input("Document (OS n°, letter n°)")
        doc_date = right.date_input("Document date", now().date(), format="DD/MM/YYYY")
        reason = st.text_input("Reason")
        if st.form_submit_button("Apply and recompute", type="primary"):
            act(lambda: fu.add_suspension(s, user, d.id, kind, reason, doc_ref, doc_date, start_date=start,
                                          extra_days=int(extra) or None),
                "Deadline recomputed: the old version is kept in the history.")


# ============================================================
# Events: record (Agent, DG) and validate (DG)
# ============================================================
def record_event_page(s: Session, user: User) -> None:
    st.caption("Enter a fact once it happened, with its proof. Another person validates it, "
               "then the deadlines are computed from it.")
    kinds = [t for t in EventType if t not in ENTERED_ELSEWHERE]
    event_type = st.selectbox("What happened?", kinds, format_func=event_label, key="event_type")
    scope: dict = {}
    if event_type in TENDER_EVENTS:
        tenders = {t.id: f"{t.ref} - {t.object[:70]}" for t in s.exec(select(Tender).order_by(col(Tender.id))).all()}
        if not tenders:
            st.info("No tender yet.")
            return
        scope["tender_id"] = st.selectbox("Tender", list(tenders), format_func=tenders.get, key="event_tender")
    else:
        contracts = {c.id: f"{c.ref} - {c.contractor}" for c in s.exec(select(Contract).order_by(col(Contract.id))).all()}
        if not contracts:
            st.info("No contract yet.")
            return
        scope["contract_id"] = st.selectbox("Contract", list(contracts), format_func=contracts.get, key="event_contract")
        if event_type in PAYMENT_EVENTS:
            payments = {p.id: f"Statement n° {p.number} - {money(p.amount_ttc)} - {p.status.value}"
                        for p in s.exec(select(Payment).where(Payment.contract_id == scope["contract_id"])).all()}
            if not payments:
                st.info("No statement for this contract yet: add it in Contracts -> Payments.")
                return
            scope["entity"] = "Payment"
            scope["entity_id"] = st.selectbox("Which statement?", list(payments), format_func=payments.get)
        if event_type == EventType.AMENDMENT_SIGNED:
            amendments = {a.id: f"Amendment n° {a.number} - {a.object} - {a.status.value}"
                          for a in s.exec(select(Amendment).where(Amendment.contract_id == scope["contract_id"])).all()}
            if not amendments:
                st.info("No amendment for this contract.")
                return
            scope["entity"] = "Amendment"
            scope["entity_id"] = st.selectbox("Which amendment?", list(amendments), format_func=amendments.get)

    with st.form("record_event", clear_on_submit=True):
        left, right = st.columns(2)
        when = left.date_input("Date of the fact", now().date(), max_value=now().date(), format="DD/MM/YYYY")
        reference = right.text_input("Proof (PV n°, OS n°, letter n°)")
        description = st.text_input("Note (optional)")
        proof = st.file_uploader("Scanned proof (optional)", type=FILE_TYPES)
        if st.form_submit_button("Save the fact", type="primary"):
            act(lambda: fu.record_event(s, user, event_type, when, reference, description=description,
                                        file=as_file(proof), **scope),
                "Saved. It now waits for validation by another person.")

    st.subheader("Latest facts")
    events = s.exec(select(Event).order_by(col(Event.id).desc()).limit(30)).all()
    table([{"date": day(e.event_date), "what": event_label(e.type),
            "about": scope_text(s, e.tender_id, e.contract_id, e.entity, e.entity_id), "proof": e.reference,
            "entered by": name_of(s, e.entered_by), "validation": e.validation.value} for e in events])


def validate_events_page(s: Session, user: User) -> None:
    pending = s.exec(select(Event).where(Event.validation == ValidationStatus.PENDING)
                     .order_by(col(Event.event_date))).all()
    if not pending:
        st.info("No date waiting for validation.")
    for e in pending:
        with st.container(border=True):
            st.markdown(f"**{event_label(e.type)}** · {day(e.event_date)} · "
                        f"{scope_text(s, e.tender_id, e.contract_id, e.entity, e.entity_id)}")
            st.caption(f"Proof: {e.reference} · entered by {name_of(s, e.entered_by)} on {fmt(e.entered_at)}"
                       + (f" · {e.description}" if e.description else ""))
            download(e.file_path, "Proof", f"event_file_{e.id}")
            starts = [r.label for r in s.exec(select(DeadlineRule).where(DeadlineRule.trigger_event == e.type,
                                                                        col(DeadlineRule.active).is_(True))).all()]
            closes = [r.label for r in s.exec(select(DeadlineRule).where(col(DeadlineRule.active).is_(True))).all()
                      if e.type.value in r.closing_events]
            if starts or closes:
                st.caption("If validated - starts: " + (", ".join(starts) or "-") + " · closes: " + (", ".join(closes) or "-"))
            if e.type in (EventType.SERVICE_ORDER_STOP, EventType.SERVICE_ORDER_RESUME, EventType.AMENDMENT_SIGNED):
                st.caption({EventType.SERVICE_ORDER_STOP: "If validated - suspends the contract's execution deadline",
                            EventType.SERVICE_ORDER_RESUME: "If validated - resumes the execution deadline and recomputes it",
                            EventType.AMENDMENT_SIGNED: "If validated - recomputes the execution deadline with the new duration"}[e.type])
            if e.entered_by == user.id:
                st.caption("You entered this date: another person must validate it.")
                continue
            left, right = st.columns([1, 3])
            if left.button("Validate", key=f"ok_{e.id}", type="primary"):
                act(lambda: fu.validate_event(s, user, e.id, True), f"Date validated: {event_label(e.type)}.")
            with right.popover("Reject"):
                reason = st.text_input("Why?", key=f"why_{e.id}")
                if st.button("Reject the date", key=f"no_{e.id}"):
                    act(lambda: fu.validate_event(s, user, e.id, False, reason), "Date rejected.")


# ============================================================
# Contracts (everyone sees; Agent / DG add)
# ============================================================
def contracts_page(s: Session, user: User) -> None:
    if user.role == Role.ADMIN_DG:
        new_contract_form(s, user)
    contracts = s.exec(select(Contract).order_by(col(Contract.id))).all()
    if not contracts:
        st.info("No contract yet.")
        return
    labels = {c.id: f"{c.ref} - {c.contractor}" for c in contracts}
    c = s.get(Contract, st.selectbox("Contract", list(labels), format_func=labels.get, key="contract_pick"))

    a, b, d, e = st.columns(4)
    a.metric("Initial amount", f"{c.amount_ttc / 1e6:,.3f} M DT", help=money(c.amount_ttc))
    current = engine.current_amount(s, c)
    b.metric("With signed amendments", f"{current / 1e6:,.3f} M DT", help=money(current))
    d.metric("Duration", f"{c.duration_days} days" if c.duration_days else "-")
    e.metric("Status", c.status.value.replace("_", " ").lower())
    st.caption(f"{c.contractor} · {c.market_nature.value.lower() if c.market_nature else '-'} · {c.ccag or 'CCAG -'} · "
               f"penalty {c.penalty_rate:g} per day, cap {c.penalty_cap:.0%}" if c.penalty_rate and c.penalty_cap
               else f"{c.contractor} · no penalty terms")
    for amendment in s.exec(select(Amendment).where(Amendment.contract_id == c.id,
                                                   Amendment.status == AmendmentStatus.WAITING_OPINION)).all():
        st.warning(f"Amendment n° {amendment.number} ({amendment.object}) needs its prior opinion before it can be "
                   f"signed or applied (BF13).")

    section = st.radio("Section", ["Deadlines", "Facts", "Payments", "Receptions", "Guarantees", "Amendments",
                                   "Penalties"], horizontal=True, key="contract_section", label_visibility="collapsed")
    {"Deadlines": contract_deadlines, "Facts": contract_facts, "Payments": contract_payments,
     "Receptions": contract_receptions, "Guarantees": contract_guarantees, "Amendments": contract_amendments,
     "Penalties": contract_penalties}[section](s, user, c)


def new_contract_form(s: Session, user: User) -> None:
    with st.expander("New contract"):
        with st.form("new_contract", clear_on_submit=True):
            tenders = {0: "(no tender)", **{t.id: t.ref for t in s.exec(select(Tender)).all()}}
            left, middle, right = st.columns(3)
            tender_id = left.selectbox("Tender", list(tenders), format_func=tenders.get)
            ref = middle.text_input("Contract n°")
            contractor = right.text_input("Company")
            left, middle, right = st.columns(3)
            amount = left.number_input("Amount TTC (DT)", min_value=0.0, step=1000.0, format="%.3f")
            duration = middle.number_input("Duration (days)", min_value=0, step=30)
            nature = right.selectbox("Nature", list(MarketNature), format_func=lambda n: n.value.lower())
            left, middle, right = st.columns(3)
            rate = left.number_input("Penalty per day (fraction, 0.001 = 1/1000)", min_value=0.0, step=0.0005,
                                     format="%.4f", value=0.001)
            cap = middle.number_input("Penalty cap (fraction, 0.05 = 5%)", min_value=0.0, max_value=1.0, step=0.01,
                                      value=0.05)
            ccag = right.text_input("CCAG", "CCAG travaux")
            if st.form_submit_button("Create the contract", type="primary"):
                act(lambda: fu.create_contract(s, user, ref, contractor, amount, tender_id=tender_id or None,
                                               market_nature=nature, duration_days=int(duration) or None, ccag=ccag,
                                               penalty_rate=rate or None, penalty_cap=cap or None),
                    f"Contract {ref} created.")


def contract_deadlines(s: Session, user: User, c: Contract) -> None:
    query = select(Deadline).where(Deadline.status != DeadlineStatus.REPLACED).order_by(col(Deadline.due_date))
    deadlines = [d for d in s.exec(query).all()
                 if d.contract_id == c.id or (c.tender_id and d.tender_id == c.tender_id and not d.contract_id)]
    table([deadline_row(s, d) for d in deadlines])


def contract_facts(s: Session, user: User, c: Contract) -> None:
    events = [e for e in s.exec(select(Event).order_by(col(Event.event_date))).all()
              if e.contract_id == c.id or (c.tender_id and e.tender_id == c.tender_id)]
    table([{"date": day(e.event_date), "what": event_label(e.type),
            "about": scope_text(s, e.tender_id, e.contract_id, e.entity, e.entity_id), "proof": e.reference,
            "entered by": name_of(s, e.entered_by), "validated by": name_of(s, e.validated_by) if e.validated_by else "-",
            "validation": e.validation.value} for e in events])


def _event_date(s: Session, entity: str, entity_id: int, event_type: EventType) -> str:
    event = s.exec(select(Event).where(Event.entity == entity, Event.entity_id == entity_id,
                                       Event.type == event_type)).first()
    return f"{day(event.event_date)} ({event.validation.value.lower()})" if event else "-"


def contract_payments(s: Session, user: User, c: Contract) -> None:
    payments = s.exec(select(Payment).where(Payment.contract_id == c.id).order_by(col(Payment.number))).all()
    table([{"n°": p.number, "kind": p.kind.value.lower(), "amount": money(p.amount_ttc),
            "received": _event_date(s, "Payment", p.id, EventType.STATEMENT_RECEIVED), "status": p.status.value,
            "blocked because": p.blocked_reason or ""} for p in payments])
    if user.role in fu.RECORDERS:
        with st.form(f"statement_{c.id}", clear_on_submit=True):
            st.markdown("**A statement (decompte) arrived**")
            left, middle, right = st.columns(3)
            kind = left.selectbox("Kind", list(PaymentKind), index=1, format_func=lambda k: k.value.lower())
            amount = middle.number_input("Amount TTC (DT)", min_value=0.0, step=1000.0, format="%.3f")
            received = right.date_input("Received on", now().date(), max_value=now().date(), format="DD/MM/YYYY")
            reference = st.text_input("Reference (decompte n°, bordereau n°)")
            proof = st.file_uploader("Scan (optional)", type=FILE_TYPES)
            if st.form_submit_button("Save", type="primary"):
                act(lambda: fu.add_statement(s, user, c.id, kind, amount, received, reference, as_file(proof)),
                    "Statement saved. Its date waits for validation.")
        st.caption("Next steps (accepted, payment order, paid...) are entered in 'Record an event'.")


def contract_receptions(s: Session, user: User, c: Contract) -> None:
    receptions = s.exec(select(Reception).where(Reception.contract_id == c.id)).all()
    table([{"kind": r.kind.value.lower(), "PV": r.pv_ref or "-",
            "date": _event_date(s, "Reception", r.id, EventType.PROVISIONAL_RECEPTION if r.kind == ReceptionKind.PROVISIONAL
                                else EventType.FINAL_RECEPTION),
            "reserves": "; ".join(r.reserves) or "none", "reserves lifted": "yes" if r.reserves_lifted else "no"}
           for r in receptions])
    if user.role in fu.RECORDERS:
        with st.form(f"reception_{c.id}", clear_on_submit=True):
            st.markdown("**A reception took place**")
            left, middle, right = st.columns(3)
            kind = left.selectbox("Kind", list(ReceptionKind), format_func=lambda k: k.value.lower())
            when = middle.date_input("Date", now().date(), max_value=now().date(), format="DD/MM/YYYY")
            pv = right.text_input("PV n°")
            reserves = st.text_area("Reserves (one per line)")
            proof = st.file_uploader("Scanned PV (optional)", type=FILE_TYPES)
            if st.form_submit_button("Save", type="primary"):
                act(lambda: fu.add_reception(s, user, c.id, kind, when, pv, reserves.splitlines(), as_file(proof)),
                    "Reception saved. Its date waits for validation.")


def contract_guarantees(s: Session, user: User, c: Contract) -> None:
    guarantees = s.exec(select(Guarantee).where(Guarantee.contract_id == c.id)).all()
    table([{"kind": g.kind.value.lower(), "amount": money(g.amount), "bank": g.issuer or "-", "reference": g.reference or "-",
            "issued": day(g.issued_on), "expires": f"{day(g.expires_on)} ({days_text(g.expires_on)})" if g.expires_on else "-",
            "status": g.status.value} for g in guarantees])
    if user.role in fu.RECORDERS:
        with st.form(f"guarantee_{c.id}", clear_on_submit=True):
            st.markdown("**Add a guarantee**")
            left, middle, right = st.columns(3)
            kind = left.selectbox("Kind", list(GuaranteeKind), index=1, format_func=lambda k: k.value.lower())
            amount = middle.number_input("Amount (DT)", min_value=0.0, step=1000.0, format="%.3f")
            issuer = right.text_input("Bank")
            left, middle, right = st.columns(3)
            reference = left.text_input("Reference")
            issued = middle.date_input("Issued on", now().date(), format="DD/MM/YYYY")
            expires = right.date_input("Expires on", now().date(), format="DD/MM/YYYY")
            if st.form_submit_button("Save", type="primary"):
                act(lambda: fu.add_guarantee(s, user, c.id, kind, amount, issuer=issuer, reference=reference,
                                             issued_on=issued, expires_on=expires), "Guarantee saved.")


def contract_amendments(s: Session, user: User, c: Contract) -> None:
    amendments = s.exec(select(Amendment).where(Amendment.contract_id == c.id).order_by(col(Amendment.number))).all()
    table([{"n°": a.number, "object": a.object, "amount": f"{a.amount_change:+,.3f} DT", "days": f"{a.days_change:+d}",
            "prior opinion": f"{a.prior_opinion} ({day(a.prior_opinion_date)})" if a.prior_opinion else
            ("required" if a.needs_prior_opinion else "not required"), "status": a.status.value} for a in amendments])
    if user.role != Role.ADMIN_DG:
        return
    waiting = [a for a in amendments if a.status == AmendmentStatus.WAITING_OPINION]
    if waiting:
        with st.form(f"opinion_{c.id}", clear_on_submit=True):
            st.markdown("**Record the prior opinion**")
            labels = {a.id: f"n° {a.number} - {a.object}" for a in waiting}
            left, middle, right = st.columns(3)
            amendment_id = left.selectbox("Amendment", list(labels), format_func=labels.get)
            favorable = middle.radio("Opinion", ["Favorable", "Unfavorable"], horizontal=True) == "Favorable"
            when = right.date_input("Date", now().date(), format="DD/MM/YYYY")
            opinion = st.text_input("Opinion and reference (e.g. Avis CSM n° 45)")
            if st.form_submit_button("Save the opinion", type="primary"):
                act(lambda: fu.record_opinion(s, user, amendment_id, favorable, opinion, when), "Opinion saved.")
    with st.form(f"amendment_{c.id}", clear_on_submit=True):
        st.markdown("**New amendment**")
        obj = st.text_input("Object")
        left, middle, right = st.columns(3)
        amount = left.number_input("Amount change (DT, + or -)", step=1000.0, format="%.3f")
        days = middle.number_input("Days change (+ or -)", step=1)
        needs = right.checkbox("Prior opinion required", value=True)
        if st.form_submit_button("Create", type="primary"):
            act(lambda: fu.add_amendment(s, user, c.id, obj, amount, int(days), needs), "Amendment created.")
    st.caption("Once signed, enter 'Amendment signed' in 'Record an event': the execution deadline is recomputed.")


def contract_penalties(s: Session, user: User, c: Contract) -> None:
    penalties = s.exec(select(Penalty).where(Penalty.contract_id == c.id)).all()
    table([{"days late": p.days_late, "amount": money(p.amount), "formula": p.formula, "validation": p.validation.value}
           for p in penalties])


# ============================================================
# Super Admin: rules, penalties, legal texts
# ============================================================
def rules_page(s: Session, user: User) -> None:
    rules = s.exec(select(DeadlineRule).order_by(col(DeadlineRule.id))).all()
    table([{"rule": r.label, "type": r.category.value, "basis": engine.basis(s, r), "starts with": event_label(r.trigger_event),
            "met by": ", ".join(event_label(EventType(x)) for x in r.closing_events),
            "days": "contract" if r.days_from_contract else str(r.days),
            "counting": r.day_type.value.lower() if r.day_type else "NOT CONFIRMED", "status": r.validation.value}
           for r in rules])
    pending = [r for r in rules if r.validation == ValidationStatus.PENDING]
    st.subheader(f"To confirm ({len(pending)})")
    st.caption("The engine computes a rule only after you confirm it AND say how its days are counted. "
               "The spec forbids guessing calendar or working days.")
    for r in pending:
        with st.container(border=True):
            st.markdown(f"**{r.label}** · :{CATEGORY_COLOR[r.category]}-badge[{r.category.value}] · {engine.basis(s, r)}")
            met_by = ", ".join(event_label(EventType(x)) for x in r.closing_events) or "-"
            st.caption(f"{r.days} days from '{event_label(r.trigger_event)}', met by '{met_by}'"
                       + (f" · only {r.market_nature.value.lower()}" if r.market_nature else "")
                       + (f" · {r.note}" if r.note else ""))
            article = s.exec(select(LegalArticle).where(LegalArticle.legal_doc_id == r.legal_doc_id,
                                                        LegalArticle.number == (r.article or "").replace("art. ", ""))).first()
            if article:
                st.caption(f"Text: {article.text}")
            with st.form(f"rule_{r.id}"):
                left, right = st.columns([1, 2])
                counting = left.radio("Days are", list(DayType), format_func=lambda d: d.value.lower(),
                                      horizontal=True, index=None)
                reason = right.text_input("Reason (only to reject)")
                ok_col, no_col, _ = st.columns([1, 1, 3])
                if ok_col.form_submit_button("Confirm", type="primary"):
                    if counting is None:
                        st.session_state["flash"] = ("error", "Choose calendar or working days first.")
                        st.rerun()
                    act(lambda: [f"{fu.validate_rule(s, user, r.id, counting)} deadline(s) computed from past events."],
                        f"Rule confirmed: {r.label}.")
                if no_col.form_submit_button("Reject"):
                    act(lambda: fu.reject_rule(s, user, r.id, reason), "Rule rejected.")


def penalties_page(s: Session, user: User) -> None:
    penalties = s.exec(select(Penalty).order_by(col(Penalty.id).desc())).all()
    pending = [p for p in penalties if p.validation == ValidationStatus.PENDING]
    if not pending:
        st.info("No penalty waiting for you.")
    for p in pending:
        c = s.get(Contract, p.contract_id)
        with st.container(border=True):
            st.markdown(f"**Contract {c.ref}** · {c.contractor} · {p.days_late} days late · **{money(p.amount)}**")
            st.code(p.formula, language=None, wrap_lines=True)
            if p.deadline_id:
                d = s.get(Deadline, p.deadline_id)
                st.caption(f"Deadline: {s.get(DeadlineRule, d.rule_id).label}, due {day(d.due_date)}, "
                           f"closed {day(d.closed_on)} · computed by the engine, never applied without you")
            with st.form(f"penalty_{p.id}"):
                reason = st.text_input("Reason (only to reject)")
                ok_col, no_col, _ = st.columns([1, 1, 3])
                if ok_col.form_submit_button("Validate", type="primary"):
                    act(lambda: fu.validate_penalty(s, user, p.id, True), "Penalty validated.")
                if no_col.form_submit_button("Reject"):
                    act(lambda: fu.validate_penalty(s, user, p.id, False, reason), "Penalty rejected.")
    st.subheader("All penalties")
    table([{"contract": s.get(Contract, p.contract_id).ref, "days late": p.days_late, "amount": money(p.amount),
            "validation": p.validation.value, "by": name_of(s, p.validated_by) if p.validated_by else "-"}
           for p in penalties])


def legal_texts_page(s: Session, user: User) -> None:
    for doc in s.exec(select(LegalDoc).order_by(col(LegalDoc.id))).all():
        with st.container(border=True):
            st.markdown(f"**{doc.reference}** · {doc.title}")
            st.caption(f"{doc.category.value} · {doc.status.value} · version: {doc.version} · "
                       f"in force from {day(doc.effective_date)} · {doc.validation.value}")
            articles = s.exec(select(LegalArticle).where(LegalArticle.legal_doc_id == doc.id)
                              .order_by(col(LegalArticle.position))).all()
            if articles:
                with st.expander(f"{len(articles)} article(s)"):
                    for a in articles:
                        st.markdown(f"**Art. {a.number}** - {a.text}")
                        if a.title:
                            st.caption(a.title)
            if doc.validation == ValidationStatus.PENDING:
                ok_col, no_col, _ = st.columns([1, 1, 3])
                if ok_col.button("Validate", key=f"doc_ok_{doc.id}", type="primary"):
                    act(lambda: fu.validate_legal_doc(s, user, doc.id, True), "Text validated: the chat may use it.")
                if no_col.button("Reject", key=f"doc_no_{doc.id}"):
                    act(lambda: fu.validate_legal_doc(s, user, doc.id, False), "Text rejected.")
